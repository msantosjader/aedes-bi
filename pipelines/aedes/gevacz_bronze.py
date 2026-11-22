"""Guarda os arquivos originais da GEVACZ no object storage, sem alterar seu conteúdo."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path

from botocore.exceptions import ClientError

from .comum import BUCKET, conectar, s3
from .procedencia import processamento, registrar_arquivo, sha256_arquivo

PREFIXO = "bronze/gevacz"
EXTENSOES_SHAPEFILE = {".shp", ".shx", ".dbf", ".prj", ".cpg", ".sbn", ".sbx", ".xml"}
EXTENSOES_PLANILHA = {".xls", ".xlsx", ".ods"}
EXTENSOES_ACEITAS = EXTENSOES_SHAPEFILE | EXTENSOES_PLANILHA | {".pdf", ".rar"}


@dataclass(frozen=True)
class Item:
    caminho: str
    sha256: str
    bytes: int
    tipo: str
    ano: int | None
    objeto: str


def ignorar(nome: str) -> bool:
    minusculo = nome.lower()
    return minusculo.endswith(".lock") or nome.startswith("~$") or nome.startswith(".") or minusculo == "log"


def _sem_acento(texto: str) -> str:
    return unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().upper()


def classificar(caminho: str) -> tuple[str, int | None]:
    extensao = Path(caminho).suffix.lower()
    if extensao not in EXTENSOES_ACEITAS:
        raise ValueError(f"Extensão não prevista: {caminho}")
    texto = _sem_acento(caminho)
    achado = re.search(r"OVITRAMPAS (20\d{2})", texto)
    ano = int(achado.group(1)) if achado else None
    nome = _sem_acento(Path(caminho).name)
    if extensao == ".pdf":
        return "documento", None
    if extensao == ".rar":
        return "outro", None
    if extensao in EXTENSOES_SHAPEFILE:
        return "shapefile", ano
    if nome.startswith("CONSOLIDADOS"):
        return "consolidado", ano
    if nome.startswith("GEORREFERENCIAMENTO"):
        return "georreferenciamento", 2026
    if "TOTAL DE EDL" in nome or "ESTACOES DISSEMINADORAS" in texto:
        return "edl", None
    if ano:
        return "planilha_ovt", ano
    raise ValueError(f"Planilha sem classificação: {caminho}")


def chave_objeto(sha256: str, caminho: str) -> str:
    return f"{PREFIXO}/originais/{sha256}{Path(caminho).suffix.lower()}"


def inventariar(pasta: str | Path) -> tuple[list[Item], list[str]]:
    raiz = Path(pasta)
    if not raiz.is_dir():
        raise FileNotFoundError(f"Pasta não encontrada: {raiz}")
    itens, ignorados = [], []
    for arquivo in sorted(p for p in raiz.rglob("*") if p.is_file()):
        caminho = arquivo.relative_to(raiz).as_posix()
        if ignorar(arquivo.name):
            ignorados.append(caminho)
            continue
        tipo, ano = classificar(caminho)
        sha = sha256_arquivo(arquivo)
        itens.append(Item(caminho, sha, arquivo.stat().st_size, tipo, ano, chave_objeto(sha, caminho)))
    return itens, ignorados


def manifesto(itens: list[Item], ignorados: list[str]) -> bytes:
    """O mesmo conjunto de arquivos sempre gera o mesmo manifesto."""
    conteudo = {
        "fonte": "GEVACZ",
        "arquivos": [asdict(i) for i in sorted(itens, key=lambda i: i.caminho)],
        "ignorados": sorted(ignorados),
    }
    return json.dumps(conteudo, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")


def garantir_privado(cliente) -> None:
    """Interrompe o envio se o bucket tiver acesso público."""
    try:
        cliente.head_bucket(Bucket=BUCKET)
    except ClientError:
        cliente.create_bucket(Bucket=BUCKET)
    try:
        politica = json.loads(cliente.get_bucket_policy(Bucket=BUCKET)["Policy"])
    except ClientError as erro:
        if erro.response["Error"]["Code"] != "NoSuchBucketPolicy":
            raise
        politica = {}
    declaracoes = politica.get("Statement", [])
    for declaracao in declaracoes if isinstance(declaracoes, list) else [declaracoes]:
        principal = declaracao.get("Principal")
        publico = principal == "*" or (isinstance(principal, dict) and "*" in json.dumps(principal))
        if declaracao.get("Effect") == "Allow" and publico:
            raise PermissionError("O bucket tem política pública")
    for concessao in cliente.get_bucket_acl(Bucket=BUCKET).get("Grants", []):
        uri = concessao.get("Grantee", {}).get("URI", "")
        if uri.endswith("/AllUsers") or uri.endswith("/AuthenticatedUsers"):
            raise PermissionError("O bucket tem ACL pública")


def _metadados(cliente, chave: str) -> dict | None:
    try:
        return cliente.head_object(Bucket=BUCKET, Key=chave)
    except ClientError as erro:
        if erro.response["Error"]["Code"] in {"404", "NoSuchKey", "NotFound"}:
            return None
        raise


def enviar_bytes(cliente, chave: str, conteudo: bytes, sha256: str) -> str:
    atual = _metadados(cliente, chave)
    if atual:
        if atual.get("Metadata", {}).get("sha256") != sha256 or atual.get("ContentLength") != len(conteudo):
            raise ValueError(f"Objeto existente com conteúdo diferente: {chave}")
        return "existente"
    cliente.put_object(Bucket=BUCKET, Key=chave, Body=conteudo, Metadata={"sha256": sha256})
    return "enviado"


def verificar(cliente, chave: str, sha256: str) -> None:
    corpo = cliente.get_object(Bucket=BUCKET, Key=chave)["Body"].read()
    if hashlib.sha256(corpo).hexdigest() != sha256:
        raise ValueError(f"Hash divergente após o envio: {chave}")


def resumo(itens: list[Item], ignorados: list[str]) -> dict:
    por_tipo: dict[str, int] = {}
    for item in itens:
        por_tipo[item.tipo] = por_tipo.get(item.tipo, 0) + 1
    unicos = {i.sha256: i.bytes for i in itens}
    return {"arquivos": len(itens), "conteudos_unicos": len(unicos), "ignorados": len(ignorados),
            "bytes_unicos": sum(unicos.values()), "por_tipo": dict(sorted(por_tipo.items()))}


def carregar(pasta: str | Path, enviar: bool = False) -> dict:
    """Por padrão só simula. Com `enviar`, grava, relê cada objeto e registra os arquivos."""
    raiz = Path(pasta)
    itens, ignorados = inventariar(raiz)
    if not itens:
        raise ValueError("Nenhum arquivo encontrado")
    conteudo_manifesto = manifesto(itens, ignorados)
    sha_manifesto = hashlib.sha256(conteudo_manifesto).hexdigest()
    chave_manifesto = f"{PREFIXO}/manifestos/{sha_manifesto}.json"
    totais = {**resumo(itens, ignorados), "manifesto": chave_manifesto}
    if not enviar:
        with processamento("gevacz-bronze", "simulacao", insumos={"manifesto": sha_manifesto}) as p:
            p.totais.update(totais)
        return {**totais, "modo": "simulacao", "processamento": p.id}

    cliente = s3()
    garantir_privado(cliente)
    with processamento("gevacz-bronze", "carga", insumos={"manifesto": sha_manifesto}) as p:
        p.totais.update(totais)
        estados = {"enviado": 0, "existente": 0}
        primeiros = {}
        for item in itens:
            primeiros.setdefault(item.sha256, item)
        for sha, item in primeiros.items():
            estados[enviar_bytes(cliente, item.objeto, (raiz / item.caminho).read_bytes(), sha)] += 1
            verificar(cliente, item.objeto, sha)
        enviar_bytes(cliente, chave_manifesto, conteudo_manifesto, sha_manifesto)
        verificar(cliente, chave_manifesto, sha_manifesto)
        with conectar() as c, c.cursor() as cur:
            for item in itens:
                registrar_arquivo(cur, item.caminho, item.objeto, item.sha256, item.bytes, item.tipo, item.ano)
        p.totais.update({"objetos_enviados": estados["enviado"], "objetos_existentes": estados["existente"]})
    return {**p.totais, "modo": "carga", "processamento": p.id}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pasta")
    parser.add_argument("--enviar", action="store_true", help="grava no object storage; sem isso, apenas simula")
    args = parser.parse_args()
    print(json.dumps(carregar(args.pasta, args.enviar), ensure_ascii=False, indent=2))
