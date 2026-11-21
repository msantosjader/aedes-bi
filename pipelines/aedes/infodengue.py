"""Adaptador InfoDengue: casos por município, doença e semana epidemiológica."""
from __future__ import annotations

import hashlib
import json
import math
import time
from datetime import date, datetime, timedelta, timezone
from typing import Callable

import httpx
from psycopg.types.json import Jsonb

from .comum import USER_AGENT, agora, conectar, hoje, ingestao, parametros_fonte

URL = "https://info.dengue.mat.br/api/alertcity"
FONTE = "infodengue"
DOENCAS = ("dengue", "chikungunya", "zika")
PAUSA_S = 0.3


def semana_epi(d: date) -> int:
    """Semana epidemiológica (domingo a sábado) no formato AAAASS."""
    domingo = d - timedelta(days=(d.weekday() + 1) % 7)
    quarta = domingo + timedelta(days=3)
    return quarta.year * 100 + (quarta.timetuple().tm_yday - 1) // 7 + 1


def _num(v):
    if v is None or v == "":
        return None
    x = float(v)
    return x if math.isfinite(x) else None


def _linha(doenca: str, municipio: str, x: dict, t, h: str, ingestao_id: int) -> tuple:
    inicio = datetime.fromtimestamp(int(x["data_iniSE"]) / 1000, timezone.utc).date()
    nivel = _num(x.get("nivel"))
    return (municipio, FONTE, doenca, int(x["SE"]), t, h, Jsonb(x), ingestao_id, inicio, _num(x.get("casos")), _num(x.get("casos_est")),
            _num(x.get("casos_est_min")), _num(x.get("casos_est_max")), _num(x.get("Rt")), None if nivel is None else int(nivel), _num(x.get("pop")))


def coletar(doenca: str, inicio: date, fim: date, municipios: list[str] | None = None,
            progresso: Callable[[int], None] | None = None) -> dict:
    municipios = municipios or sorted(parametros_fonte(FONTE))
    se_ini, se_fim = semana_epi(inicio), semana_epi(min(fim, hoje()))
    with ingestao(FONTE, f"infodengue-{doenca}", inicio, fim) as ing:
        por_municipio: dict[str, list[dict]] = {}
        falhas: dict[str, str] = {}
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=120) as h:
            for i, m in enumerate(municipios, 1):
                try:
                    r = h.get(URL, params={"geocode": m, "disease": doenca, "format": "json", "ew_start": se_ini % 100,
                                           "ew_end": se_fim % 100, "ey_start": se_ini // 100, "ey_end": se_fim // 100})
                    r.raise_for_status()
                    lote = r.json()
                    if not isinstance(lote, list):
                        raise ValueError("resposta inesperada")
                    por_municipio[m] = [x for x in lote if se_ini <= int(x["SE"]) <= se_fim]
                except (httpx.HTTPError, ValueError) as e:
                    falhas[m] = str(e)[:120]
                if progresso:
                    progresso(sum(len(v) for v in por_municipio.values()))
                if len(municipios) > 1:
                    time.sleep(PAUSA_S)
        if not por_municipio:
            raise RuntimeError(f"InfoDengue falhou em todos os municípios: {list(falhas.values())[:1]}")
        ing.bronze(f"{doenca}_{len(municipios)}mun_{se_ini}_{se_fim}.json", json.dumps(por_municipio, ensure_ascii=False).encode())
        ing.lidas = sum(len(v) for v in por_municipio.values())
        t = agora()
        with conectar() as c, c.cursor() as cur:
            atual = {(a, b): d for a, b, d in cur.execute(
                "SELECT municipio_ibge, se, hash FROM silver.v_arbovirose_semana WHERE doenca=%s AND se BETWEEN %s AND %s", (doenca, se_ini, se_fim))}
            novas = []
            for m, registros in por_municipio.items():
                for x in {int(x["SE"]): x for x in registros}.values():
                    h_ = hashlib.sha256(json.dumps(x, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
                    if atual.get((m, int(x["SE"]))) != h_:
                        novas.append(_linha(doenca, m, x, t, h_, ing.id))
            cur.executemany("""INSERT INTO silver.arbovirose_semana_versao (municipio_ibge, fonte_id, doenca, se, capturado_em, hash, dados, ingestao_id,
                                 data_inicio, casos, casos_est, casos_est_min, casos_est_max, rt, nivel, populacao)
                               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", novas)
        ing.gravadas = len(novas)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas, "municipios": len(por_municipio), "falhas": len(falhas),
                "municipios_falha": sorted(falhas),
                "ultima_se": max((int(x["SE"]) for v in por_municipio.values() for x in v), default=None)}


def coletar_e_publicar(doenca: str, inicio: date, fim: date, municipios: list[str] | None = None,
                       progresso: Callable[[int], None] | None = None) -> dict:
    from .motores import executar_etapa

    alvo = municipios or sorted(parametros_fonte(FONTE))
    resultado = coletar(doenca, inicio, fim, alvo, progresso)
    if alvo:
        executar_etapa("infodengue_gold", municipios=tuple(alvo))
    return resultado
