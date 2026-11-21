"""Fluxo Prefect das etapas em PySpark, separado para os workers comuns não dependerem de Java."""
from __future__ import annotations

from prefect import flow, get_run_logger, task


@task(name="spark-executar-etapa", retries=0)
def t_spark_etapa(etapa: str, municipios: list[str] | None, parametros: dict | None = None) -> dict:
    # Importação absoluta: as funções enviadas aos núcleos do Spark precisam de um módulo importável.
    from aedes import motores
    escopo = motores.Escopo(tuple(municipios)) if municipios else motores.Escopo()
    return motores.executar_local(etapa, "spark", escopo, **(parametros or {}))


@flow(name="spark-etapa")
def fluxo_spark_etapa(etapa: str = "chuva_superficie", municipios: list[str] | None = None,
                      parametros: dict | None = None) -> dict:
    r = t_spark_etapa(etapa, municipios, parametros)
    get_run_logger().info("Spark %s: %s", etapa, r)
    return r
