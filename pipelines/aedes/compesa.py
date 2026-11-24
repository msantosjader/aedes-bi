"""Compesa: áreas por município e calendário versionado por janela de captura.

O calendário é uma previsão que muda, e um período pode sumir. Cada consulta registra a janela
por área, e o conteúdo só é gravado quando o calendário daquela janela mudou.
"""
from __future__ import annotations

import hashlib
import json
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Callable

import httpx
from psycopg.types.json import Jsonb
from shapely import STRtree, make_valid
from shapely.geometry import Polygon, mapping, shape
from shapely.ops import unary_union

from .comum import USER_AGENT, agora, conectar, ingestao, parametros_fonte

URL = "https://geo.compesa.com.br:6443/arcgis/rest/services/Calendario/Calendario/MapServer"
URL_IBGE = "https://servicodados.ibge.gov.br/api/v3/malhas/municipios/2611606?formato=application/vnd.geo%2Bjson&qualidade=maxima"
AREAS, SERVICOS, PERIODOS, RELATORIO = 0, 2, 5, 7
FRAC_MIN = 0.05
MUNICIPIO_PADRAO = "2611606"
PAUSA_S = 0.25
Progresso = Callable[[int], None]


def _post(h: httpx.Client, camada: int, **params) -> dict:
    params.setdefault("f", "json")
    for tentativa in range(4):
        try:
            time.sleep(PAUSA_S)
            r = h.post(f"{URL}/{camada}/query", data=params)
            r.raise_for_status()
            if "json" not in r.headers.get("content-type", "") and not r.text.lstrip().startswith("{"):
                raise RuntimeError("Compesa recusou a consulta (resposta não JSON)")
            d = r.json()
            if "error" in d:
                raise RuntimeError(f"erro ArcGIS: {d['error']}")
            return d
        except (httpx.HTTPError, RuntimeError, ValueError):
            if tentativa == 3:
                raise
            time.sleep(5 * 2 ** tentativa)
    raise RuntimeError("inalcançável")


def _feicoes(h, camada: int, lote: int = 500, progresso: Progresso | None = None, geometria: bool = False, **filtro) -> list[dict]:
    ids = _post(h, camada, returnIdsOnly="true", **filtro).get("objectIds") or []
    out = []
    for i in range(0, len(ids), lote):
        out += _post(h, camada, objectIds=",".join(map(str, ids[i:i + lote])), outFields="*",
                     returnGeometry=str(geometria).lower(), outSR=4326).get("features", [])
        if progresso:
            progresso(len(out))
    return out


def _esri_para_shapely(aneis):
    ext, furos = [], []
    for r in aneis or []:
        if len(r) < 4:
            continue
        a = sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1])) / 2
        (ext if a < 0 else furos).append(make_valid(Polygon(r)))
    if not ext:
        ext, furos = furos, []
    g = unary_union(ext) if ext else Polygon()
    return make_valid(g.difference(unary_union(furos))) if furos else make_valid(g)


def baixar_limite_padrao():
    """Guarda a malha de Recife na qualidade máxima do IBGE."""
    r = httpx.get(URL_IBGE, headers={"User-Agent": USER_AGENT}, timeout=120, follow_redirects=True)
    r.raise_for_status()
    gj = r.json()
    limite = make_valid(unary_union([shape(f["geometry"]) for f in gj.get("features", [gj])]))
    with conectar() as c:
        c.execute("""INSERT INTO ref.limite (id, nome, nivel, geom)
                     VALUES ('2611606', 'Recife', 'municipio', ST_Multi(ST_CollectionExtract(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), 3)))
                     ON CONFLICT (id) DO UPDATE SET geom=EXCLUDED.geom""", (json.dumps(mapping(limite)),))
    return limite


def _limites(municipios: tuple[str, ...]) -> dict:
    with conectar() as c:
        linhas = c.execute("""SELECT m.ibge, ST_AsGeoJSON(COALESCE(l.geom, m.geom), 15)
                              FROM ref.municipio m LEFT JOIN ref.limite l ON l.id = m.ibge
                              WHERE m.ibge = ANY(%s) AND COALESCE(l.geom, m.geom) IS NOT NULL""", (list(municipios),)).fetchall()
    limites = {m: make_valid(shape(json.loads(g))) for m, g in linhas}
    if MUNICIPIO_PADRAO in municipios and MUNICIPIO_PADRAO not in limites:
        limites[MUNICIPIO_PADRAO] = baixar_limite_padrao()
    return limites


def atualizar_areas(progresso: Progresso | None = None, municipios: tuple[str, ...] | None = None) -> dict:
    municipios = tuple(municipios or sorted(parametros_fonte("compesa")) or (MUNICIPIO_PADRAO,))
    with ingestao("compesa_areas", "compesa-areas") as ing:
        limites = _limites(municipios)
        if not limites:
            raise ValueError("municípios sem limite geográfico")
        nomes = list(limites)
        # Poucos municípios distantes não devem baixar todas as áreas entre eles.
        caixas = [g.bounds for g in limites.values()] if len(limites) <= 10 else [unary_union(list(limites.values())).bounds]
        por_objeto: dict = {}
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=180) as h:
            for x0, y0, x1, y1 in caixas:
                for f in _feicoes(h, AREAS, lote=50, geometria=True, progresso=progresso, where="1=1",
                                  geometry=f"{x0},{y0},{x1},{y1}", geometryType="esriGeometryEnvelope", inSR=4326,
                                  spatialRel="esriSpatialRelIntersects"):
                    por_objeto[f.get("attributes", {}).get("OBJECTID", id(f))] = f
        feicoes = list(por_objeto.values())
        ing.bronze("areas.json", json.dumps(feicoes, ensure_ascii=False).encode())
        ing.lidas = len(feicoes)
        grupos: dict[str, dict] = {}
        for f in feicoes:
            at, geo = f.get("attributes", {}), f.get("geometry")
            if at.get("ID") and geo:
                grupos.setdefault(at["ID"], {"at": at, "g": []})["g"].append(_esri_para_shapely(geo.get("rings")))
        with conectar() as c:
            donos = dict(c.execute("SELECT area_id, municipio_ibge FROM ref.area_abastecimento").fetchall())
        arvore = STRtree([limites[m] for m in nomes])
        linhas, partes = [], []
        for aid, it in grupos.items():
            g = make_valid(unary_union(it["g"]))
            if g.is_empty or not g.area:
                continue
            cortes = {}
            for i in arvore.query(g, predicate="intersects"):
                m = nomes[int(i)]
                rec = make_valid(g.intersection(limites[m]))
                frac = rec.area / g.area if not rec.is_empty else 0
                if frac >= FRAC_MIN:
                    cortes[m] = (round(frac, 4), json.dumps(mapping(rec)))
            if not cortes:
                continue
            # O município dono de uma área já existente não muda, para preservar seus indicadores.
            dono = donos.get(aid) if donos.get(aid) in cortes else max(cortes, key=lambda m: cortes[m][0])
            a = it["at"]
            linhas.append((aid, a.get("NOMABAST"), a.get("NOMECALEND"), a.get("BAIRROS"), a.get("NOMSIS"), a.get("NOMSETOPER"),
                           a.get("Quantidade_de_Economias"), a.get("Quantidade_de_Matriculas"), cortes[dono][0],
                           cortes[dono][1], donos.get(aid, dono), aid))
            partes += [(aid, m, frac, geo) for m, (frac, geo) in cortes.items()]
        if not linhas and MUNICIPIO_PADRAO in municipios:
            raise ValueError("nenhuma área Compesa encontrada em Recife")
        with conectar() as c, c.cursor() as cur:
            cur.executemany(
                """INSERT INTO ref.area_abastecimento (area_id, area_nome, calendario_nome, bairros, sistema, setor_operacional,
                     economias, matriculas, frac_municipio, geom, municipio_ibge, fonte_id, id_externo)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s, ST_Multi(ST_CollectionExtract(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), 3)), %s, 'compesa', %s)
                   ON CONFLICT (area_id) DO UPDATE SET area_nome=EXCLUDED.area_nome, calendario_nome=EXCLUDED.calendario_nome,
                     bairros=EXCLUDED.bairros, sistema=EXCLUDED.sistema, setor_operacional=EXCLUDED.setor_operacional,
                     economias=EXCLUDED.economias, matriculas=EXCLUDED.matriculas,
                     frac_municipio=CASE WHEN %s THEN EXCLUDED.frac_municipio ELSE ref.area_abastecimento.frac_municipio END,
                     geom=CASE WHEN %s THEN EXCLUDED.geom ELSE ref.area_abastecimento.geom END, atualizado_em=now()""",
                [(*l, l[10] in limites, l[10] in limites) for l in linhas])
            cur.executemany(
                """INSERT INTO ref.area_municipio (area_id, municipio_ibge, frac, geom)
                   VALUES (%s,%s,%s, ST_Multi(ST_CollectionExtract(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), 3)))
                   ON CONFLICT (area_id, municipio_ibge) DO UPDATE SET frac=EXCLUDED.frac, geom=EXCLUDED.geom""", partes)
            cur.execute("SELECT ref.atualizar_celulas()")
            if MUNICIPIO_PADRAO in municipios:
                cur.execute("SELECT ref.atualizar_relacoes_bairro(%s)", (MUNICIPIO_PADRAO,))
        ing.gravadas = len(linhas)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas}


def _ids_area(municipios: tuple[str, ...] | None) -> list[str]:
    with conectar() as c:
        if municipios:
            # Área compartilhada continua sendo atualizada pelo município dono, para uma carga não alterar outro território.
            return [r[0] for r in c.execute("""SELECT DISTINCT p.area_id FROM ref.area_municipio p JOIN ref.area_abastecimento a USING (area_id)
                                               WHERE p.municipio_ibge = ANY(%s) AND (a.municipio_ibge = ANY(%s) OR NOT EXISTS (
                                                 SELECT 1 FROM silver.abastecimento_captura x WHERE x.area_id = p.area_id))
                                               ORDER BY 1""", (list(municipios), list(municipios)))]
        return [r[0] for r in c.execute("SELECT area_id FROM ref.area_abastecimento ORDER BY 1")]


def _ids_area_proprias(municipios: tuple[str, ...]) -> list[str]:
    """Na fila, uma área compartilhada só é carregada pelo município dono."""
    with conectar() as c:
        return [r[0] for r in c.execute("""SELECT area_id FROM ref.area_abastecimento
                                           WHERE municipio_ibge = ANY(%s) ORDER BY area_id""", (list(municipios),))]


def _ms(v) -> datetime | None:
    return None if v is None else datetime(1970, 1, 1) + timedelta(milliseconds=v)


def _hash(evs) -> str:
    chave = sorted((t, str(a), str(b), int(c or 0), n or "") for t, a, b, c, n in evs)
    return hashlib.sha256(json.dumps(chave).encode()).hexdigest()


def coletar_calendario(inicio: date, fim: date, progresso: Progresso | None = None,
                       municipios: tuple[str, ...] | None = None, areas: tuple[str, ...] | None = None,
                       publicar: bool = True) -> dict:
    """Consulta a janela [inicio, fim], com fim inclusivo."""
    fim_excl = fim + timedelta(days=1)
    ids = _ids_area_proprias(municipios or ()) if areas is not None else _ids_area(municipios)
    if areas is not None:
        ids = sorted(set(ids) & set(areas))
    if not ids and areas is None:
        atualizar_areas(municipios=municipios)
        ids = _ids_area(municipios)
    if not ids:
        return {"linhas": 0, "gravadas": 0}
    with ingestao("compesa_calendario", "compesa-calendario", inicio, fim_excl) as ing:
        per, srv = [], []
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=180) as h:
            for i in range(0, len(ids), 100):
                lista = ",".join("'" + str(v).replace("'", "''") + "'" for v in ids[i:i + 100])
                base = len(per)
                per += _feicoes(h, PERIODOS, where=f"ID IN ({lista}) AND Inicio < '{fim_excl}' AND Termino >= '{inicio}'",
                                progresso=(lambda n, b=base: progresso(b + n)) if progresso else None)
                srv += _feicoes(h, SERVICOS, where=(f"ID_AREA_ABASTECIMENTO IN ({lista}) AND INICIO_PREVISTO < '{fim_excl}' "
                                                    f"AND TERMINO_PREVISTO >= '{inicio}'"))
        ing.bronze(f"calendario_{inicio}_{fim}.json",
                   json.dumps({"periodos": per, "servicos": srv}, ensure_ascii=False).encode())
        ing.lidas = len(per) + len(srv)
        novos: dict[str, set] = defaultdict(set)
        for f in per:
            a = f["attributes"]
            i, t = _ms(a.get("Inicio")), _ms(a.get("Termino"))
            if a.get("ID") in ids and i and t:
                novos[a["ID"]].add(("periodo", i, t, int(a.get("colapso") or 0), None))
        for f in srv:
            a = f["attributes"]
            i, t = _ms(a.get("INICIO_PREVISTO")), _ms(a.get("TERMINO_PREVISTO"))
            if a.get("ID_AREA_ABASTECIMENTO") in ids and i and t:
                novos[a["ID_AREA_ABASTECIMENTO"]].add(("servico", i, t, 0, a.get("NATUREZA_SERVICOS")))
        t_cap = agora()
        with conectar() as c, c.cursor() as cur:
            atuais: dict[str, list] = defaultdict(list)
            for a, tp, x, y, col, nat in cur.execute(
                    """SELECT area_id, tipo, inicio, fim, colapso, natureza FROM silver.v_abastecimento_evento
                       WHERE inicio < %s AND fim >= %s AND area_id = ANY(%s)""", (fim_excl, inicio, ids)):
                atuais[a].append((tp, x, y, col, nat))
            if not novos and atuais:
                raise ValueError("Compesa devolveu janela vazia onde já havia calendário; captura descartada")
            ja = {r[0] for r in cur.execute("SELECT DISTINCT area_id FROM silver.abastecimento_captura")}
            gravados = 0
            for a in ids:
                evs = novos.get(a, set())
                h_ = _hash(evs)
                mudou = a not in ja or h_ != _hash(atuais.get(a, []))
                cid = cur.execute(
                    """INSERT INTO silver.abastecimento_captura (capturado_em, area_id, janela_ini, janela_fim, mudou, n_eventos, hash, ingestao_id)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (t_cap, a, inicio, fim_excl, mudou, len(evs), h_, ing.id)).fetchone()[0]
                if mudou and evs:
                    with cur.copy("COPY silver.abastecimento_evento (captura_id, area_id, tipo, inicio, fim, colapso, natureza) FROM STDIN") as cp:
                        for e in evs:
                            cp.write_row((cid, a, e[0], e[1], e[2], e[3], e[4]))
                    gravados += len(evs)
        ing.gravadas = gravados
        ing.ultimo_dado = max((e[2] for s in novos.values() for e in s), default=None)
        if publicar:
            publicar_areas('calendario', inicio, fim, ids)
        return {"linhas": ing.lidas, "gravadas": gravados, "periodos": len(per), "servicos": len(srv)}


def coletar_relatorio(inicio: date, fim: date, progresso: Progresso | None = None,
                      municipios: tuple[str, ...] | None = None, areas: tuple[str, ...] | None = None,
                      publicar: bool = True) -> dict:
    """Relatório mensal por área. Grava uma nova versão só quando o conteúdo do mês mudou."""
    ids = _ids_area_proprias(municipios or ()) if areas is not None else _ids_area(municipios)
    if areas is not None:
        ids = sorted(set(ids) & set(areas))
    if not ids and areas is None:
        atualizar_areas(municipios=municipios)
        ids = _ids_area(municipios)
    if not ids:
        return {"linhas": 0, "gravadas": 0}
    m0, m1 = inicio.year * 100 + inicio.month, fim.year * 100 + fim.month
    with ingestao("compesa_relatorio", "compesa-relatorio", inicio, fim) as ing:
        feicoes = []
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=180) as h:
            for i in range(0, len(ids), 100):
                lista = ",".join("'" + str(v).replace("'", "''") + "'" for v in ids[i:i + 100])
                base = len(feicoes)
                feicoes += _feicoes(h, RELATORIO, where=f"ID_AREA IN ({lista}) AND ANO >= {inicio.year} AND ANO <= {fim.year}",
                                    progresso=(lambda n, b=base: progresso(b + n)) if progresso else None)
        ing.bronze(f"relatorio_{m0}_{m1}.json", json.dumps(feicoes, ensure_ascii=False).encode())
        por_mes: dict[tuple, dict] = {}
        for f in feicoes:
            a = f["attributes"]
            if a.get("ID_AREA") not in ids or a.get("ANO") is None or a.get("MES") is None:
                continue
            if not m0 <= int(a["ANO"]) * 100 + int(a["MES"]) <= m1:
                continue
            k = (a["ID_AREA"], int(a["ANO"]), int(a["MES"]))
            if k not in por_mes or (a.get("OBJECTID") or 0) > (por_mes[k].get("OBJECTID") or 0):
                por_mes[k] = a
        ing.lidas = len(por_mes)
        t = agora()
        with conectar() as c, c.cursor() as cur:
            atual = {(r[0], r[1], r[2]): r[3] for r in cur.execute("SELECT area_id, ano, mes, hash FROM silver.v_abastecimento_relatorio")}
            novas = []
            for k, a in por_mes.items():
                estavel = {x: y for x, y in a.items() if x != "OBJECTID"}
                h_ = hashlib.sha256(json.dumps(estavel, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
                if atual.get(k) != h_:
                    novas.append((*k, t, h_, a.get("DIAS_COM_AGUA"), a.get("DIAS_SEM_AGUA"), a.get("HORAS_COM_AGUA"),
                                  a.get("HORAS_SEM_AGUA"), a.get("DESABASTE_POR_INTERVEN"), a.get("REGIME_DIAS_COM_AGUA"),
                                  a.get("REGIME_HORAS_NO_DIAS_COM_AGUA"), Jsonb(a), ing.id))
            cur.executemany(
                """INSERT INTO silver.abastecimento_relatorio_versao (area_id, ano, mes, capturado_em, hash, dias_com_agua, dias_sem_agua,
                     horas_com_agua, horas_sem_agua, horas_interrupcao, regime_dias, regime_horas, dados, ingestao_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", novas)
        if publicar:
            publicar_areas('relatorio', inicio, fim, ids)
        ing.gravadas = len(novas)
        ing.ultimo_dado = max((date(k[1], k[2], 1) for k in por_mes), default=None)
        return {"linhas": ing.lidas, "gravadas": ing.gravadas}


def publicar_areas(tipo: str, inicio: date, fim: date, areas: list[str]) -> None:
    with conectar() as c:
        if tipo == 'calendario':
            municipios = tuple(r[0] for r in c.execute(
                "SELECT DISTINCT municipio_ibge FROM ref.area_abastecimento WHERE area_id = ANY(%s) ORDER BY 1",
                (areas,)).fetchall())
            if municipios:
                from . import motores
                motores.executar_etapa("abastecimento_gold", municipios=municipios, inicio=inicio, fim=fim, areas=areas)
        c.execute("SELECT gold.atualizar_conferencia(%s)", (areas,))
