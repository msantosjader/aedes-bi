"""Medição limitada da Compesa, sem importação ou alterações no banco.

Conta áreas por envelope de PE e de dois municípios e consulta até três áreas
de Recife. As contagens espaciais incluem feições fora do polígono do território.
"""
import json
import time
from datetime import date, timedelta

import httpx

from aedes.comum import USER_AGENT, conectar
from aedes.compesa import URL


def main():
    with conectar() as c:
        c.execute('SET TRANSACTION READ ONLY')
        caixas = c.execute("""SELECT 'PE', ST_XMin(ST_Extent(geom)), ST_YMin(ST_Extent(geom)), ST_XMax(ST_Extent(geom)), ST_YMax(ST_Extent(geom))
            FROM ref.municipio WHERE uf='PE' UNION ALL
            SELECT nome, ST_XMin(ST_Extent(geom)), ST_YMin(ST_Extent(geom)), ST_XMax(ST_Extent(geom)), ST_YMax(ST_Extent(geom))
            FROM ref.municipio WHERE ibge IN ('2611606','2611101') GROUP BY nome""").fetchall()
    chamadas = []
    def consultar(cliente, camada, **params):
        time.sleep(1)
        t = time.monotonic()
        r = cliente.post(f'{URL}/{camada}/query', data={'f': 'json', **params})
        r.raise_for_status()
        resultado = r.json()
        if 'error' in resultado:
            raise RuntimeError(str(resultado['error']))
        chamadas.append({'camada': camada, 'segundos': round(time.monotonic() - t, 3)})
        return resultado
    espacial = lambda b: {'where': '1=1', 'geometry': ','.join(map(str, b[1:])),
                          'geometryType': 'esriGeometryEnvelope', 'inSR': '4326', 'spatialRel': 'esriSpatialRelIntersects'}
    with httpx.Client(headers={'User-Agent': USER_AGENT}, timeout=120) as h:
        contagens = {b[0]: consultar(h, 0, returnCountOnly='true', **espacial(b)).get('count') for b in caixas}
        recife = next(b for b in caixas if b[0] == 'Recife')
        objetos = consultar(h, 0, returnIdsOnly='true', **espacial(recife)).get('objectIds') or []
        atributos = consultar(h, 0, objectIds=','.join(map(str, objetos[:3])), outFields='ID', returnGeometry='false').get('features', []) if objetos else []
        areas = sorted({f['attributes']['ID'] for f in atributos if f.get('attributes', {}).get('ID')})
        fim = date.today()
        inicio = fim - timedelta(days=45)
        lista = ','.join("'" + x.replace("'", "''") + "'" for x in areas)
        eventos = {}
        if areas:
            eventos['periodos'] = consultar(h, 5, returnCountOnly='true', where=f"ID IN ({lista}) AND Inicio < '{fim + timedelta(days=1)}' AND Termino >= '{inicio}'").get('count')
            eventos['servicos'] = consultar(h, 2, returnCountOnly='true', where=f"ID_AREA_ABASTECIMENTO IN ({lista}) AND INICIO_PREVISTO < '{fim + timedelta(days=1)}' AND TERMINO_PREVISTO >= '{inicio}'").get('count')
            eventos['relatorios'] = consultar(h, 7, returnCountOnly='true', where=f"ID_AREA IN ({lista}) AND ANO >= {inicio.year} AND ANO <= {fim.year}").get('count')
    print(json.dumps({'data': str(date.today()), 'envelopes_areas': contagens, 'amostra_areas': len(areas),
                      'amostra_eventos': eventos, 'chamadas': chamadas}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
