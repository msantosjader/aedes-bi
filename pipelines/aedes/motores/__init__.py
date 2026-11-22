"""Motores de transformação plugáveis.

Toda etapa recebe um território, grava em tabelas de carga e publica pelo mesmo contrato.
A escolha do motor fica em ops.configuracao e é alterada na aba Processamento do web app.
"""
from __future__ import annotations

import importlib
import logging
import os

from ..comum import conectar, parametros_fonte
from .contrato import MUNICIPIO_PADRAO, Escopo

log = logging.getLogger("aedes.motores")
MOTORES = ("postgres", "spark")
DEPLOYMENT_SPARK = "spark-etapa/sob-demanda"
# Etapa -> (módulo, função) em cada motor. Nova etapa entra aqui.
ETAPAS = {
    "abastecimento_gold": {"postgres": ("abastecimento", "executar_postgres"), "spark": ("abastecimento", "executar_spark")},
    "clima_gold": {"postgres": ("clima", "executar_postgres"), "spark": ("clima", "executar_spark")},
    "infodengue_gold": {"postgres": ("arboviroses", "executar_postgres"), "spark": ("arboviroses", "executar_spark")},
    "chuva_qc": {"postgres": ("chuva_qc", "executar_postgres"), "spark": ("chuva_qc", "executar_spark")},
    "chuva_superficie": {"postgres": ("postgres", "executar"), "spark": ("spark", "executar")},
    "ovitrampas_gold": {"postgres": ("ovitrampas", "executar_postgres")},
}


def municipios_ativos(fonte: str) -> tuple[str, ...]:
    """Municípios mantidos pela atualização recorrente dessa fonte."""
    return tuple(sorted(parametros_fonte(fonte))) or (MUNICIPIO_PADRAO,)


def motor_configurado() -> str:
    with conectar() as c:
        linha = c.execute("SELECT valor FROM ops.configuracao WHERE chave='motor_transformacao'").fetchone()
    return linha[0] if linha else "postgres"


def executar_local(etapa: str, motor: str, escopo: Escopo, **kwargs) -> dict:
    modulo, funcao = ETAPAS[etapa][motor]
    return getattr(importlib.import_module(f".{modulo}", __name__), funcao)(escopo, **kwargs)


def _spark_disponivel() -> bool:
    from prefect.client.orchestration import get_client
    try:
        with get_client(sync_client=True) as c:
            fila = c.read_work_queue_by_name("spark", work_pool_name="aedes")
        return str(getattr(fila.status, "value", fila.status)).upper() == "READY"
    except Exception:
        return False


def executar_etapa(etapa: str, motor: str | None = None, municipio: str | None = None, uf: str | None = None, *,
                   municipios: tuple[str, ...] | None = None, **parametros) -> dict:
    """Roda a etapa no motor escolhido. Se o Spark não estiver ligado ou falhar, conclui no motor padrão."""
    if etapa not in ETAPAS:
        raise ValueError(f"etapa inválida: {etapa}")
    escolhido = (motor or motor_configurado()).strip().lower()
    if escolhido not in MOTORES:
        raise ValueError(f"motor inválido: {escolhido}")
    if municipios is not None and (municipio or uf):
        raise ValueError("informe municípios, município ou UF")
    escopo = Escopo(municipios) if municipios is not None else Escopo.resolver(municipio, uf)
    if escolhido == "postgres":
        return {"motor": "postgres", **executar_local(etapa, "postgres", escopo, **parametros)}
    if "spark" not in ETAPAS[etapa]:
        motivo = "etapa disponível só no motor padrão"
        return {"motor": "postgres", "motor_solicitado": "spark", "motivo": motivo,
                **executar_local(etapa, "postgres", escopo, solicitado="spark", mensagem=motivo, **parametros)}
    motivo = "serviço do PySpark parado"
    if _spark_disponivel():
        from prefect.deployments import run_deployment
        execucao = run_deployment(DEPLOYMENT_SPARK, parameters={"etapa": etapa, "municipios": list(escopo.municipios),
                                                                 "parametros": parametros},
                                  timeout=int(os.environ.get("SPARK_TIMEOUT_S", "1800")), as_subflow=True)
        if execucao.state and execucao.state.is_completed():
            with conectar() as c:
                linhas = c.execute("""SELECT linhas FROM ops.motor_execucao
                                      WHERE motor='spark' AND status='sucesso' AND etapa=%s ORDER BY id DESC LIMIT 1""", (etapa,)).fetchone()
            n = linhas[0] if linhas else 0
            return {"motor": "spark", "linhas": n, "gravadas": n, "flow_run": str(execucao.id)}
        if execucao.state and not execucao.state.is_final():
            from prefect.client.orchestration import get_client
            from prefect.states import Cancelled
            with get_client(sync_client=True) as c:
                c.set_flow_run_state(execucao.id, Cancelled(message="tempo limite; concluído no motor padrão"), force=True)
        motivo = f"execução terminou como {execucao.state_name}"
    log.warning("Spark indisponível (%s); usando o motor padrão em %s.", motivo, etapa)
    return {"motor": "postgres", "motor_solicitado": "spark", "motivo": motivo,
            **executar_local(etapa, "postgres", escopo, solicitado="spark", mensagem=motivo, **parametros)}
