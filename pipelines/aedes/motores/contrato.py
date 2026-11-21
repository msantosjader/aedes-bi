"""Contrato comum das etapas: território, execução exclusiva, validação e publicação atômica."""
from __future__ import annotations

import re
from contextlib import contextmanager
from dataclasses import dataclass

from ..comum import conectar

TRAVA_EXECUCAO = 748200
MUNICIPIO_PADRAO = "2611606"


@dataclass(frozen=True)
class Escopo:
    """Território de uma execução. Publicar um escopo nunca altera dados de outro."""
    municipios: tuple[str, ...] = (MUNICIPIO_PADRAO,)

    def __post_init__(self) -> None:
        if not self.municipios or any(not re.fullmatch(r"\d{7}", m) for m in self.municipios):
            raise ValueError(f"escopo inválido: {self.municipios}")

    @classmethod
    def resolver(cls, municipio: str | None = None, uf: str | None = None) -> "Escopo":
        if municipio and uf:
            raise ValueError("informe município ou UF, não os dois")
        if municipio:
            return cls((municipio,))
        if not uf:
            return cls()
        with conectar() as c:
            linhas = c.execute("SELECT ibge FROM ref.municipio WHERE uf = %s ORDER BY 1", (uf.upper(),)).fetchall()
        if not linhas:
            raise ValueError(f"UF sem municípios: {uf}")
        return cls(tuple(l[0] for l in linhas))

    @property
    def rotulo(self) -> str:
        return self.municipios[0] if len(self.municipios) == 1 else f"{len(self.municipios)} municípios"

    @property
    def sql_lista(self) -> str:
        """Lista para subconsultas JDBC. Os códigos já foram validados como sete dígitos."""
        return ",".join(f"'{m}'" for m in self.municipios)


@contextmanager
def execucao_exclusiva():
    """Garante um só motor por vez usando as tabelas de carga, mesmo em processos diferentes."""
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


def publicar(escopo: Escopo = Escopo()) -> int:
    municipios = list(escopo.municipios)
    with conectar() as c:
        c.execute("SELECT pg_advisory_xact_lock(748201)")
        n, duplicadas, invalidas, fora = c.execute("""
            SELECT count(*), count(*) - count(DISTINCT (celula_id, data)),
              count(*) FILTER (WHERE chuva_mm < 0 OR n_estacoes NOT BETWEEN 1 AND 4 OR dist_media_km < 0 OR dist_media_km > 20),
              count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM ref.grade_chuva g WHERE g.id = celula_id AND g.municipio_ibge = ANY(%s)))
            FROM gold.chuva_celula_dia_carga""", (municipios,)).fetchone()
        atual = c.execute("""SELECT count(*) FROM gold.chuva_celula_dia d JOIN ref.grade_chuva g ON g.id = d.celula_id
                             WHERE g.municipio_ibge = ANY(%s)""", (municipios,)).fetchone()[0]
        if (not n and atual) or duplicadas or invalidas or fora:
            raise ValueError(f"carga rejeitada: linhas={n}, duplicadas={duplicadas}, inválidas={invalidas}, fora do escopo={fora}")
        if n < 0.9 * atual:
            raise ValueError(f"carga rejeitada: {n} linhas contra {atual} publicadas")
        if not n:
            return 0  # Território sem rede suficiente: o painel usa o modelo e indica a origem.
        c.execute("""DELETE FROM gold.chuva_celula_dia d USING ref.grade_chuva g
                     WHERE g.id = d.celula_id AND g.municipio_ibge = ANY(%s)""", (municipios,))
        c.execute("""INSERT INTO gold.chuva_celula_dia (celula_id, data, chuva_mm, n_estacoes, dist_media_km)
                     SELECT celula_id, data, chuva_mm, n_estacoes, dist_media_km FROM gold.chuva_celula_dia_carga""")
        c.execute("TRUNCATE gold.chuva_celula_dia_carga")
    return n
