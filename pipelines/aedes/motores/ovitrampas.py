"""Publica indicadores e contexto das ovitrampas numa única transação."""
from __future__ import annotations

from ..comum import conectar
from ..ovt_contexto import calcular as calcular_contexto
from ..ovt_gold import TRAVA_PUBLICACAO, publicar as publicar_indicadores
from ..procedencia import processamento
from .contrato import MUNICIPIO_PADRAO, Escopo, execucao_exclusiva
from .progresso import Progresso

ETAPA = "ovitrampas_gold"
FASES = ["Preparar", "Calcular indicadores", "Cruzar contexto", "Validar e publicar"]


def executar_postgres(escopo: Escopo, solicitado: str | None = None, mensagem: str | None = None) -> dict:
    if MUNICIPIO_PADRAO not in escopo.municipios:
        return {"linhas": 0, "gravadas": 0, "aviso": "Ovitrampas só existem para Recife"}
    with execucao_exclusiva():
        prog = Progresso("postgres", FASES, solicitado, mensagem, ETAPA, MUNICIPIO_PADRAO)
        try:
            with processamento("ovt-motor", "reprocessamento") as p:
                conexao = conectar()
                try:
                    cur = conexao.cursor()
                    cur.execute("SELECT pg_advisory_xact_lock(%s)", (TRAVA_PUBLICACAO,))
                    prog.fase("Calcular indicadores")
                    indicadores = publicar_indicadores(cur, p.id)
                    prog.fase("Cruzar contexto")
                    contexto = calcular_contexto(cur, p.id)
                    prog.fase("Validar e publicar")
                    conexao.commit()
                except Exception:
                    conexao.rollback()
                    raise
                finally:
                    conexao.close()
                p.totais.update({"indicadores": indicadores, "contexto": contexto})
            n = indicadores["palhetas"]
            return {"linhas": n, "gravadas": n, "processamento": p.id, "com_chuva": contexto["com_chuva"],
                    "com_temperatura": contexto["com_temperatura"], "com_abastecimento": contexto["com_abastecimento"],
                    "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise
