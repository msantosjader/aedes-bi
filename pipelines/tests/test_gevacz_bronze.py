"""Envio dos originais da GEVACZ, com object storage simulado."""
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from botocore.exceptions import ClientError

from aedes import gevacz_bronze as g


def erro(codigo):
    return ClientError({"Error": {"Code": codigo, "Message": codigo}}, "op")


class S3Falso:
    def __init__(self, politica=None, grants=None, corromper=False):
        self.objetos, self.politica, self.grants, self.corromper, self.puts = {}, politica, grants or [], corromper, 0

    def head_bucket(self, **_):
        return {}

    def get_bucket_policy(self, **_):
        if self.politica is None:
            raise erro("NoSuchBucketPolicy")
        return {"Policy": json.dumps(self.politica)}

    def get_bucket_acl(self, **_):
        return {"Grants": self.grants}

    def head_object(self, Key, **_):
        if Key not in self.objetos:
            raise erro("404")
        corpo, meta = self.objetos[Key]
        return {"ContentLength": len(corpo), "Metadata": meta}

    def put_object(self, Key, Body, Metadata, **_):
        self.puts += 1
        self.objetos[Key] = (b"x" + Body if self.corromper else Body, Metadata)

    def get_object(self, Key, **_):
        return {"Body": io.BytesIO(self.objetos[Key][0])}


class TestClassificacao(unittest.TestCase):
    def test_ignora_temporarios(self):
        for nome in ("~$planilha.xlsx", "a.shp.GEO.1.2.sr.lock", "x.lock", "log", ".DS_Store"):
            self.assertTrue(g.ignorar(nome), nome)
        for nome in ("a.shp", "login.xlsx", "catalogo.pdf"):
            self.assertFalse(g.ignorar(nome), nome)

    def test_classifica(self):
        casos = {
            "I/OVITRAMPAS 2025/Planilha OVT DS-I.xls": ("planilha_ovt", 2025),
            "I/OVITRAMPAS 2024/CONSOLIDADOS DISTRITOS.xlsx": ("consolidado", 2024),
            "I/Georreferenciamento OVT 2026 ATUALIZAÇÃO.xlsx": ("georreferenciamento", 2026),
            "I/TOTAL DE EDL POR DS.xlsx": ("edl", None),
            "I/ESTAÇÕES DISSEMINADORAS shapefile/DS 1/RELAÇÃO.ods": ("edl", None),
            "I/ESTAÇÕES DISSEMINADORAS shapefile/DS 1/pe.shp": ("shapefile", None),
            "I/ATUALIZAÇÃO TOTAL DAS OVITRAMPAS 2026 shapefile/DS 8/A.dbf": ("shapefile", 2026),
            "TREINAMENTO.pdf": ("documento", None),
            "pacote.rar": ("outro", None),
        }
        for caminho, esperado in casos.items():
            self.assertEqual(g.classificar(caminho), esperado, caminho)

    def test_rejeita_arquivo_nao_previsto(self):
        with self.assertRaises(ValueError):
            g.classificar("x/script.exe")


class TestInventario(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.raiz = Path(self.tmp.name)
        (self.raiz / "A").mkdir()
        (self.raiz / "A" / "um.pdf").write_bytes(b"igual")
        (self.raiz / "dois.pdf").write_bytes(b"igual")
        (self.raiz / "A" / "x.lock").write_bytes(b"")

    def tearDown(self):
        self.tmp.cleanup()

    def test_inventario_e_deduplicacao(self):
        itens, ignorados = g.inventariar(self.raiz)
        self.assertEqual([i.caminho for i in itens], ["A/um.pdf", "dois.pdf"])
        self.assertEqual(ignorados, ["A/x.lock"])
        self.assertEqual(itens[0].objeto, itens[1].objeto)
        self.assertEqual(g.resumo(itens, ignorados)["conteudos_unicos"], 1)

    def test_manifesto_deterministico(self):
        itens, ignorados = g.inventariar(self.raiz)
        self.assertEqual(g.manifesto(itens, ignorados), g.manifesto(list(reversed(itens)), ignorados))


class TestEnvio(unittest.TestCase):
    def test_envio_idempotente(self):
        s, corpo = S3Falso(), b"dados"
        sha = hashlib.sha256(corpo).hexdigest()
        self.assertEqual(g.enviar_bytes(s, "k", corpo, sha), "enviado")
        self.assertEqual(g.enviar_bytes(s, "k", corpo, sha), "existente")
        self.assertEqual(s.puts, 1)
        g.verificar(s, "k", sha)

    def test_nao_sobrescreve_conteudo_diferente(self):
        s = S3Falso()
        g.enviar_bytes(s, "k", b"a", hashlib.sha256(b"a").hexdigest())
        with self.assertRaises(ValueError):
            g.enviar_bytes(s, "k", b"b", hashlib.sha256(b"b").hexdigest())
        self.assertEqual(s.puts, 1)

    def test_detecta_corrupcao(self):
        s, corpo = S3Falso(corromper=True), b"dados"
        sha = hashlib.sha256(corpo).hexdigest()
        g.enviar_bytes(s, "k", corpo, sha)
        with self.assertRaises(ValueError):
            g.verificar(s, "k", sha)

    def test_bloqueia_bucket_publico(self):
        g.garantir_privado(S3Falso())
        for s in (S3Falso(politica={"Statement": [{"Effect": "Allow", "Principal": "*", "Action": "s3:GetObject"}]}),
                  S3Falso(politica={"Statement": [{"Effect": "Allow", "Principal": {"AWS": "*"}, "Action": "s3:GetObject"}]}),
                  S3Falso(grants=[{"Grantee": {"URI": "http://acs.amazonaws.com/groups/global/AllUsers"}, "Permission": "READ"}])):
            with self.assertRaises(PermissionError):
                g.garantir_privado(s)


if __name__ == "__main__":
    unittest.main()
