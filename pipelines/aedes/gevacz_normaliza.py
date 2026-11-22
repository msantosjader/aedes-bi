"""Normalização de códigos, bairros e coordenadas da GEVACZ. Sem acesso a banco ou arquivos."""
from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass

PADRAO_CODIGO = re.compile(r"^[A-Z]{3}\d{4}$")
PREFIXOS_ANTIGOS = {"ND": "NDT", "VG": "VGM", "EM": "EME", "IR": "IRE", "MG": "MGR", "ZU": "ZUM", "MC": "MCN"}
CODIGOS_DIGITACAO = {f"MCZ{n}": f"MCX{n}" for n in range(7026, 7031)}
REGRA_CADASTRO = {"id_normalizado": "identico", "id_prefixo_antigo": "prefixo_antigo",
                  "id_var_5_digitos": "var_5_digitos", "id_erro_digitacao": "erro_digitacao"}
CAMPO_ID_SHAPEFILE = re.compile(r"(?<![A-Z])([A-Z]{3})\s*[-/_]?\s*(\d{4,5})(?!\d)")

LATITUDE = (-8.17, -7.92)
LONGITUDE = (-35.03, -34.85)

ALIASES_BAIRRO = {
    "RECIFE ANTIGO": "RECIFE", "B DO RECIFE": "RECIFE", "BAIRRO DO RECIFE": "RECIFE",
    "POCO DA PANELA": "POCO", "ILHA DE LEITE": "ILHA DO LEITE", "JOANA BEZERRA": "ILHA JOANA BEZERRA",
    "ENG DO MEIO": "ENGENHO DO MEIO", "JARDIM S PAULO": "JARDIM SAO PAULO", "JARSIM SAO PAULO": "JARDIM SAO PAULO",
    "BRASILIA": "BRASILIA TEIMOSA", "ALTO J BONIFACIO": "ALTO JOSE BONIFACIO",
    "M DA CONCEICAO": "MORRO DA CONCEICAO", "CORR DO JENIPAPO": "CORREGO DO JENIPAPO",
    "BREJO DO BEBERIBE": "BREJO DE BEBERIBE",
}
SUBAREAS_VARZEA = re.compile(r"^(VARZEA|V (CDU|BRASILIT|BAIXO|BARREIRAS|UR 7))\b")


@dataclass(frozen=True)
class Codigo:
    original: str
    chave: str
    codigo: str
    regra: str

    @property
    def regra_cadastro(self) -> str:
        return REGRA_CADASTRO[self.regra]


@dataclass(frozen=True)
class Coordenada:
    lat: float | None
    lon: float | None
    formato: str
    regras: tuple[str, ...] = ()

    @property
    def valida(self) -> bool:
        return self.lat is not None and self.lon is not None


def chave_id(texto) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(texto or "").upper())


def normalizar_codigo(texto) -> Codigo | None:
    original = str(texto or "").strip()
    chave = chave_id(original)
    if chave in CODIGOS_DIGITACAO:
        return Codigo(original, chave, CODIGOS_DIGITACAO[chave], "id_erro_digitacao")
    if PADRAO_CODIGO.fullmatch(chave):
        return Codigo(original, chave, chave, "id_normalizado")
    antigo = re.fullmatch(r"([A-Z]{2})(\d{4})", chave)
    if antigo and antigo.group(1) in PREFIXOS_ANTIGOS:
        return Codigo(original, chave, PREFIXOS_ANTIGOS[antigo.group(1)] + antigo.group(2), "id_prefixo_antigo")
    var = re.fullmatch(r"VAR7(\d{4})", chave)
    if var:
        return Codigo(original, chave, f"VAR{var.group(1)}", "id_var_5_digitos")
    return None


def codigo_de_campo_shapefile(valor) -> Codigo | None:
    """Aceita `AFR2001`, `DUN/2001` e `ENC/20001`, formatos presentes nos atributos."""
    achado = CAMPO_ID_SHAPEFILE.search(str(valor or "").upper())
    if not achado:
        return None
    letras, numero = achado.groups()
    if len(numero) == 5:
        if letras == "VAR" and numero.startswith("7"):
            return normalizar_codigo(letras + numero)
        if numero[1] != "0":
            return None
        numero = numero[0] + numero[2:]
    return normalizar_codigo(letras + numero)


def texto_chave(texto) -> str:
    sem_acento = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode().upper()
    return " ".join(re.sub(r"[^A-Z0-9 ]", " ", sem_acento).split())


def normalizar_bairro(nome) -> str:
    """Remove a numeração de subáreas e resolve as abreviações das planilhas."""
    chave = texto_chave(nome)
    if SUBAREAS_VARZEA.match(chave):
        return "VARZEA"
    while True:
        sem_final = re.sub(r"\s+(I{1,3}|IV|V|\d{1,2})$", "", chave)
        if sem_final == chave:
            break
        chave = sem_final
    return ALIASES_BAIRRO.get(chave, chave)


def _limpar(valor, longitude: bool) -> str:
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    texto = re.sub(r"[^0-9.]", "", str(valor or "").upper().replace(",", "."))
    if texto.count(".") > 1:
        inicio, resto = texto.split(".", 1)
        texto = f"{inicio}.{resto.replace('.', '')}"
    if "." not in texto and len(texto) >= 5:
        graus = 2 if longitude else 1
        texto = f"{texto[:graus]}.{texto[graus:]}"
    return texto


def _numero(texto: str) -> float | None:
    try:
        return -abs(float(texto))
    except ValueError:
        return None


def _segundos(resto: str) -> float:
    if len(resto) <= 3:
        return float(f"{resto[:1] or '0'}.{resto[1:] or '0'}")
    inteiros = len(resto) - 3
    if inteiros > 2:
        return float(f"{resto[:2]}.{resto[2:]}")
    return float(f"{resto[:inteiros]}.{resto[inteiros:]}")


def graus_para_decimal(texto: str, longitude: bool) -> float | None:
    """Lê `D.MMSSmmm`, com minutos e segundos sem zero à esquerda."""
    if "." not in texto:
        return None
    graus_txt, resto = texto.split(".", 1)
    if not graus_txt.isdigit() or not resto:
        return None
    graus = int(graus_txt)
    if resto[0] == "0":
        minutos, resto = 0, resto[1:]
    elif longitude or graus == 7:
        minutos, resto = int(resto[:2]), resto[2:]
    elif int(resto[:2]) <= 10:
        minutos, resto = int(resto[:2]), resto[2:]
    else:
        minutos, resto = int(resto[0]), resto[1:]
    if not resto:
        return None
    segundos = _segundos(resto)
    if minutos >= 60 or segundos >= 60:
        return None
    return -(graus + minutos / 60 + segundos / 3600)


def dentro_de_recife(lat: float | None, lon: float | None) -> bool:
    return lat is not None and lon is not None and LATITUDE[0] <= lat <= LATITUDE[1] and LONGITUDE[0] <= lon <= LONGITUDE[1]


def _longitude_em_graus(texto: str) -> bool:
    graus, _, resto = texto.partition(".")
    return graus == "34" and len(resto) >= 5 and resto[:2].isdigit() and 51 <= int(resto[:2]) <= 59


def converter_coordenada(latitude, longitude) -> Coordenada:
    texto_lat, texto_lon = _limpar(latitude, False), _limpar(longitude, True)
    if not texto_lat or not texto_lon:
        return Coordenada(None, None, "vazia")
    lat, lon = _numero(texto_lat), _numero(texto_lon)
    if lat is not None and lon is not None and abs(lat) > 30 and abs(lon) < 10:
        texto_lat, texto_lon = _limpar(longitude, False), _limpar(latitude, True)
        lat, lon = _numero(texto_lat), _numero(texto_lon)
    if _longitude_em_graus(texto_lon):
        lat_g, lon_g = graus_para_decimal(texto_lat, False), graus_para_decimal(texto_lon, True)
        if dentro_de_recife(lat_g, lon_g):
            return Coordenada(lat_g, lon_g, "graus", ("coord_excel_limpeza", "coord_graus"))
        return Coordenada(None, None, "graus_invalidos")
    if dentro_de_recife(lat, lon):
        return Coordenada(lat, lon, "decimal", ("coord_excel_limpeza",))
    return Coordenada(None, None, "invalida")


def variantes_latitude(latitude) -> list[float]:
    """Troca um dígito nas três primeiras casas. Serve só para localizar um ponto do shapefile."""
    texto = _limpar(latitude, False)
    if "." not in texto:
        return []
    graus, resto = texto.split(".", 1)
    variantes = set()
    for posicao in range(min(3, len(resto))):
        for digito in "0123456789":
            if digito != resto[posicao]:
                valor = _numero(f"{graus}.{resto[:posicao]}{digito}{resto[posicao + 1:]}")
                if valor is not None and LATITUDE[0] <= valor <= LATITUDE[1]:
                    variantes.add(valor)
    return sorted(variantes)


def distancia_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    fator = math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot((lat2 - lat1) * 111_320, (lon2 - lon1) * 111_320 * fator)
