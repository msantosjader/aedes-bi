"""Indicadores de ovitrampas. Os testes de banco terminam com rollback."""
import os
import unittest
from decimal import Decimal

from aedes import ovt_gold as g
from aedes.comum import conectar


class TestValidacao(unittest.TestCase):
    linha = (2026, 10, 8, 6, 120, 9)

    def test_totais_iguais_publicam(self):
        self.assertEqual(g.divergencias([self.linha], [self.linha], 10), [])

    def test_diferenca_bloqueia(self):
        self.assertTrue(g.divergencias([self.linha], [(2026, 10, 8, 6, 121, 9)], 10))

    def test_carga_vazia_bloqueia(self):
        self.assertIn("carga vazia", g.divergencias([], [], 0))

    def test_encolher_demais_bloqueia(self):
        self.assertTrue(g.divergencias([self.linha], [self.linha], 100))

    def test_resumo_separa_recuperadas(self):
        r = g.resumir([self.linha])["2026"]
        self.assertEqual((r["ipo"], r["ido"], r["idv"], r["recuperadas_com_contagem"]), (75.0, 20.0, 15.0, 1))

    def test_resumo_sem_denominador_nao_vira_zero(self):
        r = g.resumir([(2026, 3, 0, 0, 0, 0)])["2026"]
        self.assertEqual((r["ipo"], r["ido"], r["idv"]), (None, None, None))

    def test_modo_invalido(self):
        with self.assertRaises(ValueError):
            g.executar("carga")


class TestFechamento(unittest.TestCase):
    base = [("municipio", 1, 10, 8, 6, 100), ("bairro", 1, 10, 8, 6, 100), ("distrito", 1, 10, 8, 6, 100)]

    def test_niveis_fecham(self):
        self.assertEqual(g.fechamento(self.base + [("hexagono", 1, 10, 8, 6, 100)]), [])

    def test_sem_hexagono_completa_o_total(self):
        self.assertEqual(g.fechamento(self.base + [("hexagono", 1, 9, 7, 5, 90), ("sem_hexagono", 1, 1, 1, 1, 10)]), [])

    def test_bairro_diferente_bloqueia(self):
        linhas = [("municipio", 1, 10, 8, 6, 100), ("bairro", 1, 10, 8, 6, 99), ("distrito", 1, 10, 8, 6, 100),
                  ("hexagono", 1, 10, 8, 6, 100)]
        self.assertEqual(g.fechamento(linhas), ["bairro não fecha no ciclo 1"])

    def test_hexagono_incompleto_bloqueia(self):
        self.assertEqual(g.fechamento(self.base + [("hexagono", 1, 9, 7, 5, 90)]), ["hexágono não fecha no ciclo 1"])

    def test_ciclo_sem_municipio_bloqueia(self):
        self.assertTrue(g.fechamento(self.base + [("hexagono", 1, 10, 8, 6, 100), ("bairro", 2, 1, 1, 1, 1)]))


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestFormulas(unittest.TestCase):
    def setUp(self):
        self.c = conectar()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def test_formulas(self):
        r = self.c.execute("SELECT gold.ovt_ipo(6, 8), gold.ovt_ido(120, 6), gold.ovt_idv(120, 8)").fetchone()
        self.assertEqual(r, (Decimal("75.00"), Decimal("20.00"), Decimal("15.00")))

    def test_sem_denominador_fica_vazio(self):
        r = self.c.execute("SELECT gold.ovt_ipo(0, 0), gold.ovt_ido(0, 0), gold.ovt_idv(0, 0)").fetchone()
        self.assertEqual(r, (None, None, None))

    def test_negativa_vale_zero(self):
        r = self.c.execute("SELECT gold.ovt_ipo(0, 5), gold.ovt_idv(0, 5)").fetchone()
        self.assertEqual(r, (Decimal("0.00"), Decimal("0.00")))

    def test_recuperada_nao_pode_ser_examinada(self):
        with self.assertRaises(Exception):
            self.c.execute("""INSERT INTO gold.ovt_palheta_ciclo
                (palheta_id, municipio_ibge, ciclo_id, ano, ciclo, armadilha_id, codigo, distrito_id, bairro_id, situacao,
                 recuperada, n_ovos, examinada, positiva, ovos_indicador, processamento_id)
                VALUES (-1, '2611606', 1, 2026, 1, -1, 'TST0001', 1, 1, 'lida', true, 10, true, true, 10, 1)""")


if __name__ == "__main__":
    unittest.main()
