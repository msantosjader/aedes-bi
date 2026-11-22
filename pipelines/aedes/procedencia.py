"""Registro das execuções e dos arquivos usados pelo ETL da GEVACZ."""
from __future__ import annotations

import hashlib
import os
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path

from psycopg.types.json import Jsonb

from .comum import conectar

VERSAO_REGRAS = "4"
ARQUIVO_VERSAO = Path("/etc/aedes-versao")


def versao_codigo() -> str:
    """Usa a versão informada na execução e, sem ela, a gravada na imagem."""
    informada = os.environ.get("AEDES_VERSAO", "").strip()
    if informada:
        return informada
    try:
        return ARQUIVO_VERSAO.read_text(encoding="utf-8").strip() or "desconhecida"
    except OSError:
        return "desconhecida"


def sha256_arquivo(caminho: str | Path) -> str:
    resumo = hashlib.sha256()
    with Path(caminho).open("rb") as arquivo:
        for bloco in iter(lambda: arquivo.read(1024 * 1024), b""):
            resumo.update(bloco)
    return resumo.hexdigest()


def _flow_run_id() -> str | None:
    try:
        from prefect.runtime import flow_run
        return str(flow_run.id) if flow_run.id else None
    except Exception:
        return None


@dataclass
class Processamento:
    id: int
    totais: dict = field(default_factory=dict)


@contextmanager
def processamento(fluxo: str, modo: str, ciclo_id: int | None = None, versao_ciclo: int | None = None,
                  insumos: dict | None = None, versao_regras: str = VERSAO_REGRAS):
    """Abre a execução em conexão própria, para a falha ficar salva mesmo com rollback dos dados."""
    if modo != "simulacao" and versao_codigo() == "desconhecida":
        raise ValueError("Versão do código desconhecida. Reconstrua a imagem dos workers antes de gravar dados reais")
    with conectar() as c:
        pid = c.execute("""
            INSERT INTO vig.processamento
              (fluxo, flow_run_id, modo, versao_codigo, versao_regras, ciclo_id, versao_ciclo, insumos)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
                        (fluxo, _flow_run_id(), modo, versao_codigo(), versao_regras, ciclo_id, versao_ciclo,
                         Jsonb(insumos or {}))).fetchone()[0]
    atual = Processamento(pid)
    try:
        yield atual
    except Exception as erro:
        with conectar() as c:
            c.execute("""UPDATE vig.processamento SET status='falha', erro=%s, totais=%s, finalizado_em=now()
                         WHERE id=%s""", (str(erro)[:2000] or type(erro).__name__, Jsonb(atual.totais), pid))
        raise
    with conectar() as c:
        c.execute("UPDATE vig.processamento SET status='sucesso', totais=%s, finalizado_em=now() WHERE id=%s",
                  (Jsonb(atual.totais), pid))


def registrar_arquivo(cur, caminho_original: str, objeto: str, sha256: str, bytes_: int, tipo: str,
                      ano: int | None = None) -> int:
    """Registra uma vez cada conteúdo em cada caminho."""
    return cur.execute("""
        INSERT INTO stg.gevacz_arquivo (caminho_original, objeto, sha256, bytes, tipo, ano)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (sha256, caminho_original) DO UPDATE SET caminho_original = EXCLUDED.caminho_original
        RETURNING id""", (caminho_original, objeto, sha256, bytes_, tipo, ano)).fetchone()[0]
