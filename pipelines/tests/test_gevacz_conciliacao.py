"""Classificação das diferenças entre linhas e resumos."""
import unittest
from datetime import date

from aedes import gevacz_conciliacao as c
from aedes.gevacz_status import tratar_status


def item(codigo, ovos, obs="", linha=1, deslocada=None):
    return c.Item(codigo, linha, ovos, tratar_status(obs, ovos), deslocada)


class TestClassificacao(unittest.TestCase):
    def test_igual(self):
        self.assertEqual(c.classificar(15.0, [item("A", 10.0), item("B", 20.0), item("C", 0.0)]), "igual")

    def test_data_na_coluna_de_ovos(self):
        d = date(2024, 8, 29)
        itens = [item("A", 100.0), item("B", 201.0, deslocada=d)]
        self.assertEqual(c.serial_excel(d), 45533)
        self.assertEqual(c.classificar((100 + 45533) / 2, itens), "data_na_coluna_ovos")

    def test_linha_duplicada(self):
        itens = [item("A", 100.0, linha=1), item("B", 10.0, linha=2), item("A", 100.0, linha=3)]
        self.assertEqual(c.classificar(70.0, itens), "linha_duplicada")

    def test_ovos_em_registro_fechado_contam(self):
        self.assertEqual(c.classificar(60.0, [item("A", 20.0), item("B", 100.0, "F")]), "igual")

    def test_recuperadas_ficam_fora_do_indicador(self):
        itens = [item("A", 20.0), item("B", 100.0, "REC")]
        self.assertEqual(c.classificar(20.0, itens), "igual")
        self.assertEqual(c.classificar(60.0, itens), "recuperadas_incluidas")

    def test_rodape_incoerente(self):
        rodape = c.Rodape(15.0, None, 120.0)
        self.assertEqual(c.classificar(15.0, [item("A", 60.0), item("B", 60.0)], rodape), "rodape_incoerente")

    def test_consolidado_zerado(self):
        self.assertEqual(c.classificar(0.0, [item("A", 60.0)]), "consolidado_zerado")

    def test_consolidado_desatualizado(self):
        rodape = c.Rodape(60.0, None, 120.0)
        self.assertEqual(c.classificar(72.0, [item("A", 60.0), item("B", 60.0)], rodape), "consolidado_desatualizado")

    def test_uma_leitura_a_menos(self):
        self.assertEqual(c.classificar(30.0, [item("A", 10.0), item("B", 30.0), item("C", 30.0), item("D", 30.0)][1:] + [item("E", 60.0)]), "uma_leitura_a_menos")

    def test_sem_causa(self):
        self.assertEqual(c.classificar(999.0, [item("A", 10.0), item("B", 20.0)]), "sem_causa")


class TestRodape(unittest.TestCase):
    def test_le_ido_e_total_com_uma_coluna_a_menos(self):
        linhas = [["BAIRRO", "AGENTE", "QT", "ID. OVT", "", "DATA", "NÚMERO OVOS", "OBS", "DATA", "NÚMERO OVOS", "OBS"],
                  ["X", "A", 1.0, "ABC1001", "", "", 10.0, "", "", 20.0, ""],
                  ["", "", "", "", "", "IDO", 10.0, "", "", 20.0, ""],
                  ["", "", "", "", "", "", "", "", "", "", ""],
                  ["FECHADO", 0.0, "", "", "", 1.0, 10.0, "", 1.0, 20.0, ""],
                  ["", "", "", "", "", 1.0, 11.0, "", 1.0, 21.0, ""]]
        linhas[4] = linhas[4] + ["", 1.0, 5.0, ""]
        saida = c.rodapes_da_aba(linhas, "V. CDU", 2024)
        self.assertEqual(saida[(2024, "VARZEA CDU", 1)], c.Rodape(10.0, 1.0, 10.0))
        self.assertEqual(saida[(2024, "VARZEA CDU", 2)].ido, 20.0)

    def test_unidades(self):
        self.assertEqual(c.unidade("COHAB 2"), "COHAB II")
        self.assertEqual(c.unidade("Poço da Panela"), "POCO")


if __name__ == "__main__":
    unittest.main()
