"""Critério de elevação. Cada teste termina com rollback."""
import os
import unittest

from aedes.comum import conectar


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestSituacao(unittest.TestCase):
    def setUp(self):
        self.c = conectar()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def serie(self, idos, n=20):
        for i, ido in enumerate(idos, 1):
            ex = n if ido is not None else 0
            pos = ex
            ovos = int((ido or 0) * pos)
            self.c.execute("""INSERT INTO gold.ovt_territorio_ciclo
                (nivel, territorio_id, municipio_ibge, distrito_id, ciclo_id, ano, ciclo, palhetas, examinadas, positivas, ovos, recuperadas_com_contagem,
                 recuperadas_sem_contagem, sem_acesso, extraviadas, sem_informacao, ido, processamento_id)
                VALUES ('bairro', -1, '2611606', 1, %s, 1999, %s, %s, %s, %s, %s, 0, 0, %s, 0, 0, %s, 1)""",
                           (-i, i, max(n, 1), ex, pos, ovos, n - ex, ido))
        return self.c.execute("""SELECT situacao FROM gold.v_ovt_situacao WHERE nivel = 'bairro' AND territorio_id = -1
                                 ORDER BY ciclo DESC LIMIT 1""").fetchone()[0]

    def test_dois_ciclos_altos_sao_elevacao_sustentada(self):
        self.assertEqual(self.serie([100, 100, 100, 100, 100, 140, 160]), "sustentada")

    def test_alta_isolada_e_atencao(self):
        self.assertEqual(self.serie([100, 100, 100, 100, 100, 100, 130]), "atencao")

    def test_oscilacao_fica_no_padrao(self):
        self.assertEqual(self.serie([100, 120, 90, 110, 95, 105, 115]), "dentro_do_padrao")

    def test_sem_seis_ciclos_nao_classifica(self):
        self.assertEqual(self.serie([100, 100, 100, 300]), "sem_base")

    def test_amostra_pequena_nao_classifica(self):
        self.assertEqual(self.serie([100, 100, 100, 100, 100, 200, 300], n=9), "amostra_baixa")


if __name__ == "__main__":
    unittest.main()
