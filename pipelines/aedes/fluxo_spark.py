"""Fluxo Prefect do job PySpark, separado para os workers comuns não dependerem de Java."""
from __future__ import annotations

from prefect import flow, get_run_logger, task


@task(name="spark-interpolar-chuva", retries=0)
def t_spark_chuva() -> dict:
    from .motores import spark
    return spark.executar()


@flow(name="spark-chuva")
def fluxo_spark_chuva() -> dict:
    r = t_spark_chuva()
    get_run_logger().info("Spark chuva: %s", r)
    return r
