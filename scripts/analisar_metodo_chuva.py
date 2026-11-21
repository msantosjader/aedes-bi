"""Comparação exploratória leave-one-out; lê dados locais sem publicar resultados.

Executar no ambiente dos pipelines, com o banco configurado, e redirecionar stdout.
"""
import json

import numpy as np
import pandas as pd

from aedes.comum import conectar
from aedes.validar_idw import _dist


def main():
    with conectar() as c:
        c.execute("SET TRANSACTION READ ONLY")
        referencia = c.execute("""SELECT count(*), coalesce(sum(chuva_mm),0), min(data), max(data),
            md5(coalesce(string_agg(d.celula_id::text || ':' || d.data::text || ':' || d.chuva_mm::text,
                ',' ORDER BY d.celula_id, d.data),''))
            FROM gold.chuva_celula_dia d JOIN ref.grade_chuva g ON g.id=d.celula_id
            WHERE g.municipio_ibge='2611606'""").fetchone()
        est = pd.DataFrame(c.execute("""SELECT r.municipio_ibge, e.codigo, e.lat, e.lon,
                ST_Covers(l.geom, e.geom) AS alvo_no_municipio
            FROM ref.rede_chuva r JOIN ref.estacao e USING(codigo)
            JOIN ref.limite l ON l.id=r.municipio_ibge
            JOIN gold.estacao_qc q USING(codigo)
            WHERE e.tipo <> 'convencional' AND NOT q.alerta_vies AND e.lat IS NOT NULL AND e.lon IS NOT NULL""").fetchall(), columns=['municipio','codigo','lat','lon','alvo'])
        leituras = pd.DataFrame(c.execute("""SELECT codigo, data, chuva_aprovada_mm FROM silver.chuva_estacao_qc
            WHERE flag_qc='OK' AND chuva_aprovada_mm IS NOT NULL""").fetchall(), columns=['codigo','data','real'])
        modelo = pd.DataFrame(c.execute("""SELECT e.codigo, o.data, o.chuva_mm FROM ref.estacao e
            CROSS JOIN LATERAL (SELECT p.id FROM ref.ponto_clima p WHERE p.area IS NOT NULL
                ORDER BY ST_Distance(p.area, e.geom), p.id LIMIT 1) p
            JOIN silver.v_clima_celula_dia o ON o.ponto=p.id WHERE o.chuva_mm IS NOT NULL""").fetchall(), columns=['codigo','data','modelo'])
    leituras['real'] = leituras.real.astype(float)
    modelo['modelo'] = modelo.modelo.astype(float)
    resultados = []
    for municipio, rede in est.groupby('municipio'):
        rede = rede.drop_duplicates('codigo').sort_values('codigo').set_index('codigo')
        codigos = rede.index.tolist()
        v = leituras[leituras.codigo.isin(codigos)].pivot(index='data', columns='codigo', values='real').reindex(columns=codigos)
        m = modelo[modelo.codigo.isin(codigos)].pivot(index='data', columns='codigo', values='modelo').reindex(index=v.index, columns=codigos)
        pos = rede[['lat','lon']].astype(float).to_numpy()
        dist = np.array([[_dist(a, b) for b in pos] for a in pos]) / 1000
        for ti, dia in enumerate(v.index):
            valores = v.iloc[ti].to_numpy(dtype=float)
            modelos = m.iloc[ti].to_numpy(dtype=float)
            # A superfície exige cinco estações aprovadas antes de omitir o alvo.
            if np.isfinite(valores).sum() < 5:
                continue
            for i in np.flatnonzero(np.isfinite(valores) & np.isfinite(modelos)):
                if not rede.iloc[i].alvo:
                    continue
                d = dist[i].copy()
                d[~np.isfinite(valores)] = np.inf
                d[i] = np.inf
                indices = np.argsort(d, kind='stable')[:4]
                indices = indices[d[indices] <= 20]
                if len(indices):
                    pesos = 1 / np.maximum(d[indices], .05)**2
                    idw = float(np.average(valores[indices], weights=pesos))
                    proxima = float(d[indices[0]])
                else:
                    idw, proxima = float(modelos[i]), float('inf')
                linha = {'municipio': municipio, 'estacao': codigos[i], 'data': str(dia),
                         'real': float(valores[i]), 'modelo': float(modelos[i]),
                         'idw': idw, 'dist_km': proxima}
                for raio in (6, 8, 10):
                    linha[f'fixo_{raio}'] = idw if proxima <= raio else modelos[i]
                    # Transição linear entre metade do raio e o raio.
                    peso = np.clip((raio - proxima) / (raio / 2), 0, 1)
                    linha[f'gradual_{raio}'] = float(peso * idw + (1-peso) * modelos[i])
                resultados.append(linha)
    r = pd.DataFrame(resultados)
    metodos = ['idw', 'modelo'] + [f'{tipo}_{raio}' for raio in (6, 8, 10) for tipo in ('fixo','gradual')]
    r['distancia'] = pd.cut(r.dist_km, [0, 2, 4, 6, 8, 10, 20, np.inf],
                            labels=['0–2','2–4','4–6','6–8','8–10','10–20','>20'], include_lowest=True)
    def resumo(g):
        return {'pares': len(g), 'estacoes': int(g.estacao.nunique()),
                'mae_mm': {m: round(float((g[m]-g.real).abs().mean()), 3) for m in metodos}}
    saida = {'referencia_recife': [str(x) for x in referencia], 'periodo': [r.data.min(), r.data.max()],
             'total': resumo(r), 'por_municipio': {str(k): resumo(g) for k,g in r.groupby('municipio')},
             'por_distancia_km': {str(k): resumo(g) for k,g in r.groupby('distancia', observed=True)},
             'chuva_forte_10mm': resumo(r[r.real >= 10]),
             'chuva_forte_20mm': resumo(r[r.real >= 20]),
             'forte_por_municipio': {str(k): resumo(g) for k,g in r[r.real >= 10].groupby('municipio')},
             'forte_por_distancia': {str(k): resumo(g) for k,g in r[r.real >= 10].groupby('distancia', observed=True)}}
    print(json.dumps(saida, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
