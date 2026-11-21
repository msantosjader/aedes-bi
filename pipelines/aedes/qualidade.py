"""Verificações de qualidade: atualidade, validade, completude e consistência."""
from __future__ import annotations

import uuid

from .comum import conectar

# fonte, idade máxima em horas
ATUALIDADE = [("apac_api", 3), ("apac_xlsx", 30), ("compesa_calendario", 14), ("compesa_relatorio", 30),
              ("openmeteo_obs", 30), ("openmeteo_previsao", 30), ("infodengue", 30)]

# regra, dimensão, SQL que conta violações, limite de alerta, detalhe
CONTAGENS = [
    ("chuva_bruta_fora_da_faixa", "validade", "SELECT count(*) FROM silver.v_chuva_estacao_dia WHERE chuva_mm < 0 OR chuva_mm > 500", 0, "Chuva diária fora de 0 a 500 mm"),
    ("temperatura_fora_da_faixa", "validade", "SELECT count(*) FROM gold.v_clima_dia WHERE tmin_c < 10 OR tmax_c > 45 OR tmin_c > tmax_c", 0, "Temperatura implausível"),
    ("compesa_horas_fora_da_faixa", "validade", "SELECT count(*) FROM gold.abastecimento_area_dia WHERE horas_agua < 0 OR horas_agua > 24", 0, "Horas de água fora de 0 a 24"),
    ("superficie_chuva_incompleta", "completude", """SELECT count(*) FROM (SELECT g.municipio_ibge, d.data FROM gold.chuva_celula_dia d JOIN ref.grade_chuva g ON g.id = d.celula_id
        GROUP BY 1, 2 HAVING count(*) <> (SELECT count(*) FROM ref.grade_chuva x WHERE x.municipio_ibge = g.municipio_ibge)) y""", 0, "Dias sem todos os hexágonos"),
    ("celulas_clima_sem_area", "completude", "SELECT count(*) FROM ref.ponto_clima WHERE area IS NULL OR peso IS NULL", 0, "Células do modelo sem área de influência"),
    ("calendario_contradiz_relatorio", "consistencia", "SELECT count(*) FROM gold.abastecimento_conferencia_mes WHERE resultado = 'contradiz'", 0, "Áreas-mês em que calendário e relatório divergem"),
    ("estacoes_com_alerta_de_vies", "consistencia", "SELECT count(*) FROM gold.estacao_qc WHERE alerta_vies", 1, "Estações fora da faixa de viés"),
]


def _importacoes_presas() -> int:
    """Marca como falha a importação 'rodando' cujo flow run já terminou no Prefect."""
    from prefect.client.orchestration import get_client
    with conectar() as c:
        ativas = c.execute("SELECT id, prefect_flow_run_id FROM ops.importacao WHERE status IN ('rodando', 'cancelando') AND prefect_flow_run_id IS NOT NULL").fetchall()
    presas = []
    with get_client(sync_client=True) as p:
        for iid, run in ativas:
            estado = p.read_flow_run(run).state
            if estado and estado.is_final():
                presas.append((iid, estado.name))
    with conectar() as c:
        for iid, nome in presas:
            c.execute("""UPDATE ops.importacao SET status='falha', finalizado_em=now(), erro=%s
                         WHERE id=%s AND status IN ('rodando', 'cancelando')""", (f"Execução encerrada como {nome}. Use Tentar novamente.", iid))
    return len(presas)


def executar() -> dict:
    execucao = uuid.uuid4()
    linhas = []
    with conectar() as c:
        for fonte, horas in ATUALIDADE:
            idade = c.execute("SELECT extract(epoch FROM now() - ultimo_sucesso) / 3600 FROM ops.fonte_status WHERE fonte=%s", (fonte,)).fetchone()
            valor = float(idade[0]) if idade and idade[0] is not None else None
            status = "falha" if valor is None or valor > 2 * horas else "alerta" if valor > horas else "ok"
            linhas.append((execucao, f"atualidade_{fonte}", "atualidade", status, None if valor is None else round(valor, 1), f"até {horas} h", f"Última coleta de {fonte}"))
        for regra, dimensao, sql, limite, detalhe in CONTAGENS:
            n = c.execute(sql).fetchone()[0]
            linhas.append((execucao, regra, dimensao, "ok" if n <= limite else "alerta", n, f"até {limite}", detalhe))
        presas = _importacoes_presas()
        linhas.append((execucao, "importacoes_presas", "consistencia", "ok" if not presas else "alerta", presas, "0", "Importações encerradas sem atualizar o status"))
        c.cursor().executemany("""INSERT INTO ops.qualidade_resultado (execucao, regra, dimensao, status, valor, limite, detalhe)
                                  VALUES (%s,%s,%s,%s,%s,%s,%s)""", linhas)
    return {s: sum(1 for l in linhas if l[3] == s) for s in ("ok", "alerta", "falha")}
