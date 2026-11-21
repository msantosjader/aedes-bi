"""Registra as fases de cada motor para o web app acompanhar ao vivo."""
from __future__ import annotations

import time

from ..comum import conectar


class Progresso:
    def __init__(self, motor: str, fases: list[str], solicitado: str | None = None, mensagem: str | None = None,
                 etapa: str = "chuva_superficie", escopo: str = "2611606"):
        self.fases = fases
        self.t0 = time.perf_counter()
        with conectar() as c:
            self.id = c.execute(
                """INSERT INTO ops.motor_execucao (motor, motor_solicitado, fases, mensagem, etapa, escopo)
                   VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""", (motor, solicitado or motor, fases, mensagem, etapa, escopo)).fetchone()[0]

    def fase(self, nome: str) -> None:
        with conectar() as c:
            c.execute("""UPDATE ops.motor_execucao SET fase_indice=%s, tarefas_ok=0, tarefas_total=0, atualizado_em=now()
                         WHERE id=%s""", (self.fases.index(nome), self.id))

    def tarefas(self, ok: int, total: int) -> None:
        with conectar() as c:
            c.execute("UPDATE ops.motor_execucao SET tarefas_ok=%s, tarefas_total=%s, atualizado_em=now() WHERE id=%s", (ok, total, self.id))

    def concluir(self, linhas: int) -> float:
        segundos = round(time.perf_counter() - self.t0, 1)
        with conectar() as c:
            c.execute("""UPDATE ops.motor_execucao SET status='sucesso', fase_indice=%s, linhas=%s, segundos=%s,
                           atualizado_em=now(), finalizado_em=now() WHERE id=%s""", (len(self.fases) - 1, linhas, segundos, self.id))
        return segundos

    def falhar(self, erro: Exception) -> None:
        with conectar() as c:
            c.execute("""UPDATE ops.motor_execucao SET status='falha', mensagem=%s, segundos=%s, atualizado_em=now(), finalizado_em=now()
                         WHERE id=%s""", (str(erro)[:500], round(time.perf_counter() - self.t0, 1), self.id))
