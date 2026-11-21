"""Open-Meteo para as 5 células do modelo que cobrem Recife."""
from __future__ import annotations

import json
from datetime import date, timedelta

import httpx

from .comum import USER_AGENT, agora, conectar, hoje, ingestao

URL_ARQUIVO = "https://archive-api.open-meteo.com/v1/archive"
URL_PREVISAO = "https://api.open-meteo.com/v1/forecast"
MODELO = "ecmwf_ifs"
FONTE = f"openmeteo_{MODELO}"
PONTOS = [("recife_1", -7.9789, -34.9701), ("recife_2", -8.0492, -34.9231), ("recife_3", -7.9789, -34.8933),
          ("recife_4", -8.1195, -34.9530), ("recife_5", -8.0492, -35.0000), ("recife_6", -7.9086, -34.9403),
          ("recife_7", -7.9086, -35.0171), ("recife_8", -8.1195, -34.8760), ("recife_9", -8.0492, -34.8461)]
VARIAVEIS = ["precipitation_sum", "temperature_2m_max", "temperature_2m_min", "temperature_2m_mean",
             "relative_humidity_2m_mean"]


def _baixar(url: str, **params) -> tuple[bytes, list[dict]]:
    q = {"latitude": ",".join(str(p[1]) for p in PONTOS), "longitude": ",".join(str(p[2]) for p in PONTOS),
         "daily": ",".join(VARIAVEIS), "timezone": "America/Recife", "cell_selection": "nearest", **params}
    r = httpx.get(url, params=q, headers={"User-Agent": USER_AGENT}, timeout=180)
    r.raise_for_status()
    dados = r.json()
    if not isinstance(dados, list) or len(dados) != len(PONTOS):
        raise ValueError("resposta inesperada do Open-Meteo")
    for (pid, lat, lon), d in zip(PONTOS, dados):
        if abs(d["latitude"] - lat) > 0.01 or abs(d["longitude"] - lon) > 0.01:
            raise ValueError(f"Open-Meteo devolveu outra célula para {pid}: {d['latitude']}, {d['longitude']}")
    return r.content, dados


def _linhas(dados: list[dict]) -> list[tuple]:
    out = []
    for (pid, _, _), d in zip(PONTOS, dados):
        y = d["daily"]
        for i, t in enumerate(y["time"]):
            valores = tuple(y[v][i] for v in VARIAVEIS)
            if any(v is not None for v in valores):
                out.append((pid, date.fromisoformat(t), *valores, d["latitude"], d["longitude"]))
    return out


def _garantir_pontos(cur) -> None:
    cur.executemany("""INSERT INTO ref.ponto_clima (id, lat, lon, municipio_ibge, fonte_id, codigo_externo)
                       VALUES (%s,%s,%s,'2611606','openmeteo',%s) ON CONFLICT (id) DO NOTHING""", [(i, la, lo, i) for i, la, lo in PONTOS])
    cur.execute("SELECT ref.atualizar_celulas()")


def coletar_observado(inicio: date, fim: date) -> dict:
    fim = min(fim, hoje() - timedelta(days=1))
    if inicio > fim:
        return {"linhas": 0, "gravadas": 0}
    with ingestao("openmeteo_obs", "clima-observado", inicio, fim) as ing:
        bruto, dados = _baixar(URL_ARQUIVO, start_date=str(inicio), end_date=str(fim), models=MODELO)
        ing.bronze(f"obs_{inicio}_{fim}.json", bruto)
        linhas = _linhas(dados)
        ing.lidas = len(linhas)
        t = agora()
        with conectar() as c, c.cursor() as cur:
            _garantir_pontos(cur)
            atual = {(r[0], r[1]): r[2:] for r in cur.execute(
                """SELECT ponto, data, chuva_mm, tmax_c, tmin_c, tmed_c, umid_med_pct FROM silver.v_clima_celula_dia
                   WHERE fonte=%s AND data BETWEEN %s AND %s""", (FONTE, inicio, fim))}
            novas = [l for l in linhas if atual.get((l[0], l[1])) != tuple(l[2:7])]
            cur.executemany(
                """INSERT INTO silver.clima_celula_dia_versao (fonte, ponto, data, capturado_em, chuva_mm, tmax_c, tmin_c, tmed_c,
                     umid_med_pct, modelo, lat_grade, lon_grade, ingestao_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [(FONTE, l[0], l[1], t, *l[2:7], MODELO, l[7], l[8], ing.id) for l in novas])
        ing.gravadas = len(novas)
        ing.ultimo_dado = max((l[1] for l in linhas), default=None)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas}


def coletar_previsao() -> dict:
    with ingestao("openmeteo_previsao", "previsao-clima") as ing:
        bruto, dados = _baixar(URL_PREVISAO, forecast_days=16)
        ing.bronze("previsao.json", bruto)
        linhas = _linhas(dados)
        ing.lidas = len(linhas)
        t = agora()
        with conectar() as c, c.cursor() as cur:
            _garantir_pontos(cur)
            cur.executemany(
                """INSERT INTO silver.clima_celula_previsao (ponto, emitida_em, data, horizonte_dias, chuva_mm, tmax_c, tmin_c, tmed_c,
                     umid_med_pct, lat_grade, lon_grade, ingestao_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [(l[0], t, l[1], (l[1] - t.date()).days, *l[2:7], l[7], l[8], ing.id) for l in linhas])
        ing.gravadas = len(linhas)
        ing.ultimo_dado = max((l[1] for l in linhas), default=None)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas}


def publicar_clima(resultado: dict) -> dict:
    from .motores import executar_etapa

    executar_etapa("clima_gold")
    return resultado
