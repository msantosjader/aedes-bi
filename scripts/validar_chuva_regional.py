"""Validação exploratória isolada: XLSX APAC em stdin, resultado JSON em stdout.

O arquivo deve abranger ao menos 180 dias; consulta o arquivo Open-Meteo para
uma amostra espacial de até seis estações por mesorregião. Não grava no banco.
"""
import io
import json
import sys

import httpx
import numpy as np
import pandas as pd

from aedes.apac import _numero
from aedes.qc_chuva import aplicar
from aedes.validar_idw import _dist


def main():
    fonte = pd.read_excel(io.BytesIO(sys.stdin.buffer.read()), dtype=str)
    fonte.columns = [str(x).strip() for x in fonte.columns]
    fonte['codigo'] = fonte['Código GMMC'].str.strip()
    fonte = fonte[~fonte['Estação'].str.contains('Convencional', case=False, na=False)].copy()
    meta = fonte.groupby('codigo').agg(lat=('Latitude', 'last'), lon=('Longitude', 'last'),
                                        regiao=('Mesorregião', 'last'), nome=('Estação', 'last'))
    meta['lat'] = meta.lat.map(_numero)
    meta['lon'] = meta.lon.map(_numero)
    meta = meta.dropna(subset=['lat', 'lon', 'regiao'])
    dias = [x for x in fonte.columns if x.isdigit() and 1 <= int(x) <= 31]
    longo = fonte.melt(id_vars=['codigo', 'Ano/Mês'], value_vars=dias, var_name='dia', value_name='valor')
    longo['data'] = pd.to_datetime(longo['Ano/Mês'].str.strip().str.replace('/', '-') + '-' + longo.dia.str.zfill(2), format='%Y-%m-%d', errors='coerce')
    longo['chuva_mm'] = longo.valor.map(_numero)
    longo = longo.dropna(subset=['data'])
    longo = longo[longo.codigo.isin(meta.index)].drop_duplicates(['codigo', 'data'])
    frames = []
    for regiao, rede in meta.groupby('regiao'):
        d = longo[longo.codigo.isin(rede.index)][['codigo', 'data', 'chuva_mm']]
        if d.empty:
            continue
        bruto, flags, resumo = aplicar(d, pd.Timestamp('2026-10-31'))
        aprovadas = resumo.loc[~resumo.alerta, 'codigo']
        frames.append(bruto.where(flags.eq('OK')).reindex(columns=aprovadas))
    v = pd.concat(frames, axis=1).loc['2026-01-01':'2026-10-31']
    meta = meta.loc[v.columns]
    coords = meta[['lat', 'lon']].to_numpy(dtype=float)
    dist = np.array([[_dist(a, b) / 1000 for b in coords] for a in coords])
    np.fill_diagonal(dist, np.inf)
    candidatos = []
    for regiao, grupo in meta.groupby('regiao'):
        indices = [meta.index.get_loc(c) for c in grupo.index if v[c].notna().sum() >= 90]
        indices = sorted(indices, key=lambda i: (float(np.min(dist[i])), meta.index[i]))
        if indices:
            candidatos.extend(indices[i] for i in np.unique(np.linspace(0, len(indices)-1, min(6, len(indices)), dtype=int)))
    pontos = meta.iloc[candidatos]
    params = {'latitude': ','.join(map(str, pontos.lat)), 'longitude': ','.join(map(str, pontos.lon)),
              'start_date': '2026-01-01', 'end_date': '2026-10-31', 'daily': 'precipitation_sum',
              'timezone': 'America/Recife', 'cell_selection': 'nearest', 'models': 'ecmwf_ifs'}
    resposta = httpx.get('https://archive-api.open-meteo.com/v1/archive', params=params, timeout=180)
    resposta.raise_for_status()
    modelos = resposta.json()
    modelos = modelos if isinstance(modelos, list) else [modelos]
    if len(modelos) != len(candidatos):
        raise ValueError('Quantidade de pontos Open-Meteo inesperada')
    linhas = []
    for i, modelo in zip(candidatos, modelos):
        mod = pd.Series(modelo['daily']['precipitation_sum'], index=pd.to_datetime(modelo['daily']['time']), dtype=float)
        for dia, real in v.iloc[:, i].dropna().items():
            if dia not in mod.index or pd.isna(mod[dia]):
                continue
            valores = v.loc[dia].to_numpy(dtype=float)
            ds = dist[i].copy()
            ds[~np.isfinite(valores)] = np.inf
            viz = np.argsort(ds, kind='stable')[:4]
            viz = viz[ds[viz] <= 20]
            proximidade = float(ds[viz[0]]) if len(viz) else float('inf')
            idw = float(np.average(valores[viz], weights=1 / np.maximum(ds[viz], .05)**2)) if len(viz) else float(mod[dia])
            linha = {'regiao': str(meta.iloc[i].regiao), 'estacao': str(meta.index[i]), 'data': str(dia.date()),
                     'real': float(real), 'dist_km': proximidade, 'idw': idw, 'modelo': float(mod[dia])}
            for raio in (6, 8, 10):
                linha[f'fixo_{raio}'] = idw if proximidade <= raio else float(mod[dia])
                peso = np.clip((raio-proximidade)/(raio/2), 0, 1)
                linha[f'gradual_{raio}'] = float(peso*idw+(1-peso)*mod[dia])
            linhas.append(linha)
    r = pd.DataFrame(linhas)
    r['distancia'] = pd.cut(r.dist_km, [0, 2, 4, 6, 8, 10, 20, np.inf], labels=['0–2','2–4','4–6','6–8','8–10','10–20','>20'], include_lowest=True)
    metodos = ['idw','modelo'] + [f'{tipo}_{raio}' for raio in (6,8,10) for tipo in ('fixo','gradual')]
    def resumo(g):
        return {'pares': len(g), 'estacoes': int(g.estacao.nunique()), 'mae_mm': {x: round(float((g[x]-g.real).abs().mean()), 3) for x in metodos}}
    print(json.dumps({'pontos': pontos.reset_index().to_dict(orient='records'), 'total': resumo(r),
        'por_regiao': {str(k): resumo(g) for k,g in r.groupby('regiao')},
        'por_distancia': {str(k): resumo(g) for k,g in r.groupby('distancia', observed=True)},
        'chuva_forte_10mm': resumo(r[r.real >= 10]),
        'forte_por_regiao': {str(k): resumo(g) for k,g in r[r.real >= 10].groupby('regiao')},
        'forte_por_distancia': {str(k): resumo(g) for k,g in r[r.real >= 10].groupby('distancia', observed=True)}}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
