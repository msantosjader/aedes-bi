"""Distritos sanitários e bairros do município, a partir dos shapefiles da GEVACZ."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import sys
import zipfile
from dataclasses import dataclass
from pathlib import Path

import shapefile

from .comum import conectar, salvar_bronze

FONTE = "gevacz_territorio"
RECIFE = "2611606"
ARQUIVO_DISTRITOS = "BASE_RECIFE_DISTRITOSt"
ARQUIVO_BAIRROS = "Distrito_Sanitário 24-09-14"
ARQUIVO_NOMES = Path(__file__).parent / "dados" / "bairros_exibicao.csv"
ROMANOS = ("I", "II", "III", "IV", "V", "VI", "VII", "VIII")
TOTAL_DISTRITOS = 8
TOTAL_BAIRROS = 94
EXTENSOES = (".shp", ".shx", ".dbf", ".prj", ".cpg")


@dataclass(frozen=True)
class Camada:
    nome: str
    srid: int
    registros: list[tuple[dict, str]]
    arquivos: dict[str, bytes]


def srid_do_prj(prj: str) -> int:
    if "SIRGAS_2000_UTM_Zone_25S" in prj:
        return 31985
    if "Web_Mercator" in prj:
        return 3857
    raise ValueError("Projeção não reconhecida no arquivo .prj")


def codificacao(cpg: str) -> str:
    texto = cpg.strip().upper()
    if "1252" in texto:
        return "cp1252"
    if "UTF" in texto or not texto:
        return "utf-8"
    raise ValueError(f"Codificação não reconhecida: {cpg!r}")


def ler_camada(pasta: Path, nome: str) -> Camada:
    arquivos = {}
    for extensao in EXTENSOES:
        caminho = pasta / f"{nome}{extensao}"
        if not caminho.is_file():
            raise FileNotFoundError(f"Arquivo ausente: {caminho.name}")
        arquivos[caminho.name] = caminho.read_bytes()
    leitor = shapefile.Reader(
        shp=io.BytesIO(arquivos[f"{nome}.shp"]),
        shx=io.BytesIO(arquivos[f"{nome}.shx"]),
        dbf=io.BytesIO(arquivos[f"{nome}.dbf"]),
        encoding=codificacao(arquivos[f"{nome}.cpg"].decode("ascii")),
    )
    try:
        registros = [(item.record.as_dict(), json.dumps(item.shape.__geo_interface__))
                     for item in leitor.iterShapeRecords()]
    finally:
        leitor.close()
    return Camada(nome, srid_do_prj(arquivos[f"{nome}.prj"].decode("utf-8")), registros, arquivos)


def normalizar_distritos(registros: list[tuple[dict, str]]) -> list[dict]:
    distritos = []
    for indice, (atributos, geometria) in enumerate(registros):
        codigo = str(atributos["ds"]).strip().upper()
        if codigo not in ROMANOS:
            raise ValueError(f"Distrito inválido no registro {indice}: {codigo!r}")
        if int(atributos["crpaaacodi"]) != ROMANOS.index(codigo) + 1:
            raise ValueError(f"Código do distrito diverge no registro {indice}")
        distritos.append({"codigo": codigo, "nome": f"DS {codigo}", "geom": geometria,
                          "fonte_registro": f"{ARQUIVO_DISTRITOS}.shp#{indice}"})
    if len({d["codigo"] for d in distritos}) != len(distritos):
        raise ValueError("Distrito repetido no shapefile")
    return distritos


def normalizar_bairros(registros: list[tuple[dict, str]]) -> list[dict]:
    bairros = []
    for indice, (atributos, geometria) in enumerate(registros):
        numero = int(atributos["CRPAAACODI"])
        if not 1 <= numero <= len(ROMANOS):
            raise ValueError(f"Distrito inválido no bairro do registro {indice}")
        nome = str(atributos["EBAIRRNOME"]).strip()
        if not nome:
            raise ValueError(f"Bairro sem nome no registro {indice}")
        bairros.append({"codigo": str(int(atributos["CBAIRRCODI"])), "nome": nome,
                        "distrito": ROMANOS[numero - 1], "geom": geometria,
                        "fonte_registro": f"{ARQUIVO_BAIRROS}.shp#{indice}"})
    if len({b["codigo"] for b in bairros}) != len(bairros):
        raise ValueError("Código de bairro repetido no shapefile")
    return bairros


def empacotar(camadas: tuple[Camada, ...]) -> bytes:
    """Gera o mesmo pacote para os mesmos arquivos, para reaproveitar o original."""
    saida = io.BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as pacote:
        for nome, conteudo in sorted((n, c) for camada in camadas for n, c in camada.arquivos.items()):
            info = zipfile.ZipInfo(nome, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            pacote.writestr(info, conteudo)
    return saida.getvalue()


def _gravar(cur, municipio: str, ingestao_id: int, distritos: list[dict], bairros: list[dict],
            srid_distritos: int, srid_bairros: int) -> None:
    recorte = """ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Intersection(
                   ST_MakeValid(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(%(geom)s), %(srid)s), 4326)),
                   (SELECT ST_MakeValid(geom) FROM ref.limite WHERE id = %(municipio)s))), 3))"""
    for distrito in distritos:
        cur.execute(f"""
            WITH g AS (SELECT {recorte} AS geom)
            INSERT INTO ref.distrito_sanitario
              (municipio_ibge, codigo, nome, area_km2, geom, ingestao_id, fonte_registro)
            SELECT %(municipio)s, %(codigo)s, %(nome)s, ST_Area(ST_Transform(g.geom, 31985)) / 1e6,
                   g.geom, %(ingestao)s, %(fonte_registro)s
            FROM g
            ON CONFLICT (municipio_ibge, codigo) DO UPDATE SET
              nome = EXCLUDED.nome, area_km2 = EXCLUDED.area_km2, geom = EXCLUDED.geom,
              ingestao_id = EXCLUDED.ingestao_id, fonte_registro = EXCLUDED.fonte_registro,
              atualizado_em = now()""",
                    {**distrito, "municipio": municipio, "srid": srid_distritos, "ingestao": ingestao_id})
    for bairro in bairros:
        cur.execute(f"""
            WITH g AS (SELECT {recorte} AS geom)
            INSERT INTO ref.bairro
              (municipio_ibge, codigo, nome, distrito_id, area_km2, geom, ingestao_id, fonte_registro)
            SELECT %(municipio)s, %(codigo)s, %(nome)s, d.id, ST_Area(ST_Transform(g.geom, 31985)) / 1e6,
                   g.geom, %(ingestao)s, %(fonte_registro)s
            FROM g JOIN ref.distrito_sanitario d
              ON d.municipio_ibge = %(municipio)s AND d.codigo = %(distrito)s
            ON CONFLICT (municipio_ibge, codigo) DO UPDATE SET
              nome = EXCLUDED.nome, distrito_id = EXCLUDED.distrito_id, area_km2 = EXCLUDED.area_km2,
              geom = EXCLUDED.geom, ingestao_id = EXCLUDED.ingestao_id,
              fonte_registro = EXCLUDED.fonte_registro, atualizado_em = now()""",
                    {**bairro, "municipio": municipio, "srid": srid_bairros, "ingestao": ingestao_id})


def _aplicar_nomes_exibicao(cur, municipio: str) -> None:
    """Os nomes com acento ficam versionados, para a reconstrução do zero não os perder."""
    if municipio != RECIFE:
        return
    with ARQUIVO_NOMES.open(encoding="utf-8", newline="") as f:
        nomes = [(l["exibicao"], municipio, l["fonte"]) for l in csv.DictReader(f)]
    cur.executemany("UPDATE ref.bairro SET nome_exibicao=%s WHERE municipio_ibge=%s AND translate(nome, '-', ' ')=%s", nomes)
    faltam = cur.execute("SELECT count(*) FROM ref.bairro WHERE municipio_ibge=%s AND nome_exibicao IS NULL", (municipio,)).fetchone()[0]
    if faltam:
        raise ValueError(f"{faltam} bairros sem nome de exibição")


def _validar(cur, municipio: str) -> dict:
    n_distritos, area_distritos = cur.execute(
        "SELECT count(*), sum(area_km2) FROM ref.distrito_sanitario WHERE municipio_ibge=%s", (municipio,)).fetchone()
    n_bairros, area_bairros = cur.execute(
        "SELECT count(*), sum(area_km2) FROM ref.bairro WHERE municipio_ibge=%s", (municipio,)).fetchone()
    if (n_distritos, n_bairros) != (TOTAL_DISTRITOS, TOTAL_BAIRROS):
        raise ValueError(f"Esperados {TOTAL_DISTRITOS} distritos e {TOTAL_BAIRROS} bairros; vieram {n_distritos} e {n_bairros}")
    fora = cur.execute("""
        SELECT count(*) FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
        WHERE b.municipio_ibge = %s
          AND ST_Area(ST_Intersection(ST_Transform(b.geom, 31985), ST_Transform(d.geom, 31985))) / 1e6 < b.area_km2 * 0.9""",
                       (municipio,)).fetchone()[0]
    if fora:
        raise ValueError(f"{fora} bairros não estão no distrito informado")
    hexagonos, cobertos, maior_erro, menor_cobertura = cur.execute("""
        WITH soma AS (
          SELECT celula_id, sum(fracao) AS fracao, sum(h.area_km2) AS coberta
          FROM ref.hexagono_distrito h GROUP BY 1
        )
        SELECT count(*), count(s.celula_id), COALESCE(max(abs(s.fracao - 1)), 1),
               min(s.coberta / g.area_km2)
        FROM ref.grade_chuva g LEFT JOIN soma s ON s.celula_id = g.id
        WHERE g.municipio_ibge = %s""", (municipio,)).fetchone()
    if hexagonos != cobertos or maior_erro > 1e-9:
        raise ValueError(f"Hexágonos sem relação completa: {cobertos} de {hexagonos}, erro {maior_erro}")
    um, varios = cur.execute("""
        WITH n AS (
          SELECT h.celula_id, count(*) AS distritos
          FROM ref.hexagono_distrito h JOIN ref.grade_chuva g ON g.id = h.celula_id
          WHERE g.municipio_ibge = %s GROUP BY 1
        ) SELECT count(*) FILTER (WHERE distritos = 1), count(*) FILTER (WHERE distritos > 1) FROM n""",
                             (municipio,)).fetchone()
    return {"distritos": n_distritos, "bairros": n_bairros, "hexagonos": hexagonos,
            "hexagonos_um_distrito": um, "hexagonos_mais_distritos": varios,
            "area_distritos_km2": round(area_distritos, 2), "area_bairros_km2": round(area_bairros, 2),
            "menor_cobertura_hexagono": round(menor_cobertura, 4)}


def carregar(pasta: str | Path, municipio: str = RECIFE) -> dict:
    """Guarda o original e publica tudo em uma transação. Pode ser repetido sem duplicar."""
    pasta = Path(pasta)
    camada_distritos = ler_camada(pasta, ARQUIVO_DISTRITOS)
    camada_bairros = ler_camada(pasta, ARQUIVO_BAIRROS)
    distritos = normalizar_distritos(camada_distritos.registros)
    bairros = normalizar_bairros(camada_bairros.registros)
    if (len(distritos), len(bairros)) != (TOTAL_DISTRITOS, TOTAL_BAIRROS):
        raise ValueError("Quantidade inesperada de distritos ou bairros nos arquivos")
    pacote = empacotar((camada_distritos, camada_bairros))
    sha = hashlib.sha256(pacote).hexdigest()
    with conectar() as c:
        ingestao_id = c.execute("INSERT INTO ops.ingestao (fonte, fluxo) VALUES (%s, 'territorio') RETURNING id",
                                (FONTE,)).fetchone()[0]
        anterior = c.execute("""SELECT objeto_bronze FROM ops.ingestao
                                WHERE fonte=%s AND sha256=%s AND status='sucesso' AND objeto_bronze IS NOT NULL
                                ORDER BY id DESC LIMIT 1""", (FONTE, sha)).fetchone()
    try:
        objeto = anterior[0] if anterior else salvar_bronze(FONTE, "distritos_bairros_recife.zip", pacote)[0]
        with conectar() as c, c.cursor() as cur:
            cur.execute("UPDATE ops.ingestao SET objeto_bronze=%s, sha256=%s, bytes=%s WHERE id=%s",
                        (objeto, sha, len(pacote), ingestao_id))
            _gravar(cur, municipio, ingestao_id, distritos, bairros, camada_distritos.srid, camada_bairros.srid)
            _aplicar_nomes_exibicao(cur, municipio)
            cur.execute("SELECT ref.atualizar_hexagono_distrito(%s)", (municipio,))
            relacoes = cur.execute("SELECT ref.atualizar_relacoes_bairro(%s)", (municipio,)).fetchone()[0]
            if relacoes["hexagonos_sem_bairro"] or relacoes["maior_erro"] > 1e-9:
                raise ValueError(f"Relações com bairros incompletas: {relacoes}")
            resultado = _validar(cur, municipio)
            cur.execute("""UPDATE ops.ingestao SET status='sucesso', linhas_lidas=%s, linhas_gravadas=%s,
                           finalizado_em=now() WHERE id=%s""",
                        (len(distritos) + len(bairros), len(distritos) + len(bairros), ingestao_id))
    except Exception as erro:
        with conectar() as c:
            c.execute("UPDATE ops.ingestao SET status='falha', erro=%s, finalizado_em=now() WHERE id=%s",
                      (str(erro)[:2000], ingestao_id))
        raise
    return {**resultado, "objeto": objeto, "sha256": sha, "reaproveitou_original": bool(anterior)}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Uso: python -m aedes.territorio <pasta dos shapefiles>")
    print(json.dumps(carregar(sys.argv[1]), ensure_ascii=False, indent=2))
