"""Rastreabilidade do ETL. Os testes de banco terminam com rollback."""
import hashlib
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import psycopg
from psycopg.types.json import Jsonb

from aedes import procedencia
from aedes.comum import conectar


class TestProcedencia(unittest.TestCase):
    def test_hash_do_arquivo(self):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "a.bin"
            arquivo.write_bytes(b"gevacz")
            self.assertEqual(procedencia.sha256_arquivo(arquivo), hashlib.sha256(b"gevacz").hexdigest())

    def test_versao_do_codigo(self):
        with patch.dict(os.environ, {"AEDES_VERSAO": " abc123 "}):
            self.assertEqual(procedencia.versao_codigo(), "abc123")
        with patch.dict(os.environ, {"AEDES_VERSAO": ""}), patch.object(procedencia, "ARQUIVO_VERSAO", Path("/nao/existe")):
            self.assertEqual(procedencia.versao_codigo(), "desconhecida")

    def test_versao_gravada_na_imagem(self):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "versao"
            arquivo.write_text("codigo-abc\n", encoding="utf-8")
            with patch.object(procedencia, "ARQUIVO_VERSAO", arquivo):
                with patch.dict(os.environ, {"AEDES_VERSAO": ""}):
                    self.assertEqual(procedencia.versao_codigo(), "codigo-abc")
                with patch.dict(os.environ, {"AEDES_VERSAO": "abc123"}):
                    self.assertEqual(procedencia.versao_codigo(), "abc123")

    def _conexao(self):
        conexao = MagicMock()
        conexao.__enter__.return_value = conexao
        conexao.execute.return_value.fetchone.return_value = (7,)
        return conexao

    def test_sucesso_guarda_totais(self):
        conexao = self._conexao()
        with patch.object(procedencia, "conectar", return_value=conexao):
            with procedencia.processamento("teste", "simulacao") as p:
                p.totais["linhas"] = 3
        sql, parametros = conexao.execute.call_args.args
        self.assertIn("status='sucesso'", sql)
        self.assertEqual((parametros[0].obj, parametros[1]), ({"linhas": 3}, 7))

    def test_falha_fica_registrada_e_propaga(self):
        conexao = self._conexao()
        with patch.dict(os.environ, {"AEDES_VERSAO": "abc123"}), patch.object(procedencia, "conectar", return_value=conexao):
            with self.assertRaises(ValueError):
                with procedencia.processamento("teste", "carga"):
                    raise ValueError("arquivo inválido")
        sql, parametros = conexao.execute.call_args.args
        self.assertIn("status='falha'", sql)
        self.assertEqual(parametros[0], "arquivo inválido")

    def test_carga_real_exige_versao_do_codigo(self):
        conexao = self._conexao()
        with patch.dict(os.environ, {"AEDES_VERSAO": ""}), patch.object(procedencia, "ARQUIVO_VERSAO", Path("/nao/existe")), \
                patch.object(procedencia, "conectar", return_value=conexao):
            with self.assertRaises(ValueError):
                with procedencia.processamento("teste", "carga"):
                    self.fail("não deveria iniciar")
        conexao.execute.assert_not_called()


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestProcedenciaDB(unittest.TestCase):
    def setUp(self):
        self.c = conectar()
        self.cur = self.c.cursor()
        self.sha = "a" * 64
        self.arquivo = procedencia.registrar_arquivo(self.cur, "OVITRAMPAS 2026/teste.xlsx", "bronze/gevacz/teste.xlsx",
                                                     self.sha, 10, "planilha_ovt", 2026)
        self.linha = self.c.execute("""INSERT INTO stg.gevacz_linha (arquivo_id, aba, linha, dados)
                                       VALUES (%s, 'CICLO 1', 23, %s) RETURNING id""",
                                    (self.arquivo, Jsonb({"ID_OVT": "TST 9001", "N_OVOS": "12"}))).fetchone()[0]

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    def execucao(self, modo="carga"):
        return self.c.execute("""INSERT INTO vig.processamento (fluxo, modo, versao_codigo, versao_regras)
                                 VALUES ('teste', %s, 'abc123', '1') RETURNING id""", (modo,)).fetchone()[0]

    def destino(self, execucao, entidade_id=99, destino="aceito", motivo=None):
        return self.c.execute("""INSERT INTO stg.destino_registro
                                 (processamento_id, linha_id, entidade, chave, entidade_id, destino, motivo)
                                 VALUES (%s, %s, 'palheta', 'TST9001/2026/1', %s, %s, %s) RETURNING id""",
                              (execucao, self.linha, entidade_id, destino, motivo)).fetchone()[0]

    def correcao(self, execucao):
        self.c.execute("""INSERT INTO stg.correcao (processamento_id, linha_id, entidade, chave, campo, coluna_origem,
                                                    valor_original, valor_final, regra_codigo, regra_versao, confianca)
                          VALUES (%s, %s, 'palheta', 'TST9001/2026/1', 'codigo', 'ID_OVT', 'TST 9001', 'TST9001',
                                  'id_normalizado', 1, 'alta')""", (execucao, self.linha))

    def falha(self, sql, parametros=None):
        with self.assertRaises(psycopg.Error):
            with self.c.transaction():
                self.c.execute(sql, parametros)

    def test_registro_final_leva_a_origem_regra_e_execucao(self):
        execucao = self.execucao()
        self.destino(execucao)
        self.correcao(execucao)
        linha = self.c.execute("""SELECT processamento_id, versao_codigo, destino, arquivo, sha256, aba, linha, correcoes
                                  FROM stg.rastrear('palheta', 99)""").fetchone()
        self.assertEqual(linha[:7], (execucao, "abc123", "aceito", "OVITRAMPAS 2026/teste.xlsx", self.sha, "CICLO 1", 23))
        self.assertEqual((linha[7][0]["original"], linha[7][0]["final"], linha[7][0]["regra"], linha[7][0]["versao_regra"]),
                         ("TST 9001", "TST9001", "id_normalizado", 1))

    def test_arquivo_repetido_nao_duplica(self):
        repetido = procedencia.registrar_arquivo(self.cur, "OVITRAMPAS 2026/teste.xlsx", "bronze/gevacz/teste.xlsx",
                                                 self.sha, 10, "planilha_ovt", 2026)
        self.assertEqual(repetido, self.arquivo)

    def test_linha_original_e_imutavel(self):
        self.falha("UPDATE stg.gevacz_linha SET dados='{}' WHERE id=%s", (self.linha,))
        self.falha("DELETE FROM stg.gevacz_linha WHERE id=%s", (self.linha,))
        self.falha("TRUNCATE stg.gevacz_linha CASCADE")

    def test_regra_inexistente_e_rejeitada(self):
        execucao = self.execucao()
        self.falha("""INSERT INTO stg.correcao (processamento_id, linha_id, entidade, chave, campo, regra_codigo, regra_versao, confianca)
                      VALUES (%s, %s, 'palheta', 'x', 'c', 'regra_que_nao_existe', 1, 'alta')""", (execucao, self.linha))

    def test_destino_com_problema_exige_motivo(self):
        execucao = self.execucao()
        self.falha("""INSERT INTO stg.destino_registro (processamento_id, linha_id, entidade, chave, destino)
                      VALUES (%s, %s, 'palheta', 'x', 'pendencia')""", (execucao, self.linha))

    def test_simulacao_pode_ser_limpa_e_carga_nao(self):
        simulacao, carga = self.execucao("simulacao"), self.execucao("carga")
        d_simulacao, d_carga = self.destino(simulacao), self.destino(carga)
        self.c.execute("DELETE FROM stg.destino_registro WHERE id=%s", (d_simulacao,))
        self.falha("DELETE FROM stg.destino_registro WHERE id=%s", (d_carga,))
        self.falha("UPDATE stg.destino_registro SET destino='rejeitado', motivo='x' WHERE id=%s", (d_carga,))

    def test_decisao_manual_so_pode_ser_revogada(self):
        inserir = """INSERT INTO stg.decisao_manual (entidade, chave, campo, valor, motivo, autor)
                     VALUES ('armadilha', 'TST9001', 'bairro', %s, 'conferido', 'teste') RETURNING id"""
        decisao = self.c.execute(inserir, (Jsonb("A"),)).fetchone()[0]
        self.falha(inserir, (Jsonb("B"),))
        self.falha("UPDATE stg.decisao_manual SET valor='\"C\"' WHERE id=%s", (decisao,))
        self.falha("DELETE FROM stg.decisao_manual WHERE id=%s", (decisao,))
        self.c.execute("UPDATE stg.decisao_manual SET revogada_em=now(), revogada_por='teste' WHERE id=%s", (decisao,))
        self.c.execute(inserir, (Jsonb("B"),))

    def test_pendencia_unica_por_registro_e_tipo(self):
        execucao = self.execucao()
        inserir = """INSERT INTO stg.pendencia (entidade, chave, tipo, primeiro_processamento_id, ultimo_processamento_id)
                     VALUES ('palheta', 'x', 'data_suspeita', %s, %s)"""
        self.c.execute(inserir, (execucao, execucao))
        self.falha(inserir, (execucao, execucao))


if __name__ == "__main__":
    unittest.main()
