"""Resolve código e posição das ovitrampas. Nesta etapa só simula e não grava nas tabelas finais."""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from dataclasses import dataclass

from shapely import wkb
from shapely.geometry import Point

from .comum import conectar
from .gevacz_leitores import Fonte, LinhaGeorreferenciamento, PontoShapefile
from .gevacz_normaliza import (converter_coordenada, dentro_de_recife, distancia_m, normalizar_bairro, normalizar_codigo,
                               texto_chave, variantes_latitude)
from .procedencia import processamento

LIMITE_PAR_EXCEL_M = 30
LIMITE_PAR_DIGITO_M = 100
MARGEM_BAIRRO_GRAUS = 0.001
ROMANOS = {"1": "I", "2": "II", "3": "III", "4": "IV", "5": "V", "6": "VI", "7": "VII", "8": "VIII"}


@dataclass(frozen=True)
class Posicao:
    codigo: str
    lat: float | None
    lon: float | None
    fonte: str
    confianca: str
    regras: tuple[str, ...]
    origem: str | None = None


def _origem(ponto: PontoShapefile) -> str:
    return f"{ponto.arquivo}#{ponto.indice}"


def _parear_sem_id(pendentes: dict[str, LinhaGeorreferenciamento], pontos: list[PontoShapefile]) -> dict[str, Posicao]:
    """Liga pontos sem ID às ovitrampas do mesmo distrito e bairro, sem reutilizar nenhum ponto."""
    grupos: dict[tuple[str, str], list[PontoShapefile]] = defaultdict(list)
    for ponto in pontos:
        grupos[(ROMANOS.get(ponto.distrito, ""), ponto.bairro)].append(ponto)
    saida: dict[str, Posicao] = {}
    for (distrito, bairro), livres in grupos.items():
        candidatos = {c: g for c, g in pendentes.items()
                      if g.distrito == distrito and normalizar_bairro(g.bairro) == bairro}
        if len(candidatos) != len(livres):
            continue
        pares = []
        for codigo, geo in candidatos.items():
            coord = converter_coordenada(geo.latitude, geo.longitude)
            if coord.valida:
                pares.extend((distancia_m(coord.lat, coord.lon, p.lat, p.lon), codigo, i) for i, p in enumerate(livres))
        usados = set()
        for d, codigo, i in sorted(pares):
            if d > LIMITE_PAR_EXCEL_M:
                break
            if codigo not in saida and i not in usados:
                usados.add(i)
                saida[codigo] = Posicao(codigo, livres[i].lat, livres[i].lon, "shapefile", "media",
                                        ("coord_shapefile", "coord_excel_limpeza"), _origem(livres[i]))
        pares = []
        for codigo, geo in candidatos.items():
            if codigo in saida:
                continue
            coord = converter_coordenada(geo.latitude, geo.longitude)
            lon = coord.lon if coord.valida else converter_coordenada("-8.05", geo.longitude).lon
            if lon is None:
                continue
            for lat in variantes_latitude(geo.latitude):
                pares.extend((distancia_m(lat, lon, p.lat, p.lon), codigo, i) for i, p in enumerate(livres) if i not in usados)
        for d, codigo, i in sorted(pares):
            if d > LIMITE_PAR_DIGITO_M:
                break
            if codigo not in saida and i not in usados:
                usados.add(i)
                saida[codigo] = Posicao(codigo, livres[i].lat, livres[i].lon, "shapefile", "media",
                                        ("coord_shapefile", "coord_digito_latitude"), _origem(livres[i]))
    return saida


def resolver_posicoes(georreferenciamento: list[LinhaGeorreferenciamento], pontos: list[PontoShapefile],
                      bairros: dict[str, object]) -> tuple[dict[str, Posicao], list[str]]:
    """Aplica a ordem: shapefile por ID, shapefile pareado, Excel validado no bairro."""
    pontos = [p for p in pontos if dentro_de_recife(p.lat, p.lon)]  # Feição com eixos trocados não vale como posição.
    geo = {}
    for linha in georreferenciamento:
        codigo = normalizar_codigo(linha.id_original)
        if codigo:
            geo[codigo.codigo] = linha
    posicoes: dict[str, Posicao] = {}
    conflitos = []
    por_codigo: dict[str, list[PontoShapefile]] = defaultdict(list)
    for ponto in pontos:
        if ponto.codigo and ponto.codigo.codigo in geo:
            por_codigo[ponto.codigo.codigo].append(ponto)
    for codigo, itens in por_codigo.items():
        primeiro = itens[0]
        if any(distancia_m(primeiro.lat, primeiro.lon, p.lat, p.lon) > 1 for p in itens[1:]):
            conflitos.append(codigo)
        posicoes[codigo] = Posicao(codigo, primeiro.lat, primeiro.lon, "shapefile", "alta", ("coord_shapefile",), _origem(primeiro))
    pendentes = {c: g for c, g in geo.items() if c not in posicoes}
    posicoes.update(_parear_sem_id(pendentes, [p for p in pontos if p.codigo is None]))
    for codigo, linha in geo.items():
        if codigo in posicoes:
            continue
        coord = converter_coordenada(linha.latitude, linha.longitude)
        area = bairros.get(normalizar_bairro(linha.bairro))
        if coord.valida and area is not None and area.buffer(MARGEM_BAIRRO_GRAUS).contains(Point(coord.lon, coord.lat)):
            posicoes[codigo] = Posicao(codigo, coord.lat, coord.lon, "excel_convertido", "media", coord.regras,
                                       f"{linha.arquivo}#{linha.aba}:{linha.linha}")
        else:
            posicoes[codigo] = Posicao(codigo, None, None, "sem_posicao", "nenhuma", (), f"{linha.arquivo}#{linha.aba}:{linha.linha}")
    return posicoes, sorted(conflitos)


def _bairros_oficiais() -> dict[str, object]:
    with conectar() as c:
        return {texto_chave(nome): wkb.loads(bytes(geom)) for nome, geom in c.execute(
            "SELECT nome, ST_AsBinary(geom) FROM ref.bairro WHERE municipio_ibge='2611606'").fetchall()}


def simular() -> dict:
    """Lê os originais do object storage e devolve apenas totais, sem dados pessoais."""
    fonte = Fonte()
    largas, longas = fonte.planilhas_largas(), fonte.planilha_longa()
    georreferenciamento, pontos = fonte.georreferenciamento(), fonte.shapefiles_ovitrampas()
    bairros = _bairros_oficiais()

    leituras: Counter = Counter()
    vistos, originais, invalidos = set(), {}, set()
    for linha in largas:
        codigo = normalizar_codigo(linha.id_original)
        if not codigo:
            invalidos.add(linha.id_original)
            continue
        originais[codigo.chave] = codigo
        if (linha.ano, codigo.chave) in vistos:
            continue
        vistos.add((linha.ano, codigo.chave))
        leituras[linha.ano] += sum(c.ovos is not None for c in linha.ciclos)
    for linha in longas:
        codigo = normalizar_codigo(linha.id_original)
        if not codigo:
            invalidos.add(linha.id_original)
            continue
        originais[codigo.chave] = codigo
        leituras[linha.ano] += linha.ovos is not None
    for linha in georreferenciamento:
        codigo = normalizar_codigo(linha.id_original)
        if codigo:
            originais.setdefault(codigo.chave, codigo)
        else:
            invalidos.add(linha.id_original)

    atuais = {c.codigo for c in originais.values()}
    posicoes, conflitos = resolver_posicoes(georreferenciamento, pontos, bairros)
    nomes = [l.bairro for l in georreferenciamento] + [l.bairro for l in longas] + [l.aba for l in largas]
    sem_bairro = sorted({n for n in nomes if normalizar_bairro(n) not in bairros})
    com_ovitrampa = {normalizar_bairro(n) for n in nomes}
    totais = {
        "linhas": {"largas": len(largas), "longas": len(longas), "georreferenciamento": len(georreferenciamento),
                   "pontos_shapefile": len(pontos)},
        "codigos_originais": len(originais),
        "armadilhas": len(atuais),
        "de_para": dict(sorted(Counter(c.regra for c in originais.values()).items())),
        "codigos_invalidos": len(invalidos),
        "leituras": {str(a): n for a, n in sorted(leituras.items())},
        "posicoes_por_fonte": dict(sorted(Counter(p.fonte for p in posicoes.values()).items())),
        "posicoes_por_confianca": dict(sorted(Counter(p.confianca for p in posicoes.values()).items())),
        "armadilhas_sem_posicao_no_cadastro": len(atuais - set(posicoes)),
        "conflitos_shapefile": len(conflitos),
        "nomes_bairro_sem_par": sem_bairro,
        "bairros_oficiais_sem_ovitrampa": len(set(bairros) - com_ovitrampa),
    }
    with processamento("gevacz-leitura", "simulacao", insumos={"arquivos": len(fonte.catalogo)}) as p:
        p.totais.update(totais)
    return {**totais, "processamento": p.id}


if __name__ == "__main__":
    print(json.dumps(simular(), ensure_ascii=False, indent=2))
