"""Conexões, camada bronze e rastreio de ingestões."""
from __future__ import annotations

import gzip
import hashlib
import os
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime
from zoneinfo import ZoneInfo

import boto3
import psycopg
from botocore.client import Config
from botocore.exceptions import ClientError
from psycopg.types.json import Jsonb

TZ = ZoneInfo("America/Recife")
USER_AGENT = "aedes-bi-etl/1.0"
BUCKET = os.environ.get("S3_BUCKET", "aedes-lake")


def agora() -> datetime:
    return datetime.now(TZ).replace(microsecond=0)


def hoje() -> date:
    return agora().date()


def conectar() -> psycopg.Connection:
    return psycopg.connect(
        host=os.environ.get("POSTGRES_HOST", "db"),
        port=int(os.environ.get("POSTGRES_PORT", "5432")),
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
    )


def parametros_fonte(fonte: str, ativos: bool = True) -> dict[str, dict]:
    """Municípios atendidos por uma fonte, com os parâmetros que o adaptador precisa."""
    with conectar() as c:
        linhas = c.execute("SELECT municipio_ibge, parametros FROM ref.fonte_municipio WHERE fonte_id=%s AND (ativo OR NOT %s)", (fonte, ativos)).fetchall()
    return {m: p for m, p in linhas}


def s3():
    return boto3.client(
        "s3",
        endpoint_url=os.environ.get("S3_ENDPOINT", "http://rustfs:9000"),
        aws_access_key_id=os.environ["S3_ACCESS_KEY"],
        aws_secret_access_key=os.environ["S3_SECRET_KEY"],
        region_name="us-east-1",
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def salvar_bronze(fonte: str, nome: str, conteudo: bytes) -> tuple[str, str]:
    """Grava a resposta original, comprimida, com chave única. Retorna (chave, sha256)."""
    cliente = s3()
    try:
        cliente.head_bucket(Bucket=BUCKET)
    except ClientError:
        cliente.create_bucket(Bucket=BUCKET)
    t = agora()
    sha = hashlib.sha256(conteudo).hexdigest()
    chave = f"bronze/{fonte}/{t:%Y}/{t:%m}/{t:%Y%m%dT%H%M%S}_{sha[:10]}_{nome}.gz"
    cliente.put_object(Bucket=BUCKET, Key=chave, Body=gzip.compress(conteudo), ContentEncoding="gzip")
    return chave, sha


@dataclass
class Ingestao:
    id: int
    fonte: str
    lidas: int = 0
    gravadas: int = 0
    objeto: str | None = None
    sha: str | None = None
    bytes: int | None = None
    ultimo_dado: datetime | date | None = None

    def bronze(self, nome: str, conteudo: bytes) -> None:
        self.objeto, self.sha = salvar_bronze(self.fonte, nome, conteudo)
        self.bytes = len(conteudo)
        with conectar() as c:
            c.execute("UPDATE ops.ingestao SET objeto_bronze=%s, sha256=%s, bytes=%s WHERE id=%s",
                      (self.objeto, self.sha, self.bytes, self.id))


@contextmanager
def ingestao(fonte: str, fluxo: str, janela_ini=None, janela_fim=None):
    """Registra início, fim e falha. A falha fica salva mesmo com rollback dos dados."""
    with conectar() as c:
        iid = c.execute("INSERT INTO ops.ingestao (fonte, fluxo, janela_ini, janela_fim) VALUES (%s,%s,%s,%s) RETURNING id",
                        (fonte, fluxo, janela_ini, janela_fim)).fetchone()[0]
    ing = Ingestao(iid, fonte)
    try:
        yield ing
    except Exception as e:
        with conectar() as c:
            c.execute("UPDATE ops.ingestao SET status='falha', erro=%s, finalizado_em=now() WHERE id=%s", (str(e)[:2000], iid))
            c.execute("""INSERT INTO ops.fonte_status (fonte, ultima_falha, detalhe) VALUES (%s, now(), %s)
                         ON CONFLICT (fonte) DO UPDATE SET ultima_falha=now(), detalhe=EXCLUDED.detalhe""",
                      (fonte, Jsonb({"erro": str(e)[:500]})))
        raise
    with conectar() as c:
        c.execute("UPDATE ops.ingestao SET status='sucesso', linhas_lidas=%s, linhas_gravadas=%s, finalizado_em=now() WHERE id=%s",
                  (ing.lidas, ing.gravadas, iid))
        c.execute("""INSERT INTO ops.fonte_status (fonte, ultimo_sucesso, ultimo_dado, detalhe) VALUES (%s, now(), %s, %s)
                     ON CONFLICT (fonte) DO UPDATE SET ultimo_sucesso=now(),
                       ultimo_dado=GREATEST(ops.fonte_status.ultimo_dado, EXCLUDED.ultimo_dado), detalhe=EXCLUDED.detalhe""",
                  (fonte, ing.ultimo_dado, Jsonb({"lidas": ing.lidas, "gravadas": ing.gravadas})))
