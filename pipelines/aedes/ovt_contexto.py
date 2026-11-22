"""Cruza clima, abastecimento e EDLs com a janela de exposição das palhetas examinadas."""
from __future__ import annotations

import argparse
import json

from .comum import conectar
from .ovt_gold import NIVEIS, TRAVA_PUBLICACAO, fechamento
from .procedencia import processamento

RECIFE = "2611606"
MINIMO_ABASTECIMENTO = 0.7
STATUS_ABASTECIMENTO = ("consolidado", "provisorio")
FECHAMENTO = """SELECT nivel, ciclo_id, sum(examinadas), sum(com_chuva), sum(com_temperatura), sum(com_abastecimento)
                FROM gold.ovt_contexto_ciclo GROUP BY 1, 2
                UNION ALL
                SELECT 'sem_hexagono', ciclo_id, count(*), count(chuva), count(tmed), count(horas)
                FROM t_ctx WHERE celula_id IS NULL GROUP BY 2"""


def verificar(linhas_contexto: int, linhas_territorio: int, examinadas: int, examinadas_gold: int, fora_da_faixa: int) -> list[str]:
    erros = []
    if not linhas_contexto:
        erros.append("carga vazia")
    if linhas_contexto != linhas_territorio:
        erros.append(f"{linhas_contexto} linhas de contexto contra {linhas_territorio} de território")
    if examinadas != examinadas_gold:
        erros.append(f"{examinadas} palhetas na janela contra {examinadas_gold} examinadas")
    if fora_da_faixa:
        erros.append(f"{fora_da_faixa} valores fora da faixa")
    return erros


def _preparar(cur) -> None:
    cur.execute("""CREATE TEMP TABLE t_janela ON COMMIT DROP AS
        SELECT g.palheta_id, g.municipio_ibge, g.ciclo_id, g.ano, g.ciclo, g.celula_id, g.bairro_id, g.distrito_id,
               c.instalacao_prevista AS inicio,
               gold.ovt_fim_janela(g.data_coleta, g.confianca_data, c.instalacao_prevista, c.coleta_prevista) AS fim,
               NOT COALESCE(g.data_coleta > c.instalacao_prevista AND g.confianca_data IN ('alta', 'media'), false) AS prevista
        FROM gold.ovt_palheta_ciclo g JOIN vig.ciclo c ON c.id = g.ciclo_id
        WHERE g.examinada""")
    inicio, fim = cur.execute("SELECT min(inicio), max(fim) FROM t_janela").fetchone()
    cur.execute("""CREATE TEMP TABLE t_chuva ON COMMIT DROP AS
        SELECT celula_id, data, chuva_mm, origem FROM gold.v_chuva_hexagono_dia
        WHERE status = 'consolidado' AND data >= %s AND data < %s AND celula_id IN (SELECT celula_id FROM t_janela)""", (inicio, fim))
    cur.execute("""CREATE TEMP TABLE t_clima ON COMMIT DROP AS
        SELECT celula_id, data, tmed_c, tmin_c, tmax_c, umid_med_pct FROM gold.v_clima_hexagono_dia
        WHERE status = 'consolidado' AND municipio_ibge = %s AND data >= %s AND data < %s
          AND tmed_c IS NOT NULL AND umid_med_pct IS NOT NULL
          AND celula_id IN (SELECT celula_id FROM t_janela)""", (RECIFE, inicio, fim))
    cur.execute("""CREATE TEMP TABLE t_peso ON COMMIT DROP AS
        SELECT g.id AS celula_id, a.area_id,
               COALESCE(a.economias, 0) * ST_Area(ST_CollectionExtract(ST_Intersection(ST_MakeValid(a.geom), ST_MakeValid(g.geom)), 3)::geography)
                 / NULLIF(ST_Area(a.geom::geography), 0) AS peso
        FROM ref.grade_chuva g JOIN ref.area_abastecimento a ON ST_Intersects(a.geom, g.geom)
        WHERE g.id IN (SELECT celula_id FROM t_janela)""")
    cur.execute("DELETE FROM t_peso WHERE peso IS NULL OR peso <= 0")
    cur.execute("""CREATE TEMP TABLE t_abastecimento ON COMMIT DROP AS
        SELECT p.celula_id, d.data, sum(d.horas_agua * p.peso) / sum(p.peso) AS horas
        FROM t_peso p JOIN gold.abastecimento_area_dia d USING (area_id)
        WHERE d.status = ANY(%s) AND d.horas_agua IS NOT NULL AND d.data >= %s AND d.data < %s
        GROUP BY p.celula_id, d.data
        HAVING sum(p.peso) >= %s * (SELECT sum(x.peso) FROM t_peso x WHERE x.celula_id = p.celula_id)""",
                (list(STATUS_ABASTECIMENTO), inicio, fim, MINIMO_ABASTECIMENTO))
    for tabela in ("t_chuva", "t_clima", "t_abastecimento"):
        cur.execute(f"CREATE INDEX ON {tabela} (celula_id, data)")
        cur.execute(f"ANALYZE {tabela}")
    cur.execute("""CREATE TEMP TABLE t_exposicao ON COMMIT DROP AS
        SELECT w.celula_id, w.inicio, w.fim, w.fim - w.inicio AS dias, ch.n AS n_chuva, ch.soma, ch.modelo,
               cl.n AS n_clima, cl.n_extremos, cl.tmed, cl.tmin, cl.tmax, cl.umidade, ab.n AS n_agua, ab.horas
        FROM (SELECT DISTINCT celula_id, inicio, fim FROM t_janela WHERE celula_id IS NOT NULL) w
        CROSS JOIN LATERAL (SELECT count(*) n, sum(chuva_mm) soma, count(*) FILTER (WHERE origem = 'modelo') modelo
                            FROM t_chuva x WHERE x.celula_id = w.celula_id AND x.data >= w.inicio AND x.data < w.fim) ch
        CROSS JOIN LATERAL (SELECT count(*) n, count(*) FILTER (WHERE tmin_c IS NOT NULL AND tmax_c IS NOT NULL) n_extremos,
                                   avg(tmed_c) tmed, avg(tmin_c) tmin, avg(tmax_c) tmax, avg(umid_med_pct) umidade
                            FROM t_clima x WHERE x.celula_id = w.celula_id AND x.data >= w.inicio AND x.data < w.fim) cl
        CROSS JOIN LATERAL (SELECT count(*) n, avg(horas) horas
                            FROM t_abastecimento x WHERE x.celula_id = w.celula_id AND x.data >= w.inicio AND x.data < w.fim) ab""")
    cur.execute("""CREATE TEMP TABLE t_ctx ON COMMIT DROP AS
        SELECT j.*, j.fim - j.inicio AS dias,
               CASE WHEN e.n_chuva = e.dias THEN e.soma END AS chuva,
               CASE WHEN e.n_chuva = e.dias THEN e.modelo END AS dias_modelo,
               CASE WHEN e.n_clima = e.dias THEN e.tmed END AS tmed,
               CASE WHEN e.n_clima = e.dias AND e.n_extremos = e.dias THEN e.tmin END AS tmin,
               CASE WHEN e.n_clima = e.dias AND e.n_extremos = e.dias THEN e.tmax END AS tmax,
               CASE WHEN e.n_clima = e.dias THEN e.umidade END AS umidade,
               CASE WHEN e.n_agua >= %s * e.dias THEN e.horas END AS horas
        FROM t_janela j
        LEFT JOIN t_exposicao e ON e.celula_id = j.celula_id AND e.inicio = j.inicio AND e.fim = j.fim""", (MINIMO_ABASTECIMENTO,))
    cur.execute("""CREATE TEMP TABLE t_edl ON COMMIT DROP AS
        SELECT p.id, p.municipio_ibge, p.distrito_id, p.bairro_id, h.celula_id, i.inicio, i.fim
        FROM vig.edl_ponto p
        JOIN vig.edl_instalacao i ON i.edl_ponto_id = p.id
        LEFT JOIN gold.v_edl_ponto_hexagono h ON h.local_id = i.local_id
        WHERE p.ativa""")


def _publicar(cur, processamento_id: int) -> None:
    cur.execute("DELETE FROM gold.ovt_contexto_ciclo")
    for nivel, (territorio, _, filtro) in NIVEIS.items():
        cur.execute(f"""
            WITH a AS (
              SELECT {territorio} AS territorio_id, ciclo_id, count(*) AS n, round(avg(dias), 2) AS janela,
                     count(*) FILTER (WHERE prevista) AS previstas,
                     count(chuva) AS com_chuva, round(avg(chuva)::numeric, 2) AS chuva,
                     round(sum(dias_modelo) FILTER (WHERE chuva IS NOT NULL) * 100.0
                           / NULLIF(sum(dias) FILTER (WHERE chuva IS NOT NULL), 0), 2) AS modelo,
                     count(tmed) AS com_temp, count(tmin) AS com_extremos, round(avg(tmed)::numeric, 2) AS tmed,
                     CASE WHEN count(tmin) = count(tmed) THEN round(avg(tmin)::numeric, 2) END AS tmin,
                     CASE WHEN count(tmin) = count(tmed) THEN round(avg(tmax)::numeric, 2) END AS tmax,
                     round(avg(umidade)::numeric, 2) AS umidade,
                     count(horas) AS com_agua, round(avg(horas)::numeric, 2) AS horas
              FROM t_ctx WHERE {filtro} GROUP BY 1, 2
            ), e AS (
              SELECT {territorio} AS territorio_id, c.id AS ciclo_id,
                     count(DISTINCT x.id) FILTER (WHERE x.inicio <= c.coleta_prevista
                       AND (x.fim IS NULL OR x.fim > c.instalacao_prevista)) AS confirmados,
                     count(DISTINCT x.id) FILTER (WHERE x.inicio IS NULL) AS sem_data
              FROM t_edl x CROSS JOIN (SELECT id, instalacao_prevista, coleta_prevista FROM vig.ciclo
                                       WHERE id IN (SELECT ciclo_id FROM gold.ovt_territorio_ciclo)) c
              WHERE {filtro}
              GROUP BY 1, 2
            )
            INSERT INTO gold.ovt_contexto_ciclo
              (nivel, territorio_id, municipio_ibge, ciclo_id, ano, ciclo, examinadas, janela_dias, palhetas_janela_prevista,
               com_chuva, chuva_mm, pct_chuva_modelo, com_temperatura, com_extremos, tmed_c, tmin_c, tmax_c, umidade_pct,
               com_abastecimento, horas_agua_dia, edl_pontos_confirmados, edl_pontos_sem_data, processamento_id)
            SELECT t.nivel, t.territorio_id, t.municipio_ibge, t.ciclo_id, t.ano, t.ciclo, t.examinadas, a.janela, COALESCE(a.previstas, 0),
                   COALESCE(a.com_chuva, 0), a.chuva, a.modelo, COALESCE(a.com_temp, 0), COALESCE(a.com_extremos, 0), a.tmed, a.tmin, a.tmax, a.umidade,
                   COALESCE(a.com_agua, 0), a.horas, COALESCE(e.confirmados, 0), COALESCE(e.sem_data, 0), %s
            FROM gold.ovt_territorio_ciclo t
            LEFT JOIN a ON a.territorio_id = t.territorio_id AND a.ciclo_id = t.ciclo_id
            LEFT JOIN e ON e.territorio_id = t.territorio_id AND e.ciclo_id = t.ciclo_id
            WHERE t.nivel = %s""", (processamento_id, nivel))


def _validar(cur) -> dict:
    n, territorio = cur.execute("SELECT (SELECT count(*) FROM gold.ovt_contexto_ciclo), (SELECT count(*) FROM gold.ovt_territorio_ciclo)").fetchone()
    janelas, examinadas = cur.execute("SELECT (SELECT count(*) FROM t_ctx), (SELECT count(*) FROM gold.ovt_palheta_ciclo WHERE examinada)").fetchone()
    fora = cur.execute("""SELECT count(*) FROM gold.ovt_contexto_ciclo
                          WHERE tmed_c NOT BETWEEN 10 AND 45 OR tmin_c > tmed_c OR tmax_c < tmed_c OR chuva_mm > 2000
                             OR janela_dias <= 0""").fetchone()[0]
    erros = verificar(n, territorio, janelas, examinadas, fora) + fechamento(cur.execute(FECHAMENTO).fetchall())
    if erros:
        raise ValueError(f"Publicação rejeitada: {erros[:5]}")
    r = cur.execute("""SELECT count(*), count(*) FILTER (WHERE prevista), count(chuva), count(tmed), count(horas), count(tmin),
                              COALESCE(sum(dias_modelo), 0), COALESCE(sum(dias) FILTER (WHERE chuva IS NOT NULL), 0) FROM t_ctx""").fetchone()
    por_ano = {str(a): {"examinadas": e, "com_chuva": c, "com_temperatura": t, "com_abastecimento": h, "com_extremos": x}
               for a, e, c, t, h, x in cur.execute("""SELECT ano, count(*), count(chuva), count(tmed), count(horas), count(tmin)
                                                    FROM t_ctx GROUP BY 1 ORDER BY 1""").fetchall()}
    edl = cur.execute("SELECT count(DISTINCT id), count(DISTINCT id) FILTER (WHERE inicio IS NOT NULL), count(DISTINCT id) FILTER (WHERE celula_id IS NULL) FROM t_edl").fetchone()
    return {"linhas": n, "examinadas": r[0], "janela_prevista": r[1], "com_chuva": r[2], "com_temperatura": r[3], "com_abastecimento": r[4], "com_extremos": r[5],
            "pct_dias_chuva_modelo": round(float(r[6]) * 100 / float(r[7]), 2) if r[7] else None, "por_ano": por_ano,
            "edl_pontos": edl[0], "edl_com_data": edl[1], "edl_sem_hexagono": edl[2]}


def calcular(cur, processamento_id: int) -> dict:
    _preparar(cur)
    _publicar(cur, processamento_id)
    return _validar(cur)


def executar(modo: str = "simulacao") -> dict:
    """Em simulação calcula, valida e desfaz. Em reprocessamento, publica."""
    if modo not in ("simulacao", "reprocessamento"):
        raise ValueError("Modo deve ser simulacao ou reprocessamento")
    with processamento("ovt-contexto", modo) as p:
        conexao = conectar()
        try:
            cur = conexao.cursor()
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (TRAVA_PUBLICACAO,))
            resultado = calcular(cur, p.id)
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
