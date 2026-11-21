"""Publicação das semanas do InfoDengue, com consolidação por município."""
from __future__ import annotations

from decimal import Decimal, localcontext
from itertools import groupby
from operator import itemgetter

from ..comum import conectar
from .contrato import Escopo, execucao_exclusiva
from .progresso import Progresso

ETAPA = "infodengue_gold"
COLUNAS = ("municipio_ibge, doenca, se, data_inicio, casos, casos_est, casos_est_min, "
           "casos_est_max, rt, nivel, doenca_nivel, populacao")
ENTRADA = """SELECT municipio_ibge, se, doenca, data_inicio, casos::text, casos_est::text,
                    casos_est_min::text, casos_est_max::text, rt::text, nivel, populacao::text
             FROM silver.v_arbovirose_semana"""
FASES = ["Ler dados", "Consolidar semanas", "Validar e publicar"]


def _maximo(valores):
    return max((v for v in valores if v is not None), default=None)


def _soma(valores):
    presentes = [v for v in valores if v is not None]
    if not presentes:
        return None
    with localcontext() as ctx:
        ctx.prec = max(v.adjusted() for v in presentes) - min(v.as_tuple().exponent for v in presentes) + 2
        return sum(presentes)


def consolidar(linhas):
    for (municipio, semana), grupo in groupby(linhas, key=itemgetter(0, 1)):
        detalhes = []
        for _, _, doenca, inicio, casos, estimativa, minimo, maximo, rt, nivel, populacao in grupo:
            casos, estimativa, minimo, maximo, rt, populacao = (
                None if v is None else Decimal(v) for v in (casos, estimativa, minimo, maximo, rt, populacao)
            )
            linha = (municipio, doenca, semana, inicio, casos, estimativa, minimo, maximo, rt, nivel, doenca, populacao)
            detalhes.append(linha)
            yield linha
        dominante = min(detalhes, key=lambda r: (
            r[9] is None, -(r[9] or 0), r[5] is None,
            r[5].copy_negate() if r[5] is not None else Decimal(0), r[1],
        ))
        yield (municipio, "todas", semana, min(r[3] for r in detalhes),
               _soma(r[4] for r in detalhes), _soma(r[5] for r in detalhes), None, None, None,
               _maximo(r[9] for r in detalhes), dominante[1], _maximo(r[11] for r in detalhes))


def _publicar(linhas, escopo: Escopo) -> int:
    municipios = list(escopo.municipios)
    with conectar() as c, c.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(748201)")
        cur.execute("TRUNCATE gold.arbovirose_semana_carga")
        with cur.copy(f"COPY gold.arbovirose_semana_carga ({COLUNAS}) FROM STDIN") as carga:
            for linha in linhas:
                carga.write_row(linha)
        total, divergencias = cur.execute("""
            WITH detalhe AS (
              SELECT municipio_ibge, doenca, se FROM silver.v_arbovirose_semana
              WHERE municipio_ibge = ANY(%s)
            ), esperado AS (
              SELECT * FROM detalhe
              UNION
              SELECT municipio_ibge, 'todas', se FROM detalhe
            )
            SELECT (SELECT count(*) FROM gold.arbovirose_semana_carga),
                   count(*) FILTER (WHERE e.municipio_ibge IS NULL OR c.municipio_ibge IS NULL)
            FROM esperado e FULL JOIN gold.arbovirose_semana_carga c USING (municipio_ibge, doenca, se)
            """, (municipios,)).fetchone()
        if divergencias:
            raise ValueError(f"Carga InfoDengue rejeitada: {divergencias} chaves divergentes")
        if total:
            cur.execute("DELETE FROM gold.arbovirose_semana WHERE municipio_ibge = ANY(%s)", (municipios,))
            cur.execute(f"INSERT INTO gold.arbovirose_semana ({COLUNAS}) SELECT {COLUNAS} FROM gold.arbovirose_semana_carga")
            cur.execute("TRUNCATE gold.arbovirose_semana_carga")
    return total


def executar_postgres(escopo: Escopo, solicitado: str | None = None, mensagem: str | None = None) -> dict:
    with execucao_exclusiva():
        prog = Progresso("postgres", FASES, solicitado, mensagem, ETAPA, escopo.rotulo)
        try:
            with conectar() as c, c.cursor(name="infodengue_entrada") as cur:
                cur.execute(f"{ENTRADA} WHERE municipio_ibge = ANY(%s) ORDER BY 1, 2, 3", (list(escopo.municipios),))
                prog.fase("Consolidar semanas")
                linhas = list(consolidar(cur))
            prog.fase("Validar e publicar")
            n = _publicar(linhas, escopo)
            return {"linhas": n, "gravadas": n, "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise


def executar_spark(escopo: Escopo, solicitado: str | None = None, mensagem: str | None = None) -> dict:
    from .spark import _jdbc, sessao

    with execucao_exclusiva():
        prog = Progresso("spark", FASES, solicitado, mensagem, ETAPA, escopo.rotulo)
        spark = None
        try:
            spark = sessao("aedes-infodengue")
            url, props = _jdbc()
            entrada = spark.read.jdbc(url, f"({ENTRADA} WHERE municipio_ibge IN ({escopo.sql_lista})) x", properties=props)
            prog.fase("Consolidar semanas")
            linhas = (entrada.repartition("municipio_ibge").sortWithinPartitions("municipio_ibge", "se", "doenca")
                      .rdd.mapPartitions(consolidar).collect())
            prog.fase("Validar e publicar")
            n = _publicar(linhas, escopo)
            return {"linhas": n, "gravadas": n, "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise
        finally:
            if spark is not None:
                spark.stop()
