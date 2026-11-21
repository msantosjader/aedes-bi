"""Correção e mudança de local no banco. Cada teste termina com rollback."""
import os
import unittest
from datetime import date

import psycopg
from psycopg.types.json import Jsonb

from aedes.comum import conectar

RECIFE = "2611606"
A = {"endereco": "Rua A, 10", "lat": -8.05, "lon": -34.90}
B = {"endereco": "Rua B, 20", "lat": -8.06, "lon": -34.91}
C = {"lat": -8.07, "lon": -34.92}


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestLocaisHistorico(unittest.TestCase):
    def setUp(self):
        self.c = conectar()
        bairro, distrito = self.c.execute(
            "SELECT id, distrito_id FROM ref.bairro WHERE municipio_ibge=%s ORDER BY id LIMIT 1", (RECIFE,)).fetchone()
        self.armadilha = self.c.execute(
            """INSERT INTO vig.armadilha (municipio_ibge, codigo, distrito_id, bairro_id)
               VALUES (%s, 'TST9001', %s, %s) RETURNING id""", (RECIFE, distrito, bairro)).fetchone()[0]
        self.local = self.c.execute(
            "SELECT vig.criar_local(%s, 'ovitrampa', %s, 'shapefile', 'alta')", (RECIFE, Jsonb(A))).fetchone()[0]
        self.instalacao = self.c.execute(
            """INSERT INTO vig.armadilha_instalacao (armadilha_id, local_id, precisao_data)
               VALUES (%s, %s, 'desconhecida') RETURNING id""", (self.armadilha, self.local)).fetchone()[0]

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def ponto(self, data):
        return self.c.execute(
            """SELECT local_id, versao, endereco, round(ST_Y(geom)::numeric, 2)::float8
               FROM vig.local_da_armadilha(%s, %s)""", (self.armadilha, data)).fetchone()

    def corrigir(self, local, dados):
        return self.c.execute("SELECT vig.corrigir_local(%s, %s, 'ponto errado', 'teste', 'app', 'alta')",
                              (local, Jsonb(dados))).fetchone()[0]

    def mudar(self, data, dados=B):
        return self.c.execute(
            "SELECT vig.mudar_local_armadilha(%s, %s, 'exata', %s, 'mudou de imóvel', 'teste', 'app', 'alta')",
            (self.armadilha, data, Jsonb(dados))).fetchone()[0]

    def falha(self, sql, parametros=None):
        with self.assertRaises(psycopg.Error):
            with self.c.transaction():
                self.c.execute(sql, parametros)

    def test_correcao_vale_para_o_passado_e_preserva_versao(self):
        self.corrigir(self.local, C)
        self.assertEqual(self.ponto(date(2024, 1, 1)), (self.local, 2, "Rua A, 10", -8.07))
        linhas = self.c.execute("""SELECT versao, vigente, round(ST_Y(geom)::numeric, 2)::float8, tipo_alteracao
                                   FROM vig.local_versao WHERE local_id=%s ORDER BY versao""", (self.local,)).fetchall()
        self.assertEqual(linhas, [(1, False, -8.05, "inicial"), (2, True, -8.07, "correcao")])

    def test_mudanca_mantem_cada_periodo_no_seu_local(self):
        self.mudar(date(2026, 3, 1))
        antes, depois = self.ponto(date(2026, 2, 28)), self.ponto(date(2026, 3, 1))
        self.assertEqual((antes[0], antes[2], antes[3]), (self.local, "Rua A, 10", -8.05))
        self.assertNotEqual(depois[0], self.local)
        self.assertEqual((depois[2], depois[3]), ("Rua B, 20", -8.06))
        self.assertEqual(self.c.execute("SELECT endereco FROM vig.armadilha_atual WHERE armadilha_id=%s",
                                        (self.armadilha,)).fetchone()[0], "Rua B, 20")

    def test_correcao_depois_de_mudanca_afeta_so_aquele_local(self):
        self.mudar(date(2026, 3, 1))
        self.corrigir(self.local, C)
        self.assertEqual(self.ponto(date(2026, 2, 1))[3], -8.07)
        self.assertEqual(self.ponto(date(2026, 4, 1))[3], -8.06)

    def test_historico_nao_pode_ser_alterado_ou_apagado(self):
        self.corrigir(self.local, C)
        self.falha("UPDATE vig.local_versao SET endereco='x' WHERE local_id=%s AND versao=1", (self.local,))
        self.falha("UPDATE vig.local_versao SET endereco='x' WHERE local_id=%s AND vigente", (self.local,))
        self.falha("DELETE FROM vig.local_versao WHERE local_id=%s", (self.local,))
        self.falha("DELETE FROM vig.armadilha_instalacao WHERE id=%s", (self.instalacao,))
        self.falha("TRUNCATE vig.local_versao CASCADE")

    def test_uma_versao_vigente(self):
        self.falha("""INSERT INTO vig.local_versao (local_id, versao, geom, tipo_alteracao, fonte, confianca)
                      VALUES (%s, 9, ST_SetSRID(ST_MakePoint(-34.9, -8.0), 4326), 'inicial', 'app', 'alta')""", (self.local,))

    def test_rejeita_periodos_sobrepostos(self):
        self.falha("""INSERT INTO vig.armadilha_instalacao (armadilha_id, local_id, inicio, precisao_data)
                      VALUES (%s, %s, '2026-01-01', 'exata')""", (self.armadilha, self.local))

    def test_rejeita_mudanca_antes_do_inicio(self):
        self.mudar(date(2026, 3, 1))
        self.falha("SELECT vig.mudar_local_armadilha(%s, '2026-03-01', 'exata', %s, 'm', 'a', 'app', 'alta')",
                   (self.armadilha, Jsonb(C)))

    def test_correcao_exige_alteracao_motivo_e_campos_validos(self):
        self.falha("SELECT vig.corrigir_local(%s, %s, 'm', 'a', 'app', 'alta')", (self.local, Jsonb({"endereco": "Rua A, 10"})))
        self.falha("SELECT vig.corrigir_local(%s, %s, ' ', 'a', 'app', 'alta')", (self.local, Jsonb(C)))
        self.falha("SELECT vig.corrigir_local(%s, %s, 'm', 'a', 'app', 'alta')", (self.local, Jsonb({"cidade": "x"})))
        self.falha("SELECT vig.corrigir_local(%s, %s, 'm', 'a', 'app', 'alta')", (self.local, Jsonb({"lat": -8.1})))
        self.assertEqual(self.c.execute("SELECT count(*) FROM vig.local_versao WHERE local_id=%s", (self.local,)).fetchone()[0], 1)


if __name__ == "__main__":
    unittest.main()
