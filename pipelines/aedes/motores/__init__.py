"""Motores de transformação plugáveis.

Todo motor grava em gold.chuva_celula_dia_carga e publica pelo mesmo contrato.
A escolha fica em ops.configuracao e é alterada na aba Processamento do web app.
"""
from __future__ import annotations

import importlib
import logging
import os

from ..comum import conectar

log = logging.getLogger("aedes.motores")
MOTORES = ("postgres", "spark")
DEPLOYMENT_SPARK = "spark-chuva/sob-demanda"


def motor_configurado() -> str:
    with conectar() as c:
        linha = c.execute("SELECT valor FROM ops.configuracao WHERE chave='motor_transformacao'").fetchone()
    return linha[0] if linha else "postgres"


def _executar_local(motor: str, **kwargs) -> dict:
    return importlib.import_module(f".{motor}", __name__).executar(**kwargs)


def _spark_disponivel() -> bool:
    from prefect.client.orchestration import get_client
    try:
        with get_client(sync_client=True) as c:
            fila = c.read_work_queue_by_name("spark", work_pool_name="aedes")
        return str(getattr(fila.status, "value", fila.status)).upper() == "READY"
    except Exception:
        return False


def atualizar_gold_chuva(motor: str | None = None) -> dict:
    """Roda o motor escolhido. Se o Spark não estiver ligado ou falhar, conclui em Postgres."""
    escolhido = (motor or motor_configurado()).strip().lower()
    if escolhido not in MOTORES:
        raise ValueError(f"motor inválido: {escolhido}")
    if escolhido == "postgres":
        return {"motor": "postgres", **_executar_local("postgres")}
    motivo = "serviço do PySpark parado"
    if _spark_disponivel():
        from prefect.deployments import run_deployment
        execucao = run_deployment(DEPLOYMENT_SPARK, timeout=int(os.environ.get("SPARK_TIMEOUT_S", "1800")), as_subflow=True)
        if execucao.state and execucao.state.is_completed():
            with conectar() as c:
                linhas = c.execute("SELECT linhas FROM ops.motor_execucao WHERE motor='spark' AND status='sucesso' ORDER BY id DESC LIMIT 1").fetchone()
            return {"motor": "spark", "linhas": linhas[0] if linhas else 0, "gravadas": linhas[0] if linhas else 0, "flow_run": str(execucao.id)}
        if execucao.state and not execucao.state.is_final():
            from prefect.client.orchestration import get_client
            from prefect.states import Cancelled
            with get_client(sync_client=True) as c:
                c.set_flow_run_state(execucao.id, Cancelled(message="tempo limite; concluído em Postgres"), force=True)
        motivo = f"execução terminou como {execucao.state_name}"
    log.warning("Spark indisponível (%s); usando Postgres.", motivo)
    return {"motor": "postgres", "motor_solicitado": "spark", "motivo": motivo,
            **_executar_local("postgres", solicitado="spark", mensagem=motivo)}
