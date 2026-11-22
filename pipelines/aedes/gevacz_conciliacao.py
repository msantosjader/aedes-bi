"""Concilia as linhas das armadilhas com os rodapés e consolidados da GEVACZ. Não altera dados."""
from __future__ import annotations

import argparse
import csv
import io
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import openpyxl
import xlrd

from .gevacz_leitores import Fonte, ID_LARGO, LinhaLarga, _linhas_xls, linhas_largas, texto
from .gevacz_normaliza import normalizar_codigo, texto_chave
from .gevacz_status import StatusTratado, tratar_status
from .procedencia import processamento

TOLERANCIA = 0.01
UNIDADES = {
    "ALTO J BONIFACIO": "ALTO JOSE BONIFACIO", "CORR DO JENIPAPO": "CORREGO DA JENIPAPO",
    "M DA CONCEICAO": "MORRO DA CONCEICAO", "POCO DA PANELA": "POCO", "RECIFE ANTIGO": "RECIFE",
    "V BAIXO": "VARZEA BAIXO", "V BARREIRAS": "VARZEA BARREIRAS", "V BRASILIT": "VARZEA BRASILIT",
    "V CDU": "VARZEA CDU", "V UR 7": "VARZEA UR 7", "COHAB 1": "COHAB I", "COHAB 2": "COHAB II",
    "COHAB 3": "COHAB III", "COHAB 4": "COHAB IV", "IBURA 1": "IBURA I", "IBURA 2": "IBURA II", "IBURA 3": "IBURA III",
}
CAUSAS = {
    "data_na_coluna_ovos": "Resumo somou uma data digitada na coluna de ovos",
    "linha_duplicada": "Resumo contou uma armadilha repetida",
    "recuperadas_incluidas": "Resumo inclui palhetas recuperadas, que ficam fora do nosso indicador por decisão do projeto",
    "rodape_incoerente": "IDO do rodapé não corresponde ao total da própria aba",
    "consolidado_zerado": "Consolidado com zero em ciclo que tem leituras",
    "consolidado_desatualizado": "Consolidado difere do rodapé, e o rodapé confere com as linhas",
    "uma_leitura_a_menos": "Consolidado é compatível com uma leitura a menos",
    "sem_causa": "Sem causa identificada",
}


@dataclass(frozen=True)
class Item:
    codigo: str
    linha: int
    ovos_brutos: float | None
    status: StatusTratado
    data_deslocada: date | None = None


@dataclass(frozen=True)
class Rodape:
    ido: float | None = None
    positivas: float | None = None
    total: float | None = None


def unidade(nome: str) -> str:
    chave = texto_chave(nome)
    return UNIDADES.get(chave, chave)


def ido(valores) -> float | None:
    positivos = [v for v in valores if v is not None and v > 0]
    return sum(positivos) / len(positivos) if positivos else None


def perto(a: float | None, b: float | None) -> bool:
    return a is not None and b is not None and abs(a - b) < TOLERANCIA


def serial_excel(data: date) -> int:
    return (data - date(1899, 12, 30)).days


def sem_repetidas(itens: list[Item]) -> list[Item]:
    vistos, saida = set(), []
    for item in itens:
        if item.codigo not in vistos:
            vistos.add(item.codigo)
            saida.append(item)
    return saida


def classificar(valor: float, itens: list[Item], rodape: Rodape | None = None) -> str:
    """Testa as causas em ordem fixa e nunca altera o valor calculado."""
    rodape = rodape or Rodape()
    unicos = sem_repetidas(itens)
    calculado = ido(i.status.n_ovos for i in unicos if i.status.examinada)
    if perto(valor, calculado):
        return "igual"
    nossos = [i.status.n_ovos for i in unicos]
    com_recuperadas = ido(nossos)
    if any(i.status.recuperada for i in unicos) and perto(valor, com_recuperadas):
        return "recuperadas_incluidas"
    if any(i.data_deslocada for i in unicos):
        com_data = [serial_excel(i.data_deslocada) if i.data_deslocada else i.status.n_ovos for i in unicos]
        if perto(valor, ido(com_data)):
            return "data_na_coluna_ovos"
    if len(itens) != len(unicos) and perto(valor, ido(i.status.n_ovos for i in itens)):
        return "linha_duplicada"
    total = sum(v for v in nossos if v)
    if perto(valor, rodape.ido) and rodape.total is not None and abs(rodape.total - total) < 0.5:
        return "rodape_incoerente"
    if valor == 0:
        return "consolidado_zerado"
    if perto(rodape.ido, com_recuperadas):
        return "consolidado_desatualizado"
    positivos = [v for v in nossos if v]
    if len(positivos) > 1 and any(perto(valor, (total - v) / (len(positivos) - 1)) for v in positivos):
        return "uma_leitura_a_menos"
    return "sem_causa"


def ler_consolidado(conteudo: bytes, ano: int) -> tuple[dict, dict]:
    livro = openpyxl.load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    try:
        linhas = list(livro.worksheets[0].iter_rows(values_only=True))
    finally:
        livro.close()
    nomes = [texto(v).upper() for v in linhas[0]]
    ciclos, anual = {}, {}
    for linha in linhas[1:]:
        if not linha[1]:
            continue
        nome = unidade(linha[1])
        for i, coluna in enumerate(nomes):
            if not isinstance(linha[i], (int, float)):
                continue
            achado = re.fullmatch(r"CICLO (\d+)", coluna)
            if achado:
                ciclos[(ano, nome, int(achado.group(1)))] = float(linha[i])
            elif coluna.endswith("ANUAL"):
                anual[(ano, nome, coluna.replace(" ANUAL", ""))] = float(linha[i])
    return ciclos, anual


def rodapes_da_aba(linhas: list[list], aba: str, ano: int) -> dict:
    cabecalho = next((i for i, l in enumerate(linhas[:25]) if any("OVT" in str(v).upper() and "ID" in str(v).upper() for v in l)), None)
    if cabecalho is None:
        return {}
    nomes = [texto(v).upper() for v in linhas[cabecalho]]
    coluna_id = next(i for i, n in enumerate(nomes) if "OVT" in n and "ID" in n)
    inicio = next(i for i, n in enumerate(nomes) if n.startswith("DATA") and i > coluna_id)
    ultima = max((i for i, l in enumerate(linhas) if len(l) > coluna_id and ID_LARGO.match(texto(l[coluna_id]))), default=None)
    if ultima is None:
        return {}
    linha_ido = next((i for i in range(ultima + 1, min(ultima + 4, len(linhas)))
                      if any(texto(v).upper() == "IDO" for v in linhas[i][:inicio + 3])), None)
    linha_total = next((i for i in range(ultima + 2, min(ultima + 14, len(linhas)))
                        if sum(isinstance(v, (int, float)) and v != "" for v in linhas[i][inicio + 1:inicio + 79:3]) >= 3), None)

    def valor(indice, coluna):
        if indice is None or coluna >= len(linhas[indice]):
            return None
        bruto = linhas[indice][coluna]
        return float(bruto) if isinstance(bruto, (int, float)) and not isinstance(bruto, bool) else None

    saida = {}
    for c in range(26):
        coluna = inicio + c * 3
        atual = Rodape(valor(linha_ido, coluna + 1), valor(linha_total, coluna), valor(linha_total, coluna + 1))
        if atual != Rodape():
            saida[(ano, unidade(aba), c + 1)] = atual
    return saida


def itens_da_linha(linha: LinhaLarga) -> list[tuple[int, Item]]:
    codigo = normalizar_codigo(linha.id_original)
    saida = []
    for c in linha.ciclos:
        status = tratar_status(c.observacao, c.ovos, c.ovos_texto, bool(c.data or c.data_texto), c.data_texto)
        deslocada = c.data if c.alerta == "colunas_deslocadas" else None
        saida.append((c.ciclo, Item(codigo.chave, linha.linha, c.ovos, status, deslocada)))
    return saida


def conciliar_dados(itens: dict, rodapes: dict, consolidado: dict, anual: dict) -> tuple[dict, list[dict]]:
    causas, por_ano = Counter(), defaultdict(Counter)
    diferencas: list[dict] = []
    sem_linhas = iguais_com_recuperadas = 0
    for chave, valor in sorted(consolidado.items()):
        grupo = itens.get(chave)
        if not grupo or ido(i.status.n_ovos for i in sem_repetidas(grupo) if i.status.examinada) is None:
            sem_linhas += 1
            continue
        rodape = rodapes.get(chave)
        causa = classificar(valor, grupo, rodape)
        causas[causa] += 1
        iguais_com_recuperadas += perto(valor, ido(i.status.n_ovos for i in sem_repetidas(grupo)))
        por_ano[str(chave[0])][causa] += 1
        if causa != "igual":
            calculado = ido(i.status.n_ovos for i in sem_repetidas(grupo) if i.status.examinada)
            diferencas.append({"ano": chave[0], "unidade": chave[1], "ciclo": chave[2], "ido_consolidado": round(valor, 2),
                               "ido_linhas": round(calculado, 2), "ido_rodape": round(rodape.ido, 2) if rodape and rodape.ido is not None else "",
                               "causa": causa, "explicacao": CAUSAS[causa]})
    comparadas = sum(causas.values())

    totais_rodape = Counter()
    for chave, rodape in rodapes.items():
        grupo = itens.get(chave)
        if not grupo or rodape.total is None:
            continue
        unicos = sem_repetidas(grupo)
        total = sum(i.status.n_ovos or 0 for i in unicos)
        if abs(total - rodape.total) < 0.5:
            totais_rodape["igual"] += 1
        elif abs(sum(i.status.n_ovos or 0 for i in grupo) - rodape.total) < 0.5 and len(grupo) != len(unicos):
            totais_rodape["linha_duplicada"] += 1
        elif any(i.data_deslocada for i in unicos) and abs(total - sum(i.status.n_ovos or 0 for i in unicos if i.data_deslocada)
                                                           + sum(serial_excel(i.data_deslocada) for i in unicos if i.data_deslocada) - rodape.total) < 0.5:
            totais_rodape["data_na_coluna_ovos"] += 1
        else:
            totais_rodape["sem_causa"] += 1

    # Os totais anuais do consolidado acompanham apenas os ciclos preenchidos nele.
    medidas: dict[tuple[int, str, str], float] = Counter()
    armadilhas: dict[tuple[int, str], set[str]] = defaultdict(set)
    for (ano, nome, ciclo), grupo in itens.items():
        armadilhas[(ano, nome)].update(i.codigo for i in grupo)
        if consolidado.get((ano, nome, ciclo), 0) <= 0:
            continue
        for item in sem_repetidas(grupo):
            s = item.status
            medidas[(ano, nome, "QTD. OVOS")] += s.n_ovos or 0
            medidas[(ano, nome, "FECHADO")] += s.resultado == "fechado"
            medidas[(ano, nome, "RECUSADO")] += s.resultado == "recusado"
            medidas[(ano, nome, "DESOCUPADO")] += s.resultado == "desocupado"
            medidas[(ano, nome, "EXTRAVIADO")] += s.resultado == "ovt_extraviada"
            medidas[(ano, nome, "RECUPERADA")] += s.recuperada
    for (ano, nome), codigos in armadilhas.items():
        medidas[(ano, nome, "QTD. PALHETAS")] = len(codigos)
    anuais: dict[str, dict] = {}
    for (ano, nome, medida), valor in anual.items():
        if not any(k[0] == ano and k[1] == nome for k in itens):
            continue
        atual = anuais.setdefault(medida, {"unidades": 0, "iguais": 0, "consolidado": 0.0, "linhas": 0.0})
        nosso = medidas.get((ano, nome, medida), 0)
        atual["unidades"] += 1
        atual["iguais"] += abs(nosso - valor) < 0.5
        atual["consolidado"] += valor
        atual["linhas"] += nosso
    relatorio = {
        "celulas_comparadas": comparadas,
        "celulas_iguais": causas["igual"],
        "percentual_igual": round(causas["igual"] * 100 / comparadas, 2) if comparadas else None,
        "celulas_iguais_se_incluir_recuperadas": iguais_com_recuperadas,
        "celulas_sem_leitura_positiva": sem_linhas,
        "causas": dict(causas.most_common()),
        "causas_por_ano": {a: dict(c.most_common()) for a, c in sorted(por_ano.items())},
        "totais_do_rodape": dict(totais_rodape.most_common()),
        "ciclos_no_consolidado": {str(a): max(k[2] for k, v in consolidado.items() if k[0] == a and v > 0) for a in sorted({k[0] for k in consolidado})},
        "totais_anuais": {m: {**v, "consolidado": round(v["consolidado"]), "linhas": round(v["linhas"])} for m, v in sorted(anuais.items())},
    }
    return relatorio, diferencas


def conciliar(saida: str | Path | None = None) -> dict:
    fonte = Fonte()
    itens: dict = defaultdict(list)
    rodapes: dict = {}
    for caminho, ano in fonte.caminhos("planilha_ovt"):
        if not caminho.lower().endswith(".xls"):
            continue
        distrito = re.search(r"DS-([IVX]+)\.xls$", caminho, re.I).group(1).upper()
        for aba in xlrd.open_workbook(file_contents=fonte.conteudo(caminho)).sheets():
            linhas = _linhas_xls(aba)
            rodapes.update(rodapes_da_aba(linhas, aba.name, ano))
            for linha in linhas_largas(linhas, caminho, aba.name, ano, distrito):
                for ciclo, item in itens_da_linha(linha):
                    itens[(ano, unidade(aba.name), ciclo)].append(item)
    consolidado, anual = {}, {}
    for caminho, ano in fonte.caminhos("consolidado"):
        ciclos, anuais = ler_consolidado(fonte.conteudo(caminho), ano)
        consolidado.update(ciclos)
        anual.update(anuais)
    relatorio, diferencas = conciliar_dados(itens, rodapes, consolidado, anual)
    with processamento("gevacz-conciliacao", "simulacao", insumos={"arquivos": len(fonte.catalogo)}) as p:
        p.totais.update(relatorio)
    relatorio = {**relatorio, "processamento": p.id}
    if saida:
        pasta = Path(saida)
        (pasta / "conciliacao.json").write_text(json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8")
        with (pasta / "conciliacao_diferencas.csv").open("w", newline="", encoding="utf-8-sig") as f:
            escritor = csv.DictWriter(f, fieldnames=["ano", "unidade", "ciclo", "ido_consolidado", "ido_linhas", "ido_rodape", "causa", "explicacao"])
            escritor.writeheader()
            escritor.writerows(diferencas)
    return relatorio


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--saida", help="pasta para o relatório e a lista de diferenças")
    args = parser.parse_args()
    print(json.dumps(conciliar(args.saida), ensure_ascii=False, indent=2))
