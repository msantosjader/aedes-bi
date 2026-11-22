"""Relações de hexágonos e áreas da Compesa com bairros e distritos."""
import os
import unittest

from aedes.comum import conectar

RECIFE = "2611606"


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestRelacoesBairro(unittest.TestCase):
    def setUp(self):
        self.c = conectar()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def valor(self, sql, parametros=None):
        return self.c.execute(sql, parametros).fetchone()[0]

    def test_todos_os_hexagonos_tem_bairro_e_fracoes_somam_1(self):
        self.assertEqual(self.valor("""SELECT count(*) FROM ref.grade_chuva g WHERE g.municipio_ibge = %s
            AND NOT EXISTS (SELECT 1 FROM ref.hexagono_bairro h WHERE h.celula_id = g.id)""", (RECIFE,)), 0)
        self.assertLess(self.valor("""SELECT max(abs(s - 1)) FROM (SELECT sum(fracao) s FROM ref.hexagono_bairro GROUP BY celula_id) x"""), 1e-9)

    def test_bairros_fecham_com_o_distrito_de_cada_hexagono(self):
        self.assertLess(self.valor("""
            WITH b AS (SELECT h.celula_id, x.distrito_id, sum(h.fracao) f FROM ref.hexagono_bairro h
                       JOIN ref.bairro x ON x.id = h.bairro_id GROUP BY 1, 2)
            SELECT max(abs(COALESCE(b.f, 0) - COALESCE(d.fracao, 0))) FROM b
            FULL JOIN ref.hexagono_distrito d ON d.celula_id = b.celula_id AND d.distrito_id = b.distrito_id
            WHERE COALESCE(b.celula_id, d.celula_id) IN (SELECT id FROM ref.grade_chuva WHERE municipio_ibge = %s)""", (RECIFE,)), 1e-6)

    def test_todas_as_areas_tem_bairro_e_fracoes_somam_1(self):
        self.assertEqual(self.valor("""SELECT count(*) FROM ref.area_municipio am WHERE am.municipio_ibge = %s
            AND NOT EXISTS (SELECT 1 FROM ref.area_bairro a WHERE a.area_id = am.area_id)""", (RECIFE,)), 0)
        self.assertLess(self.valor("SELECT max(abs(s - 1)) FROM (SELECT sum(fracao) s FROM ref.area_bairro GROUP BY area_id) x"), 1e-9)

    def test_economias_fecham_entre_os_niveis(self):
        municipio = self.valor("""SELECT sum(COALESCE(a.economias, 0) * am.frac) FROM ref.area_municipio am
                                  JOIN ref.area_abastecimento a USING (area_id) WHERE am.municipio_ibge = %s""", (RECIFE,))
        bairros = self.valor("SELECT sum(x.economias) FROM ref.area_bairro x JOIN ref.bairro b ON b.id = x.bairro_id WHERE b.municipio_ibge = %s", (RECIFE,))
        distritos = self.valor("""SELECT sum(s) FROM (SELECT b.distrito_id, sum(x.economias) s FROM ref.area_bairro x
                                  JOIN ref.bairro b ON b.id = x.bairro_id WHERE b.municipio_ibge = %s GROUP BY 1) y""", (RECIFE,))
        self.assertAlmostEqual(float(bairros), float(municipio), places=4)
        self.assertAlmostEqual(float(distritos), float(municipio), places=4)

    def test_atualizar_e_repetivel(self):
        a = self.valor("SELECT ref.atualizar_relacoes_bairro(%s)", (RECIFE,))
        b = self.valor("SELECT ref.atualizar_relacoes_bairro(%s)", (RECIFE,))
        self.assertEqual(a, b)
        self.assertEqual((a["hexagonos_sem_bairro"], a["areas_sem_bairro"]), (0, 0))


if __name__ == "__main__":
    unittest.main()
