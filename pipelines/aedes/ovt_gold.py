"""Publica os indicadores de ovitrampas por palheta e território, de forma atômica e validada."""
from __future__ import annotations

import argparse
import json

from .comum import conectar
from .procedencia import processamento

TRAVA_PUBLICACAO = 748201
COLUNAS = ("palheta_id, municipio_ibge, ciclo_id, ano, ciclo, armadilha_id, codigo, distrito_id, bairro_id, data_coleta, "
           "confianca_data, situacao, recuperada, versao_leitura, n_ovos, examinada, positiva, ovos_indicador, motivo_fora, "
           "celula_id, origem_hexagono")
TOTAIS = """SELECT ano, count(*), count(*) FILTER (WHERE examinada), count(*) FILTER (WHERE positiva),
                   COALESCE(sum(ovos_indicador), 0)::bigint, count(n_ovos)
            FROM {tabela} GROUP BY ano ORDER BY ano"""
ESPERADO = """SELECT c.ano, count(*), count(*) FILTER (WHERE p.examinada), count(*) FILTER (WHERE p.positiva),
                     COALESCE(sum(p.n_ovos) FILTER (WHERE p.examinada), 0)::bigint, count(p.n_ovos)
              FROM vig.palheta_indicador p JOIN vig.ciclo c ON c.id = p.ciclo_id GROUP BY c.ano ORDER BY c.ano"""


NIVEIS = {"hexagono": ("celula_id", "NULL::integer", "celula_id IS NOT NULL"),
          "bairro": ("bairro_id", "distrito_id", "true"),
          "distrito": ("distrito_id", "distrito_id", "true"),
          "municipio": ("municipio_ibge::integer", "NULL::integer", "true")}
FECHAMENTO = """SELECT nivel, ciclo_id, sum(palhetas), sum(examinadas), sum(positivas), sum(ovos)
                FROM gold.ovt_territorio_ciclo GROUP BY 1, 2
                UNION ALL
                SELECT 'sem_hexagono', ciclo_id, count(*), count(*) FILTER (WHERE examinada), count(*) FILTER (WHERE positiva),
                       COALESCE(sum(ovos_indicador), 0)
                FROM gold.ovt_palheta_ciclo WHERE celula_id IS NULL GROUP BY 2"""


def divergencias(calculado: list[tuple], esperado: list[tuple], publicadas: int) -> list[str]:
    """Bloqueia a publicação se a carga não fechar com as leituras ou encolher demais."""
    erros = []
    if not calculado:
        erros.append("carga vazia")
    if calculado != esperado:
        erros.append("totais por ano diferem de vig.palheta_indicador")
    total = sum(l[1] for l in calculado)
    if total < 0.9 * publicadas:
        erros.append(f"carga com {total} palhetas contra {publicadas} publicadas")
    return erros


def fechamento(linhas: list[tuple]) -> list[str]:
    """Confere se bairro, distrito e hexágono somam o município em cada ciclo."""
    valores: dict[tuple, tuple] = {(nivel, ciclo): tuple(int(v) for v in resto) for nivel, ciclo, *resto in linhas}
    erros = []
    for ciclo in sorted({c for n, c in valores if n == "municipio"}):
        base = valores[("municipio", ciclo)]
        for nivel in ("bairro", "distrito"):
            if valores.get((nivel, ciclo)) != base:
                erros.append(f"{nivel} não fecha no ciclo {ciclo}")
        hexagono = valores.get(("hexagono", ciclo), (0, 0, 0, 0))
        sem = valores.get(("sem_hexagono", ciclo), (0, 0, 0, 0))
        if tuple(a + b for a, b in zip(hexagono, sem)) != base:
            erros.append(f"hexágono não fecha no ciclo {ciclo}")
    if {c for _, c in valores} != {c for n, c in valores if n == "municipio"}:
        erros.append("há ciclo sem linha de município")
    return erros


def publicar_territorio(cur, processamento_id: int) -> dict:
    cur.execute("DELETE FROM gold.ovt_territorio_ciclo")
    for nivel, (territorio, distrito, filtro) in NIVEIS.items():
        cur.execute(f"""
            INSERT INTO gold.ovt_territorio_ciclo
              (nivel, territorio_id, municipio_ibge, distrito_id, ciclo_id, ano, ciclo, palhetas, examinadas, positivas, ovos,
               recuperadas_com_contagem, recuperadas_sem_contagem, sem_acesso, extraviadas, sem_informacao,
               palhetas_sem_hexagono, ipo, ido, idv, cobertura, processamento_id)
            SELECT %s, {territorio}, municipio_ibge, {distrito}, ciclo_id, ano, ciclo, count(*),
                   count(*) FILTER (WHERE examinada), count(*) FILTER (WHERE positiva), COALESCE(sum(ovos_indicador), 0),
                   count(*) FILTER (WHERE motivo_fora = 'recuperada_com_contagem'),
                   count(*) FILTER (WHERE motivo_fora = 'recuperada_sem_contagem'),
                   count(*) FILTER (WHERE motivo_fora = 'sem_acesso'),
                   count(*) FILTER (WHERE motivo_fora = 'extraviada'),
                   count(*) FILTER (WHERE motivo_fora = 'sem_informacao'),
                   count(*) FILTER (WHERE celula_id IS NULL),
                   gold.ovt_ipo(count(*) FILTER (WHERE positiva), count(*) FILTER (WHERE examinada)),
                   gold.ovt_ido(COALESCE(sum(ovos_indicador), 0)::bigint, count(*) FILTER (WHERE positiva)),
                   gold.ovt_idv(COALESCE(sum(ovos_indicador), 0)::bigint, count(*) FILTER (WHERE examinada)),
                   round(count(*) FILTER (WHERE examinada) * 100.0 / count(*), 2), %s
            FROM gold.ovt_palheta_ciclo
            WHERE {filtro}
            GROUP BY {territorio}, municipio_ibge, {distrito}, ciclo_id, ano, ciclo""", (nivel, processamento_id))
    erros = fechamento(cur.execute(FECHAMENTO).fetchall())
    if erros:
        raise ValueError(f"Publicação rejeitada: {erros[:5]}")
    return dict(cur.execute("SELECT nivel, count(*) FROM gold.ovt_territorio_ciclo GROUP BY 1").fetchall())


def resumir(linhas: list[tuple]) -> dict:
    saida = {}
    for ano, palhetas, examinadas, positivas, ovos, com_contagem in linhas:
        saida[str(ano)] = {"palhetas": palhetas, "examinadas": examinadas, "positivas": positivas, "ovos": ovos,
                           "leituras_guardadas": com_contagem, "recuperadas_com_contagem": com_contagem - examinadas,
                           "ipo": round(positivas * 100 / examinadas, 2) if examinadas else None,
                           "ido": round(ovos / positivas, 2) if positivas else None,
                           "idv": round(ovos / examinadas, 2) if examinadas else None}
    return saida


def publicar(cur, processamento_id: int) -> dict:
    """Publica palhetas e territórios na transação recebida. Quem chama confirma ou desfaz."""
    cur.execute("TRUNCATE gold.ovt_palheta_ciclo_carga")
    cur.execute(f"""INSERT INTO gold.ovt_palheta_ciclo_carga ({COLUNAS}, processamento_id)
                    SELECT {COLUNAS}, %s FROM gold.v_ovt_palheta_origem""", (processamento_id,))
    calculado = cur.execute(TOTAIS.format(tabela="gold.ovt_palheta_ciclo_carga")).fetchall()
    esperado = cur.execute(ESPERADO).fetchall()
    publicadas = cur.execute("SELECT count(*) FROM gold.ovt_palheta_ciclo").fetchone()[0]
    erros = divergencias(calculado, esperado, publicadas)
    if erros:
        raise ValueError(f"Publicação rejeitada: {erros}")
    motivos = dict(cur.execute("""SELECT COALESCE(motivo_fora, 'examinada'), count(*)
                                  FROM gold.ovt_palheta_ciclo_carga GROUP BY 1""").fetchall())
    alterados = [c for (c,) in cur.execute(f"""
        SELECT DISTINCT ciclo_id FROM (
          (SELECT {COLUNAS} FROM gold.ovt_palheta_ciclo_carga EXCEPT SELECT {COLUNAS} FROM gold.ovt_palheta_ciclo)
          UNION ALL
          (SELECT {COLUNAS} FROM gold.ovt_palheta_ciclo EXCEPT SELECT {COLUNAS} FROM gold.ovt_palheta_ciclo_carga)
        ) x ORDER BY 1""").fetchall()]
    cur.execute("DELETE FROM gold.ovt_palheta_ciclo")
    cur.execute(f"""INSERT INTO gold.ovt_palheta_ciclo ({COLUNAS}, processamento_id)
                    SELECT {COLUNAS}, processamento_id FROM gold.ovt_palheta_ciclo_carga""")
    cur.execute("TRUNCATE gold.ovt_palheta_ciclo_carga")
    cur.execute("""UPDATE vig.ciclo SET versao_publicada = versao_publicada + 1, atualizado_em = now()
                   WHERE id = ANY(%s) OR (versao_publicada = 0 AND id IN (SELECT ciclo_id FROM gold.ovt_palheta_ciclo))""", (alterados,))
    territorios = publicar_territorio(cur, processamento_id)
    hexagono = dict(cur.execute("SELECT origem_hexagono, count(*) FROM gold.ovt_palheta_ciclo GROUP BY 1").fetchall())
    return {"palhetas": sum(l[1] for l in calculado), "por_ano": resumir(calculado), "motivos": motivos,
            "linhas_por_nivel": territorios, "palhetas_por_origem_hexagono": hexagono, "ciclos_alterados": alterados}


def executar(modo: str = "simulacao") -> dict:
    """Em simulação calcula, valida e desfaz. Em reprocessamento, publica."""
    if modo not in ("simulacao", "reprocessamento"):
        raise ValueError("Modo deve ser simulacao ou reprocessamento")
    with processamento("ovt-gold", modo) as p:
        conexao = conectar()
        try:
            cur = conexao.cursor()
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (TRAVA_PUBLICACAO,))
            resultado = publicar(cur, p.id)
            if modo == "simulacao":
                conexao.rollback()
            else:
                conexao.commit()
        except Exception:
            conexao.rollback()
            raise
        finally:
            conexao.close()
        p.totais.update(resultado)
    return {"status": "ensaio_desfeito" if modo == "simulacao" else "publicado", "processamento": p.id, **resultado}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modo", choices=("simulacao", "reprocessamento"), default="simulacao")
    print(json.dumps(executar(parser.parse_args().modo), ensure_ascii=False, indent=2))
