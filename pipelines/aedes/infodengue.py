"""InfoDengue de Recife, por doença e semana epidemiológica."""
from __future__ import annotations

import hashlib
import json
from datetime import date, timedelta

import httpx
from psycopg.types.json import Jsonb

from .comum import USER_AGENT, agora, conectar, hoje, ingestao

URL = "https://info.dengue.mat.br/api/alertcity"
GEOCODE = "2611606"
DOENCAS = ("dengue", "chikungunya", "zika")


def semana_epi(d: date) -> int:
    """Semana epidemiológica (domingo a sábado) no formato AAAASS."""
    domingo = d - timedelta(days=(d.weekday() + 1) % 7)
    quarta = domingo + timedelta(days=3)
    return quarta.year * 100 + (quarta.timetuple().tm_yday - 1) // 7 + 1


def coletar(doenca: str, inicio: date, fim: date) -> dict:
    se_ini, se_fim = semana_epi(inicio), semana_epi(min(fim, hoje()))
    with ingestao("infodengue", f"infodengue-{doenca}", inicio, fim) as ing:
        registros = []
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=120) as h:
            for ano in range(se_ini // 100, se_fim // 100 + 1):
                r = h.get(URL, params={"geocode": GEOCODE, "disease": doenca, "format": "json", "ew_start": 1,
                                       "ew_end": 53, "ey_start": ano, "ey_end": ano})
                r.raise_for_status()
                lote = r.json()
                if not isinstance(lote, list):
                    raise ValueError("resposta inesperada do InfoDengue")
                registros += [x for x in lote if se_ini <= int(x["SE"]) <= se_fim]
        ing.bronze(f"{doenca}_{se_ini}_{se_fim}.json", json.dumps(registros, ensure_ascii=False).encode())
        ing.lidas = len(registros)
        t = agora()
        with conectar() as c, c.cursor() as cur:
            atual = dict(cur.execute("SELECT se, hash FROM silver.v_infodengue WHERE doenca=%s AND se BETWEEN %s AND %s",
                                     (doenca, se_ini, se_fim)).fetchall())
            novas = []
            for x in {int(x["SE"]): x for x in registros}.values():
                h_ = hashlib.sha256(json.dumps(x, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
                if atual.get(int(x["SE"])) != h_:
                    novas.append((doenca, int(x["SE"]), t, h_, Jsonb(x), ing.id))
            cur.executemany("""INSERT INTO silver.infodengue_versao (doenca, se, capturado_em, hash, dados, ingestao_id)
                               VALUES (%s,%s,%s,%s,%s,%s)""", novas)
        ing.gravadas = len(novas)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas, "ultima_se": max((int(x["SE"]) for x in registros), default=None)}
