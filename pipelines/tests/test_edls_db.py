"""Regras de EDL no banco. Cada teste termina com rollback."""
import os
import unittest
from datetime import date, timedelta

import psycopg
from psycopg.types.json import Jsonb

from aedes.comum import conectar

RECIFE = "2611606"


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestEdls(unittest.TestCase):
    def setUp(self):
        self.c = conectar()
        bairro, distrito = self.c.execute(
            "SELECT id, distrito_id FROM ref.bairro WHERE municipio_ibge=%s ORDER BY id LIMIT 1", (RECIFE,)).fetchone()
        self.ponto = self.c.execute(
            """INSERT INTO vig.edl_ponto (municipio_ibge, codigo, distrito_id, bairro_id, categoria, quantidade_informada)
               VALUES (%s, 'TESTE-1', %s, %s, 'ponto_estrategico', 2) RETURNING id""", (RECIFE, distrito, bairro)).fetchone()[0]
        self.local = self.c.execute("SELECT vig.criar_local(%s, 'edl', %s, 'shapefile', 'alta')",
                                    (RECIFE, Jsonb({"endereco": "Rua A, 10", "lat": -8.05, "lon": -34.9}))).fetchone()[0]
        self.instalacao = self.c.execute(
            """INSERT INTO vig.edl_instalacao (edl_ponto_id, local_id, precisao_data)
               VALUES (%s, %s, 'desconhecida') RETURNING id""", (self.ponto, self.local)).fetchone()[0]
        self.unidade = self.c.execute("INSERT INTO vig.edl_unidade (edl_ponto_id, numero) VALUES (%s, 1) RETURNING id",
                                      (self.ponto,)).fetchone()[0]

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def falha(self, sql, parametros=None):
        with self.assertRaises(psycopg.Error):
            with self.c.transaction():
                self.c.execute(sql, parametros)

    def manutencao(self, data, nivel="maior_igual_50", ocorrencias=()):
        return self.c.execute("SELECT vig.registrar_manutencao_edl(%s, %s, NULL, %s, false, %s)",
                              (self.unidade, data, nivel, list(ocorrencias))).fetchone()[0]

    def situacao(self):
        linha = self.c.execute("SELECT situacao FROM vig.edl_manutencao_situacao WHERE edl_unidade_id=%s",
                               (self.unidade,)).fetchone()
        return linha[0] if linha else None

    def test_sem_historico_nao_e_atraso(self):
        self.assertEqual(self.situacao(), "sem_registro")

    def test_manutencao_em_dia_e_atrasada(self):
        self.manutencao(date.today() - timedelta(days=31))
        self.assertEqual(self.situacao(), "atrasada")
        self.manutencao(date.today())
        self.assertEqual(self.situacao(), "em_dia")

    def test_imovel_fechado_nao_conta_como_manutencao(self):
        self.manutencao(date.today(), None, ["imovel_fechado"])
        self.assertEqual(self.situacao(), "sem_registro")
        self.falha("SELECT vig.registrar_manutencao_edl(%s, %s, NULL, 'seca', false, ARRAY['imovel_fechado'])",
                   (self.unidade, date.today() - timedelta(days=1)))

    def test_ocorrencia_atualiza_unidade(self):
        self.manutencao(date(2026, 5, 1), None, ["retirada"])
        status, retirada = self.c.execute("SELECT status, retirada_em FROM vig.edl_unidade WHERE id=%s", (self.unidade,)).fetchone()
        self.assertEqual((status, retirada), ("retirada", date(2026, 5, 1)))
        self.assertIsNone(self.situacao())

    def test_rejeita_ocorrencias_incompativeis_e_desconhecidas(self):
        self.falha("SELECT vig.registrar_manutencao_edl(%s, '2026-05-01', NULL, NULL, false, ARRAY['quebrada', 'retirada'])", (self.unidade,))
        self.falha("SELECT vig.registrar_manutencao_edl(%s, '2026-05-01', NULL, NULL, false, ARRAY['outra'])", (self.unidade,))
        self.falha("SELECT vig.registrar_manutencao_edl(%s, '2026-05-01', NULL, 'cheia')", (self.unidade,))

    def test_unidade_e_manutencao_sem_duplicidade(self):
        self.falha("INSERT INTO vig.edl_unidade (edl_ponto_id, numero) VALUES (%s, 1)", (self.ponto,))
        self.manutencao(date(2026, 5, 1))
        self.falha("SELECT vig.registrar_manutencao_edl(%s, '2026-05-01')", (self.unidade,))

    def test_correcao_de_local_vale_para_o_passado(self):
        self.c.execute("SELECT vig.corrigir_local(%s, %s, 'ponto errado', 'teste', 'app', 'alta')",
                       (self.local, Jsonb({"lat": -8.07, "lon": -34.92})))
        y = self.c.execute("SELECT round(ST_Y(geom)::numeric, 2)::float8 FROM vig.local_da_edl(%s, '2024-01-01')", (self.ponto,)).fetchone()[0]
        self.assertEqual(y, -8.07)

    def test_mudanca_de_local_preserva_periodo_anterior(self):
        self.c.execute("SELECT vig.mudar_local_edl(%s, '2026-03-01', 'exata', %s, 'mudou', 'teste', 'app', 'alta')",
                       (self.ponto, Jsonb({"endereco": "Rua B, 20", "lat": -8.06, "lon": -34.91})))
        antes = self.c.execute("SELECT endereco FROM vig.local_da_edl(%s, '2026-02-28')", (self.ponto,)).fetchone()[0]
        depois = self.c.execute("SELECT endereco FROM vig.local_da_edl(%s, '2026-03-01')", (self.ponto,)).fetchone()[0]
        self.assertEqual((antes, depois), ("Rua A, 10", "Rua B, 20"))

    def test_instalacao_protegida(self):
        self.falha("DELETE FROM vig.edl_instalacao WHERE id=%s", (self.instalacao,))
        self.falha("UPDATE vig.edl_instalacao SET local_id=local_id, motivo='x' WHERE id=%s", (self.instalacao,))

    def test_visao_atual_conta_unidades_ativas(self):
        self.c.execute("INSERT INTO vig.edl_unidade (edl_ponto_id, numero, status) VALUES (%s, 2, 'quebrada')", (self.ponto,))
        n = self.c.execute("SELECT unidades_ativas FROM vig.edl_atual WHERE edl_ponto_id=%s", (self.ponto,)).fetchone()[0]
        self.assertEqual(n, 1)


if __name__ == "__main__":
    unittest.main()
