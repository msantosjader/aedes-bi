"""Consolidação diária das observações e previsões do Open-Meteo."""
from __future__ import annotations

from ..comum import conectar
from .contrato import Escopo, execucao_exclusiva
from .progresso import Progresso

ETAPA = "clima_gold"
FASES = ["Preparar", "Consolidar clima diário", "Validar e publicar"]


def _publicar(c, escopo: Escopo) -> int:
    municipios = list(escopo.municipios)
    n, divergencias = c.execute("""
        WITH esperado AS (
          SELECT * FROM silver.v_clima_publicavel WHERE municipio_ibge = ANY(%s)
        ), faltantes AS (
          SELECT * FROM esperado EXCEPT ALL SELECT * FROM gold.clima_dia_carga
        ), excedentes AS (
          SELECT * FROM gold.clima_dia_carga EXCEPT ALL SELECT * FROM esperado
        )
        SELECT (SELECT count(*) FROM gold.clima_dia_carga),
               (SELECT count(*) FROM faltantes) + (SELECT count(*) FROM excedentes)
        """, (municipios,)).fetchone()
    if divergencias:
        raise ValueError(f"Carga de clima rejeitada: {divergencias} linhas divergentes")
    if n:
        c.execute("DELETE FROM gold.clima_dia WHERE municipio_ibge = ANY(%s)", (municipios,))
        c.execute("INSERT INTO gold.clima_dia SELECT * FROM gold.clima_dia_carga")
        c.execute("TRUNCATE gold.clima_dia_carga")
    return n


def executar_postgres(escopo: Escopo, solicitado: str | None = None, mensagem: str | None = None) -> dict:
    with execucao_exclusiva():
        prog = Progresso("postgres", FASES, solicitado, mensagem, ETAPA, escopo.rotulo)
        try:
            prog.fase("Consolidar clima diário")
            with conectar() as c:
                c.execute("SELECT pg_advisory_xact_lock(748201)")
                c.execute("TRUNCATE gold.clima_dia_carga")
                c.execute("""INSERT INTO gold.clima_dia_carga SELECT * FROM silver.v_clima_publicavel
                             WHERE municipio_ibge = ANY(%s)""", (list(escopo.municipios),))
                prog.fase("Validar e publicar")
                n = _publicar(c, escopo)
            return {"linhas": n, "gravadas": n, "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise


def executar_spark(escopo: Escopo, solicitado: str | None = None, mensagem: str | None = None) -> dict:
    from pyspark.sql import Window, functions as F

    from .spark import _jdbc, sessao

    with execucao_exclusiva():
        prog = Progresso("spark", FASES, solicitado, mensagem, ETAPA, escopo.rotulo)
        spark = None
        try:
            spark = sessao("aedes-clima")
            url, props = _jdbc()
            entrada = spark.read.jdbc(url, f"""(SELECT * FROM silver.v_clima_candidatos
                                               WHERE municipio_ibge IN ({escopo.sql_lista})) c""", properties=props)
            prog.fase("Consolidar clima diário")
            obs = entrada.filter(~F.col("previsto"))
            limite = obs.groupBy("ponto").agg(F.max("data").alias("ultimo"))
            ordem = Window.partitionBy("ponto", "data").orderBy(F.desc("capturado_em"))
            previsao = (entrada.filter(F.col("previsto")).join(limite, "ponto", "left")
                        .filter(F.col("ultimo").isNull() | (F.col("data") > F.col("ultimo")))
                        .withColumn("ordem", F.row_number().over(ordem)).filter(F.col("ordem") == 1)
                        .select(*entrada.columns))
            with conectar() as c:
                c.execute("SELECT pg_advisory_xact_lock(748201)")
                c.execute("TRUNCATE gold.clima_dia_carga")
            obs.unionByName(previsao).write.mode("append").jdbc(url, "gold.clima_dia_carga", properties=props)
            prog.fase("Validar e publicar")
            with conectar() as c:
                c.execute("SELECT pg_advisory_xact_lock(748201)")
                n = _publicar(c, escopo)
            return {"linhas": n, "gravadas": n, "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise
        finally:
            if spark is not None:
                spark.stop()
