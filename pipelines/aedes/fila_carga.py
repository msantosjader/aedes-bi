"""Operações comuns da fila de blocos históricos, isoladas por fonte."""
from __future__ import annotations

from contextlib import contextmanager

from .comum import conectar

TRAVA_DIARIA = 748214


@contextmanager
def prioridade_diaria(exclusiva=False):
    """A diária é exclusiva; filas de fontes distintas podem rodar juntas."""
    with conectar() as trava:
        trava.autocommit = True
        if exclusiva:
            trava.execute('SELECT pg_advisory_lock(%s)', (TRAVA_DIARIA,))
            livre = True
        else:
            livre = trava.execute('SELECT pg_try_advisory_lock_shared(%s)', (TRAVA_DIARIA,)).fetchone()[0]
        try:
            yield livre
        finally:
            if livre:
                funcao = 'pg_advisory_unlock' if exclusiva else 'pg_advisory_unlock_shared'
                trava.execute(f'SELECT {funcao}(%s)', (TRAVA_DIARIA,))


def inserir(cur, fonte, importacao_id, etapa_id, municipios, inicio, fim, custo, tipo='historico', areas=None):
    cur.execute("""INSERT INTO ops.fila_carga (fonte, importacao_id, etapa_id, municipios, inicio, fim, custo, tipo, areas)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (fonte, etapa_id, municipios, inicio, fim, tipo, areas) DO UPDATE
                     SET status='pendente', tentativas=0, mensagem=NULL
                     WHERE ops.fila_carga.status IN ('falha', 'cancelado')""",
                (fonte, importacao_id, etapa_id, municipios, inicio, fim, round(custo, 2), tipo, areas or []))


def pendentes(cur, fonte):
    return cur.execute("SELECT count(*) FROM ops.fila_carga WHERE fonte=%s AND status='pendente'", (fonte,)).fetchone()[0]


def recuperar(cur, fonte):
    cur.execute("UPDATE ops.fila_carga SET status='pendente' WHERE fonte=%s AND status='rodando'", (fonte,))


def proximo(cur, fonte):
    return cur.execute("""SELECT id, municipios, inicio, fim, custo::float8, tentativas FROM ops.fila_carga
                          WHERE fonte=%s AND status='pendente' ORDER BY fim DESC, id LIMIT 1""", (fonte,)).fetchone()


def iniciar(cur, fonte, bid):
    cur.execute("""UPDATE ops.fila_carga SET status='rodando', tentativas=tentativas+1,
                   iniciado_em=now(), mensagem=NULL WHERE fonte=%s AND id=%s""", (fonte, bid))


def concluir(cur, fonte, bid, linhas):
    cur.execute("UPDATE ops.fila_carga SET status='concluido', linhas=%s, finalizado_em=now() WHERE fonte=%s AND id=%s", (linhas, fonte, bid))


def devolver(fonte, bid, mensagem):
    with conectar() as c:
        c.execute("""UPDATE ops.fila_carga SET status='pendente', tentativas=GREATEST(tentativas-1, 0), mensagem=%s
                     WHERE fonte=%s AND id=%s""", (mensagem, fonte, bid))


def falhar(fonte, bid, tentativas, erro, max_tentativas):
    final = tentativas + 1 >= max_tentativas
    with conectar() as c:
        c.execute("""UPDATE ops.fila_carga SET status=%s, mensagem=%s, finalizado_em=CASE WHEN %s THEN now() END
                     WHERE fonte=%s AND id=%s""", ('falha' if final else 'pendente', erro[:500], final, fonte, bid))
