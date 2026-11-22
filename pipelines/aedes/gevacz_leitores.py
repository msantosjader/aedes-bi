"""Leitores dos arquivos originais da GEVACZ guardados no object storage."""
from __future__ import annotations

import io
import re
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import PurePosixPath

import openpyxl
import shapefile
import xlrd

from .comum import BUCKET, conectar, s3
from .gevacz_normaliza import Codigo, codigo_de_campo_shapefile, normalizar_bairro, texto_chave

CICLOS_LARGOS = 26
ID_LARGO = re.compile(r"^[A-Za-zÀ-ú]{2,4}\s*[-/.]?\s*\d{3,5}$")
CAMPOS_ID_SHAPEFILE = ("ID_OVT", "OVITRAMPA", "Name", "FolderPath")
TIPOS_PONTO = {shapefile.POINT, shapefile.POINTZ, shapefile.POINTM}


@dataclass(frozen=True)
class CelulaCiclo:
    ciclo: int
    data: date | None
    data_texto: str | None
    ovos: float | None
    ovos_texto: str | None
    observacao: str
    alerta: str | None = None
    coluna_data: int | None = None


@dataclass(frozen=True)
class LinhaLarga:
    arquivo: str
    aba: str
    linha: int
    ano: int
    distrito: str
    bairro: str
    agente: str
    quarteirao: str
    id_original: str
    ciclos: tuple[CelulaCiclo, ...]


@dataclass(frozen=True)
class LinhaLonga:
    arquivo: str
    aba: str
    linha: int
    ano: int
    ciclo: int
    distrito: str
    bairro: str
    microarea: str
    agente: str
    quarteirao: str
    id_original: str
    coleta: date | None
    entrega_apoio: date | None
    entrega_laboratorio: date | None
    leitura: date | None
    tecnico: str
    digitacao: date | None
    envio_ds: date | None
    ovos: float | None
    observacao: str
    colunas: tuple[int, int, int] | None = None


@dataclass(frozen=True)
class LinhaGeorreferenciamento:
    arquivo: str
    aba: str
    linha: int
    distrito: str
    bairro: str
    id_original: str
    latitude: object
    longitude: object
    endereco: str
    quarteirao: str
    agente: str


@dataclass(frozen=True)
class PontoShapefile:
    arquivo: str
    indice: int
    distrito: str
    bairro: str
    codigo: Codigo | None
    lat: float
    lon: float


def texto(valor) -> str:
    if valor is None:
        return ""
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor))
    return re.sub(r"\s+", " ", str(valor)).strip()


def numero(valor) -> float | None:
    if isinstance(valor, bool) or valor in (None, ""):
        return None
    if isinstance(valor, (int, float)):
        return float(valor)
    return None


def data_de(valor) -> date | None:
    if isinstance(valor, datetime):
        return valor.date()
    return valor if isinstance(valor, date) else None


def _linhas_xls(aba) -> list[list]:
    """Converte células de data do Excel antes de separar os ciclos."""
    saida = []
    for i in range(aba.nrows):
        linha = aba.row_values(i)
        for j, tipo in enumerate(aba.row_types(i)):
            if tipo == xlrd.XL_CELL_DATE:
                try:
                    linha[j] = datetime(*xlrd.xldate_as_tuple(linha[j], aba.book.datemode))
                except (ValueError, xlrd.XLDateError):
                    linha[j] = str(linha[j])
        saida.append(linha)
    return saida


def linhas_largas(linhas: list[list], arquivo: str, aba: str, ano: int, distrito: str) -> list[LinhaLarga]:
    """Lê uma aba com três colunas por ciclo: data, ovos e observação."""
    cabecalho = next((i for i, l in enumerate(linhas[:25])
                      if any("OVT" in str(v).upper() and "ID" in str(v).upper() for v in l)), None)
    if cabecalho is None:
        return []
    nomes = [texto(v).upper() for v in linhas[cabecalho]]
    coluna_id = next(i for i, n in enumerate(nomes) if "OVT" in n and "ID" in n)
    coluna_agente = next(i for i, n in enumerate(nomes) if "AGENTE" in n)
    coluna_qt = next(i for i, n in enumerate(nomes) if n == "QT")
    coluna_ciclos = next(i for i, n in enumerate(nomes) if n.startswith("DATA") and i > coluna_id)
    saida, bairro_atual = [], texto(aba)
    for i in range(cabecalho + 1, len(linhas)):
        valores = linhas[i] + [""] * (coluna_ciclos + CICLOS_LARGOS * 3)
        identificador = texto(valores[coluna_id])
        bairro_atual = texto(valores[0]) or bairro_atual
        if not ID_LARGO.match(identificador):
            continue
        ciclos = []
        for c in range(CICLOS_LARGOS):
            inicio = coluna_ciclos + c * 3
            bruto_data, bruto_ovos, observacao = valores[inicio], valores[inicio + 1], texto(valores[inicio + 2])
            if bruto_data in ("", None) and bruto_ovos in ("", None) and not observacao:
                continue
            valor = data_de(bruto_data)
            ovos = numero(bruto_ovos)
            alerta = None
            if valor is None and bruto_data in ("", None) and data_de(bruto_ovos) and numero(valores[inicio + 2]) is not None:
                valor, ovos, observacao, alerta = data_de(bruto_ovos), numero(valores[inicio + 2]), "", "colunas_deslocadas"
            ciclos.append(CelulaCiclo(c + 1, valor, None if valor else texto(bruto_data) or None, ovos,
                                      None if ovos is not None else texto(bruto_ovos) or None, observacao.upper(), alerta, inicio))
        saida.append(LinhaLarga(arquivo, aba.strip(), i + 1, ano, distrito, bairro_atual, texto(valores[coluna_agente]),
                                texto(valores[coluna_qt]), identificador, tuple(ciclos)))
    return saida


def ler_largo(conteudo: bytes, arquivo: str, ano: int) -> list[LinhaLarga]:
    achado = re.search(r"DS-([IVX]+)\.xls$", arquivo, re.I)
    if not achado:
        raise ValueError(f"Distrito não identificado: {arquivo}")
    livro = xlrd.open_workbook(file_contents=conteudo)
    saida = []
    for aba in livro.sheets():
        linhas = _linhas_xls(aba)
        lidas = linhas_largas(linhas, arquivo, aba.name, ano, achado.group(1).upper())
        tem_cabecalho = any("OVT" in str(v).upper() and "ID" in str(v).upper() for l in linhas[:25] for v in l)
        if tem_cabecalho and not lidas:
            raise ValueError(f"Aba sem armadilhas lidas: {arquivo}#{aba.name}")
        saida.extend(lidas)
    return saida


def ler_longo(conteudo: bytes, arquivo: str) -> list[LinhaLonga]:
    livro = openpyxl.load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    try:
        linhas = livro["CICLO 1"].iter_rows(values_only=True)
        nomes = [texto(v).split(" OBS")[0].upper() for v in next(linhas)]
        posicao = {nome: i for i, nome in enumerate(nomes)}
        obs = next(i for i, nome in enumerate(nomes) if nome.startswith("OBS"))
        saida = []
        for n, l in enumerate(linhas, start=2):
            identificador = texto(l[posicao["ID_OVT"]])
            if not identificador:
                continue
            v = lambda nome: l[posicao[nome]]
            saida.append(LinhaLonga(arquivo, "CICLO 1", n, int(v("ANO")), int(v("CICLOS")), texto(v("DS")).upper(),
                                    texto(v("BAIRRO")), texto(v("BAIRRO_AREA")), texto(v("AGENTE / MATRICULA")),
                                    texto(v("QT")), identificador, data_de(v("DT_COLETA")), data_de(v("DT_ENTREGA_APOIO")),
                                    data_de(v("DT_ENTREGA_LAB")), data_de(v("DT_LEITURA")), texto(v("NM_TEC_LAB")),
                                    data_de(v("DT_DIG")), data_de(v("DT_ENVIO_DS")), numero(v("N_OVOS")), texto(l[obs]).upper(),
                                    (posicao["DT_COLETA"], posicao["N_OVOS"], obs)))
        return saida
    finally:
        livro.close()


def ler_georreferenciamento(conteudo: bytes, arquivo: str) -> list[LinhaGeorreferenciamento]:
    livro = openpyxl.load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    saida = []
    try:
        for nome_aba in livro.sheetnames:
            achado = re.search(r"DS ([IVX]+)", nome_aba)
            if not achado:
                continue
            linhas = list(livro[nome_aba].iter_rows(values_only=True))
            cabecalho = next(i for i, l in enumerate(linhas[:10]) if "ID OVT" in [texto(v).upper() for v in l])
            nomes = {texto(v).upper(): j for j, v in enumerate(linhas[cabecalho])}
            for n, l in enumerate(linhas[cabecalho + 1:], start=cabecalho + 2):
                identificador = texto(l[nomes["ID OVT"]])
                if identificador:
                    saida.append(LinhaGeorreferenciamento(
                        arquivo, nome_aba, n, achado.group(1), texto(l[nomes["BAIRRO"]]), identificador,
                        l[nomes["LATITUDE"]], l[nomes["LONGITUDE"]], texto(l[nomes["ENDEREÇO"]]),
                        texto(l[nomes["QT"]]), texto(l[nomes["AGENTE/MATRÍCULA"]])))
        return saida
    finally:
        livro.close()


def bairro_do_arquivo(caminho: str, distrito: str) -> str:
    nome = texto_chave(PurePosixPath(caminho).stem.replace("_", " "))
    if nome == "TORROES" and distrito == "2":
        return "TORREAO"
    if nome.startswith("VARZEA"):
        return "VARZEA"
    return normalizar_bairro(nome)


def ler_shapefile(arquivos: dict[str, bytes], caminho: str) -> list[PontoShapefile]:
    """Lê pontos em graus. WGS 84 e SIRGAS 2000 são equivalentes nesta escala."""
    base = caminho[:-4]
    prj = arquivos.get(f"{base}.prj", b"").decode("utf-8", "replace")
    if "PROJCS" in prj or "GEOGCS" not in prj:
        raise ValueError(f"Projeção não prevista: {caminho}")
    cpg = arquivos.get(f"{base}.cpg", b"").decode("ascii", "ignore").upper()
    leitor = shapefile.Reader(shp=io.BytesIO(arquivos[f"{base}.shp"]), shx=io.BytesIO(arquivos[f"{base}.shx"]),
                              dbf=io.BytesIO(arquivos[f"{base}.dbf"]), encoding="cp1252" if "1252" in cpg else "utf-8",
                              encodingErrors="replace")
    achado = re.search(r"DS (\d)", caminho)
    distrito = achado.group(1) if achado else ""
    try:
        campos = [f[0] for f in leitor.fields[1:]]
        saida = []
        for indice, item in enumerate(leitor.iterShapeRecords()):
            if item.shape.shapeType not in TIPOS_PONTO or not item.shape.points:
                continue
            registro = item.record.as_dict()
            codigo = next((c for c in (codigo_de_campo_shapefile(registro[campo]) for campo in CAMPOS_ID_SHAPEFILE
                                       if campo in campos) if c), None)
            lon, lat = item.shape.points[0][:2]
            saida.append(PontoShapefile(caminho, indice, distrito, bairro_do_arquivo(caminho, distrito), codigo, lat, lon))
        return saida
    finally:
        leitor.close()


class Fonte:
    """Acesso de leitura aos arquivos registrados em `stg.gevacz_arquivo`."""

    def __init__(self, cliente=None):
        self.cliente = cliente or s3()
        with conectar() as c:
            self.catalogo = c.execute("""SELECT caminho_original, objeto, tipo, ano
                                         FROM stg.gevacz_arquivo ORDER BY caminho_original""").fetchall()
        self.objetos = {caminho: objeto for caminho, objeto, _, _ in self.catalogo}

    def caminhos(self, tipo: str) -> list[tuple[str, int | None]]:
        return [(c, ano) for c, _, t, ano in self.catalogo if t == tipo]

    def conteudo(self, caminho: str) -> bytes:
        return self.cliente.get_object(Bucket=BUCKET, Key=self.objetos[caminho])["Body"].read()

    def planilhas_largas(self) -> list[LinhaLarga]:
        saida = []
        for caminho, ano in self.caminhos("planilha_ovt"):
            if caminho.lower().endswith(".xls"):
                saida.extend(ler_largo(self.conteudo(caminho), caminho, ano))
        return saida

    def planilha_longa(self) -> list[LinhaLonga]:
        caminhos = [c for c, _ in self.caminhos("planilha_ovt") if c.lower().endswith(".xlsx")]
        if len(caminhos) != 1:
            raise ValueError(f"Esperada uma planilha longa; há {len(caminhos)}")
        return ler_longo(self.conteudo(caminhos[0]), caminhos[0])

    def georreferenciamento(self) -> list[LinhaGeorreferenciamento]:
        caminhos = [c for c, _ in self.caminhos("georreferenciamento")]
        if len(caminhos) != 1:
            raise ValueError(f"Esperado um georreferenciamento; há {len(caminhos)}")
        return ler_georreferenciamento(self.conteudo(caminhos[0]), caminhos[0])

    def shapefiles_ovitrampas(self) -> list[PontoShapefile]:
        saida = []
        for caminho, _ in self.caminhos("shapefile"):
            if caminho.endswith(".shp") and "OVITRAMPAS 2026 shapefile" in caminho:
                base = caminho[:-4]
                arquivos = {f"{base}{e}": self.conteudo(f"{base}{e}") for e in (".shp", ".shx", ".dbf", ".prj")}
                if f"{base}.cpg" in self.objetos:
                    arquivos[f"{base}.cpg"] = self.conteudo(f"{base}.cpg")
                saida.extend(ler_shapefile(arquivos, caminho))
        return saida
