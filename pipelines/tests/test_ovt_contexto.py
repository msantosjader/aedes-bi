"""Contexto das ovitrampas. Os testes de banco terminam com rollback."""
import os
import unittest
from datetime import date

from aedes import ovt_contexto as c
from aedes.comum import conectar


class TestVerificar(unittest.TestCase):
    def test_tudo_certo(self):
        self.assertEqual(c.verificar(10, 10, 5, 5, 0), [])

    def test_carga_vazia(self):
        self.assertIn("carga vazia", c.verificar(0, 0, 0, 0, 0))

    def test_linhas_diferentes(self):
        self.assertTrue(c.verificar(9, 10, 5, 5, 0))

    def test_palhetas_diferentes(self):
        self.assertTrue(c.verificar(10, 10, 4, 5, 0))

    def test_valor_fora_da_faixa(self):
        self.assertTrue(c.verificar(10, 10, 5, 5, 1))

    def test_modo_invalido(self):
        with self.assertRaises(ValueError):
            c.executar("carga")


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestJanela(unittest.TestCase):
    def setUp(self):
        self.c = conectar()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def fim(self, coleta, confianca):
        return self.c.execute("SELECT gold.ovt_fim_janela(%s, %s, %s, %s)",
                              (coleta, confianca, date(2026, 1, 14), date(2026, 1, 29))).fetchone()[0]

    def test_usa_coleta_confiavel(self):
        self.assertEqual(self.fim(date(2026, 2, 1), "alta"), date(2026, 2, 1))
        self.assertEqual(self.fim(date(2026, 1, 28), "media"), date(2026, 1, 28))

    def test_data_ruim_usa_previsao(self):
        for coleta, confianca in ((date(2026, 2, 1), "baixa"), (date(2026, 1, 14), "alta"), (date(2026, 1, 1), "alta"), (None, None)):
            self.assertEqual(self.fim(coleta, confianca), date(2026, 1, 29))


if __name__ == "__main__":
    unittest.main()
