"""QC da chuva da APAC, portado de base/etl_clima_recife/etl/qc.py com os mesmos limiares.

Cada dia de cada estação recebe uma flag. Só dias OK, de estações sem alerta de viés,
entram na interpolação. Recalcula tudo porque o teste de zero falso depende do mês e da rede.
"""
from __future__ import annotations

from datetime import timedelta

import numpy as np
import pandas as pd

from .comum import agora, conectar, hoje

MIN_DIAS_VALIDOS = 180
MIN_ESTACOES_REFERENCIA = 3
PICO_LIMIAR_MM = 80.0
PICO_MEDIANA_REDE_MAX_MM = 5.0
ZERO_FALSO_RAZAO = 0.15
ZERO_FALSO_REDE_MIN_MM = 40.0
PONTE_MAX_MESES = 4
PONTE_RESPOSTA_NORMAL = 0.5
PONTE_REDE_MIN_MM = 20.0
ZERO_FALSO_ITERACOES = 2
VIES_MIN = 0.70
VIES_MAX = 1.60


def _mediana_rede(v: pd.DataFrame) -> pd.DataFrame:
    out = {}
    for c in v.columns:
        outras = v.drop(columns=c)
        out[c] = outras.median(axis=1).where(outras.notna().sum(axis=1) >= MIN_ESTACOES_REFERENCIA)
    return pd.DataFrame(out, index=v.index)


def _meses_zero_falso(v: pd.Series, ref: pd.Series) -> pd.Series:
    dias = v.notna() & ref.notna()
    if not dias.any():
        return pd.Series(dtype=bool)
    m = v[dias].resample("MS").sum()
    r = ref[dias].resample("MS").sum()
    ruim = (m < ZERO_FALSO_RAZAO * r) & (r >= ZERO_FALSO_REDE_MIN_MM)
    normal = (m >= PONTE_RESPOSTA_NORMAL * r) & (r >= PONTE_REDE_MIN_MM)
    b = ruim.to_numpy().copy()
    pos = np.flatnonzero(b)
    for i, j in zip(pos[:-1], pos[1:]):
        if 1 < j - i <= PONTE_MAX_MESES and not normal.iloc[i + 1:j].any():
            b[i:j + 1] = True
    return pd.Series(b, index=m.index)


def aplicar(diario: pd.DataFrame, fim: pd.Timestamp) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    idx = pd.date_range(diario["data"].min(), fim, freq="D", name="data")
    bruto = diario.pivot(index="data", columns="codigo", values="chuva_mm").reindex(idx)
    presente = diario.assign(p=1).pivot(index="data", columns="codigo", values="p").reindex(idx).notna()
    flags = pd.DataFrame("MES_AUSENTE", index=idx, columns=bruto.columns, dtype=object)
    flags = flags.mask(presente & bruto.isna(), "FALTANTE_APAC").mask(bruto.notna(), "OK")
    for c in bruto.columns:
        validos = bruto[c].dropna()
        if len(validos) < MIN_DIAS_VALIDOS:
            flags[c] = "ESTACAO_EXCLUIDA"
            continue
        flags.loc[(idx < validos.index.min()) | (idx > validos.index.max()), c] = "FORA_OPERACAO"

    v = bruto.where(flags == "OK")
    pico = (v > PICO_LIMIAR_MM) & (_mediana_rede(v) < PICO_MEDIANA_REDE_MAX_MM)
    flags = flags.mask(pico & (flags == "OK"), "PICO_ESPURIO")

    for _ in range(ZERO_FALSO_ITERACOES):
        v = bruto.where(flags == "OK")
        ref = _mediana_rede(v)
        for c in v.columns:
            meses = _meses_zero_falso(v[c], ref[c])
            if meses.empty or not meses.any():
                continue
            ruins = set(meses.index[meses])
            marcar = pd.Series(idx.to_period("M").to_timestamp().isin(ruins), index=idx)
            flags.loc[marcar & (flags[c] == "OK"), c] = "ZERO_FALSO"

    v = bruto.where(flags == "OK")
    ref = _mediana_rede(v)
    linhas = []
    for c in v.columns:
        dias = v[c].notna() & ref[c].notna()
        razao = None
        if dias.sum() >= MIN_DIAS_VALIDOS and ref[c][dias].sum() > 0:
            razao = round(float(v[c][dias].sum() / ref[c][dias].sum()), 2)
        operacao = int((~flags[c].isin(["FORA_OPERACAO", "ESTACAO_EXCLUIDA"])).sum())
        ok = int((flags[c] == "OK").sum())
        linhas.append((c, ok, operacao, round(100 * ok / operacao, 1) if operacao else None, razao,
                       razao is not None and not VIES_MIN <= razao <= VIES_MAX))
    return bruto, flags, pd.DataFrame(linhas, columns=["codigo", "dias_ok", "dias_operacao", "pct", "razao", "alerta"])


def executar() -> dict:
    with conectar() as c:
        d = pd.DataFrame(c.execute("SELECT codigo, data, chuva_mm FROM silver.v_chuva_estacao_dia").fetchall(),
                         columns=["codigo", "data", "chuva_mm"])
    if d.empty:
        return {"linhas": 0, "gravadas": 0}
    d["data"] = pd.to_datetime(d["data"])
    d["chuva_mm"] = pd.to_numeric(d["chuva_mm"], errors="coerce")
    # O dia corrente ainda está incompleto na APAC.
    fim = pd.Timestamp(hoje() - timedelta(days=1))
    d = d[d["data"] <= fim]
    bruto, flags, resumo = aplicar(d, fim)
    mes_atual = pd.Timestamp(hoje().replace(day=1))
    t = agora()
    with conectar() as c, c.cursor() as cur:
        cur.execute("SELECT ref.atualizar_grade_chuva()")
        cur.execute("DELETE FROM silver.chuva_estacao_qc")
        with cur.copy("COPY silver.chuva_estacao_qc (codigo, data, flag_qc, chuva_bruta_mm, chuva_aprovada_mm, provisorio, atualizado_em) FROM STDIN") as cp:
            for cod in bruto.columns:
                for dia, fl, x in zip(bruto.index, flags[cod].to_numpy(), bruto[cod].to_numpy()):
                    val = None if np.isnan(x) else float(x)
                    cp.write_row((cod, dia.date(), fl, val, val if fl == "OK" else None, dia >= mes_atual, t))
        cur.execute("DELETE FROM gold.estacao_qc")
        cur.executemany(
            "INSERT INTO gold.estacao_qc (codigo, dias_ok, dias_operacao, pct_aprovado, razao_rede, alerta_vies) VALUES (%s,%s,%s,%s,%s,%s)",
            [(r.codigo, r.dias_ok, r.dias_operacao, r.pct, None if pd.isna(r.razao) else r.razao, bool(r.alerta)) for r in resumo.itertuples()])
    contagem = pd.Series(flags.to_numpy().ravel()).value_counts().to_dict()
    return {"linhas": int(flags.size), "gravadas": int(flags.size), "flags": {k: int(v) for k, v in contagem.items()},
            "alerta_vies": resumo.loc[resumo["alerta"], "codigo"].tolist()}
