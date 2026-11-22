"""Separação de nome e matrícula, com nomes fictícios."""
import os
import unittest

import psycopg

from aedes import pessoas
from aedes.comum import conectar


class TestSeparar(unittest.TestCase):
    def test_formatos_validos(self):
        for texto, nome, matricula in (
            ("ANA SOUZA/12.345-6", "ANA SOUZA", "123456"),
            ("Ana Souza / 123.456-7", "Ana Souza", "1234567"),
            ("ANA SOUZA/12.345--6", "ANA SOUZA", "123456"),
            ("ANA SOUZA12.345-6", "ANA SOUZA", "123456"),
            ("ANA SOUZA/12345-6", "ANA SOUZA", "123456"),
        ):
            r = pessoas.separar(texto)
            self.assertEqual((r.nome, r.matricula, r.problema), (nome, matricula, None), texto)

    def test_sem_matricula(self):
        for texto in ("ANA SOUZA", "ANA SOUZA/S/M", "ANA SOUZA/ N/M"):
            r = pessoas.separar(texto)
            self.assertEqual((r.nome_normalizado, r.matricula, r.problema), ("ANA SOUZA", None, "sem_matricula"), texto)

    def test_matricula_fora_do_padrao_nao_e_corrigida(self):
        r = pessoas.separar("ANA SOUZA/12.345-67")
        self.assertIsNone(r.matricula)
        self.assertEqual((r.matricula_original, r.problema), ("12.345-67", "matricula_fora_do_padrao"))

    def test_vazio_e_acentos(self):
        self.assertIsNone(pessoas.separar(" "))
        self.assertIsNone(pessoas.separar(None))
        self.assertEqual(pessoas.normalizar_nome(" José  da Conceição "), "JOSE DA CONCEICAO")


class TestConsolidar(unittest.TestCase):
    def test_mesma_grafia_e_automatica(self):
        p = pessoas.consolidar(["ANA SOUZA/12.345-6", "Ana Souza/12345-6"])
        self.assertEqual(len(p), 1)
        self.assertEqual({a.status for a in p[0].aliases}, {"automatico"})

    def test_nome_abreviado_com_mesma_matricula_e_automatico(self):
        p = pessoas.consolidar(["ANA/12.345-6", "ANA/12.345-6", "ANA MARIA SOUZA/12.345-6"])[0]
        self.assertEqual(p.nome_normalizado, "ANA MARIA SOUZA")
        alias = {a.nome_normalizado: a for a in p.aliases}["ANA"]
        self.assertEqual((alias.status, alias.motivo), ("automatico", "nome_abreviado"))

    def test_variacao_fica_na_matricula(self):
        p = pessoas.consolidar(["ANA SOUZA/12.345-6", "ANA SOUZA/12.345-6", "ANA SOUSA/12.345-6"])[0]
        self.assertEqual(p.nome_normalizado, "ANA SOUZA")
        alias = {a.nome_normalizado: a for a in p.aliases}["ANA SOUSA"]
        self.assertEqual((alias.status, alias.motivo), ("automatico", "variacao_nome"))

    def test_nome_divergente_usa_matricula_e_primeira_ocorrencia(self):
        p = pessoas.consolidar(["PEDRO LIMA/12.345-6", "ANA SOUZA/12.345-6", "ANA SOUZA/12.345-6"])[0]
        self.assertEqual((p.matricula, p.nome_normalizado), ("123456", "PEDRO LIMA"))
        alias = {a.nome_normalizado: a for a in p.aliases}["ANA SOUZA"]
        self.assertEqual((alias.status, alias.motivo), ("automatico", "nome_divergente"))

    def test_nao_une_mesmo_nome_com_matriculas_diferentes(self):
        self.assertEqual(len(pessoas.consolidar(["ANA SOUZA/12.345-6", "ANA SOUZA/65.432-1"])), 2)

    def test_nao_une_sem_matricula_a_pessoa_com_matricula(self):
        p = pessoas.consolidar(["ANA SOUZA/12.345-6", "ANA SOUZA"])
        self.assertEqual(len(p), 2)
        sem = next(x for x in p if x.matricula is None)
        self.assertEqual((sem.aliases[0].status, sem.aliases[0].motivo), ("revisar", "sem_matricula"))


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestPessoasDB(unittest.TestCase):
    def setUp(self):
        self.c = conectar()

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def pessoa(self, matricula, nome):
        return self.c.execute("""INSERT INTO org.pessoa (matricula, nome, nome_normalizado)
                                 VALUES (%s, %s, %s) RETURNING id""", (matricula, nome, pessoas.normalizar_nome(nome))).fetchone()[0]

    def falha(self, sql, parametros=None):
        with self.assertRaises(psycopg.Error):
            with self.c.transaction():
                self.c.execute(sql, parametros)

    def test_matricula_unica_e_valida(self):
        self.pessoa("999991", "Pessoa Teste")
        self.falha("INSERT INTO org.pessoa (matricula, nome, nome_normalizado) VALUES ('999991', 'Outra', 'OUTRA')")
        self.falha("INSERT INTO org.pessoa (matricula, nome, nome_normalizado) VALUES ('12a', 'Outra', 'OUTRA')")

    def test_alias_em_revisao_exige_motivo(self):
        p = self.pessoa("999992", "Pessoa Teste")
        self.falha("""INSERT INTO org.pessoa_alias (pessoa_id, fonte, texto_original, nome_normalizado)
                      VALUES (%s, 'planilha_agente', 'X', 'X')""", (p,))

    def test_responsavel_sem_sobreposicao(self):
        p = self.pessoa("999993", "Pessoa Teste")
        bairro, distrito = self.c.execute("SELECT id, distrito_id FROM ref.bairro ORDER BY id LIMIT 1").fetchone()
        a = self.c.execute("""INSERT INTO vig.armadilha (municipio_ibge, codigo, distrito_id, bairro_id)
                              VALUES ('2611606', 'TST9002', %s, %s) RETURNING id""", (distrito, bairro)).fetchone()[0]
        self.c.execute("""INSERT INTO vig.armadilha_responsavel (armadilha_id, pessoa_id, inicio, fim, precisao_data)
                          VALUES (%s, %s, '2026-01-01', '2026-02-01', 'ciclo')""", (a, p))
        self.falha("""INSERT INTO vig.armadilha_responsavel (armadilha_id, pessoa_id, inicio, fim, precisao_data)
                      VALUES (%s, %s, '2026-01-15', '2026-03-01', 'ciclo')""", (a, p))


if __name__ == "__main__":
    unittest.main()
