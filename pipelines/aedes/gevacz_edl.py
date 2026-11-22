"""Importação das EDLs da GEVACZ por ponto estratégico.

A aba distrital define identidade, categoria e quantidade. A posição vem do shapefile quando há
ligação e da aba quando não há. O resumo fica como referência e não é forçado a fechar.
"""
from __future__ import annotations

import argparse
import csv
import difflib
import hashlib
import io
import json
import math
import re
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

import openpyxl
import shapefile
from psycopg.types.json import Jsonb
from shapely import wkb
from shapely.geometry import Point

from .comum import conectar
from .gevacz_leitores import Fonte
from .gevacz_normaliza import converter_coordenada, distancia_m, normalizar_bairro, texto_chave
from .procedencia import processamento

RECIFE = "2611606"
AUTOR = "etl-gevacz-edl"
AUTORIZACAO_CARGA = "AUTORIZO-CARGA-EDL"
CATEGORIAS = {"pe": "ponto_estrategico", "outros": "outros_equipamentos",
              "us_pa": "unidade_saude_apoio", "demais_us": "demais_unidades_saude"}
ROMANOS = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8}
SEM_NOME = {"", "NAO TEM", "S I", "SI", "SEM NOME", "NAO INFORMADO"}
GENERICOS = {"RECICLAGEM", "FERRO VELHO", "OFICINA", "BORRACHARIA", "USF", "ESCOLA", "CRAS", "COMPESA", "DEPOSITO"}
DISTANCIA_ALTA_M = 30
DISTANCIA_TEXTO_M = 300
DISTANCIA_MAXIMA_M = 2000
DISTANCIA_CONFERIR_M = 100
TEXTO_COM_COORDENADA = 0.6
TEXTO_SOZINHO = 0.85
TEXTO_FORTE = 0.95


@dataclass(frozen=True)
class LinhaEdl:
    ds: int
    linha: int
    categoria: str
    retirada: bool
    tipo: str
    nome: str
    logradouro: str
    bairro: str
    lat: float | None
    lon: float | None
    tem_coordenada: bool
    quantidade: int | None
    quantidade_ideal: int | None
    tamanho: str
    instalada_em: date | None


@dataclass(frozen=True)
class FeicaoEdl:
    ds: int
    indice: int
    id: str
    bairro: str
    nome: str
    endereco: str
    lat: float
    lon: float


@dataclass(frozen=True)
class Ligacao:
    feicao: FeicaoEdl
    nivel: str
    distancia_m: float | None
    semelhanca: float


@dataclass(frozen=True)
class PontoEdl:
    codigo: str
    linha: LinhaEdl
    ligacao: Ligacao | None
    lat: float | None
    lon: float | None
    fonte: str
    confianca: str
    conferir: bool
    bairro_id: int | None
    distrito_id: int
    origem_bairro: str


def _secao(texto) -> str | None:
    chave = texto_chave(texto)
    if "PONTO ESTRAT" in chave:
        return "pe"
    if "OUTROS EQU" in chave:
        return "outros"
    if "DEMAIS" in chave:
        return "demais_us"
    if "UNIDADES" in chave:
        return "us_pa"
    return None


def _inteiro(valor) -> int | None:
    if isinstance(valor, bool):
        return None
    if isinstance(valor, (int, float)):
        return int(valor) if float(valor).is_integer() and valor >= 0 else None
    if isinstance(valor, str):
        m = re.fullmatch(r"\s*(\d+)(?:[.,]0+)?\s*", valor)
        return int(m[1]) if m else None
    return None


def _em_recife(lat: float | None, lon: float | None) -> bool:
    return lat is not None and lon is not None and -8.2 < lat < -7.9 and -35.05 < lon < -34.8


def _grau(valor, longitude: bool) -> float | None:
    """Lê grau decimal, grau-minuto-segundo ou inteiro em que o ponto decimal se perdeu."""
    if isinstance(valor, (int, float)) and abs(valor) < 100:
        return -abs(float(valor))
    texto = str(int(valor)) if isinstance(valor, float) and valor.is_integer() else str(valor).strip()
    if re.search("[º°'\"´’”]", texto):
        n = [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", texto)]
        if len(n) >= 2:
            return -(n[0] + n[1] / 60 + (n[2] if len(n) > 2 else 0) / 3600)
    try:
        numero = float(texto.replace(",", "."))
        if abs(numero) < 100:
            return -abs(numero)
    except ValueError:
        pass
    digitos = re.sub(r"\D", "", texto)
    if longitude and digitos[:2] in ("34", "35"):
        return -float(f"{digitos[:2]}.{digitos[2:] or '0'}")
    if not longitude and digitos[:1] in ("7", "8"):
        return -float(f"{digitos[:1]}.{digitos[1:] or '0'}")
    return None


def ler_coordenada(latitude, longitude) -> tuple[float | None, float | None]:
    if isinstance(latitude, str) and longitude in (None, "") and "," in latitude:
        partes = latitude.split(",")
        latitude, longitude = partes[0], partes[-1]
    if latitude in (None, "") or longitude in (None, ""):
        return None, None
    lat, lon = _grau(latitude, False), _grau(longitude, True)
    if _em_recife(lat, lon):
        return lat, lon
    try:
        c = converter_coordenada(latitude, longitude)
    except (ValueError, TypeError):
        return None, None
    return (c.lat, c.lon) if _em_recife(c.lat, c.lon) else (None, None)


def utm25s(x: float, y: float) -> tuple[float, float]:
    """Converte SIRGAS 2000 / UTM 25S em latitude e longitude, pela série de Krüger."""
    a, achatamento, k0 = 6378137.0, 1 / 298.257222101, 0.9996
    n = achatamento / (2 - achatamento)
    raio = a / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    beta = [n / 2 - 2 * n**2 / 3 + 37 * n**3 / 96, n**2 / 48 + n**3 / 15, 17 * n**3 / 480]
    delta = [2 * n - 2 * n**2 / 3 - 2 * n**3, 7 * n**2 / 3 - 8 * n**3 / 5, 56 * n**3 / 15]
    xi = (y - 10000000) / (k0 * raio)
    eta = (x - 500000) / (k0 * raio)
    xi2 = xi - sum(beta[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3))
    eta2 = eta - sum(beta[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3))
    chi = math.asin(math.sin(xi2) / math.cosh(eta2))
    lat = chi + sum(delta[j] * math.sin(2 * (j + 1) * chi) for j in range(3))
    lon = math.radians(-33) + math.atan2(math.sinh(eta2), math.cos(xi2))
    return math.degrees(lat), math.degrees(lon)


def ler_abas(conteudo: bytes) -> list[LinhaEdl]:
    livro = openpyxl.load_workbook(io.BytesIO(conteudo), data_only=True, read_only=False)
    saida = []
    for ds in range(1, 9):
        aba = next(w for w in livro.worksheets if w.title.strip() == f"DS {ds} - TOTAL")
        linhas = list(aba.iter_rows(values_only=True))
        saida.extend(_ler_aba(ds, linhas))
    return saida


def _ler_aba(ds: int, linhas: list[tuple]) -> list[LinhaEdl]:
    cabecalho = {texto_chave(c): j for j, c in enumerate(linhas[4]) if c not in (None, "")}

    def coluna(teste, obrigatoria=True):
        j = next((j for k, j in cabecalho.items() if teste(k)), None)
        if j is None and obrigatoria:
            raise ValueError(f"Coluna ausente na aba do DS {ds}")
        return j

    nome = coluna(lambda k: k.startswith("NOME"))
    logradouro = coluna(lambda k: k.startswith("LOGRA"))
    bairro = coluna(lambda k: k.startswith("BAIRRO"))
    coordenada = coluna(lambda k: k.startswith("COORD"))
    tamanho = coluna(lambda k: k.startswith("TAMANHO"))
    real = coluna(lambda k: "EDL RE" in k)
    ideal = coluna(lambda k: "EDL ID" in k, False)
    tipo = coluna(lambda k: k.startswith("TIPO"))
    data = coluna(lambda k: k.startswith("DATA"), False)
    secao = _secao(linhas[3][0] or "") or "pe"
    retirada = False
    saida = []
    for i, r in enumerate(linhas[6:], 7):
        valores = [c for c in r if c not in (None, "")]
        if not valores:
            continue
        primeira = texto_chave(valores[0])
        if len(valores) <= 3 and (_secao(valores[0]) or primeira.startswith("TOTAL") or "RETIRAD" in primeira):
            secao = _secao(valores[0]) or secao
            retirada = retirada or "RETIRAD" in primeira
            continue
        if primeira.startswith("TOTAL") or not any(r[j] not in (None, "") for j in (nome, logradouro, tipo)):
            continue
        segunda = r[coordenada + 1] if tamanho > coordenada + 1 else None
        lat, lon = ler_coordenada(r[coordenada], segunda)
        valor_data = r[data] if data is not None else None
        instalada = valor_data.date() if isinstance(valor_data, datetime) else None
        if instalada and not date(2015, 1, 1) <= instalada <= date.today():
            instalada = None
        saida.append(LinhaEdl(ds, i, CATEGORIAS[secao], retirada, str(r[tipo] or "").strip(), str(r[nome] or "").strip(),
                              str(r[logradouro] or "").strip(), str(r[bairro] or "").strip(), lat, lon,
                              r[coordenada] not in (None, ""), _inteiro(r[real]),
                              _inteiro(r[ideal]) if ideal is not None else None, str(r[tamanho] or "").strip(), instalada))
    return saida


def ler_resumo(conteudo: bytes) -> dict[int, dict]:
    livro = openpyxl.load_workbook(io.BytesIO(conteudo), data_only=True)
    aba = next(w for w in livro.worksheets if w.title.startswith("TOTAL DE PE"))
    linhas = list(aba.iter_rows(values_only=True))
    inicio = next(i for i, r in enumerate(linhas) if str(r[0]).strip() == "DS 1")
    saida = {}
    for ds in range(1, 9):
        v = [int(c) for c in linhas[inicio + ds - 1] if isinstance(c, (int, float))][:9]
        saida[ds] = {"locais": v[0] + v[2] + v[4] + v[6], "edls": v[8], "edls_por_categoria": v[1] + v[3] + v[5] + v[7]}
    return saida


def ler_feicoes(arquivos: dict[str, bytes], ds: int, base: str) -> list[FeicaoEdl]:
    prj = arquivos[f"{base}.prj"].decode("latin-1")
    if "UTM_Zone_25S" not in prj:
        raise ValueError(f"Projeção inesperada no shapefile do DS {ds}")
    cpg = arquivos.get(f"{base}.cpg", b"UTF-8").decode("latin-1").strip().upper()
    codificacao = "cp1252" if "1252" in cpg else "latin-1" if "8859" in cpg else "utf-8"
    leitor = shapefile.Reader(shp=io.BytesIO(arquivos[f"{base}.shp"]), shx=io.BytesIO(arquivos[f"{base}.shx"]),
                              dbf=io.BytesIO(arquivos[f"{base}.dbf"]), encoding=codificacao, encodingErrors="replace")
    campos = [f[0] for f in leitor.fields[1:]]
    saida = []
    for n, item in enumerate(leitor.iterShapeRecords()):
        dados = dict(zip(campos, item.record))

        def campo(*prefixos):
            return next((str(dados[c]).strip() for c in campos for p in prefixos
                         if texto_chave(c).startswith(p) and dados[c] not in (None, "")), "")

        x, y = item.shape.points[0]
        lat, lon = utm25s(x, y)
        if not _em_recife(lat, lon):
            raise ValueError(f"Feição {n} do DS {ds} fora de Recife")
        saida.append(FeicaoEdl(ds, n, campo("ID"), campo("BAIRRO"), campo("NOME", "PONTO"), campo("ENDERE"), lat, lon))
    return saida


def _normalizado(texto) -> str:
    chave = re.sub(r"\b(RUA|R|AV|AVENIDA|ESTRADA|DE|DA|DO|DOS|DAS|E|N|NO|S N|SN)\b", " ", texto_chave(texto))
    return " ".join(chave.split())


def semelhanca(a, b) -> float:
    a, b = _normalizado(a), _normalizado(b)
    if not a or not b:
        return 0.0
    menor = min((a, b), key=len)
    if menor not in GENERICOS and len(menor) > 5 and (a in b or b in a):
        return TEXTO_FORTE
    return difflib.SequenceMatcher(None, a, b).ratio()


def _nome_util(nome: str) -> str:
    return "" if texto_chave(nome) in SEM_NOME else nome


def ligar(linhas: list[LinhaEdl], feicoes: list[FeicaoEdl]) -> dict[int, Ligacao]:
    """Liga cada linha ativa a no máximo uma feição, começando pelos pares mais fortes."""
    pares = []
    for a, l in enumerate(linhas):
        for b, f in enumerate(feicoes):
            if f.ds != l.ds:
                continue
            distancia = distancia_m(l.lat, l.lon, f.lat, f.lon) if l.lat is not None else None
            nome = _nome_util(l.nome)
            texto = max(max(semelhanca(nome, f.nome), semelhanca(nome, f.endereco) * .9) if nome else 0.0,
                        semelhanca(l.logradouro, f.endereco or f.nome))
            if distancia is not None and distancia <= DISTANCIA_ALTA_M:
                nivel, nota = "coordenada", 3 + texto - distancia / 1000
            elif distancia is not None and distancia <= DISTANCIA_TEXTO_M and texto >= TEXTO_COM_COORDENADA:
                nivel, nota = "coordenada_e_texto", 2 + texto - distancia / 1000
            elif texto >= TEXTO_SOZINHO and (distancia is None or distancia <= DISTANCIA_MAXIMA_M):
                nivel, nota = "texto", 1 + texto
            else:
                continue
            pares.append((nota, a, b, nivel, distancia, texto))
    pares.sort(key=lambda p: (-p[0], p[1], p[2]))
    usadas_a, usadas_b, saida = set(), set(), {}
    for _, a, b, nivel, distancia, texto in pares:
        if a in usadas_a or b in usadas_b:
            continue
        usadas_a.add(a)
        usadas_b.add(b)
        saida[a] = Ligacao(feicoes[b], nivel, distancia, texto)
    return saida


def codigo_ponto(l: LinhaEdl) -> str:
    """Código estável: não depende da linha, que muda quando a planilha é atualizada."""
    chave = "|".join((str(l.ds), _normalizado(l.nome), _normalizado(l.logradouro), normalizar_bairro(l.bairro)))
    return f"EDL-DS{l.ds}-{hashlib.sha256(chave.encode()).hexdigest()[:10].upper()}"


def posicao(l: LinhaEdl, ligacao: Ligacao | None) -> tuple[float | None, float | None, str, str, bool]:
    if ligacao:
        distante = ligacao.distancia_m is not None and ligacao.distancia_m > DISTANCIA_CONFERIR_M
        fraca = ligacao.distancia_m is None and ligacao.semelhanca < TEXTO_FORTE
        conferir = distante or fraca
        confianca = "baixa" if conferir else "alta" if ligacao.nivel == "coordenada" else "media"
        return ligacao.feicao.lat, ligacao.feicao.lon, "shapefile", confianca, conferir
    if l.lat is not None:
        return l.lat, l.lon, "excel_convertido", "media", False
    return None, None, "sem_posicao", "nenhuma", False


def resolver_bairro(l: LinhaEdl, lat, lon, bairros: list[tuple]) -> tuple[int | None, str]:
    """Usa o nome dentro do distrito e, se ele não servir, o polígono que contém o ponto."""
    chave = normalizar_bairro(l.bairro)
    for id_, nome, ds, _, _ in bairros:
        if ds == l.ds and normalizar_bairro(nome) == chave:
            return id_, "nome"
    if lat is not None:
        p = Point(lon, lat)
        for id_, _, ds, _, geom in bairros:
            if ds == l.ds and geom.covers(p):
                return id_, "poligono"
    return None, "sem_bairro"


def montar_plano(linhas: list[LinhaEdl], feicoes: list[FeicaoEdl], resumo: dict[int, dict], bairros: list[tuple]) -> dict:
    ativas = [l for l in linhas if not l.retirada]
    ligacoes = ligar(ativas, feicoes)
    distritos = {ds: d for _, _, ds, d, _ in bairros}
    pontos = []
    for a, l in enumerate(ativas):
        ligacao = ligacoes.get(a)
        lat, lon, fonte, confianca, conferir = posicao(l, ligacao)
        bairro_id, origem = resolver_bairro(l, lat, lon, bairros)
        pontos.append(PontoEdl(codigo_ponto(l), l, ligacao, lat, lon, fonte, confianca, conferir, bairro_id, distritos[l.ds], origem))
    usadas = {(x.feicao.ds, x.feicao.indice) for x in ligacoes.values()}
    sobras = [f for f in feicoes if (f.ds, f.indice) not in usadas]
    locais = sum(r["locais"] for r in resumo.values())
    verificacoes = {
        "pontos_iguais_ao_resumo": {"ok": len(pontos) == locais, "valor": len(pontos), "esperado": locais},
        "codigos_unicos": {"ok": len({p.codigo for p in pontos}) == len(pontos), "valor": len({p.codigo for p in pontos})},
        "quantidades_preenchidas": {"ok": all(p.linha.quantidade is not None for p in pontos),
                                    "valor": sum(p.linha.quantidade is None for p in pontos)},
    }
    relatorio = {
        "pontos_ativos": len(pontos), "linhas_retiradas": len(linhas) - len(ativas),
        "edls_nas_abas": sum(p.linha.quantidade or 0 for p in pontos), "edls_no_resumo": sum(r["edls"] for r in resumo.values()),
        "locais_no_resumo": locais, "feicoes": len(feicoes), "feicoes_sem_ponto": len(sobras),
        "ligacoes": dict(Counter(p.ligacao.nivel if p.ligacao else "sem_shapefile" for p in pontos)),
        "fontes_posicao": dict(Counter(p.fonte for p in pontos)), "confianca": dict(Counter(p.confianca for p in pontos)),
        "ligacoes_a_conferir": sum(p.conferir for p in pontos), "bairro": dict(Counter(p.origem_bairro for p in pontos)),
        "com_data_instalacao": sum(p.linha.instalada_em is not None for p in pontos),
        "por_categoria": dict(Counter(p.linha.categoria for p in pontos)),
        "por_ds": {str(ds): {"pontos": sum(p.linha.ds == ds for p in pontos), "locais_resumo": r["locais"],
                             "edls": sum(p.linha.quantidade or 0 for p in pontos if p.linha.ds == ds), "edls_resumo": r["edls"],
                             "edls_categorias_resumo": r["edls_por_categoria"]} for ds, r in resumo.items()},
        "verificacoes": verificacoes, "apto_para_carga": all(v["ok"] for v in verificacoes.values()),
    }
    return {"pontos": pontos, "retiradas": [l for l in linhas if l.retirada], "sobras": sobras, "relatorio": relatorio}


def gravar(cur, plano: dict, caminho: str, processamento_id: int | None) -> dict:
    instaladas = {c for (c,) in cur.execute("""SELECT p.codigo FROM vig.edl_ponto p
        JOIN vig.edl_instalacao i ON i.edl_ponto_id = p.id AND i.fim IS NULL""").fetchall()}
    for p in plano["pontos"]:
        l = p.linha
        procedencia = {"arquivo": caminho, "aba": f"DS {l.ds} - TOTAL", "linha": l.linha, "processamento": processamento_id,
                       "ligacao": p.ligacao.nivel if p.ligacao else "sem_shapefile", "conferir": p.conferir}
        id_ponto = cur.execute("""
            INSERT INTO vig.edl_ponto (municipio_ibge, codigo, distrito_id, bairro_id, categoria, tipo_local, nome_local, tamanho,
                                       quantidade_ideal, quantidade_informada, quantidade_atual, procedencia)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (municipio_ibge, codigo) DO UPDATE SET
              categoria = EXCLUDED.categoria, tipo_local = EXCLUDED.tipo_local, tamanho = EXCLUDED.tamanho,
              quantidade_ideal = EXCLUDED.quantidade_ideal, quantidade_informada = EXCLUDED.quantidade_informada,
              quantidade_atual = CASE WHEN vig.edl_ponto.quantidade_atualizada_em IS NULL
                                      THEN EXCLUDED.quantidade_informada ELSE vig.edl_ponto.quantidade_atual END,
              atualizado_em = now()
            RETURNING id""", (RECIFE, p.codigo, p.distrito_id, p.bairro_id, l.categoria, l.tipo or None, _nome_util(l.nome) or None,
                              l.tamanho or None, l.quantidade_ideal, l.quantidade, l.quantidade, Jsonb(procedencia))).fetchone()[0]
        if p.codigo in instaladas:
            continue
        dados = {"endereco": l.logradouro or None, "bairro_id": p.bairro_id, "lat": p.lat, "lon": p.lon}
        local = cur.execute("SELECT vig.criar_local(%s, 'edl', %s, %s, %s, %s, %s)",
                            (RECIFE, Jsonb(dados), p.fonte, p.confianca, Jsonb(procedencia), AUTOR)).fetchone()[0]
        cur.execute("""INSERT INTO vig.edl_instalacao (edl_ponto_id, local_id, inicio, precisao_data, autor)
                       VALUES (%s, %s, %s, %s, %s)""",
                    (id_ponto, local, l.instalada_em, "exata" if l.instalada_em else "desconhecida", AUTOR))
    return contar(cur)


def contar(cur) -> dict:
    return {t: cur.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
            for t in ("vig.edl_ponto", "vig.edl_instalacao", "vig.local", "vig.local_versao")}


def escrever_lista(plano: dict, saida: str | Path) -> Path:
    pasta = Path(saida)
    pasta.mkdir(parents=True, exist_ok=True)
    destino = pasta / "edl_conciliacao_pontos.csv"
    with destino.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["ds", "linha_planilha", "codigo", "categoria", "situacao", "nome", "logradouro", "bairro", "quantidade",
                    "lat", "lon", "fonte_posicao", "confianca", "conferir", "ligacao", "distancia_m", "semelhanca_texto",
                    "shape_id", "shape_nome", "shape_endereco"])
        for p in plano["pontos"]:
            l, x = p.linha, p.ligacao
            w.writerow([l.ds, l.linha, p.codigo, l.categoria, "ativo", l.nome, l.logradouro, l.bairro, l.quantidade, p.lat, p.lon,
                        p.fonte, p.confianca, "sim" if p.conferir else "", x.nivel if x else "sem_shapefile",
                        round(x.distancia_m, 1) if x and x.distancia_m is not None else "", round(x.semelhanca, 2) if x else "",
                        x.feicao.id if x else "", x.feicao.nome if x else "", x.feicao.endereco if x else ""])
        for l in plano["retiradas"]:
            w.writerow([l.ds, l.linha, "", l.categoria, "retirado", l.nome, l.logradouro, l.bairro, l.quantidade, l.lat, l.lon] + [""] * 9)
        for f_ in plano["sobras"]:
            w.writerow([f_.ds, "", "", "", "so_shapefile", "", "", f_.bairro, "", f_.lat, f_.lon, "", "", "", "sem_planilha", "", "",
                        f_.id, f_.nome, f_.endereco])
    return destino


def preparar(fonte: Fonte | None = None) -> tuple[dict, str]:
    fonte = fonte or Fonte()
    caminhos = [c for c, _ in fonte.caminhos("edl") if c.endswith("TOTAL DE EDL POR DS.xlsx")]
    if len(caminhos) != 1:
        raise ValueError(f"Esperada uma planilha de EDL; há {len(caminhos)}")
    conteudo = fonte.conteudo(caminhos[0])
    feicoes = []
    for caminho, _ in fonte.caminhos("shapefile"):
        if caminho.endswith(".shp") and "DISSEMINADORAS shapefile" in caminho:
            base = caminho[:-4]
            ds = int(re.search(r"DS (\d)/", caminho)[1])
            arquivos = {f"{base}{e}": fonte.conteudo(f"{base}{e}") for e in (".shp", ".shx", ".dbf", ".prj")}
            if f"{base}.cpg" in fonte.objetos:
                arquivos[f"{base}.cpg"] = fonte.conteudo(f"{base}.cpg")
            feicoes.extend(ler_feicoes(arquivos, ds, base))
    with conectar() as c:
        linhas_bairro = c.execute("""SELECT b.id, b.nome, d.nome, d.id, ST_AsBinary(b.geom)
                                     FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
                                     WHERE b.municipio_ibge = %s""", (RECIFE,)).fetchall()
    bairros = [(i, n, ROMANOS[d.split()[-1]], di, wkb.loads(bytes(g))) for i, n, d, di, g in linhas_bairro]
    return montar_plano(ler_abas(conteudo), feicoes, ler_resumo(conteudo), bairros), caminhos[0]


def executar(modo: str = "simulacao", autorizacao: str | None = None, saida: str | None = None) -> dict:
    """Em simulação grava, repete e desfaz. Em carga, confirma somente com autorização."""
    if modo not in ("simulacao", "carga"):
        raise ValueError("Modo deve ser simulacao ou carga")
    if modo == "carga" and autorizacao != AUTORIZACAO_CARGA:
        raise PermissionError("A carga real das EDLs exige autorização explícita")
    with conectar() as c:
        if c.execute("SELECT to_regclass('vig.edl_visita')").fetchone()[0] is None:
            raise RuntimeError("Aplique a migração 048 antes de importar as EDLs")
    plano, caminho = preparar()
    if saida:
        escrever_lista(plano, saida)
    if not plano["relatorio"]["apto_para_carga"]:
        falhas = [k for k, v in plano["relatorio"]["verificacoes"].items() if not v["ok"]]
        raise ValueError(f"Plano reprovado nas verificações: {falhas}")
    with processamento("gevacz-edl", modo, insumos={"arquivo": caminho}) as p:
        conexao = conectar()
        try:
            cur = conexao.cursor()
            antes = contar(cur)
            depois = gravar(cur, plano, caminho, p.id)
            if modo == "simulacao":
                if gravar(cur, plano, caminho, p.id) != depois:
                    raise ValueError("A segunda gravação alterou os totais")
                conexao.rollback()
                if contar(conexao.cursor()) != antes:
                    raise ValueError("O ensaio deixou dados nas tabelas")
                conexao.rollback()
            else:
                conexao.commit()
        except Exception:
            conexao.rollback()
            raise
        finally:
            conexao.close()
        p.totais.update({"tabelas": depois, "relatorio": plano["relatorio"]})
    return {"status": "ensaio_desfeito" if modo == "simulacao" else "carregado", "processamento": p.id, "tabelas": depois,
            "gravado_nas_tabelas": modo == "carga", "relatorio": plano["relatorio"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modo", choices=("simulacao", "carga"), default="simulacao")
    parser.add_argument("--autorizacao")
    parser.add_argument("--saida")
    args = parser.parse_args()
    print(json.dumps(executar(args.modo, args.autorizacao, args.saida), ensure_ascii=False, indent=2, default=str))
