"""Simulação completa da importação da GEVACZ. Não grava nas tabelas finais."""
from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path

from openpyxl.utils import get_column_letter

from .ciclos import ler_calendario
from .comum import conectar
from .gevacz_cadastro import _bairros_oficiais, resolver_posicoes
from .gevacz_datas import DataTratada, alertas_fluxo, eh_recuperada, tratar_data
from .gevacz_leitores import Fonte, LinhaGeorreferenciamento, LinhaLarga, LinhaLonga, PontoShapefile
from .gevacz_normaliza import normalizar_bairro, normalizar_codigo, texto_chave
from .gevacz_status import StatusTratado, tratar_status
from .pessoas import consolidar, separar
from .procedencia import processamento

ROMANOS = ("I", "II", "III", "IV", "V", "VI", "VII", "VIII")
MINIMO_VIZINHAS = 3
MOTIVOS_AJUSTE = {
    "status_sem_palheta_com_ovos": "Status sem palheta com ovos: contagem mantida",
    "sem_contagem": "Sem contagem: registrada como sem leitura",
    "observacao_fora_da_legenda": "Observação fora da legenda",
    "status_conflitante": "Status conflitante com REC: tratada como recuperada",
}
ESPERADO = {"armadilhas": 2871, "codigos_originais": 3149, "leituras": 143375, "registros": 152515}


@dataclass(frozen=True)
class Registro:
    codigo: str
    ano: int
    ciclo: int
    arquivo: str
    aba: str
    linha: int
    data: DataTratada
    status: StatusTratado
    agente: str
    tecnico: str
    alertas: tuple[str, ...] = ()
    colunas: tuple[int, int, int] | None = None
    observacao: str = ""
    bairro: str = ""

    @property
    def assinatura(self) -> tuple:
        return (self.data.original, self.data.texto_original, self.status.n_ovos, self.status.situacao, self.status.ovos_original)


def registros_largos(linhas: list[LinhaLarga], referencias: dict) -> list[Registro]:
    saida = []
    for linha in linhas:
        codigo = normalizar_codigo(linha.id_original)
        if not codigo:
            continue
        for c in linha.ciclos:
            data = tratar_data(c.data, c.data_texto, referencias.get((linha.ano, c.ciclo)), c.observacao)
            status = tratar_status(c.observacao, c.ovos, c.ovos_texto, bool(c.data or c.data_texto), c.data_texto)
            saida.append(Registro(codigo.codigo, linha.ano, c.ciclo, linha.arquivo, linha.aba, linha.linha, data, status,
                                  linha.agente, "", (c.alerta,) if c.alerta else (),
                                  (c.coluna_data, c.coluna_data + 1, c.coluna_data + 2) if c.coluna_data is not None else None, c.observacao,
                                  linha.aba))
    return saida


def registros_longos(linhas: list[LinhaLonga], referencias: dict) -> list[Registro]:
    saida = []
    for linha in linhas:
        codigo = normalizar_codigo(linha.id_original)
        if not codigo:
            continue
        data = tratar_data(linha.coleta, None, referencias.get((linha.ano, linha.ciclo)), linha.observacao)
        status = tratar_status(linha.observacao, linha.ovos, None, linha.coleta is not None)
        fluxo = alertas_fluxo({"coleta": linha.coleta, "entrega_apoio": linha.entrega_apoio,
                               "entrega_laboratorio": linha.entrega_laboratorio, "leitura": linha.leitura,
                               "digitacao": linha.digitacao, "envio_ds": linha.envio_ds})
        saida.append(Registro(codigo.codigo, linha.ano, linha.ciclo, linha.arquivo, linha.aba, linha.linha, data, status,
                              linha.agente, linha.tecnico, tuple(fluxo), linha.colunas, linha.observacao, linha.bairro))
    return saida


def _completude(r: Registro) -> tuple[bool, bool, bool, bool]:
    return (r.status.n_ovos is not None, bool(r.data.original or r.data.texto_original), bool(r.agente), bool(r.tecnico))


def _sem_valor(r: Registro) -> bool:
    return r.status.n_ovos is None and r.status.ovos_original is None and r.status.situacao in ("planejada", "recolhida")


def consolidar_registros(registros: list[Registro]) -> tuple[list[Registro], int, list[tuple[Registro, Registro]]]:
    """Uma palheta por armadilha e ciclo: mantém a linha mais completa e desconsidera a linha sem valor."""
    unicos: dict[tuple[str, int, int], Registro] = {}
    removidas, divergentes = 0, []
    for r in registros:
        chave = (r.codigo, r.ano, r.ciclo)
        atual = unicos.get(chave)
        if atual is None:
            unicos[chave] = r
        elif atual.assinatura == r.assinatura or _sem_valor(atual) or _sem_valor(r):
            removidas += 1
            if _sem_valor(atual) or (not _sem_valor(r) and _completude(r) > _completude(atual)):
                unicos[chave] = r
        else:
            divergentes.append((atual, r))
    return list(unicos.values()), removidas, divergentes


def em_ordem(registros: list[Registro]) -> list[Registro]:
    """Ordem cronológica usada para definir a primeira ocorrência de cada pessoa."""
    return sorted(registros, key=lambda r: (r.ano, r.ciclo, r.arquivo, r.aba, r.linha))


def periodos_responsavel(registros: list[Registro]) -> int:
    """Conta os períodos contínuos de cada agente por armadilha."""
    por_armadilha: dict[str, list[Registro]] = defaultdict(list)
    for r in registros:
        por_armadilha[r.codigo].append(r)
    total = 0
    for itens in por_armadilha.values():
        anterior = None
        for r in sorted(itens, key=lambda x: (x.ano, x.ciclo)):
            pessoa = separar(r.agente)
            chave = (pessoa.matricula or pessoa.nome_normalizado) if pessoa else None
            if chave and chave != anterior:
                total += 1
            anterior = chave or anterior
    return total


def celulas_excel(r: Registro) -> dict:
    """Endereço e valor das células de data, ovos e observação na planilha original."""
    data, ovos, observacao = (f"{get_column_letter(c + 1)}{r.linha}" for c in r.colunas) if r.colunas else ("", "", "")
    if "colunas_deslocadas" in r.alertas:
        # A data está na coluna de ovos, e os ovos estão na coluna de observação.
        data, ovos, observacao = ovos, observacao, ""
    valor_ovos = r.status.n_ovos if r.status.n_ovos is not None else r.status.ovos_original
    return {"celula_data": data, "valor_data": r.data.original or r.data.texto_original or "",
            "celula_ovos": ovos, "valor_ovos": "" if valor_ovos is None else valor_ovos,
            "celula_obs": observacao, "valor_obs": r.observacao}


def _data_dominante(contagem: Counter | None) -> tuple | None:
    """Exige ao menos 3 vizinhas e maioria na mesma data."""
    if not contagem:
        return None
    data, iguais = contagem.most_common(1)[0]
    total = sum(contagem.values())
    return (data, iguais, total) if total >= MINIMO_VIZINHAS and iguais / total >= 0.5 else None


def primeira_data_depois(data: date, referencia: date) -> date:
    """Recuperação ocorre depois do ciclo: mantém dia e mês e usa o primeiro ano possível."""
    for ano in (referencia.year, referencia.year + 1):
        try:
            candidata = data.replace(year=ano)
        except ValueError:
            continue
        if candidata >= referencia:
            return candidata
    return data


def propor_datas(registros: list[Registro], referencias: dict) -> dict[tuple[str, int, int], dict]:
    """Calcula a data proposta para cada pendência, sem alterar o registro."""
    por_agente: dict[tuple, Counter] = defaultdict(Counter)
    por_bairro: dict[tuple, Counter] = defaultdict(Counter)
    for r in registros:
        if r.data.valor and r.data.classe == "aceita":
            por_bairro[(r.ano, r.ciclo, r.bairro)][r.data.valor] += 1
            if r.agente:
                por_agente[(r.ano, r.ciclo, r.bairro, r.agente)][r.data.valor] += 1
    saida = {}
    for r in registros:
        if r.data.classe != "revisar":
            continue
        calendario = referencias.get((r.ano, r.ciclo))
        if eh_recuperada(r.observacao) and r.data.original and calendario:
            proposta, base, apoio = primeira_data_depois(r.data.original, calendario), "mantida_recuperada", ""
        else:
            agente = _data_dominante(por_agente.get((r.ano, r.ciclo, r.bairro, r.agente)))
            bairro = _data_dominante(por_bairro.get((r.ano, r.ciclo, r.bairro)))
            escolhida, base = (agente, "mesmo_agente") if agente else (bairro, "mesmo_bairro") if bairro else (None, "calendario")
            proposta = escolhida[0] if escolhida else calendario
            apoio = f"{escolhida[1]} de {escolhida[2]}" if escolhida else ""
        saida[(r.codigo, r.ano, r.ciclo)] = {"data_calendario": calendario or "", "data_proposta": proposta or "",
                                             "base_proposta": base, "vizinhas_na_data": apoio}
    return saida


def aplicar_datas_propostas(registros: list[Registro], referencias: dict) -> list[Registro]:
    """Resolve a data fora do ciclo sem perder o original. A recuperada mantém a data digitada."""
    propostas = propor_datas(registros, referencias)
    saida = []
    for r in registros:
        proposta = propostas.get((r.codigo, r.ano, r.ciclo))
        if not proposta or not proposta["data_proposta"]:
            saida.append(r)
        elif proposta["base_proposta"] == "mantida_recuperada":
            saida.append(replace(r, data=replace(r.data, valor=proposta["data_proposta"], classe="recuperacao_tardia", confianca="baixa")))
        else:
            saida.append(replace(r, data=replace(r.data, valor=proposta["data_proposta"], classe="estimada", confianca="baixa",
                                                  regras=r.data.regras + ("data_estimada_ciclo",))))
    return saida


def preparar_registros(brutos: list[Registro], referencias: dict) -> tuple[list[Registro], int, list[tuple[Registro, Registro]]]:
    registros, removidas, divergentes = consolidar_registros(brutos)
    return aplicar_datas_propostas(registros, referencias), removidas, divergentes


def listar_ajustes(brutos: list[Registro], referencias: dict) -> list[dict]:
    """Lista para conferência opcional. Nenhum item impede a carga."""
    registros, _, _ = consolidar_registros(brutos)
    propostas = propor_datas(registros, referencias)
    saida = []
    for r in registros:
        base = {"codigo": r.codigo, "ano": r.ano, "ciclo": r.ciclo, "arquivo": r.arquivo, "aba": r.aba, "linha": r.linha, **celulas_excel(r)}
        if r.data.classe == "revisar":
            dias = r.data.dias_da_referencia
            saida.append({"tipo": "data_ajustada", **base, **propostas[(r.codigo, r.ano, r.ciclo)],
                          "detalhe": f"{dias:+d} dias da data do ciclo" if dias is not None else "data não reconhecida"})
        if r.status.motivo in MOTIVOS_AJUSTE:
            saida.append({"tipo": r.status.motivo, **base, "detalhe": MOTIVOS_AJUSTE[r.status.motivo]})
    return sorted(saida, key=lambda x: (x["tipo"], x["ano"], x["ciclo"], x["codigo"]))


def verificar(valor, esperado) -> dict:
    return {"obtido": valor, "esperado": esperado, "ok": valor == esperado}


def planejar(largas: list[LinhaLarga], longas: list[LinhaLonga], geo: list[LinhaGeorreferenciamento],
             pontos: list[PontoShapefile], bairros: dict, distritos: dict[str, str], referencias: dict) -> tuple[dict, list[dict]]:
    brutos = registros_largos(largas, referencias) + registros_longos(longas, referencias)
    registros, identicas, divergentes = preparar_registros(brutos, referencias)
    posicoes, conflitos = resolver_posicoes(geo, pontos, bairros)

    originais = {}
    for valor in [l.id_original for l in largas] + [l.id_original for l in longas] + [l.id_original for l in geo]:
        codigo = normalizar_codigo(valor)
        if codigo:
            originais[codigo.chave] = codigo
    armadilhas = {c.codigo for c in originais.values()}

    cadastro = {}
    for linha in longas:
        codigo = normalizar_codigo(linha.id_original)
        if codigo:
            cadastro[codigo.codigo] = (linha.distrito, normalizar_bairro(linha.bairro), texto_chave(linha.microarea))
    divergencia_ds = sorted(c for c, (ds, bairro, _) in cadastro.items() if distritos.get(bairro) != ds)
    sem_bairro = sorted(c for c, (_, bairro, _) in cadastro.items() if bairro not in bairros)
    sem_cadastro = sorted(armadilhas - set(cadastro))

    pendencias: list[dict] = []

    def pendencia(r: Registro, tipo: str, detalhe: str = "") -> None:
        pendencias.append({"tipo": tipo, "codigo": r.codigo, "ano": r.ano, "ciclo": r.ciclo, "arquivo": r.arquivo,
                           "aba": r.aba, "linha": r.linha, **celulas_excel(r), "detalhe": detalhe})

    destinos, situacoes, visitas, classes, regras, alertas = Counter(), Counter(), Counter(), Counter(), Counter(), Counter()
    leituras_ano, palhetas_ano = Counter(), Counter()
    sem_ciclo = no_indicador = recuperadas_lidas = 0
    for r in registros:
        palhetas_ano[r.ano] += 1
        destino = "pendencia" if r.status.destino == "pendencia" or r.data.classe == "revisar" else (
            "aceito_alerta" if r.status.destino == "aceito_alerta" or r.data.classe in ("alerta", "recuperacao_tardia", "estimada") or r.alertas else "aceito")
        destinos[destino] += 1
        situacoes[r.status.situacao] += 1
        classes[r.data.classe] += 1
        visitas[r.status.tipo_visita] += 1
        regras.update(r.data.regras)
        regras.update(r.status.regras)
        alertas.update(r.alertas)
        if (r.ano, r.ciclo) not in referencias:
            sem_ciclo += 1
        if r.status.n_ovos is not None:
            leituras_ano[r.ano] += 1
        no_indicador += r.status.examinada
        recuperadas_lidas += r.status.recuperada and r.status.n_ovos is not None
        if r.status.destino == "pendencia":
            pendencia(r, r.status.motivo or "status", f"valor original: {r.status.ovos_original or ''}")
        if r.data.classe == "revisar":
            pendencia(r, "data_fora_do_ciclo", "ciclo sem calendário")
    for atual, outro in divergentes:
        pendencia(outro, "registro_divergente", f"difere de {atual.arquivo}#{atual.aba}:{atual.linha}")

    ordenados = em_ordem(registros)
    agentes = consolidar(r.agente for r in ordenados if r.agente)
    tecnicos = consolidar(r.tecnico for r in ordenados if r.tecnico)
    alias = [a for p in agentes + tecnicos for a in p.aliases]
    microareas = {(b, m) for _, b, m in cadastro.values() if m}
    linhas_stg = len(largas) + len(longas) + len(geo) + len(pontos)
    n_leituras = sum(leituras_ano.values())
    sem_posicao = sum(p.fonte == "sem_posicao" for p in posicoes.values())
    verificacoes = {
        "armadilhas": verificar(len(armadilhas), ESPERADO["armadilhas"]),
        "codigos_originais": verificar(len(originais), ESPERADO["codigos_originais"]),
        "palhetas": verificar(len(registros), ESPERADO["registros"]),
        "leituras_validas": verificar(n_leituras, ESPERADO["leituras"]),
        "armadilhas_com_posicao": verificar(len(armadilhas & set(posicoes)) - sem_posicao, ESPERADO["armadilhas"]),
        "armadilhas_sem_bairro_oficial": verificar(len(sem_bairro), 0),
        "armadilhas_sem_cadastro_2026": verificar(len(sem_cadastro), 0),
        "distrito_diverge_do_bairro": verificar(len(divergencia_ds), 0),
        "registros_sem_ciclo": verificar(sem_ciclo, 0),
        "conflitos_shapefile": verificar(len(conflitos), 0),
        "registros_divergentes": verificar(len(divergentes), 0),
    }
    relatorio = {
        "apto_para_carga": all(v["ok"] for v in verificacoes.values()),
        "verificacoes": verificacoes,
        "tabelas": {
            "stg.gevacz_linha": linhas_stg,
            "ref.microarea": len(microareas),
            "org.pessoa": len(agentes) + len(tecnicos),
            "org.pessoa_alias": len(alias),
            "vig.local": len(posicoes),
            "vig.local_versao": len(posicoes),
            "vig.armadilha": len(armadilhas),
            "vig.armadilha_codigo": len(originais),
            "vig.armadilha_instalacao": len(armadilhas),
            "vig.armadilha_responsavel": periodos_responsavel(registros),
            "vig.palheta": len(registros),
            "vig.visita": len(registros),
            "vig.leitura": n_leituras,
        },
        "palhetas_por_ano": {str(a): n for a, n in sorted(palhetas_ano.items())},
        "leituras_por_ano": {str(a): n for a, n in sorted(leituras_ano.items())},
        "leituras_nos_indicadores": no_indicador,
        "leituras_recuperadas": recuperadas_lidas,
        "destinos": dict(sorted(destinos.items())),
        "situacoes": dict(sorted(situacoes.items())),
        "classes_de_data": dict(sorted(classes.items())),
        "tipos_de_visita": dict(sorted(visitas.items())),
        "correcoes_por_regra": dict(sorted(regras.items())),
        "alertas": dict(sorted(alertas.items())),
        "copias_identicas_removidas": identicas,
        "posicoes_por_fonte": dict(sorted(Counter(p.fonte for p in posicoes.values()).items())),
        "pendencias_por_tipo": dict(sorted(Counter(p["tipo"] for p in pendencias).items())),
        "pessoas_em_revisao": sum(a.status == "revisar" for a in alias),
    }
    return relatorio, pendencias


def _distritos_oficiais() -> dict[str, str]:
    with conectar() as c:
        return {texto_chave(nome): codigo for nome, codigo in c.execute("""
            SELECT b.nome, d.codigo FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
            WHERE b.municipio_ibge = '2611606'""").fetchall()}


def simular(saida: str | Path | None = None) -> dict:
    fonte = Fonte()
    referencias = {(c.ano, c.numero): c.coleta for c in ler_calendario()}
    largas, longas = fonte.planilhas_largas(), fonte.planilha_longa()
    relatorio, pendencias = planejar(largas, longas, fonte.georreferenciamento(), fonte.shapefiles_ovitrampas(),
                                     _bairros_oficiais(), _distritos_oficiais(), referencias)
    ajustes = listar_ajustes(registros_largos(largas, referencias) + registros_longos(longas, referencias), referencias)
    relatorio["ajustes_para_conferencia"] = dict(sorted(Counter(a["tipo"] for a in ajustes).items()))
    with processamento("gevacz-simulacao", "simulacao", insumos={"arquivos": len(fonte.catalogo)}) as p:
        p.totais.update(relatorio)
    relatorio = {**relatorio, "processamento": p.id}
    if saida:
        pasta = Path(saida)
        (pasta / "simulacao_importacao.json").write_text(json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8")
        with (pasta / "simulacao_pendencias.csv").open("w", newline="", encoding="utf-8-sig") as f:
            escritor = csv.DictWriter(f, fieldnames=["tipo", "codigo", "ano", "ciclo", "arquivo", "aba", "linha", "celula_data", "valor_data",
                                                       "celula_ovos", "valor_ovos", "celula_obs", "valor_obs", "data_calendario",
                                                       "data_proposta", "base_proposta", "vizinhas_na_data", "detalhe"])
            escritor.writeheader()
            escritor.writerows(sorted(pendencias, key=lambda x: (x["tipo"], x["ano"], x["ciclo"], x["codigo"])))
        with (pasta / "simulacao_ajustes.csv").open("w", newline="", encoding="utf-8-sig") as f:
            escritor = csv.DictWriter(f, fieldnames=["tipo", "codigo", "ano", "ciclo", "arquivo", "aba", "linha", "celula_data", "valor_data",
                                                     "celula_ovos", "valor_ovos", "celula_obs", "valor_obs", "data_calendario",
                                                     "data_proposta", "base_proposta", "vizinhas_na_data", "detalhe"])
            escritor.writeheader()
            escritor.writerows(ajustes)
    return relatorio


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--saida", help="pasta para o relatório e a lista de pendências")
    args = parser.parse_args()
    print(json.dumps(simular(args.saida), ensure_ascii=False, indent=2))
