"""Comparação opt-in do PySpark com a função SQL no banco local."""
import os
import unittest
from datetime import timedelta

from aedes import motores
from aedes.comum import conectar, hoje


@unittest.skipUnless(os.getenv("RUN_COMPESA_PARITY") == "1", "requer RUN_COMPESA_PARITY=1 e banco de desenvolvimento")
class TestParidadeAbastecimentoDB(unittest.TestCase):
    def test_compesa_spark_igual_postgres_e_restaura_gold(self):
        completo = os.getenv("COMPESA_PARITY_ALL_AREAS") == "1"
        with conectar() as c:
            if completo:
                areas = [r[0] for r in c.execute("""
                    SELECT DISTINCT area_id FROM silver.abastecimento_captura ORDER BY area_id
                    """).fetchall()]
                municipios = tuple(r[0] for r in c.execute("""
                    SELECT DISTINCT municipio_ibge FROM ref.area_abastecimento WHERE area_id=ANY(%s) ORDER BY 1
                    """, (areas,)).fetchall())
                inicio, fim = hoje() - timedelta(days=1), hoje() + timedelta(days=1)
            else:
                area, municipio = c.execute("""
                    SELECT a.area_id, a.municipio_ibge FROM ref.area_abastecimento a
                    WHERE EXISTS (SELECT 1 FROM silver.abastecimento_captura x WHERE x.area_id=a.area_id)
                    ORDER BY a.municipio_ibge, a.area_id LIMIT 1
                    """).fetchone()
                areas, municipios = [area], (municipio,)
                inicio, fim = hoje() - timedelta(days=1), hoje() + timedelta(days=1)
            anteriores = c.execute("""SELECT area_id, data, horas_agua, manutencao, natureza, status, situacao,
                                             ultimo_dia, ultimo_horas, atualizado_em
                                      FROM gold.abastecimento_area_dia
                                      WHERE area_id=ANY(%s) AND data BETWEEN %s AND %s ORDER BY area_id, data""",
                                   (areas, inicio, fim)).fetchall()
        with conectar() as c:
            c.execute("SELECT gold.atualizar_abastecimento(%s, %s, %s)", (inicio, fim, areas))
            esperado = c.execute("""SELECT area_id, data, horas_agua, manutencao, natureza, status, situacao,
                                          ultimo_dia, ultimo_horas
                                   FROM gold.abastecimento_area_dia
                                   WHERE area_id=ANY(%s) AND data BETWEEN %s AND %s ORDER BY area_id, data""",
                                 (areas, inicio, fim)).fetchall()
            c.rollback()
        try:
            motores.executar_local("abastecimento_gold", "spark", motores.Escopo(municipios),
                                   inicio=inicio, fim=fim, areas=areas)
            with conectar() as c:
                atual = c.execute("""SELECT area_id, data, horas_agua, manutencao, natureza, status, situacao,
                                            ultimo_dia, ultimo_horas
                                     FROM gold.abastecimento_area_dia
                                     WHERE area_id=ANY(%s) AND data BETWEEN %s AND %s ORDER BY area_id, data""",
                                  (areas, inicio, fim)).fetchall()
            if atual != esperado:
                diferenca = next((i, a, e) for i, (a, e) in enumerate(zip(atual, esperado)) if a != e)
                idx, linha_spark, linha_pg = diferenca
                area_dif, dia_dif = linha_pg[:2]
                with conectar() as c:
                    eventos = c.execute("""SELECT tipo, inicio, fim, colapso, natureza
                                             FROM silver.v_abastecimento_evento
                                             WHERE area_id=%s AND inicio < %s::timestamp + interval '1 day'
                                               AND fim > %s::timestamp ORDER BY inicio, fim""",
                                         (area_dif, dia_dif, dia_dif)).fetchall()
                self.fail(f"Paridade divergente na linha {idx}: Spark={linha_spark}, Postgres={linha_pg}; eventos={eventos}")
        finally:
            with conectar() as c:
                c.execute("DELETE FROM gold.abastecimento_area_dia WHERE area_id=ANY(%s) AND data BETWEEN %s AND %s",
                          (areas, inicio, fim))
                with c.cursor() as cur:
                    cur.executemany("""INSERT INTO gold.abastecimento_area_dia
                        (area_id, data, horas_agua, manutencao, natureza, status, situacao, ultimo_dia, ultimo_horas, atualizado_em)
                        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", anteriores)


if __name__ == "__main__":
    unittest.main()
