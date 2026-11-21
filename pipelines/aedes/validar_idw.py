"""Validação leave-one-out da interpolação: esconde cada estação e estima pelas demais."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .comum import conectar


def _dist(a, b):
    la1, lo1, la2, lo2 = map(np.radians, (a[0], a[1], b[0], b[1]))
    h = np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2
    return 6371000 * 2 * np.arcsin(np.sqrt(h))


def executar(automaticas: bool = False) -> None:
    with conectar() as c:
        q = pd.DataFrame(c.execute("""SELECT q.codigo, q.data, q.chuva_aprovada_mm FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo)
                                      JOIN ref.estacao t USING (codigo) WHERE q.flag_qc='OK' AND NOT e.alerta_vies AND q.data >= '2024-02-01' AND (NOT %s OR t.tipo <> 'convencional')""", (automaticas,)).fetchall(), columns=["codigo", "data", "x"])
        e = pd.DataFrame(c.execute("SELECT codigo, lat, lon, tipo FROM ref.estacao").fetchall(), columns=["codigo", "lat", "lon", "tipo"]).set_index("codigo")
        m = pd.DataFrame(c.execute("""SELECT e.codigo, o.data, o.chuva_mm FROM ref.estacao e
            CROSS JOIN LATERAL (SELECT p.id FROM ref.ponto_clima p WHERE p.area IS NOT NULL ORDER BY ST_Distance(p.area, e.geom) LIMIT 1) p
            JOIN silver.v_clima_celula_dia o ON o.ponto = p.id""").fetchall(), columns=["codigo", "data", "modelo"])
    v = q.assign(x=q["x"].astype(float)).pivot(index="data", columns="codigo", values="x")
    v = v[v.notna().sum(axis=1) >= 6]
    mod = m.assign(modelo=m["modelo"].astype(float)).pivot(index="data", columns="codigo", values="modelo").reindex(index=v.index, columns=v.columns)
    cols = list(v.columns)
    D = np.array([[_dist(e.loc[a, ["lat", "lon"]].astype(float).to_numpy(), e.loc[b, ["lat", "lon"]].astype(float).to_numpy()) for b in cols] for a in cols])
    A = v.to_numpy()
    real, idw, modelo, est = [], [], [], []
    for t in range(A.shape[0]):
        for i in range(A.shape[1]):
            if np.isnan(A[t, i]) or np.isnan(mod.to_numpy()[t, i]):
                continue
            d = np.where(~np.isnan(A[t]) & (D[i] <= 10000), D[i], np.inf)
            d[i] = np.inf
            k = np.argsort(d)[:4]
            k = k[np.isfinite(d[k])]
            if not len(k):
                continue
            w = 1 / np.maximum(d[k], 50) ** 2
            real.append(A[t, i]); idw.append(float((w * A[t, k]).sum() / w.sum())); modelo.append(mod.to_numpy()[t, i]); est.append(cols[i])
    r = pd.DataFrame({"estacao": est, "real": real, "idw": idw, "modelo": modelo})
    def linha(g):
        return {"pares": len(g), "corr_idw": round(g.real.corr(g.idw), 2), "corr_modelo": round(g.real.corr(g.modelo), 2),
                "erro_idw_mm": round((g.real - g.idw).abs().mean(), 2), "erro_modelo_mm": round((g.real - g.modelo).abs().mean(), 2),
                "razao_idw": round(g.idw.sum() / g.real.sum(), 2), "razao_modelo": round(g.modelo.sum() / g.real.sum(), 2)}
    r = r[r.estacao.map(e["tipo"]) != "convencional"]
    print("automaticas=", automaticas, "alvos automáticos:", linha(r))
    print("dias com >=10 mm:", linha(r[r.real >= 10]))


if __name__ == "__main__":
    executar(False)
    executar(True)
