"""Intervalos do fluxo operacional."""
import os
import unittest
from datetime import date

from aedes.comum import conectar


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestFluxo(unittest.TestCase):
    def setUp(self):
        self.c = conectar()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def dias(self, a, b):
        return self.c.execute("SELECT gold.ovt_dias(%s::date, %s::date)", (a, b)).fetchone()[0]

    def test_intervalo_valido(self):
        self.assertEqual(self.dias(date(2026, 1, 1), date(2026, 1, 5)), 4)
        self.assertEqual(self.dias(date(2026, 1, 1), date(2026, 1, 1)), 0)

    def test_data_fora_de_ordem_fica_vazia(self):
        self.assertIsNone(self.dias(date(2026, 1, 5), date(2026, 1, 1)))

    def test_data_ausente_fica_vazia(self):
        self.assertIsNone(self.dias(None, date(2026, 1, 1)))
        self.assertIsNone(self.dias(date(2026, 1, 1), None))

    def test_visao_tem_uma_linha_por_palheta(self):
        n, u = self.c.execute("SELECT count(*), count(DISTINCT palheta_id) FROM gold.v_ovt_fluxo").fetchone()
        self.assertEqual(n, u)
        self.assertEqual(n, self.c.execute("SELECT count(*) FROM gold.ovt_palheta_ciclo").fetchone()[0])


if __name__ == "__main__":
    unittest.main()
