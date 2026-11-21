"""Histórico APAC: uma exportação por bloco, seguida de QC e superfície."""
from __future__ import annotations

import logging
from contextlib import contextmanager

from . import apac, fila_carga, motores
from .comum import conectar, hoje

FONTE = 'apac'
TRAVA = 748211
MAX_TENTATIVAS = 3
DEPLOYMENT = 'fila-apac/horaria'
log = logging.getLogger('aedes.fila_apac')


@contextmanager
def exclusao_diaria():
    """A diária e o histórico nunca alteram QC ou superfície simultaneamente."""
    with conectar() as trava:
        trava.autocommit = True
        trava.execute('SELECT pg_advisory_lock(%s)', (TRAVA,))
        try:
            yield
        finally:
            trava.execute('SELECT pg_advisory_unlock(%s)', (TRAVA,))


def marcar_diaria():
    with conectar() as c:
        c.execute("""INSERT INTO ops.configuracao (chave, valor) VALUES ('apac_diaria_ultima', %s)
                     ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, atualizado_em=now()""", (str(hoje()),))


def enfileirar(importacao_id, etapa_id, inicio, fim, municipios):
    grupo = sorted(set(municipios))
    if not grupo:
        raise ValueError('APAC sem municípios')
    with conectar() as c:
        fila_carga.inserir(c, FONTE, importacao_id, etapa_id, grupo, inicio, fim, 1)
    return {'linhas': 0, 'gravadas': 0, 'fila': True, 'aviso': 'Bloco APAC na fila de histórico'}


def processar():
    """Uma exportação por rodada; a diária bem-sucedida tem prioridade."""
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
        diaria = c.execute("SELECT valor FROM ops.configuracao WHERE chave='apac_diaria_ultima'").fetchone()
        if not diaria or diaria[0] != str(hoje()):
            return {'status': 'aguardando_diaria', 'pendentes': fila_carga.pendentes(c, FONTE)}
        fila_carga.recuperar(c, FONTE)
        bloco = fila_carga.proximo(c, FONTE)
        if not bloco:
            return {'status': 'fila vazia', 'blocos': 0}
        fila_carga.iniciar(c, FONTE, bloco[0])
        fase = c.execute('SELECT fase FROM ops.fila_carga WHERE id=%s AND fonte=%s', (bloco[0], FONTE)).fetchone()[0]
    bid, municipios, inicio, fim, _, tentativas = bloco
    try:
        if fase == 'coleta':
            r = apac.coletar_diario(inicio, fim, tuple(municipios))
            if not r.get('linhas'):
                with conectar() as c:
                    fila_carga.concluir(c, FONTE, bid, 0)
                return {'status': 'concluido', 'blocos': 1, 'linhas': 0}
            with conectar() as c:
                c.execute("UPDATE ops.fila_carga SET fase='processamento', linhas=%s WHERE id=%s AND fonte=%s", (r['linhas'], bid, FONTE))
        motores.executar_etapa('chuva_qc', municipios=tuple(municipios))
        motores.executar_etapa('chuva_superficie', municipios=tuple(municipios))
        with conectar() as c:
            linhas = c.execute('SELECT linhas FROM ops.fila_carga WHERE id=%s AND fonte=%s', (bid, FONTE)).fetchone()[0]
            fila_carga.concluir(c, FONTE, bid, linhas)
        return {'status': 'concluido', 'blocos': 1, 'linhas': linhas}
    except Exception as e:
        fila_carga.falhar(FONTE, bid, tentativas, str(e), MAX_TENTATIVAS)
        log.exception('Falha no bloco APAC %s', bid)
        return {'status': 'erro', 'blocos': 0, 'erro': str(e)[:300]}


def disparar():
    try:
        from prefect.deployments import run_deployment
        run_deployment(DEPLOYMENT, timeout=0, as_subflow=False)
    except Exception as e:
        log.warning('Fila APAC não iniciada agora; execução horária continua: %s', e)
