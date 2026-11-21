"""Coordena as fontes diárias e só libera histórico após todas as tentativas."""
from __future__ import annotations

import logging

from . import fila_carga

log = logging.getLogger('aedes.diaria_unica')


def executar(fontes, disparos):
    resultados = {}
    with fila_carga.prioridade_diaria(exclusiva=True):
        for nome, executar_fonte in fontes:
            try:
                valor = executar_fonte()
                parcial = nome == 'infodengue' and any(
                    v.get('falhas') or v.get('municipios_falha') for v in valor.values())
                resultados[nome] = {'status': 'parcial' if parcial else 'sucesso', 'resultado': valor}
            except Exception as e:
                log.exception('Falha na diária de %s', nome)
                resultados[nome] = {'status': 'falha', 'erro': str(e)[:300]}
    for nome, disparar in disparos:
        try:
            disparar()
        except Exception:
            log.exception('Não foi possível disparar a fila de %s', nome)
    return resultados
