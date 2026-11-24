"""Reconstrói os dados da GEVACZ, em ordem, a partir dos arquivos originais.

O padrão é ensaiar sem alterar os dados. A reconstrução exige autorização e só roda em base sem palhetas.
Em base vazia, a primeira etapa busca municípios e limites no IBGE e cria os hexágonos de Recife.
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Callable

from . import ciclos, compesa, gevacz_bronze, gevacz_edl, gevacz_etl, ovt_contexto, ovt_gold, referencias, territorio
from .comum import conectar

AUTORIZACAO = "AUTORIZO-RECONSTRUCAO-GEVACZ"
RECIFE = "2611606"
PASTA_TERRITORIO = "INFORMAÇÕES - GEVACZ/BASE Distritos sanitários shapefile"
TABELAS_ANALISE = ("org.pessoa", "ref.bairro", "ref.distrito_sanitario", "ref.microarea", "ref.hexagono_bairro", "ref.hexagono_distrito",
                   "vig.ciclo", "vig.local", "vig.local_versao", "vig.armadilha", "vig.armadilha_instalacao", "vig.armadilha_responsavel",
                   "vig.palheta", "vig.visita", "vig.leitura", "vig.edl_ponto", "vig.edl_instalacao")
FONTES_CONTEXTO = ("gold.chuva_celula_dia", "gold.clima_dia", "gold.abastecimento_area_dia")
TOTAIS = {"armadilhas": "vig.armadilha", "palhetas": "vig.palheta", "leituras": "vig.leitura", "pontos_edl": "vig.edl_ponto",
          "palhetas_publicadas": "gold.ovt_palheta_ciclo", "linhas_territorio": "gold.ovt_territorio_ciclo"}


def validar_pedido(modo: str, pasta: str | None, autorizacao: str | None, palhetas: int) -> None:
    if modo not in ("ensaio", "reconstrucao"):
        raise ValueError("Modo deve ser ensaio ou reconstrucao")
    if modo == "ensaio":
        return
    if autorizacao != AUTORIZACAO:
        raise PermissionError("A reconstrução exige autorização explícita")
    if not pasta:
        raise ValueError("A reconstrução exige a pasta com os arquivos originais")
    if palhetas:
        raise RuntimeError("A reconstrução só roda em base sem palhetas. Use o ensaio neste ambiente")


def _contar(tabela: str) -> int:
    with conectar() as c:
        return c.execute(f"SELECT count(*) FROM {tabela}").fetchone()[0]


def garantir_referencias() -> dict:
    """Prepara só o que a GEVACZ precisa. Chuva, clima, Compesa e InfoDengue entram depois pela importação."""
    with conectar() as c:
        tem_limite = c.execute("SELECT EXISTS (SELECT 1 FROM ref.limite WHERE id=%s)", (RECIFE,)).fetchone()[0]
        municipios = c.execute("SELECT count(*) FROM ref.municipio").fetchone()[0]
    if not tem_limite:
        compesa.baixar_limite_padrao()
    if municipios <= 1:
        referencias.atualizar_municipios("26")
    with conectar() as c:
        c.execute("UPDATE ref.municipio m SET geom=l.geom FROM ref.limite l WHERE m.ibge=%s AND l.id=m.ibge", (RECIFE,))
        hexagonos = c.execute("SELECT ref.atualizar_grade_chuva(%s)", (RECIFE,)).fetchone()[0]
        municipios = c.execute("SELECT count(*) FROM ref.municipio").fetchone()[0]
    if not hexagonos:
        raise RuntimeError("Não foi possível criar os hexágonos de Recife")
    return {"municipios": municipios, "hexagonos": hexagonos}


def analisar() -> dict:
    """Sem estatísticas após a carga em massa, o cálculo dos indicadores pode não terminar."""
    with conectar() as c:
        for tabela in TABELAS_ANALISE:
            c.execute(f"ANALYZE {tabela}")
    return {"tabelas": len(TABELAS_ANALISE)}


def _contexto_disponivel() -> bool:
    with conectar() as c:
        return all(c.execute(f"SELECT EXISTS (SELECT 1 FROM {t})").fetchone()[0] for t in FONTES_CONTEXTO)


def _resumo(resultado) -> dict:
    if not isinstance(resultado, dict):
        return {}
    return {k: v for k, v in resultado.items() if isinstance(v, (str, int, float, bool)) and k not in ("sha256", "objeto", "manifesto")}


def _rodar(etapas: list[tuple[str, Callable[[], object]]]) -> list[dict]:
    relatorio = []
    for nome, funcao in etapas:
        inicio = time.monotonic()
        try:
            resultado = funcao()
        except Exception as erro:
            raise RuntimeError(f"Falha na etapa {nome}: {erro}") from erro
        relatorio.append({"etapa": nome, "segundos": round(time.monotonic() - inicio, 1), **_resumo(resultado)})
    return relatorio


def _etapas_ensaio(pasta: str | None) -> list[tuple[str, Callable[[], object]]]:
    etapas = [("originais", lambda: gevacz_bronze.carregar(pasta, False))] if pasta else []
    return etapas + [
        ("ovitrampas_ensaio", lambda: gevacz_etl.executar("simulacao")),
        ("edls_ensaio", lambda: gevacz_edl.executar("simulacao")),
        ("indicadores_ensaio", lambda: ovt_gold.executar("simulacao")),
    ]


def _etapas_reconstrucao(pasta: str) -> list[tuple[str, Callable[[], object]]]:
    def contexto():
        return ovt_contexto.executar("reprocessamento") if _contexto_disponivel() else {"status": "pulado_sem_fontes_de_contexto"}

    return [
        ("referencias", garantir_referencias),
        ("territorio", lambda: territorio.carregar(Path(pasta) / PASTA_TERRITORIO)),
        ("calendario", ciclos.carregar),
        ("originais", lambda: gevacz_bronze.carregar(pasta, True)),
        ("ovitrampas_ensaio", lambda: gevacz_etl.executar("simulacao")),
        ("ovitrampas_carga", lambda: gevacz_etl.executar("carga", gevacz_etl.AUTORIZACAO_CARGA)),
        ("estatisticas_ovitrampas", analisar),
        ("edls_ensaio", lambda: gevacz_edl.executar("simulacao")),
        ("edls_carga", lambda: gevacz_edl.executar("carga", gevacz_edl.AUTORIZACAO_CARGA)),
        ("estatisticas_edls", analisar),
        ("indicadores", lambda: ovt_gold.executar("reprocessamento")),
        ("contexto", contexto),
    ]


def executar(modo: str = "ensaio", pasta: str | None = None, autorizacao: str | None = None) -> dict:
    validar_pedido(modo, pasta, autorizacao, _contar("vig.palheta"))
    if modo == "ensaio" and not pasta and not _contar("stg.gevacz_arquivo"):
        raise RuntimeError("Sem arquivos catalogados. Informe a pasta com os originais")
    etapas = _rodar(_etapas_ensaio(pasta) if modo == "ensaio" else _etapas_reconstrucao(pasta))
    return {"modo": modo, "gravado_nas_tabelas": modo == "reconstrucao", "etapas": etapas,
            "totais": {nome: _contar(tabela) for nome, tabela in TOTAIS.items()}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modo", choices=("ensaio", "reconstrucao"), default="ensaio")
    parser.add_argument("--pasta")
    parser.add_argument("--autorizacao")
    args = parser.parse_args()
    print(json.dumps(executar(args.modo, args.pasta, args.autorizacao), ensure_ascii=False, indent=2, default=str))
