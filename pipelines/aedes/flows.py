"""Fluxos Prefect: atualização contínua e importação iniciada pelo web app."""
from __future__ import annotations

from datetime import date, timedelta

from prefect import flow, get_run_logger, task
from prefect.runtime import flow_run as contexto

from . import apac, compesa, diaria_unica, fila_apac, fila_clima, fila_compesa, fila_infodengue, importacao, infodengue, motores, openmeteo, qualidade
from .comum import hoje


@task(name="apac-coletar-api", retries=3, retry_delay_seconds=120)
def t_apac_api() -> dict:
    return apac.coletar_api()


@task(name="apac-coletar-diario", retries=3, retry_delay_seconds=300)
def t_apac_diario(dias: int) -> dict:
    return apac.coletar_diario(hoje() - timedelta(days=dias))


@task(name="compesa-coletar", retries=2, retry_delay_seconds=600)
def t_compesa() -> dict:
    return compesa.coletar_calendario(hoje() - timedelta(days=45), hoje() + timedelta(days=21))


@task(name="infodengue-coletar", retries=3, retry_delay_seconds=600)
def t_infodengue(doenca: str, semanas: int) -> dict:
    return infodengue.coletar_e_publicar(doenca, hoje() - timedelta(weeks=semanas), hoje())


@task(name="qc-chuva", retries=1, retry_delay_seconds=120)
def t_qc_chuva() -> dict:
    return motores.executar_etapa("chuva_qc", municipios=motores.municipios_ativos("apac"))


@flow(name="apac-api")
def fluxo_apac_api() -> dict:
    r = t_apac_api()
    get_run_logger().info("APAC API: %s", r)
    return r


@flow(name="apac-diario")
def fluxo_apac_diario(dias: int = 62) -> dict:
    with fila_apac.exclusao_diaria():
        r = t_apac_diario(dias)
        q = t_qc_chuva()
        g = motores.executar_etapa("chuva_superficie", municipios=motores.municipios_ativos("apac"))
        fila_apac.marcar_diaria()
    get_run_logger().info("APAC diário: %s | QC: %s | Gold: %s", r, q, g)
    return r


@flow(name="fila-apac")
def fluxo_fila_apac() -> dict:
    r = fila_apac.processar()
    get_run_logger().info("Fila APAC: %s", r)
    return r


@flow(name="qc-chuva")
def fluxo_qc_chuva() -> dict:
    r = t_qc_chuva()
    g = motores.executar_etapa("chuva_superficie", municipios=motores.municipios_ativos("apac"))
    get_run_logger().info("QC chuva: %s | Gold: %s", r, g)
    return r


@flow(name="qualidade-dados")
def fluxo_qualidade() -> dict:
    r = qualidade.executar()
    logger = get_run_logger()
    (logger.warning if r["alerta"] or r["falha"] else logger.info)("Qualidade: %s", r)
    return r


@flow(name="gold-chuva")
def fluxo_gold_chuva(motor: str | None = None) -> dict:
    r = motores.executar_etapa("chuva_superficie", motor, municipios=motores.municipios_ativos("apac"))
    get_run_logger().info("Gold chuva: %s", r)
    return r


@flow(name="compesa-calendario")
def fluxo_compesa() -> dict:
    with fila_compesa.exclusao_diaria():
        r = t_compesa()
        fila_compesa.marcar_diaria()
    get_run_logger().info("Compesa: %s", r)
    return r


@task(name="compesa-relatorio", retries=2, retry_delay_seconds=600)
def t_compesa_relatorio(meses: int) -> dict:
    fim = hoje()
    ano, mes = fim.year, fim.month - meses
    while mes < 1:
        ano, mes = ano - 1, mes + 12
    return compesa.coletar_relatorio(date(ano, mes, 1), fim)


@flow(name="compesa-relatorio")
def fluxo_compesa_relatorio(meses: int = 3) -> dict:
    with fila_compesa.exclusao_diaria():
        r = t_compesa_relatorio(meses)
    get_run_logger().info("Relatório Compesa: %s", r)
    return r


@flow(name="fila-compesa")
def fluxo_fila_compesa() -> dict:
    r = fila_compesa.processar()
    get_run_logger().info("Fila Compesa: %s", r)
    return r


@task(name="clima-diario", retries=3, retry_delay_seconds=600)
def t_clima_diario(dias: int) -> dict:
    observado = openmeteo.coletar_observado(hoje() - timedelta(days=dias), hoje())
    previsao = openmeteo.coletar_previsao()
    openmeteo.publicar_clima({})
    return {"observado": observado, "previsao": previsao}


@flow(name="clima-diario")
def fluxo_clima_diario(dias: int = 15) -> dict:
    r = t_clima_diario(dias)
    fila_clima.marcar_diaria()
    f = fila_clima.processar()
    get_run_logger().info("Clima diário: %s | Fila: %s", r, f)
    return {**r, "fila": f}


@flow(name="fila-clima")
def fluxo_fila_clima() -> dict:
    r = fila_clima.processar()
    get_run_logger().info("Fila do clima: %s", r)
    return r


@flow(name="infodengue")
def fluxo_infodengue(semanas: int = 12) -> dict:
    with fila_infodengue.exclusao_diaria():
        r = {d: t_infodengue(d, semanas) for d in infodengue.DOENCAS}
        if not any(v.get('falhas') or v.get('municipios_falha') for v in r.values()):
            fila_infodengue.marcar_diaria()
    get_run_logger().info("InfoDengue: %s", r)
    return r


@flow(name="fila-infodengue")
def fluxo_fila_infodengue() -> dict:
    r = fila_infodengue.processar()
    get_run_logger().info("Fila InfoDengue: %s", r)
    return r


@flow(name="diaria-unica")
def fluxo_diario_unico() -> dict:
    def clima():
        r = t_clima_diario(15)
        fila_clima.marcar_diaria()
        return r

    fontes = [('apac', fluxo_apac_diario), ('openmeteo', clima),
              ('compesa-calendario', fluxo_compesa), ('compesa-relatorio', fluxo_compesa_relatorio),
              ('infodengue', fluxo_infodengue)]
    disparos = [('apac', fila_apac.disparar), ('openmeteo', fila_clima.disparar),
                ('compesa', fila_compesa.disparar), ('infodengue', fila_infodengue.disparar)]
    r = diaria_unica.executar(fontes, disparos)
    logger = get_run_logger()
    (logger.warning if any(x['status'] != 'sucesso' for x in r.values()) else logger.info)("Diária única: %s", r)
    return r


@flow(name="gevacz-etl")
def fluxo_gevacz_etl(modo: str = "simulacao", autorizacao: str | None = None) -> dict:
    """Por padrão ensaia e desfaz. A carga real exige autorização explícita."""
    from . import gevacz_etl

    r = gevacz_etl.executar(modo, autorizacao)
    get_run_logger().info("ETL GEVACZ: %s", {k: v for k, v in r.items() if k != "tabelas"})
    return r


@flow(name="gevacz-edl")
def fluxo_gevacz_edl(modo: str = "simulacao", autorizacao: str | None = None) -> dict:
    """Por padrão ensaia e desfaz. A carga real das EDLs exige autorização explícita."""
    from . import gevacz_edl

    r = gevacz_edl.executar(modo, autorizacao)
    get_run_logger().info("EDLs GEVACZ: %s", {k: v for k, v in r.items() if k != "relatorio"})
    return r


@flow(name="gevacz-completo")
def fluxo_gevacz_completo(modo: str = "ensaio", pasta: str | None = None, autorizacao: str | None = None) -> dict:
    """Pipeline único da GEVACZ. Por padrão ensaia. A reconstrução só roda em base sem palhetas."""
    from . import gevacz_completo

    r = gevacz_completo.executar(modo, pasta, autorizacao)
    get_run_logger().info("GEVACZ completo: %s", r)
    return r


@flow(name="ovitrampas-gold")
def fluxo_ovitrampas_gold(forcar: bool = False) -> dict:
    """Republica indicadores e contexto somente se leituras, locais ou fontes mudaram."""
    from . import ovt_publicacao

    r = ovt_publicacao.atualizar(forcar)
    get_run_logger().info("Ovitrampas: %s", r)
    return r


@flow(name="importacao-historica")
def fluxo_importacao(importacao_id: int) -> dict:
    r = importacao.executar(importacao_id, str(contexto.id) if contexto.id else None)
    get_run_logger().info("Importação: %s", r)
    return r
