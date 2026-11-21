"""Calendário versionado dos ciclos de ovitrampas."""
from __future__ import annotations

import csv
import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from psycopg.types.json import Jsonb

from .comum import conectar, hoje

RECIFE = "2611606"
ARQUIVO = Path(__file__).with_name("dados") / "calendario_ciclos.csv"
CICLOS_POR_ANO = 24
ULTIMO_CICLO_RECEBIDO = {2024: 24, 2025: 24, 2026: 12}
STATUS_AUTOMATICOS = ("planejado", "aguardando_dados", "historico")
FONTES_INSTALACAO = {"oficial", "coleta_ciclo_anterior", "estimada_15_dias"}
FONTES_COLETA = {"oficial", "mediana_coletas", "estimada_15_dias"}


@dataclass(frozen=True)
class Ciclo:
    ano: int
    numero: int
    instalacao: date
    coleta: date
    fonte_instalacao: str
    fonte_coleta: str


def ler_calendario(arquivo: Path = ARQUIVO) -> list[Ciclo]:
    with arquivo.open(encoding="utf-8", newline="") as f:
        return [Ciclo(int(l["ano"]), int(l["numero"]), date.fromisoformat(l["instalacao"]),
                      date.fromisoformat(l["coleta"]), l["fonte_instalacao"], l["fonte_coleta"])
                for l in csv.DictReader(f)]


def validar_calendario(ciclos: list[Ciclo]) -> None:
    ordem = sorted(ciclos, key=lambda c: (c.ano, c.numero))
    if len({(c.ano, c.numero) for c in ordem}) != len(ordem):
        raise ValueError("Ciclo repetido no calendário")
    for ano in {c.ano for c in ordem}:
        numeros = [c.numero for c in ordem if c.ano == ano]
        if numeros != list(range(1, CICLOS_POR_ANO + 1)):
            raise ValueError(f"Calendário de {ano} incompleto")
    for c in ordem:
        if c.coleta <= c.instalacao:
            raise ValueError(f"Coleta antes da instalação em {c.ano}/{c.numero}")
        if c.fonte_instalacao not in FONTES_INSTALACAO or c.fonte_coleta not in FONTES_COLETA:
            raise ValueError(f"Fonte inválida em {c.ano}/{c.numero}")
    for atual, seguinte in zip(ordem, ordem[1:]):
        if atual.coleta != seguinte.instalacao:
            raise ValueError(f"Ciclos não contínuos entre {atual.ano}/{atual.numero} e {seguinte.ano}/{seguinte.numero}")


def status_inicial(ciclo: Ciclo, referencia: date) -> str:
    if ciclo.numero <= ULTIMO_CICLO_RECEBIDO.get(ciclo.ano, 0):
        return "historico"
    return "aguardando_dados" if ciclo.instalacao <= referencia else "planejado"


def carregar(municipio: str = RECIFE, referencia: date | None = None) -> dict:
    """Cria ou atualiza o calendário sem sobrescrever um ciclo já em operação."""
    ciclos = ler_calendario()
    validar_calendario(ciclos)
    referencia = referencia or hoje()
    with conectar() as c, c.cursor() as cur:
        for ciclo in ciclos:
            cur.execute("""
                INSERT INTO vig.ciclo (municipio_ibge, ano, numero, instalacao_prevista, coleta_prevista,
                                       fonte_instalacao, fonte_coleta, status, procedencia)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (municipio_ibge, ano, numero) DO UPDATE SET
                  instalacao_prevista = EXCLUDED.instalacao_prevista,
                  coleta_prevista = EXCLUDED.coleta_prevista,
                  fonte_instalacao = EXCLUDED.fonte_instalacao,
                  fonte_coleta = EXCLUDED.fonte_coleta,
                  status = CASE WHEN vig.ciclo.status = ANY(%s) THEN EXCLUDED.status ELSE vig.ciclo.status END,
                  procedencia = EXCLUDED.procedencia,
                  atualizado_em = now()
                WHERE (vig.ciclo.instalacao_prevista, vig.ciclo.coleta_prevista, vig.ciclo.fonte_instalacao,
                       vig.ciclo.fonte_coleta, vig.ciclo.procedencia)
                      IS DISTINCT FROM
                      (EXCLUDED.instalacao_prevista, EXCLUDED.coleta_prevista, EXCLUDED.fonte_instalacao,
                       EXCLUDED.fonte_coleta, EXCLUDED.procedencia)
                   OR (vig.ciclo.status = ANY(%s) AND vig.ciclo.status <> EXCLUDED.status)""",
                        (municipio, ciclo.ano, ciclo.numero, ciclo.instalacao, ciclo.coleta, ciclo.fonte_instalacao,
                         ciclo.fonte_coleta, status_inicial(ciclo, referencia),
                         Jsonb({"arquivo": "pipelines/aedes/dados/calendario_ciclos.csv"}),
                         list(STATUS_AUTOMATICOS), list(STATUS_AUTOMATICOS)))
        cur.execute("""
            INSERT INTO vig.ciclo_distrito (ciclo_id, distrito_id, status)
            SELECT c.id, d.id, c.status FROM vig.ciclo c
            JOIN ref.distrito_sanitario d ON d.municipio_ibge = c.municipio_ibge
            WHERE c.municipio_ibge = %s
            ON CONFLICT (ciclo_id, distrito_id) DO UPDATE SET status = EXCLUDED.status, atualizado_em = now()
            WHERE vig.ciclo_distrito.status = ANY(%s) AND vig.ciclo_distrito.status <> EXCLUDED.status""",
                    (municipio, list(STATUS_AUTOMATICOS)))
        por_status = dict(cur.execute("""SELECT status, count(*) FROM vig.ciclo WHERE municipio_ibge = %s
                                         GROUP BY status""", (municipio,)).fetchall())
        total = cur.execute("SELECT count(*) FROM vig.ciclo WHERE municipio_ibge=%s", (municipio,)).fetchone()[0]
        distritos = cur.execute("""SELECT count(*) FROM vig.ciclo_distrito x JOIN vig.ciclo c ON c.id = x.ciclo_id
                                   WHERE c.municipio_ibge=%s""", (municipio,)).fetchone()[0]
        if total != len(ciclos):
            raise ValueError(f"Esperados {len(ciclos)} ciclos; há {total}")
    return {"ciclos": total, "ciclos_distritos": distritos, "por_status": por_status}


if __name__ == "__main__":
    print(json.dumps(carregar(), ensure_ascii=False, indent=2))
