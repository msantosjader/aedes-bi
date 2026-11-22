"""Publica os indicadores de ovitrampas por palheta, de forma atômica e validada."""
from __future__ import annotations

import argparse
import json

from .comum import conectar
from .procedencia import processamento

TRAVA_PUBLICACAO = 748201
COLUNAS = ("palheta_id, municipio_ibge, ciclo_id, ano, ciclo, armadilha_id, codigo, distrito_id, bairro_id, data_coleta, "
           "confianca_data, situacao, recuperada, versao_leitura, n_ovos, examinada, positiva, ovos_indicador, motivo_fora")
TOTAIS = """SELECT ano, count(*), count(*) FILTER (WHERE examinada), count(*) FILTER (WHERE positiva),
                   COALESCE(sum(ovos_indicador), 0)::bigint, count(n_ovos)
            FROM {tabela} GROUP BY ano ORDER BY ano"""
ESPERADO = """SELECT c.ano, count(*), count(*) FILTER (WHERE p.examinada), count(*) FILTER (WHERE p.positiva),
                     COALESCE(sum(p.n_ovos) FILTER (WHERE p.examinada), 0)::bigint, count(p.n_ovos)
              FROM vig.palheta_indicador p JOIN vig.ciclo c ON c.id = p.ciclo_id GROUP BY c.ano ORDER BY c.ano"""


def divergencias(calculado: list[tuple], esperado: list[tuple], publicadas: int) -> list[str]:
    """Bloqueia a publicação se a carga não fechar com as leituras ou encolher demais."""
    erros = []
    if not calculado:
        erros.append("carga vazia")
    if calculado != esperado:
        erros.append("totais por ano diferem de vig.palheta_indicador")
    total = sum(l[1] for l in calculado)
    if total < 0.9 * publicadas:
        erros.append(f"carga com {total} palhetas contra {publicadas} publicadas")
    return erros


def resumir(linhas: list[tuple]) -> dict:
    saida = {}
    for ano, palhetas, examinadas, positivas, ovos, com_contagem in linhas:
        saida[str(ano)] = {"palhetas": palhetas, "examinadas": examinadas, "positivas": positivas, "ovos": ovos,
                           "leituras_guardadas": com_contagem, "recuperadas_com_contagem": com_contagem - examinadas,
                           "ipo": round(positivas * 100 / examinadas, 2) if examinadas else None,
                           "ido": round(ovos / positivas, 2) if positivas else None,
                           "idv": round(ovos / examinadas, 2) if examinadas else None}
    return saida


def executar(modo: str = "simulacao") -> dict:
    """Em simulação calcula, valida e desfaz. Em reprocessamento, publica."""
    if modo not in ("simulacao", "reprocessamento"):
        raise ValueError("Modo deve ser simulacao ou reprocessamento")
    with processamento("ovt-gold", modo) as p:
        conexao = conectar()
        try:
            cur = conexao.cursor()
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (TRAVA_PUBLICACAO,))
            cur.execute("TRUNCATE gold.ovt_palheta_ciclo_carga")
            cur.execute(f"""INSERT INTO gold.ovt_palheta_ciclo_carga ({COLUNAS}, processamento_id)
                            SELECT {COLUNAS}, %s FROM gold.v_ovt_palheta_origem""", (p.id,))
            calculado = cur.execute(TOTAIS.format(tabela="gold.ovt_palheta_ciclo_carga")).fetchall()
            esperado = cur.execute(ESPERADO).fetchall()
            publicadas = cur.execute("SELECT count(*) FROM gold.ovt_palheta_ciclo").fetchone()[0]
            erros = divergencias(calculado, esperado, publicadas)
            if erros:
                raise ValueError(f"Publicação rejeitada: {erros}")
            motivos = dict(cur.execute("""SELECT COALESCE(motivo_fora, 'examinada'), count(*)
                                          FROM gold.ovt_palheta_ciclo_carga GROUP BY 1""").fetchall())
            cur.execute("DELETE FROM gold.ovt_palheta_ciclo")
            cur.execute(f"""INSERT INTO gold.ovt_palheta_ciclo ({COLUNAS}, processamento_id)
                            SELECT {COLUNAS}, processamento_id FROM gold.ovt_palheta_ciclo_carga""")
            cur.execute("TRUNCATE gold.ovt_palheta_ciclo_carga")
            if modo == "simulacao":
                conexao.rollback()
            else:
                conexao.commit()
        except Exception:
            conexao.rollback()
            raise
        finally:
            conexao.close()
        resultado = {"palhetas": sum(l[1] for l in calculado), "por_ano": resumir(calculado), "motivos": motivos}
        p.totais.update(resultado)
    return {"status": "ensaio_desfeito" if modo == "simulacao" else "publicado", "processamento": p.id, **resultado}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modo", choices=("simulacao", "reprocessamento"), default="simulacao")
    print(json.dumps(executar(parser.parse_args().modo), ensure_ascii=False, indent=2))
