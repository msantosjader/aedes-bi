"""Tratamento das datas de coleta pela referência de cada ciclo. Não grava nas tabelas finais."""
from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import dataclass
from datetime import date

from .ciclos import ler_calendario
from .gevacz_leitores import Fonte
from .gevacz_normaliza import normalizar_codigo
from .procedencia import processamento

LIMITE_ACEITE = 20
LIMITE_ALERTA = 30
LIMITE_RECUPERACAO = 120
ORDEM_FLUXO = (("coleta", "entrega_apoio"), ("entrega_apoio", "entrega_laboratorio"),
               ("entrega_laboratorio", "leitura"), ("leitura", "digitacao"), ("digitacao", "envio_ds"))


@dataclass(frozen=True)
class DataTratada:
    original: date | None
    texto_original: str | None
    valor: date | None
    sugerida: date | None
    ano_ajustado: bool
    dias_da_referencia: int | None
    classe: str
    confianca: str
    regras: tuple[str, ...]


def eh_recuperada(observacao: str | None) -> bool:
    return str(observacao or "").strip().lstrip(".").upper().startswith("REC")


def ano_mais_proximo(data: date, referencia: date) -> date:
    """Mantém dia e mês e escolhe o ano mais próximo do ciclo."""
    candidatas = []
    for ano in (referencia.year - 1, referencia.year, referencia.year + 1):
        try:
            candidatas.append(data.replace(year=ano))
        except ValueError:
            continue
    return min(candidatas, key=lambda d: (abs((d - referencia).days), d)) if candidatas else data


def data_de_texto(texto: str | None, referencia: date) -> date | None:
    """Aceita apenas dia/mês com ruído de digitação, como `16/;12`."""
    limpo = re.sub(r"[^0-9/]", "", str(texto or ""))
    achado = re.fullmatch(r"(\d{1,2})/(\d{1,2})", limpo)
    if not achado:
        return None
    dia, mes = map(int, achado.groups())
    for ano in (referencia.year, referencia.year - 1, referencia.year + 1):
        try:
            return ano_mais_proximo(date(ano, mes, dia), referencia)
        except ValueError:
            continue
    return None


def tratar_data(data: date | None, texto: str | None, referencia: date | None, observacao: str | None = None) -> DataTratada:
    if data is None and not texto:
        return DataTratada(None, None, None, None, False, None, "ausente", "nenhuma", ())
    if referencia is None:
        return DataTratada(data, texto, None, data, False, None, "revisar", "nenhuma", ("data_fora_do_ciclo",))
    regras: list[str] = []
    if data is None:
        candidata = data_de_texto(texto, referencia)
        if candidata is None:
            return DataTratada(None, texto, None, None, False, None, "revisar", "nenhuma", ("data_fora_do_ciclo",))
        regras.append("data_texto_dia_mes")
        ajustado = False
    else:
        candidata = ano_mais_proximo(data, referencia)
        ajustado = candidata != data
        if ajustado:
            regras.append("data_ano_por_ciclo")
    dias = (candidata - referencia).days
    distancia = abs(dias)
    if distancia <= LIMITE_ACEITE:
        confianca = "media" if data is None else "alta"
        return DataTratada(data, texto, candidata, candidata, ajustado, dias, "aceita", confianca, tuple(regras))
    if distancia <= LIMITE_ALERTA:
        return DataTratada(data, texto, candidata, candidata, ajustado, dias, "alerta", "media", tuple(regras))
    if eh_recuperada(observacao) and 0 < dias <= LIMITE_RECUPERACAO:
        return DataTratada(data, texto, candidata, candidata, ajustado, dias, "recuperacao_tardia", "media",
                           tuple(regras + ["data_recuperacao_tardia"]))
    return DataTratada(data, texto, None, candidata, ajustado, dias, "revisar", "nenhuma",
                       tuple(regras + ["data_fora_do_ciclo"]))


def alertas_fluxo(datas: dict[str, date | None]) -> list[str]:
    """Aponta etapas fora de ordem sem alterar as datas."""
    return [f"{a}>{b}" for a, b in ORDEM_FLUXO if datas.get(a) and datas.get(b) and datas[a] > datas[b]]


def simular() -> dict:
    """Aplica as regras aos originais e devolve apenas totais."""
    referencias = {(c.ano, c.numero): c.coleta for c in ler_calendario()}
    fonte = Fonte()
    classes, por_ano, ajustes, regras, texto_classe, deslocadas = Counter(), Counter(), Counter(), Counter(), Counter(), Counter()
    vistos = set()

    def registrar(ano, tratada):
        classes[tratada.classe] += 1
        por_ano[f"{ano}:{tratada.classe}"] += 1
        ajustes[str(ano)] += tratada.ano_ajustado
        regras.update(tratada.regras)
        if tratada.original is None and tratada.texto_original:
            texto_classe[tratada.classe] += 1

    for linha in fonte.planilhas_largas():
        chave = (linha.ano, normalizar_codigo(linha.id_original).chave)
        if chave in vistos:
            continue
        vistos.add(chave)
        for celula in linha.ciclos:
            if celula.data is None and not celula.data_texto:
                continue
            tratada = tratar_data(celula.data, celula.data_texto, referencias.get((linha.ano, celula.ciclo)), celula.observacao)
            registrar(linha.ano, tratada)
            if celula.alerta:
                deslocadas[tratada.classe] += 1
    fluxo = Counter()
    for linha in fonte.planilha_longa():
        if linha.coleta:
            registrar(linha.ano, tratar_data(linha.coleta, None, referencias.get((linha.ano, linha.ciclo)), linha.observacao))
        fluxo.update(alertas_fluxo({"coleta": linha.coleta, "entrega_apoio": linha.entrega_apoio,
                                    "entrega_laboratorio": linha.entrega_laboratorio, "leitura": linha.leitura,
                                    "digitacao": linha.digitacao, "envio_ds": linha.envio_ds}))
    totais = {
        "datas": sum(classes.values()),
        "classes": dict(sorted(classes.items())),
        "por_ano": dict(sorted(por_ano.items())),
        "ano_ajustado": dict(sorted(ajustes.items())),
        "regras": dict(sorted(regras.items())),
        "datas_em_texto": dict(sorted(texto_classe.items())),
        "colunas_deslocadas": dict(sorted(deslocadas.items())),
        "fluxo_fora_de_ordem": dict(sorted(fluxo.items())),
    }
    with processamento("gevacz-datas", "simulacao") as p:
        p.totais.update(totais)
    return {**totais, "processamento": p.id}


if __name__ == "__main__":
    print(json.dumps(simular(), ensure_ascii=False, indent=2))
