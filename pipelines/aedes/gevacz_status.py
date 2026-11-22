"""Mapeia a legenda das planilhas para palheta, visita e leitura. Não grava nas tabelas finais."""
from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import dataclass

from .gevacz_leitores import Fonte
from .gevacz_normaliza import normalizar_codigo
from .procedencia import processamento

SEM_ACESSO = {"F": "fechado", "R": "recusado", "D": "desocupado"}
LEGENDA = {"F", "R", "D", "E", "REC"}


@dataclass(frozen=True)
class StatusTratado:
    situacao: str
    resultado: str
    tipo_visita: str
    recuperada: bool
    ano_recuperacao: int | None
    n_ovos: int | None
    ovos_original: str | None
    examinada: bool
    positiva: bool
    destino: str
    motivo: str | None
    regras: tuple[str, ...]


def codigo_legenda(texto: str | None) -> tuple[str, int | None]:
    """Devolve o código da legenda, `VAZIO` ou `OUTRO`, e o ano informado em REC-AAAA."""
    limpo = str(texto or "").strip().upper()
    if not limpo:
        return "VAZIO", None
    if limpo in SEM_ACESSO or limpo == "E":
        return limpo, None
    achado = re.fullmatch(r"\.?REC(?:\s*-\s*(20\d{2}))?", limpo)
    if achado:
        return "REC", int(achado.group(1)) if achado.group(1) else None
    return "OUTRO", None


def _resultado(codigo: str, n_ovos, original, tem_data: bool, ano_rec, regras: list[str], alerta: str | None) -> StatusTratado:
    def criar(situacao, resultado, destino, motivo, ovos=None, tipo="coleta", recuperada=False):
        return StatusTratado(situacao, resultado, tipo, recuperada, ano_rec, ovos, original, ovos is not None and not recuperada,
                             bool(ovos) and not recuperada, destino, motivo, tuple(dict.fromkeys(regras)))

    if codigo in SEM_ACESSO or codigo == "E":
        situacao = "ovt_extraviada" if codigo == "E" else "sem_acesso"
        resultado = "ovt_extraviada" if codigo == "E" else SEM_ACESSO[codigo]
        if n_ovos is not None:
            regras.append("status_contradicao")
            return criar("lida", "realizada", "aceito_alerta", "status_sem_palheta_com_ovos", n_ovos)
        return criar(situacao, resultado, "aceito_alerta" if alerta else "aceito", alerta)
    if codigo == "REC":
        if n_ovos is not None:
            motivo = alerta or (None if tem_data else "leitura_sem_data")
            return criar("lida", "realizada", "aceito_alerta" if motivo else "aceito", motivo, n_ovos, "recuperacao", True)
        return criar("recuperada", "realizada", "aceito_alerta", alerta or "recuperada_sem_contagem", None, "recuperacao", True)
    if n_ovos is not None:
        if codigo == "OUTRO":
            regras.append("status_observacao_invalida")
            alerta = alerta or "observacao_fora_da_legenda"
        motivo = alerta or (None if tem_data else "leitura_sem_data")
        return criar("lida", "realizada", "aceito_alerta" if motivo else "aceito", motivo, n_ovos)
    if codigo == "OUTRO":
        regras.append("status_observacao_invalida")
        return criar("recolhida" if tem_data else "planejada", "sem_informacao", "aceito_alerta", "observacao_fora_da_legenda")
    return criar("recolhida" if tem_data else "planejada", "sem_informacao", "aceito_alerta", "sem_contagem")


def tratar_status(observacao: str | None, ovos: float | None, ovos_texto: str | None = None, tem_data: bool = True,
                  data_texto: str | None = None) -> StatusTratado:
    """Aplica a legenda sem criar contagem nem descartar o valor original."""
    regras = ["status_planilha"]
    alerta = None
    codigo, ano_rec = codigo_legenda(observacao)
    n_ovos = int(ovos) if ovos is not None else None
    original = None if ovos is None else str(n_ovos)
    if ovos is None and ovos_texto:
        original = ovos_texto
        if re.fullmatch(r"\d+(\.0*)?", ovos_texto.strip()):
            n_ovos = int(ovos_texto.strip().split(".")[0])
            regras.append("ovos_texto")
            alerta = "ovos_em_texto"
        else:
            trocado, ano = codigo_legenda(ovos_texto)
            if trocado in LEGENDA and codigo == "VAZIO":
                codigo, ano_rec, alerta = trocado, ano, "status_em_coluna_trocada"
                regras.append("status_em_coluna_trocada")
            elif trocado in LEGENDA and trocado != codigo:
                regras.append("status_contradicao")
                if "REC" in (trocado, codigo):
                    codigo, alerta = "REC", "status_conflitante"
                else:
                    situacao = "ovt_extraviada" if codigo == "E" else "sem_acesso" if codigo in SEM_ACESSO else "recolhida"
                    return StatusTratado(situacao, SEM_ACESSO.get(codigo, "sem_informacao"), "coleta", False, ano_rec, None,
                                         original, False, False, "pendencia", "status_conflitante", tuple(regras))
    if codigo == "VAZIO" and n_ovos is None and data_texto:
        trocado, ano = codigo_legenda(data_texto)
        if trocado in LEGENDA:
            codigo, ano_rec, alerta = trocado, ano, "status_em_coluna_trocada"
            regras.append("status_em_coluna_trocada")
    return _resultado(codigo, n_ovos, original, tem_data, ano_rec, regras, alerta)


def simular() -> dict:
    """Aplica o mapeamento aos originais e devolve apenas totais."""
    fonte = Fonte()
    destinos, situacoes, motivos, regras = Counter(), Counter(), Counter(), Counter()
    por_ano: dict[str, Counter] = {}
    vistos = set()

    def registrar(ano, tratado):
        destinos[tratado.destino] += 1
        situacoes[tratado.situacao] += 1
        if tratado.motivo:
            motivos[tratado.motivo] += 1
        regras.update(tratado.regras)
        contagem = por_ano.setdefault(str(ano), Counter())
        contagem["registros"] += 1
        contagem["examinadas"] += tratado.examinada
        contagem["positivas"] += tratado.positiva
        contagem["ovos"] += (tratado.n_ovos or 0) if tratado.examinada else 0

    for linha in fonte.planilhas_largas():
        chave = (linha.ano, normalizar_codigo(linha.id_original).chave)
        if chave in vistos:
            continue
        vistos.add(chave)
        for c in linha.ciclos:
            registrar(linha.ano, tratar_status(c.observacao, c.ovos, c.ovos_texto, bool(c.data or c.data_texto), c.data_texto))
    for linha in fonte.planilha_longa():
        registrar(linha.ano, tratar_status(linha.observacao, linha.ovos, None, linha.coleta is not None))

    anos = {}
    for ano, c in sorted(por_ano.items()):
        anos[ano] = {**dict(c), "ipo": round(c["positivas"] * 100 / c["examinadas"], 2),
                     "ido": round(c["ovos"] / c["positivas"], 2), "idv": round(c["ovos"] / c["examinadas"], 2)}
    totais = {"registros": sum(destinos.values()), "destinos": dict(sorted(destinos.items())),
              "situacoes": dict(sorted(situacoes.items())), "motivos": dict(sorted(motivos.items())),
              "regras": dict(sorted(regras.items())), "por_ano": anos}
    with processamento("gevacz-status", "simulacao") as p:
        p.totais.update(totais)
    return {**totais, "processamento": p.id}


if __name__ == "__main__":
    print(json.dumps(simular(), ensure_ascii=False, indent=2))
