"""Histórico InfoDengue: blocos independentes por município, doença e período."""
from __future__ import annotations

import logging
import time
from contextlib import contextmanager

from . import fila_carga, infodengue, motores
from .comum import conectar, hoje

FONTE = 'infodengue'
TRAVA = 748213
MAX_TENTATIVAS = 3
MAX_BLOCOS = 10
PAUSA_S = 1
DEPLOYMENT = 'fila-infodengue/horaria'
log = logging.getLogger('aedes.fila_infodengue')


@contextmanager
def exclusao_diaria():
    with conectar() as trava:
        trava.autocommit = True
        trava.execute('SELECT pg_advisory_lock(%s)', (TRAVA,))
        try:
            yield
        finally:
            trava.execute('SELECT pg_advisory_unlock(%s)', (TRAVA,))


def marcar_diaria():
    with conectar() as c:
        c.execute("""INSERT INTO ops.configuracao (chave, valor) VALUES ('infodengue_diaria_ultima', %s)
                     ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, atualizado_em=now()""", (str(hoje()),))


def enfileirar(importacao_id, etapa_id, inicio, fim, municipios, doenca):
    if doenca not in infodengue.DOENCAS:
        raise ValueError('doença InfoDengue inválida')
    municipios = sorted(set(municipios))
    if not municipios:
        raise ValueError('InfoDengue sem municípios')
    fim = min(fim, hoje())
    if inicio > fim:
        return {'linhas': 0, 'gravadas': 0, 'aviso': 'Sem semanas históricas para enfileirar'}
    with conectar() as c:
        for municipio in municipios:
            fila_carga.inserir(c, FONTE, importacao_id, etapa_id, [municipio], inicio, fim, 1, tipo=doenca)
    return {'linhas': 0, 'gravadas': 0, 'fila': True, 'aviso': f'Na fila: {len(municipios)} município(s) de {doenca}'}


def processar():
    with fila_carga.prioridade_diaria() as livre:
        if not livre:
            return {'status': 'aguardando_diaria_unica'}
        return _processar_com_trava()


def _processar_com_trava():
    with conectar() as trava:
        trava.autocommit = True
        if not trava.execute('SELECT pg_try_advisory_lock(%s)', (TRAVA,)).fetchone()[0]:
            return {'status': 'em_andamento'}
        try:
            return _processar()
        finally:
            trava.execute('SELECT pg_advisory_unlock(%s)', (TRAVA,))


def _processar():
    with conectar() as c:
        diaria = c.execute("SELECT valor FROM ops.configuracao WHERE chave='infodengue_diaria_ultima'").fetchone()
        if not diaria or diaria[0] != str(hoje()):
            return {'status': 'aguardando_diaria', 'pendentes': fila_carga.pendentes(c, FONTE)}
        fila_carga.recuperar(c, FONTE)
    feitos = 0
    while feitos < MAX_BLOCOS:
        with conectar() as c:
            bloco = fila_carga.proximo(c, FONTE)
            if not bloco:
                break
            fila_carga.iniciar(c, FONTE, bloco[0])
            doenca, fase = c.execute('SELECT tipo, fase FROM ops.fila_carga WHERE id=%s AND fonte=%s', (bloco[0], FONTE)).fetchone()
        bid, municipios, inicio, fim, _, tentativas = bloco
        try:
            if fase == 'coleta':
                r = infodengue.coletar(doenca, inicio, fim, list(municipios))
                if r.get('municipios_falha'):
                    raise RuntimeError('InfoDengue falhou no município do bloco')
                with conectar() as c:
                    c.execute("UPDATE ops.fila_carga SET fase='processamento', linhas=%s WHERE id=%s AND fonte=%s", (r.get('linhas', 0), bid, FONTE))
            motores.executar_etapa('infodengue_gold', municipios=tuple(municipios))
            with conectar() as c:
                linhas = c.execute('SELECT linhas FROM ops.fila_carga WHERE id=%s AND fonte=%s', (bid, FONTE)).fetchone()[0]
                fila_carga.concluir(c, FONTE, bid, linhas)
            feitos += 1
        except Exception as e:
            fila_carga.falhar(FONTE, bid, tentativas, str(e), MAX_TENTATIVAS)
            log.exception('Falha no bloco InfoDengue %s', bid)
            return {'status': 'erro', 'blocos': feitos, 'erro': str(e)[:300]}
        if feitos < MAX_BLOCOS:
            time.sleep(PAUSA_S)
    return {'status': 'concluido' if feitos else 'fila vazia', 'blocos': feitos}


def disparar():
    try:
        from prefect.deployments import run_deployment
        run_deployment(DEPLOYMENT, timeout=0, as_subflow=False)
    except Exception as e:
        log.warning('Fila InfoDengue não iniciada agora; execução horária continua: %s', e)
