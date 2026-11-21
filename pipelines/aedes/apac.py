"""APAC por município: leituras da API de 24 h e exportação diária em xlsx."""
from __future__ import annotations

import io
import json
import math
import re
from datetime import date, datetime

import httpx
import pandas as pd
from psycopg.types.json import Jsonb

from .comum import USER_AGENT, agora, conectar, hoje, ingestao, parametros_fonte

URL_API = "http://dados.apac.pe.gov.br:41120/cemaden/"
URL_EXPORT = "http://dados.apac.pe.gov.br:41120/boletins/historico-pluviometrico/export_diario.php"
FONTE = "apac"
MUNICIPIO_PADRAO = "2611606"


def _numero(v) -> float | None:
    if v is None:
        return None
    try:
        x = float(str(v).strip().strip("'").replace(",", "."))
    except ValueError:
        return None
    return x if math.isfinite(x) else None


def interpretar_api(registros: list[dict], prefixos: tuple[str, ...]) -> list[tuple]:
    """Linhas dos municípios ativos: (codigo, data_hora, chuva_mm, nome, bruto)."""
    linhas = []
    for r in registros:
        codigo = str(r.get("Codigo_gmmc") or "")
        if not codigo.startswith(prefixos) or not r.get("Data-hora"):
            continue
        try:
            det = json.loads(r.get("Dados_completos") or "{}")
        except (TypeError, ValueError):
            det = {}
        chuva = _numero(det.get("chuva")) if isinstance(det, dict) else None
        linhas.append((codigo, datetime.fromisoformat(r["Data-hora"]), chuva, r.get("Estação"), r))
    return linhas


def coletar_api() -> dict:
    with ingestao("apac_api", "apac-api") as ing:
        resp = httpx.get(URL_API, headers={"User-Agent": USER_AGENT}, timeout=120)
        resp.raise_for_status()
        ing.bronze("cemaden.json", resp.content)
        registros = resp.json()
        if not isinstance(registros, list):
            raise ValueError("resposta da API da APAC não é uma lista")
        linhas = interpretar_api(registros, tuple(p["prefixo_estacao"] for p in parametros_fonte(FONTE).values()))
        with conectar() as c:
            conhecidas = {r[0] for r in c.execute("SELECT codigo FROM ref.estacao")}
        linhas = [l for l in linhas if l[0] in conhecidas]
        ing.lidas = len(linhas)
        with conectar() as c, c.cursor() as cur:
            antes = cur.execute("SELECT count(*) FROM silver.chuva_estacao_leitura").fetchone()[0]
            cur.executemany(
                """INSERT INTO silver.chuva_estacao_leitura (codigo, data_hora, chuva_mm, nome, bruto, ingestao_id)
                   VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT (codigo, data_hora) DO NOTHING""",
                [(a, b, x, n, Jsonb(r), ing.id) for a, b, x, n, r in linhas])
            ing.gravadas = cur.execute("SELECT count(*) FROM silver.chuva_estacao_leitura").fetchone()[0] - antes
        ing.ultimo_dado = max((l[1] for l in linhas), default=None)
        return {"registros_api": len(registros), "recife": ing.lidas, "novas": ing.gravadas, "ultimo": str(ing.ultimo_dado)}


def interpretar_xlsx(conteudo: bytes, limite: date, municipios: tuple[str, ...] = (MUNICIPIO_PADRAO,)) -> tuple[pd.DataFrame, pd.DataFrame]:
    df = pd.read_excel(io.BytesIO(conteudo), dtype=str)
    df.columns = [str(c).strip() for c in df.columns]
    faltando = {"Código GMMC", "Município", "Estação", "Latitude", "Longitude", "Bacia", "Ano/Mês"} - set(df.columns)
    if faltando:
        raise ValueError(f"xlsx da APAC sem as colunas {sorted(faltando)}")
    # Os seis primeiros dígitos do código GMMC são os do IBGE. Os nomes têm grafias diferentes.
    ibge_por_prefixo = {m[:6]: m for m in municipios}
    df["codigo"] = df["Código GMMC"].astype(str).str.strip()
    df = df[df["codigo"].str[:6].isin(ibge_por_prefixo)].copy()
    df["nome"] = df["Estação"].str.strip()
    estacoes = df.groupby("codigo", as_index=False).agg(nome=("nome", "last"), bacia=("Bacia", "last"),
                                                        lat=("Latitude", "last"), lon=("Longitude", "last"))
    estacoes["municipio_ibge"] = estacoes["codigo"].str[:6].map(ibge_por_prefixo)
    estacoes["lat"] = estacoes["lat"].map(_numero)
    estacoes["lon"] = estacoes["lon"].map(_numero)
    estacoes["tipo"] = estacoes["nome"].map(lambda n: "convencional" if "[Convencional]" in n else
                                            "cemaden" if "CEMADEN" in n else "apac")
    dias = [c for c in df.columns if re.fullmatch(r"\d{1,2}", c)]
    longo = df.melt(id_vars=["codigo", "Ano/Mês"], value_vars=dias, var_name="dia", value_name="valor_bruto")
    longo["data"] = pd.to_datetime(longo["Ano/Mês"].str.strip().str.replace("/", "-") + "-" + longo["dia"].str.zfill(2),
                                   format="%Y-%m-%d", errors="coerce")
    longo = longo[longo["data"].notna() & (longo["data"].dt.date <= limite)].copy()
    longo["valor_bruto"] = longo["valor_bruto"].where(longo["valor_bruto"].notna(), None)
    longo["chuva_mm"] = longo["valor_bruto"].map(_numero)
    longo["data"] = longo["data"].dt.date
    return estacoes, longo[["codigo", "data", "valor_bruto", "chuva_mm"]].drop_duplicates(["codigo", "data"])


def gravar_diario(estacoes: pd.DataFrame, longo: pd.DataFrame, ingestao_id: int, capturado_em) -> int:
    """Grava só o que mudou. Um '-' novo não apaga um valor numérico já recebido."""
    with conectar() as c, c.cursor() as cur:
        cur.executemany(
            """INSERT INTO ref.estacao (codigo, nome, tipo, bacia, lat, lon, municipio_ibge, fonte_id, codigo_externo)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (codigo) DO UPDATE SET nome=EXCLUDED.nome, tipo=EXCLUDED.tipo, bacia=EXCLUDED.bacia,
                 lat=EXCLUDED.lat, lon=EXCLUDED.lon, atualizado_em=now()""",
            [(r.codigo, r.nome, r.tipo, r.bacia, r.lat, r.lon, r.municipio_ibge, FONTE, r.codigo) for r in estacoes.itertuples()])
        atual = {(a, b): (v, x) for a, b, v, x in cur.execute(
            "SELECT codigo, data, valor_bruto, chuva_mm FROM silver.v_chuva_estacao_dia WHERE data BETWEEN %s AND %s",
            (longo["data"].min(), longo["data"].max()))}
        novas = []
        for r in longo.itertuples():
            x = None if r.chuva_mm is None or pd.isna(r.chuva_mm) else float(r.chuva_mm)
            v = None if r.valor_bruto is None or pd.isna(r.valor_bruto) else str(r.valor_bruto)
            ant = atual.get((r.codigo, r.data))
            if ant is None:
                novas.append((r.codigo, r.data, capturado_em, v, x, ingestao_id))
            elif x is not None and (ant[1] is None or abs(ant[1] - x) > 1e-6):
                novas.append((r.codigo, r.data, capturado_em, v, x, ingestao_id))
        cur.executemany(
            """INSERT INTO silver.chuva_estacao_dia_versao (codigo, data, capturado_em, valor_bruto, chuva_mm, ingestao_id)
               VALUES (%s,%s,%s,%s,%s,%s)""", novas)
    return len(novas)


def coletar_diario(inicio: date, fim: date | None = None, municipios: tuple[str, ...] | None = None) -> dict:
    """Uma exportação estadual por bloco atende qualquer seleção e reduz as chamadas à APAC."""
    fim = fim or hoje()
    municipios = tuple(municipios or sorted(parametros_fonte(FONTE)))
    if not municipios:
        raise ValueError("APAC sem municípios ativos")
    with ingestao("apac_xlsx", "apac-diario", inicio, fim) as ing:
        resp = httpx.post(URL_EXPORT, headers={"User-Agent": USER_AGENT}, timeout=300, data={
            "mesorregiao": "Todas", "microrregiao": "Todas", "municipio": "Todos",
            "bacia": "Todas", "dataInicial": str(inicio), "dataFinal": str(fim)})
        resp.raise_for_status()
        if not resp.content.startswith(b"PK"):
            raise ValueError("exportação da APAC não retornou um xlsx")
        ing.bronze(f"PE_{inicio}_{fim}.xlsx", resp.content)
        estacoes, longo = interpretar_xlsx(resp.content, min(fim, hoje()), municipios)
        sem_estacao = sorted(set(municipios) - set(estacoes["municipio_ibge"]))
        if longo.empty:
            return {"estacoes": 0, "linhas": 0, "gravadas": 0, "ultimo": None, "sem_estacao": sem_estacao}
        ing.lidas = len(longo)
        ing.gravadas = gravar_diario(estacoes, longo, ing.id, agora())
        validos = longo[longo["chuva_mm"].notna()]
        ing.ultimo_dado = validos["data"].max() if len(validos) else None
        return {"estacoes": len(estacoes), "linhas": ing.lidas, "gravadas": ing.gravadas, "ultimo": str(ing.ultimo_dado), "sem_estacao": sem_estacao}
