"""Open-Meteo: nove células do modelo em Recife e grade de 20 km em Pernambuco."""
from __future__ import annotations

import json
import time
from datetime import date, timedelta

import httpx

from .comum import USER_AGENT, agora, conectar, hoje, ingestao, parametros_fonte

URL_ARQUIVO = "https://archive-api.open-meteo.com/v1/archive"
URL_PREVISAO = "https://api.open-meteo.com/v1/forecast"
MODELO = "ecmwf_ifs"
FONTE = f"openmeteo_{MODELO}"
PONTOS = [("recife_1", -7.9789, -34.9701), ("recife_2", -8.0492, -34.9231), ("recife_3", -7.9789, -34.8933),
          ("recife_4", -8.1195, -34.9530), ("recife_5", -8.0492, -35.0000), ("recife_6", -7.9086, -34.9403),
          ("recife_7", -7.9086, -35.0171), ("recife_8", -8.1195, -34.8760), ("recife_9", -8.0492, -34.8461)]
LOTE = 50
PAUSA_S = 1.0
VARIAVEIS = ["precipitation_sum", "temperature_2m_max", "temperature_2m_min", "temperature_2m_mean",
             "relative_humidity_2m_mean"]


def ontem() -> date:
    return hoje() - timedelta(days=1)


def custo_chamadas(pontos: int, dias: int) -> float:
    """Até 14 dias e 10 variáveis contam como uma chamada por ponto."""
    return pontos * max(dias / 14, 1) * max(len(VARIAVEIS) / 10, 1)


def _registrar_consumo(chamadas: float) -> None:
    with conectar() as c:
        c.execute("INSERT INTO ops.api_consumo (fonte, chamadas) VALUES ('openmeteo', %s)", (round(chamadas, 2),))


def garantir_pontos(cur, municipios: tuple[str, ...]) -> list[tuple]:
    """Garante os pontos de referência e devolve a grade climática da seleção."""
    cur.execute("SELECT ref.atualizar_pontos_clima_20km()")
    if "2611606" in municipios:
        cur.executemany("""INSERT INTO ref.ponto_clima (id, lat, lon, municipio_ibge, fonte_id, codigo_externo)
                           VALUES (%s,%s,%s,'2611606','openmeteo',%s) ON CONFLICT (id) DO NOTHING""", [(i, la, lo, i) for i, la, lo in PONTOS])
        cur.execute("SELECT ref.atualizar_celulas()")
    cur.execute("""INSERT INTO ref.ponto_clima (id, lat, lon, tipo, area, peso, municipio_ibge, fonte_id, codigo_externo)
                   SELECT 'mun_' || m.ibge, ST_Y(ST_PointOnSurface(m.geom)), ST_X(ST_PointOnSurface(m.geom)), 'terra', m.geom, 1,
                          m.ibge, 'openmeteo', 'mun_' || m.ibge
                   FROM ref.municipio m
                   WHERE m.ibge = ANY(%s) AND m.ibge <> '2611606' AND m.geom IS NOT NULL
                   ON CONFLICT (id) DO NOTHING""", (list(municipios),))
    for m in municipios:
        if m != "2611606" or not cur.execute("SELECT 1 FROM ref.grade_chuva WHERE municipio_ibge=%s LIMIT 1", (m,)).fetchone():
            cur.execute("SELECT ref.atualizar_grade_chuva(%s)", (m,))
    return cur.execute("""SELECT p.id, p.lat, p.lon FROM ref.ponto_clima p
                         WHERE p.municipio_ibge = ANY(%s)
                           AND (p.municipio_ibge = '2611606' OR p.tipo = 'terra_20km'
                                OR NOT EXISTS (SELECT 1 FROM ref.ponto_clima g
                                               WHERE g.municipio_ibge = p.municipio_ibge AND g.tipo = 'terra_20km'))
                         ORDER BY p.id""", (list(municipios),)).fetchall()


def _baixar(url: str, pontos: list[tuple], *, condicao: bool = False, **params) -> tuple[bytes, list[dict]]:
    dados: list[dict] = []
    dias = (date.fromisoformat(params["end_date"]) - date.fromisoformat(params["start_date"])).days + 1 if "start_date" in params else int(params.get("forecast_days", 7))
    for i in range(0, len(pontos), LOTE):
        lote = pontos[i:i + LOTE]
        q = {"latitude": ",".join(str(p[1]) for p in lote), "longitude": ",".join(str(p[2]) for p in lote),
             "daily": ",".join(VARIAVEIS + (["weather_code"] if condicao else [])), "timezone": "America/Recife", "cell_selection": "nearest", **params}
        r = httpx.get(url, params=q, headers={"User-Agent": USER_AGENT}, timeout=180)
        r.raise_for_status()
        _registrar_consumo(custo_chamadas(len(lote), dias))
        parte = r.json()
        parte = parte if isinstance(parte, list) else [parte]
        if len(parte) != len(lote):
            raise ValueError("resposta inesperada do Open-Meteo")
        for (pid, lat, lon), d in zip(lote, parte):
            # Fora de Recife o ponto é representativo e a API devolve a célula mais próxima.
            if pid.startswith("recife_") and (abs(d["latitude"] - lat) > 0.01 or abs(d["longitude"] - lon) > 0.01):
                raise ValueError(f"Open-Meteo devolveu outra célula para {pid}: {d['latitude']}, {d['longitude']}")
        dados += parte
        if i + LOTE < len(pontos):
            time.sleep(PAUSA_S)
    return json.dumps(dados, ensure_ascii=False).encode(), dados


def _linhas(pontos: list[tuple], dados: list[dict]) -> list[tuple]:
    out = []
    for (pid, _, _), d in zip(pontos, dados):
        y = d["daily"]
        for i, t in enumerate(y["time"]):
            valores = tuple(y[v][i] for v in VARIAVEIS)
            if any(v is not None for v in valores):
                out.append((pid, date.fromisoformat(t), *valores, d["latitude"], d["longitude"]))
    return out


def _alvo(municipios: tuple[str, ...] | None) -> tuple[str, ...]:
    return tuple(municipios or sorted(parametros_fonte("openmeteo")) or ("2611606",))


def coletar_observado(inicio: date, fim: date, municipios: tuple[str, ...] | None = None) -> dict:
    fim = min(fim, hoje() - timedelta(days=1))
    if inicio > fim:
        return {"linhas": 0, "gravadas": 0}
    municipios = _alvo(municipios)
    with conectar() as c, c.cursor() as cur:
        pontos = garantir_pontos(cur, municipios)
    with ingestao("openmeteo_obs", "clima-observado", inicio, fim) as ing:
        bruto, dados = _baixar(URL_ARQUIVO, pontos, start_date=str(inicio), end_date=str(fim), models=MODELO)
        ing.bronze(f"obs_{inicio}_{fim}.json", bruto)
        linhas = _linhas(pontos, dados)
        ing.lidas = len(linhas)
        t = agora()
        with conectar() as c, c.cursor() as cur:
            atual = {(r[0], r[1]): r[2:] for r in cur.execute(
                """SELECT ponto, data, chuva_mm, tmax_c, tmin_c, tmed_c, umid_med_pct FROM silver.v_clima_celula_dia
                   WHERE fonte=%s AND data BETWEEN %s AND %s AND ponto = ANY(%s)""", (FONTE, inicio, fim, [p[0] for p in pontos]))}
            novas = [l for l in linhas if atual.get((l[0], l[1])) != tuple(l[2:7])]
            cur.executemany(
                """INSERT INTO silver.clima_celula_dia_versao (fonte, ponto, data, capturado_em, chuva_mm, tmax_c, tmin_c, tmed_c,
                     umid_med_pct, modelo, lat_grade, lon_grade, ingestao_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [(FONTE, l[0], l[1], t, *l[2:7], MODELO, l[7], l[8], ing.id) for l in novas])
        ing.gravadas = len(novas)
        ing.ultimo_dado = max((l[1] for l in linhas), default=None)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas}


def coletar_previsao(municipios: tuple[str, ...] | None = None) -> dict:
    municipios = _alvo(municipios)
    with conectar() as c, c.cursor() as cur:
        pontos = garantir_pontos(cur, municipios)
    with ingestao("openmeteo_previsao", "previsao-clima") as ing:
        bruto, dados = _baixar(URL_PREVISAO, pontos, condicao=True, forecast_days=16)
        ing.bronze("previsao.json", bruto)
        linhas = _linhas(pontos, dados)
        ing.lidas = len(linhas)
        t = agora()
        with conectar() as c, c.cursor() as cur:
            cur.executemany(
                """INSERT INTO silver.clima_celula_previsao (ponto, emitida_em, data, horizonte_dias, chuva_mm, tmax_c, tmin_c, tmed_c,
                     umid_med_pct, lat_grade, lon_grade, ingestao_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [(l[0], t, l[1], (l[1] - t.date()).days, *l[2:7], l[7], l[8], ing.id) for l in linhas])
            condicoes = [(p[0], t, date.fromisoformat(dia), codigo, ing.id)
                         for p, resposta in zip(pontos, dados)
                         for dia, codigo in zip(resposta["daily"]["time"], resposta["daily"]["weather_code"])]
            cur.executemany("""INSERT INTO silver.clima_previsao_condicao (ponto, emitida_em, data, codigo, ingestao_id)
                               VALUES (%s,%s,%s,%s,%s)""", condicoes)
        ing.gravadas = len(linhas)
        ing.ultimo_dado = max((l[1] for l in linhas), default=None)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas}


def publicar_clima(resultado: dict, municipios: tuple[str, ...] | None = None) -> dict:
    from .motores import executar_etapa

    executar_etapa("clima_gold", municipios=_alvo(municipios))
    return resultado
