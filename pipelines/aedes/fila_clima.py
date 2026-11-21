"""Fila do histórico da Open-Meteo.

A atualização diária tem prioridade. Depois dela, a fila usa o saldo do dia e da hora,
começando pelos períodos mais recentes, e continua sozinha nas execuções seguintes.
"""
from __future__ import annotations

import logging
from datetime import date

import httpx

from . import fila_carga, openmeteo
from .comum import conectar, hoje

log = logging.getLogger("aedes.fila_clima")
TRAVA = 748210
MAX_TENTATIVAS = 3
MAX_BLOCOS_RODADA = 1
DEPLOYMENT = "fila-clima/horaria"
FONTE = "openmeteo"


def _config(c, chave: str, padrao: str) -> str:
    linha = c.execute("SELECT valor FROM ops.configuracao WHERE chave=%s", (chave,)).fetchone()
    return linha[0] if linha else padrao


def marcar_diaria() -> None:
    with conectar() as c:
        c.execute("""INSERT INTO ops.configuracao (chave, valor) VALUES ('clima_diario_ultima', %s)
                     ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, atualizado_em=now()""", (str(hoje()),))


def saldo(c) -> float:
    """Menor saldo entre o limite do dia local e o da última hora."""
    limite_dia, limite_hora = float(_config(c, "openmeteo_limite_dia", "9000")), float(_config(c, "openmeteo_limite_hora", "4500"))
    dia, hora = c.execute("""SELECT COALESCE(sum(chamadas), 0)::float8,
                               COALESCE(sum(chamadas) FILTER (WHERE em > now() - interval '1 hour'), 0)::float8
                             FROM ops.api_consumo
                             WHERE fonte='openmeteo' AND (em AT TIME ZONE 'America/Recife')::date = %s""", (hoje(),)).fetchone()
    return min(limite_dia - dia, limite_hora - hora)


def enfileirar(importacao_id: int, etapa_id: int, inicio: date, fim: date, municipios: tuple[str, ...]) -> dict:
    fim = min(fim, openmeteo.ontem())
    if inicio > fim:
        return {"linhas": 0, "gravadas": 0, "fila": True, "aviso": "Sem dias passados para colocar na fila"}
    with conectar() as c, c.cursor() as cur:
        openmeteo.garantir_pontos(cur, municipios)
        pontos = dict(cur.execute("""SELECT p.municipio_ibge, count(*)::int FROM ref.ponto_clima p
                                     WHERE p.municipio_ibge = ANY(%s)
                                       AND (p.municipio_ibge = '2611606' OR p.tipo = 'terra_20km'
                                            OR NOT EXISTS (SELECT 1 FROM ref.ponto_clima g
                                                           WHERE g.municipio_ibge = p.municipio_ibge
                                                             AND g.tipo = 'terra_20km'))
                                     GROUP BY p.municipio_ibge""", (list(municipios),)).fetchall())
        lote, n_lote, lotes = [], 0, []
        for m in sorted(pontos):
            if lote and n_lote + pontos[m] > openmeteo.LOTE:
                lotes.append((lote, n_lote))
                lote, n_lote = [], 0
            lote.append(m)
            n_lote += pontos[m]
        if lote:
            lotes.append((lote, n_lote))
        custo_total = 0.0
        for grupo, n in lotes:
            custo = openmeteo.custo_chamadas(n, (fim - inicio).days + 1)
            custo_total += custo
            fila_carga.inserir(cur, FONTE, importacao_id, etapa_id, grupo, inicio, fim, custo)
    return {"linhas": 0, "gravadas": 0, "fila": True,
            "aviso": f"Na fila: {len(lotes)} {'bloco' if len(lotes) == 1 else 'blocos'}, cerca de {round(custo_total):,} chamadas".replace(",", ".")}


def processar() -> dict:
    """Consome a fila até acabar o saldo. Só começa depois da atualização diária de hoje."""
    with fila_carga.prioridade_diaria() as livre:
        if not livre:
            return {"status": "aguardando_diaria_unica"}
        return _processar_com_trava()


def _processar_com_trava() -> dict:
    with conectar() as trava:
        trava.autocommit = True
        if not trava.execute("SELECT pg_try_advisory_lock(%s)", (TRAVA,)).fetchone()[0]:
            return {"status": "em_andamento"}
        try:
            return _processar()
        finally:
            trava.execute("SELECT pg_advisory_unlock(%s)", (TRAVA,))


def _processar() -> dict:
    with conectar() as c:
        if _config(c, "clima_diario_ultima", "") != str(hoje()):
            pendentes = fila_carga.pendentes(c, FONTE)
            return {"status": "aguardando_diaria", "pendentes": pendentes}
        fila_carga.recuperar(c, FONTE)
    feitos, afetados, motivo = 0, set(), "fila vazia"
    while feitos < MAX_BLOCOS_RODADA:
        with conectar() as c:
            bloco = fila_carga.proximo(c, FONTE)
            if not bloco:
                break
            if bloco[4] > saldo(c):
                motivo = "saldo de chamadas esgotado"
                break
            fila_carga.iniciar(c, FONTE, bloco[0])
        bid, municipios, inicio, fim, _, tentativas = bloco
        try:
            r = openmeteo.coletar_observado(inicio, fim, tuple(municipios))
        except httpx.HTTPStatusError as e:
            if e.response.status_code == 429:
                _devolver(bid, "Limite da Open-Meteo atingido. Continua na próxima execução.")
                motivo = "limite da API"
                break
            _falhar(bid, tentativas, str(e))
            continue
        except httpx.TransportError as e:
            _devolver(bid, f"Open-Meteo indisponível: {str(e)[:150]}")
            motivo = "API indisponível"
            break
        except Exception as e:
            _falhar(bid, tentativas, str(e))
            continue
        with conectar() as c:
            fila_carga.concluir(c, FONTE, bid, r.get("linhas", 0))
        feitos += 1
        afetados.update(municipios)
    if feitos == MAX_BLOCOS_RODADA:
        motivo = 'limite por execução'
    if afetados:
        openmeteo.publicar_clima({}, tuple(sorted(afetados)))
    return {"status": motivo, "blocos": feitos, "municipios": len(afetados)}


def _devolver(bid: int, mensagem: str) -> None:
    fila_carga.devolver(FONTE, bid, mensagem)


def _falhar(bid: int, tentativas: int, erro: str) -> None:
    fila_carga.falhar(FONTE, bid, tentativas, erro, MAX_TENTATIVAS)


def disparar() -> None:
    """Pede uma execução da fila. Se a diária de hoje ainda não rodou, ela aguarda."""
    try:
        from prefect.deployments import run_deployment
        run_deployment(DEPLOYMENT, timeout=0, as_subflow=False)
    except Exception as e:
        log.warning("Fila do clima não iniciada agora; a execução horária continua: %s", e)
