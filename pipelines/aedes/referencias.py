"""Cadastro e malha dos municípios de uma UF, a partir do IBGE."""
from __future__ import annotations

import json

import httpx
from psycopg.types.json import Jsonb

from .comum import USER_AGENT, conectar, ingestao

URL_MUNICIPIOS = "https://servicodados.ibge.gov.br/api/v1/localidades/estados/{uf}/municipios"
URL_MALHA = "https://servicodados.ibge.gov.br/api/v3/malhas/estados/{uf}?formato=application/vnd.geo%2Bjson&qualidade=intermediaria&intrarregiao=municipio"
SIGLAS = {"26": "PE"}


def atualizar_municipios(uf: str = "26") -> dict:
    """Mantém 'ativo' como está: a ativação acontece ao importar cada fonte."""
    with ingestao("ibge_municipios", "ibge-municipios") as ing:
        with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=120, follow_redirects=True) as h:
            r1 = h.get(URL_MUNICIPIOS.format(uf=uf)); r1.raise_for_status()
            r2 = h.get(URL_MALHA.format(uf=uf)); r2.raise_for_status()
        ing.bronze(f"municipios_{uf}.json", json.dumps({"municipios": r1.json(), "malha": r2.json()}, ensure_ascii=False).encode())
        nomes = {str(m["id"]): m["nome"] for m in r1.json()}
        malhas = {str(f["properties"]["codarea"]): json.dumps(f["geometry"]) for f in r2.json()["features"]}
        if set(nomes) != set(malhas):
            raise ValueError("cadastro e malha do IBGE têm municípios diferentes")
        ing.lidas = len(nomes)
        with conectar() as c, c.cursor() as cur:
            cur.executemany(
                """INSERT INTO ref.municipio (ibge, nome, uf, ativo, geom)
                   VALUES (%s,%s,%s,false, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)), 3)))
                   ON CONFLICT (ibge) DO UPDATE SET nome=EXCLUDED.nome, geom=COALESCE(ref.municipio.geom, EXCLUDED.geom)""",
                [(i, n, SIGLAS[uf], malhas[i]) for i, n in nomes.items()])
            cur.executemany("""INSERT INTO ref.fonte_municipio (fonte_id, municipio_ibge, ativo) VALUES ('infodengue', %s, false)
                               ON CONFLICT DO NOTHING""", [(i,) for i in nomes])
        ing.gravadas = len(nomes)
        return {"linhas": len(nomes), "gravadas": len(nomes)}


def municipios_uf(uf_sigla: str = "PE") -> list[str]:
    with conectar() as c:
        return [r[0] for r in c.execute("SELECT ibge FROM ref.municipio WHERE uf=%s ORDER BY 1", (uf_sigla,))]


def ativar_fonte(fonte: str, municipios: tuple[str, ...]) -> None:
    """Inclui os municípios importados com sucesso na atualização recorrente da fonte."""
    def parametros(m: str) -> dict:
        return {"apac": {"prefixo_estacao": m[:6]}, "compesa": {"fracao_minima": 0.05},
                "openmeteo": {"modelo": "ecmwf_ifs"}}.get(fonte, {})
    with conectar() as c, c.cursor() as cur:
        cur.executemany("""INSERT INTO ref.fonte_municipio (fonte_id, municipio_ibge, ativo, parametros) VALUES (%s,%s,true,%s)
                           ON CONFLICT (fonte_id, municipio_ibge) DO UPDATE SET ativo=true,
                             parametros = EXCLUDED.parametros || ref.fonte_municipio.parametros""",
                        [(fonte, m, Jsonb(parametros(m))) for m in municipios])
