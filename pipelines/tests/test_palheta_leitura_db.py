"""Regras de palheta, visita e leitura no banco. Cada teste termina com rollback."""
import os
import unittest

import psycopg
from psycopg.types.json import Jsonb

from aedes.comum import conectar

RECIFE = "2611606"


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestPalhetaLeitura(unittest.TestCase):
    def setUp(self):
        self.c = conectar()
        self.bairro, self.distrito = self.c.execute(
            "SELECT id, distrito_id FROM ref.bairro WHERE municipio_ibge=%s ORDER BY id LIMIT 1", (RECIFE,)).fetchone()
        self.ciclos = [r[0] for r in self.c.execute(
            "SELECT id FROM vig.ciclo WHERE municipio_ibge=%s AND ano=2026 ORDER BY numero LIMIT 2", (RECIFE,)).fetchall()]
        self.armadilha, self.instalacao = self.nova_armadilha("TST9101")
        self.palheta = self.nova_palheta()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def nova_armadilha(self, codigo):
        armadilha = self.c.execute(
            """INSERT INTO vig.armadilha (municipio_ibge, codigo, distrito_id, bairro_id)
               VALUES (%s, %s, %s, %s) RETURNING id""", (RECIFE, codigo, self.distrito, self.bairro)).fetchone()[0]
        local = self.c.execute("SELECT vig.criar_local(%s, 'ovitrampa', %s, 'shapefile', 'alta')",
                               (RECIFE, Jsonb({"lat": -8.05, "lon": -34.9}))).fetchone()[0]
        instalacao = self.c.execute(
            """INSERT INTO vig.armadilha_instalacao (armadilha_id, local_id, precisao_data)
               VALUES (%s, %s, 'desconhecida') RETURNING id""", (armadilha, local)).fetchone()[0]
        return armadilha, instalacao

    def nova_palheta(self, ciclo=0, situacao="recolhida"):
        return self.c.execute(
            """INSERT INTO vig.palheta (armadilha_id, ciclo_id, instalacao_id, situacao)
               VALUES (%s, %s, %s, %s) RETURNING id""",
            (self.armadilha, self.ciclos[ciclo], self.instalacao, situacao)).fetchone()[0]

    def ler(self, palheta, ovos):
        return self.c.execute("SELECT vig.registrar_leitura(%s, %s)", (palheta, ovos)).fetchone()[0]

    def falha(self, sql, parametros=None):
        with self.assertRaises(psycopg.Error):
            with self.c.transaction():
                self.c.execute(sql, parametros)

    def indicador(self, palheta):
        return self.c.execute("""SELECT n_ovos, examinada, positiva, versao_leitura
                                 FROM vig.palheta_indicador WHERE palheta_id=%s""", (palheta,)).fetchone()

    def test_uma_palheta_por_armadilha_e_ciclo(self):
        self.falha("""INSERT INTO vig.palheta (armadilha_id, ciclo_id, instalacao_id)
                      VALUES (%s, %s, %s)""", (self.armadilha, self.ciclos[0], self.instalacao))

    def test_instalacao_deve_ser_da_mesma_armadilha(self):
        _, outra = self.nova_armadilha("TST9102")
        self.falha("""INSERT INTO vig.palheta (armadilha_id, ciclo_id, instalacao_id)
                      VALUES (%s, %s, %s)""", (self.armadilha, self.ciclos[1], outra))

    def test_varias_visitas_preservam_tentativas(self):
        for sequencia, resultado in ((1, "fechado"), (2, "realizada")):
            self.c.execute("""INSERT INTO vig.visita (palheta_id, tipo, sequencia, data, resultado)
                              VALUES (%s, 'coleta', %s, '2026-01-29', %s)""", (self.palheta, sequencia, resultado))
        self.falha("""INSERT INTO vig.visita (palheta_id, tipo, sequencia, data, resultado)
                      VALUES (%s, 'coleta', 2, '2026-01-30', 'realizada')""", (self.palheta,))

    def test_visita_sem_data_exige_confianca_nenhuma(self):
        self.falha("INSERT INTO vig.visita (palheta_id, tipo, resultado) VALUES (%s, 'coleta', 'sem_informacao')", (self.palheta,))
        self.c.execute("""INSERT INTO vig.visita (palheta_id, tipo, resultado, confianca_data)
                          VALUES (%s, 'coleta', 'sem_informacao', 'nenhuma')""", (self.palheta,))

    def test_zero_e_negativa_e_examinada(self):
        self.ler(self.palheta, 0)
        self.assertEqual(self.indicador(self.palheta), (0, True, False, 1))

    def test_contagem_positiva(self):
        self.ler(self.palheta, 128)
        self.assertEqual(self.indicador(self.palheta), (128, True, True, 1))
        self.assertEqual(self.c.execute("SELECT situacao FROM vig.palheta WHERE id=%s", (self.palheta,)).fetchone()[0], "lida")

    def test_sem_contagem_fica_fora_do_denominador(self):
        p = self.nova_palheta(1, "sem_acesso")
        self.assertEqual(self.indicador(p), (None, False, False, None))

    def test_situacao_sem_palheta_nao_recebe_leitura(self):
        for situacao in ("sem_acesso", "ovt_extraviada", "palheta_extraviada"):
            self.c.execute("UPDATE vig.palheta SET situacao=%s WHERE id=%s", (situacao, self.palheta))
            self.falha("SELECT vig.registrar_leitura(%s, 10)", (self.palheta,))

    def test_correcao_cria_versao_e_preserva_original(self):
        self.ler(self.palheta, 128)
        self.c.execute("SELECT vig.corrigir_leitura(%s, 182, 'dígitos trocados', 'teste')", (self.palheta,))
        self.assertEqual(self.indicador(self.palheta), (182, True, True, 2))
        linhas = self.c.execute("SELECT versao, n_ovos, vigente FROM vig.leitura WHERE palheta_id=%s ORDER BY versao",
                                (self.palheta,)).fetchall()
        self.assertEqual(linhas, [(1, 128, False), (2, 182, True)])

    def test_leitura_nao_pode_ser_alterada_ou_apagada(self):
        self.ler(self.palheta, 10)
        self.falha("UPDATE vig.leitura SET n_ovos=20 WHERE palheta_id=%s", (self.palheta,))
        self.falha("DELETE FROM vig.leitura WHERE palheta_id=%s", (self.palheta,))
        self.falha("TRUNCATE vig.leitura")
        self.falha("DELETE FROM vig.palheta WHERE id=%s", (self.palheta,))

    def test_leitura_duplicada_e_correcao_invalida(self):
        self.ler(self.palheta, 10)
        self.falha("SELECT vig.registrar_leitura(%s, 20)", (self.palheta,))
        self.falha("SELECT vig.corrigir_leitura(%s, 10, 'igual', 'teste')", (self.palheta,))
        self.falha("SELECT vig.corrigir_leitura(%s, 20, ' ', 'teste')", (self.palheta,))
        self.falha("SELECT vig.corrigir_leitura(%s, -1, 'negativo', 'teste')", (self.palheta,))

    def test_ciclo_de_recuperacao_exige_recuperada(self):
        self.falha("UPDATE vig.palheta SET ciclo_recuperacao_id=%s WHERE id=%s", (self.ciclos[1], self.palheta))
        self.c.execute("UPDATE vig.palheta SET recuperada=true, ciclo_recuperacao_id=%s WHERE id=%s", (self.ciclos[1], self.palheta))


if __name__ == "__main__":
    unittest.main()
