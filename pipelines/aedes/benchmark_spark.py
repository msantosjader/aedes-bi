"""Compara PySpark e Postgres na interpolação, com volume real e ampliado.

Uso: python -m aedes.benchmark_spark 1 5 15
O fator multiplica a grade para simular mais hexágonos, mantendo as mesmas regras.
"""
from __future__ import annotations

import sys
import time

from .comum import conectar
from .motores.spark import interpolar, ler_entradas, sessao

SQL = """
WITH a AS (
  SELECT q.codigo, q.data, q.chuva_aprovada_mm m FROM silver.chuva_estacao_qc q
  JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
  WHERE q.flag_qc='OK' AND NOT e.alerta_vies AND t.tipo <> 'convencional'
), d AS (SELECT data FROM a GROUP BY 1 HAVING count(*) >= 5),
g AS (SELECT celula_id + f * 1000000 AS celula_id, codigo, dist_m FROM ref.grade_estacao, generate_series(0, %s - 1) f WHERE dist_m <= 20000),
r AS (
  SELECT g.celula_id, a.data, a.m, g.dist_m,
    row_number() OVER (PARTITION BY g.celula_id, a.data ORDER BY g.dist_m, a.codigo) rn
  FROM a JOIN d USING (data) JOIN g USING (codigo)
), i AS (
  SELECT celula_id, data, sum(m / power(GREATEST(dist_m, 50), 2)) / sum(1 / power(GREATEST(dist_m, 50), 2)) x
  FROM r WHERE rn <= 4 GROUP BY 1, 2
)
SELECT count(*), round(sum(x)::numeric, 1) FROM i
"""


def main(fatores: list[int]) -> None:
    from pyspark.sql import functions as F
    spark = sessao("benchmark-chuva")
    leituras, distancias = ler_entradas(spark)
    leituras = leituras.cache()
    distancias = distancias.cache()
    leituras.count(), distancias.count()
    try:
        for f in fatores:
            ampliada = distancias.crossJoin(spark.range(f).withColumnRenamed("id", "f")).withColumn(
                "celula_id", F.col("celula_id") + F.col("f") * 1000000).drop("f")
            t = time.perf_counter()
            linha = interpolar(leituras, ampliada).agg(F.count("*"), F.round(F.sum("chuva_mm"), 1)).first()
            spark_s = time.perf_counter() - t
            print(f"fator={f} spark concluído em {spark_s:.1f}s", flush=True)
            t = time.perf_counter()
            with conectar() as c:
                c.execute("SET statement_timeout = '600s'")
                pg = c.execute(SQL, (f,)).fetchone()
            pg_s = time.perf_counter() - t
            print(f"fator={f} linhas={linha[0]} spark={spark_s:.1f}s postgres={pg_s:.1f}s linhas_pg={pg[0]} soma_spark={linha[1]} soma_pg={pg[1]}", flush=True)
    finally:
        spark.stop()


if __name__ == "__main__":
    main([int(x) for x in sys.argv[1:]] or [1])
