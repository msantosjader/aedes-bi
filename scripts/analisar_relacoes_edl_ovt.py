"""Estudo interno de proximidade EDL × OVT. Lê o banco e imprime agregados.

Uso: docker compose exec -T worker-ingest python - < scripts/analisar_relacoes_edl_ovt.py
"""

import numpy as np
import pandas as pd

from aedes.comum import conectar

RECIFE = "2611606"
RAIOS = (100, 200, 300, 400, 500)
REAMOSTRAGENS = 10_000

COBERTURA = """
SELECT count(*) AS cadastrados,
       count(e.geom) AS com_posicao,
       count(e.geom) FILTER (WHERE e.quantidade_informada > 0) AS com_posicao_e_edl,
       count(e.geom) FILTER (WHERE e.quantidade_informada > 0
         AND e.procedencia->>'conferir' = 'true') AS posicoes_a_conferir,
       count(i.inicio) AS com_data_instalacao,
       min(i.inicio) AS primeira_instalacao,
       max(i.inicio) AS ultima_instalacao,
       count(e.ativado_em) AS com_data_ativacao,
       (SELECT count(*) FROM vig.edl_visita v JOIN vig.edl_ponto p ON p.id = v.edl_ponto_id
        WHERE v.resultado = 'realizada' AND p.municipio_ibge = %(cidade)s) AS visitas_realizadas
FROM (
    SELECT p.ativado_em, p.procedencia, a.instalacao_id, a.geom, a.quantidade_informada
    FROM vig.edl_atual a JOIN vig.edl_ponto p ON p.id = a.edl_ponto_id
    WHERE a.municipio_ibge = %(cidade)s AND a.ativa
) e
LEFT JOIN vig.edl_instalacao i ON i.id = e.instalacao_id
"""

PALHETAS = """
WITH ovt AS MATERIALIZED (
    SELECT g.ano, g.ciclo_id, g.bairro_id, g.armadilha_id,
           g.ovos_indicador AS ovos, l.id AS posicao_id, l.geom
    FROM gold.ovt_palheta_ciclo g
    JOIN vig.palheta p ON p.id = g.palheta_id
    JOIN vig.armadilha_instalacao a ON a.id = p.instalacao_id
    LEFT JOIN vig.local_versao l ON l.local_id = a.local_id AND l.vigente
    WHERE g.municipio_ibge = %(cidade)s AND g.examinada
), edl AS MATERIALIZED (
    SELECT a.geom::geography AS geom,
           p.procedencia->>'conferir' IS DISTINCT FROM 'true' AS sem_revisao_pendente
    FROM vig.edl_atual a JOIN vig.edl_ponto p ON p.id = a.edl_ponto_id
    WHERE a.municipio_ibge = %(cidade)s AND a.ativa AND a.geom IS NOT NULL
          AND a.quantidade_informada > 0
), distancias AS (
    SELECT o.posicao_id, min(ST_Distance(o.geom, e.geom)) AS distancia,
           min(ST_Distance(o.geom, e.geom)) FILTER (WHERE e.sem_revisao_pendente)
             AS distancia_sem_revisao
    FROM (SELECT DISTINCT posicao_id, geom::geography AS geom FROM ovt WHERE geom IS NOT NULL) o
    LEFT JOIN edl e ON ST_DWithin(o.geom, e.geom, %(raio)s)
    GROUP BY o.posicao_id
)
SELECT o.ano, o.ciclo_id, o.bairro_id, o.armadilha_id, o.ovos,
       o.geom IS NOT NULL AS com_posicao, d.distancia, d.distancia_sem_revisao
FROM ovt o LEFT JOIN distancias d USING (posicao_id)
ORDER BY o.ciclo_id, o.armadilha_id
"""


def consultar(conexao, sql):
    cursor = conexao.execute(sql, {"cidade": RECIFE, "raio": max(RAIOS)})
    return pd.DataFrame(cursor.fetchall(), columns=[col.name for col in cursor.description])


def analisar(palhetas, distancia):
    """Diferença em ovos por palheta entre perto/longe no mesmo bairro e ciclo."""
    grupos = [palhetas.bairro_id, palhetas.ciclo_id]
    ovos = palhetas.ovos
    ovos_centrados = ovos - ovos.groupby(grupos).transform("mean")
    rng = np.random.default_rng(42)
    linhas = []
    for raio in RAIOS:
        perto = palhetas[distancia].le(raio)
        proporcao = perto.groupby(grupos).transform("mean")
        comparavel = proporcao.gt(0) & proporcao.lt(1)
        exposicao = perto - proporcao

        # O ajuste usa só a variação dentro de cada bairro-ciclo. A reamostragem
        # por bairro mantém juntas as observações repetidas de suas ovitrampas.
        por_bairro = pd.DataFrame({
            "xy": exposicao * ovos_centrados,
            "xx": exposicao ** 2,
        }).groupby(palhetas.bairro_id).sum()
        por_bairro = por_bairro[por_bairro.xx.gt(0)]
        n_bairros = len(por_bairro)
        linha = {
            "raio": raio,
            "perto": int(perto.sum()),
            "media_perto": ovos[perto].mean(),
            "media_longe": ovos[~perto].mean(),
            "comparaveis": int(comparavel.sum()),
            "bairros": n_bairros,
            "diferenca": np.nan,
            "inf": np.nan,
            "sup": np.nan,
        }
        if n_bairros:
            xy, xx = por_bairro.to_numpy().T
            linha["diferenca"] = xy.sum() / xx.sum()
            if n_bairros > 1:
                amostras = rng.integers(n_bairros, size=(REAMOSTRAGENS, n_bairros))
                simulacoes = xy[amostras].sum(axis=1) / xx[amostras].sum(axis=1)
                # Bonferroni para os cinco raios: 99% marginal, 95% em conjunto.
                cauda = 0.05 / (2 * len(RAIOS))
                linha["inf"], linha["sup"] = np.quantile(simulacoes, [cauda, 1 - cauda])
        linhas.append(linha)
    return pd.DataFrame(linhas)


def main():
    with conectar() as conexao:
        conexao.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        cobertura = consultar(conexao, COBERTURA).iloc[0]
        dados = consultar(conexao, PALHETAS)
    print("Cobertura do cadastro de EDL (Recife)")
    print(cobertura.to_string())
    palhetas = dados[dados.com_posicao]
    if palhetas.empty:
        raise SystemExit("Nenhuma palheta examinada com posição")
    if not cobertura.com_posicao_e_edl:
        raise SystemExit("Nenhum ponto EDL com posição e quantidade informada positiva")
    print(f"Palhetas examinadas: {len(dados)}. Sem posição: {len(dados) - len(palhetas)}.")
    recortes = (
        ("Série completa", palhetas, "distancia"),
        ("Ano mais recente", palhetas[palhetas.ano == palhetas.ano.max()], "distancia"),
        ("Sem pontos de EDL marcados para conferência", palhetas, "distancia_sem_revisao"),
    )
    for nome, recorte, distancia in recortes:
        print(f"\n{nome} ({recorte.ano.min()}–{recorte.ano.max()}): {len(recorte)} palhetas, "
              f"{recorte.armadilha_id.nunique()} OVT, {recorte.ciclo_id.nunique()} ciclos.")
        print(analisar(recorte, distancia).to_string(index=False, float_format="{:.2f}".format))


if __name__ == "__main__":
    main()
