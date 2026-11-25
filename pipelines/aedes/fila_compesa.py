"""Fila de histórico Compesa: lotes pequenos e publicação por etapa completa."""
from __future__ import annotations

import logging
from contextlib import contextmanager

from . import compesa, fila_carga
from .comum import conectar, hoje

FONTE = 'compesa'
TRAVA = 748212
MAX_TENTATIVAS = 3
TAMANHO_LOTE = 20
DEPLOYMENT = 'fila-compesa/horaria'
CHAVE_PAUSA = 'compesa_fila_pausa'
log = logging.getLogger('aedes.fila_compesa')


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
        c.execute("""INSERT INTO ops.configuracao (chave, valor) VALUES ('compesa_diaria_ultima', %s)
                     ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, atualizado_em=now()""", (str(hoje()),))


def pausa() -> str | None:
    with conectar() as c:
        linha = c.execute('SELECT valor FROM ops.configuracao WHERE chave=%s', (CHAVE_PAUSA,)).fetchone()
    return linha[0] if linha else None


def pausar(motivo: str):
    """Uma recusa do servidor interrompe a fila até alguém retomar, para não insistir contra o WAF."""
    with conectar() as c:
        c.execute("""INSERT INTO ops.configuracao (chave, valor) VALUES (%s, %s)
                     ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, atualizado_em=now()""", (CHAVE_PAUSA, motivo[:300]))


def enfileirar(importacao_id, etapa_id, inicio, fim, municipios, tipo):
    if tipo != 'calendario':
        raise ValueError('tipo Compesa inválido')
    municipios = tuple(sorted(set(municipios)))
    if not municipios:
        raise ValueError('Compesa sem municípios')
    areas = compesa._ids_area_proprias(municipios)
    if not areas:
        return {'linhas': 0, 'gravadas': 0, 'aviso': 'Sem áreas Compesa para enfileirar'}
    lotes = [areas[i:i + TAMANHO_LOTE] for i in range(0, len(areas), TAMANHO_LOTE)]
    with conectar() as c:
        for lote in lotes:
            fila_carga.inserir(c, FONTE, importacao_id, etapa_id, list(municipios), inicio, fim,
                               1, tipo=tipo, areas=lote)
    return {'linhas': 0, 'gravadas': 0, 'fila': True, 'aviso': f'Na fila: {len(lotes)} lote(s) Compesa'}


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
            motivo = pausa()
            if motivo:
                return {'status': 'pausada', 'motivo': motivo}
            return _processar()
        finally:
            trava.execute('SELECT pg_advisory_unlock(%s)', (TRAVA,))


def _processar():
    with conectar() as c:
        diaria = c.execute("SELECT valor FROM ops.configuracao WHERE chave='compesa_diaria_ultima'").fetchone()
        if not diaria or diaria[0] != str(hoje()):
            return {'status': 'aguardando_diaria', 'pendentes': fila_carga.pendentes(c, FONTE)}
        fila_carga.recuperar(c, FONTE)
        bloco = fila_carga.proximo(c, FONTE)
        if not bloco:
            return {'status': 'fila vazia', 'blocos': 0}
        fila_carga.iniciar(c, FONTE, bloco[0])
        etapa, tipo, areas, fase = c.execute('SELECT etapa_id, tipo, areas, fase FROM ops.fila_carga WHERE id=%s AND fonte=%s', (bloco[0], FONTE)).fetchone()
    bid, municipios, inicio, fim, _, tentativas = bloco
    if tipo == 'relatorio':
        # O relatório mensal foi descartado (D03). Blocos antigos são encerrados sem coleta.
        with conectar() as c:
            fila_carga.concluir(c, FONTE, bid, 0)
        return {'status': 'descartado', 'blocos': 1, 'linhas': 0}
    try:
        if fase == 'coleta':
            r = compesa.coletar_calendario(inicio, fim, municipios=tuple(municipios), areas=tuple(areas), publicar=False)
            with conectar() as c:
                c.execute("UPDATE ops.fila_carga SET fase='processamento', linhas=%s WHERE id=%s AND fonte=%s", (r.get('linhas', 0), bid, FONTE))
        with conectar() as c:
            restantes = c.execute("SELECT count(*) FROM ops.fila_carga WHERE fonte=%s AND etapa_id=%s AND id<>%s AND status<>'concluido'", (FONTE, etapa, bid)).fetchone()[0]
            todas = c.execute("SELECT ARRAY(SELECT DISTINCT unnest(areas) FROM ops.fila_carga WHERE fonte=%s AND etapa_id=%s AND (status='concluido' OR id=%s))", (FONTE, etapa, bid)).fetchone()[0]
            linhas = c.execute('SELECT linhas FROM ops.fila_carga WHERE id=%s AND fonte=%s', (bid, FONTE)).fetchone()[0]
        if not restantes:
            # As permissões por território podem ter mudado desde o enfileiramento.
            autorizadas = set(compesa._ids_area_proprias(tuple(municipios)))
            compesa.publicar_areas(tipo, inicio, fim, sorted(set(todas) & autorizadas))
        with conectar() as c:
            fila_carga.concluir(c, FONTE, bid, linhas)
        return {'status': 'concluido', 'blocos': 1, 'linhas': linhas, 'publicado': not restantes}
    except Exception as e:
        fila_carga.falhar(FONTE, bid, tentativas, str(e), MAX_TENTATIVAS)
        if fase == 'coleta':
            pausar(str(e))
        log.exception('Falha no bloco Compesa %s', bid)
        return {'status': 'erro', 'blocos': 0, 'erro': str(e)[:300]}


def disparar():
    try:
        from prefect.deployments import run_deployment
        run_deployment(DEPLOYMENT, timeout=0, as_subflow=False)
    except Exception as e:
        log.warning('Fila Compesa não iniciada agora; execução horária continua: %s', e)
