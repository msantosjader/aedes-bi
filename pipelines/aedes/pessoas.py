"""Normaliza nome e matrícula das planilhas sem unificar pessoas por suposição."""
from __future__ import annotations

import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from difflib import SequenceMatcher

SEM_MATRICULA = {"SM", "NM", "NA"}
FORMATO_MATRICULA = re.compile(r"^\d{2,3}\.?\d{3}-?\d$")
FINAL_MATRICULA = re.compile(r"(\d[\d.\-\s]*\d)\s*$")
SIMILARIDADE_VARIACAO = 0.85


@dataclass(frozen=True)
class Registro:
    texto_original: str
    nome: str
    nome_normalizado: str
    matricula: str | None
    matricula_original: str | None
    problema: str | None = None


@dataclass(frozen=True)
class Alias:
    texto_original: str
    nome_normalizado: str
    matricula_original: str | None
    status: str
    motivo: str | None


@dataclass(frozen=True)
class Pessoa:
    matricula: str | None
    nome: str
    nome_normalizado: str
    aliases: tuple[Alias, ...]


def normalizar_nome(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", str(texto)).encode("ascii", "ignore").decode()
    return " ".join(re.sub(r"[^A-Za-z ]", " ", sem_acento).upper().split())


def separar(texto: str) -> Registro | None:
    """Separa `NOME/99.999-9`. Matrícula fora do padrão não é corrigida."""
    original = re.sub(r"\s+", " ", str(texto or "")).strip()
    if not original or original.lower() == "nan":
        return None
    achado = FINAL_MATRICULA.search(original)
    bruta = achado.group(1).strip() if achado else None
    corpo = original[:achado.start()] if achado else original
    partes = [p.strip() for p in corpo.split("/")]
    while len(partes) > 1 and normalizar_nome(partes[-1]).replace(" ", "") in {"S", "N", "M", "A", *SEM_MATRICULA, ""}:
        partes.pop()
    nome = " ".join(p for p in partes if p).strip(" .-")
    normalizado = normalizar_nome(nome)
    if not normalizado:
        return None
    if bruta is None:
        return Registro(original, nome, normalizado, None, None, "sem_matricula")
    compacta = re.sub(r"\s+", "", bruta)
    compacta = re.sub(r"-+", "-", compacta)
    digitos = re.sub(r"\D", "", compacta)
    if not FORMATO_MATRICULA.fullmatch(compacta) or len(digitos) not in (6, 7):
        return Registro(original, nome, normalizado, None, bruta, "matricula_fora_do_padrao")
    return Registro(original, nome, normalizado, digitos, bruta)


def nomes_compativeis(a: str, b: str) -> bool:
    """Indica variação provável de escrita, sem confirmar que é a mesma pessoa."""
    pa, pb = a.split(), b.split()
    if not pa or not pb:
        return False
    menor, maior = sorted((pa, pb), key=len)
    if len(menor) >= 2 and all(any(p == q or (len(p) == 1 and q.startswith(p)) for q in maior) for p in menor):
        return True
    return SequenceMatcher(None, a, b).ratio() >= SIMILARIDADE_VARIACAO


def nome_contido(curto: str, completo: str) -> bool:
    return set(curto.split()) <= set(completo.split())


def _nome_canonico(registros: list[Registro]) -> Registro:
    """Parte da grafia mais frequente e prefere a versão mais completa desse mesmo nome."""
    frequencia = Counter(r.nome_normalizado for r in registros)
    base = min(registros, key=lambda r: (-frequencia[r.nome_normalizado], -len(r.nome_normalizado), r.nome_normalizado, r.texto_original))
    completos = [r for r in registros if nome_contido(base.nome_normalizado, r.nome_normalizado)]
    return min(completos, key=lambda r: (-len(r.nome_normalizado.split()), -frequencia[r.nome_normalizado], r.nome_normalizado, r.texto_original))


def consolidar(textos) -> list[Pessoa]:
    """Agrupa por matrícula válida. Sem matrícula, agrupa apenas nomes idênticos e pede revisão."""
    registros = [r for r in map(separar, textos) if r]
    grupos: dict[tuple[str, str], list[Registro]] = defaultdict(list)
    for r in registros:
        grupos[("matricula", r.matricula) if r.matricula else ("nome", r.nome_normalizado)].append(r)
    pessoas = []
    for (tipo, _), itens in sorted(grupos.items()):
        canonico = _nome_canonico(itens)
        aliases = {}
        for r in itens:
            if r.texto_original in aliases:
                continue
            if tipo == "nome":
                status, motivo = "revisar", r.problema
            elif r.nome_normalizado == canonico.nome_normalizado:
                status, motivo = "automatico", None
            elif nome_contido(r.nome_normalizado, canonico.nome_normalizado):
                status, motivo = "automatico", "nome_abreviado"
            elif nomes_compativeis(r.nome_normalizado, canonico.nome_normalizado):
                status, motivo = "revisar", "variacao_nome"
            else:
                status, motivo = "revisar", "nome_divergente"
            aliases[r.texto_original] = Alias(r.texto_original, r.nome_normalizado, r.matricula_original, status, motivo)
        pessoas.append(Pessoa(canonico.matricula, canonico.nome, canonico.nome_normalizado,
                              tuple(aliases[k] for k in sorted(aliases))))
    return pessoas
