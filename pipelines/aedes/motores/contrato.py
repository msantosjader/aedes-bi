"""Contrato de saída comum: valida a carga e publica de forma atômica."""
from __future__ import annotations

from contextlib import contextmanager

from ..comum import conectar

TRAVA_EXECUCAO = 748200


@contextmanager
def execucao_exclusiva():
    """Garante um só motor por vez usando a tabela de carga, mesmo em processos diferentes."""
    with conectar() as c:
        c.autocommit = True
        c.execute("SELECT pg_advisory_lock(%s)", (TRAVA_EXECUCAO,))
        try:
            yield
        finally:
            c.execute("SELECT pg_advisory_unlock(%s)", (TRAVA_EXECUCAO,))


def limpar_carga() -> None:
    with conectar() as c:
        c.execute("SELECT pg_advisory_xact_lock(748201)")
        c.execute("TRUNCATE gold.chuva_celula_dia_carga")


def publicar() -> int:
    with conectar() as c:
        c.execute("SELECT pg_advisory_xact_lock(748201)")
        n, duplicadas, invalidas, sem_celula = c.execute("""
            SELECT count(*), count(*) - count(DISTINCT (celula_id, data)),
              count(*) FILTER (WHERE chuva_mm < 0 OR n_estacoes NOT BETWEEN 1 AND 4 OR dist_media_km < 0 OR dist_media_km > 20),
              count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM ref.grade_chuva g WHERE g.id = celula_id))
            FROM gold.chuva_celula_dia_carga""").fetchone()
        atual = c.execute("SELECT count(*) FROM gold.chuva_celula_dia").fetchone()[0]
        if not n or duplicadas or invalidas or sem_celula:
            raise ValueError(f"carga rejeitada: linhas={n}, duplicadas={duplicadas}, inválidas={invalidas}, sem célula={sem_celula}")
        if n < 0.9 * atual:
            raise ValueError(f"carga rejeitada: {n} linhas contra {atual} publicadas")
        c.execute("DELETE FROM gold.chuva_celula_dia")
        c.execute("""INSERT INTO gold.chuva_celula_dia (celula_id, data, chuva_mm, n_estacoes, dist_media_km)
                     SELECT celula_id, data, chuva_mm, n_estacoes, dist_media_km FROM gold.chuva_celula_dia_carga""")
        c.execute("TRUNCATE gold.chuva_celula_dia_carga")
    return n
