"""Leitura e validação das divisões sanitárias, sem banco nem object storage."""
import unittest

from aedes import territorio
from aedes.territorio import Camada


class TestTerritorio(unittest.TestCase):
    def test_reconhece_projecoes(self):
        self.assertEqual(territorio.srid_do_prj('PROJCS["SIRGAS_2000_UTM_Zone_25S"]'), 31985)
        self.assertEqual(territorio.srid_do_prj('PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere"]'), 3857)
        with self.assertRaises(ValueError):
            territorio.srid_do_prj('PROJCS["Outra"]')

    def test_reconhece_codificacao(self):
        self.assertEqual(territorio.codificacao("ANSI 1252"), "cp1252")
        self.assertEqual(territorio.codificacao("UTF-8\n"), "utf-8")
        with self.assertRaises(ValueError):
            territorio.codificacao("LATIN5")

    def test_normaliza_distrito(self):
        d = territorio.normalizar_distritos([({"ds": " iii ", "crpaaacodi": 3}, "{}")])[0]
        self.assertEqual((d["codigo"], d["nome"]), ("III", "DS III"))
        self.assertTrue(d["fonte_registro"].endswith(".shp#0"))

    def test_rejeita_codigo_divergente_e_repetido(self):
        with self.assertRaises(ValueError):
            territorio.normalizar_distritos([({"ds": "II", "crpaaacodi": 3}, "{}")])
        with self.assertRaises(ValueError):
            territorio.normalizar_distritos([({"ds": "I", "crpaaacodi": 1}, "{}")] * 2)

    def test_normaliza_bairro(self):
        registro = {"CBAIRRCODI": 728, "EBAIRRNOME": " CIDADE UNIVERSITARIA ", "CRPAAACODI": 4}
        b = territorio.normalizar_bairros([(registro, "{}")])[0]
        self.assertEqual((b["codigo"], b["nome"], b["distrito"]), ("728", "CIDADE UNIVERSITARIA", "IV"))

    def test_rejeita_bairro_invalido(self):
        with self.assertRaises(ValueError):
            territorio.normalizar_bairros([({"CBAIRRCODI": 1, "EBAIRRNOME": "A", "CRPAAACODI": 9}, "{}")])
        with self.assertRaises(ValueError):
            territorio.normalizar_bairros([({"CBAIRRCODI": 1, "EBAIRRNOME": " ", "CRPAAACODI": 1}, "{}")])

    def test_pacote_e_deterministico(self):
        a = Camada("a", 31985, [], {"b.shp": b"1", "a.dbf": b"2"})
        b = Camada("a", 31985, [], {"a.dbf": b"2", "b.shp": b"1"})
        self.assertEqual(territorio.empacotar((a,)), territorio.empacotar((b,)))


if __name__ == "__main__":
    unittest.main()
