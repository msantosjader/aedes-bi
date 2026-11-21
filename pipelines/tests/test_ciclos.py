"""Regras do calendário de ciclos."""
import unittest
from dataclasses import replace
from datetime import date

from aedes import ciclos


class TestCalendario(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.calendario = ciclos.ler_calendario()
        cls.por_chave = {(c.ano, c.numero): c for c in cls.calendario}

    def test_calendario_versionado_e_valido(self):
        ciclos.validar_calendario(self.calendario)
        self.assertEqual(len(self.calendario), 72)

    def test_ciclos_sao_continuos_entre_anos(self):
        self.assertEqual(self.por_chave[(2024, 24)].coleta, self.por_chave[(2025, 1)].instalacao)
        self.assertEqual(self.por_chave[(2025, 24)].coleta, date(2026, 1, 14))
        self.assertEqual(self.por_chave[(2026, 1)].instalacao, date(2026, 1, 14))

    def test_coleta_oficial_e_a_data_do_ciclo_seguinte(self):
        c = self.por_chave[(2026, 12)]
        self.assertEqual((c.instalacao, c.coleta), (date(2026, 6, 25), date(2026, 7, 13)))
        self.assertEqual((c.fonte_instalacao, c.fonte_coleta), ("oficial", "oficial"))

    def test_extremos_estimados_ficam_identificados(self):
        self.assertEqual(self.por_chave[(2024, 1)].fonte_instalacao, "estimada_15_dias")
        ultimo = self.por_chave[(2026, 24)]
        self.assertEqual((ultimo.coleta, ultimo.fonte_coleta), (date(2027, 1, 12), "estimada_15_dias"))

    def test_rejeita_buraco_entre_ciclos(self):
        alterado = [replace(c, instalacao=date(2024, 2, 1)) if (c.ano, c.numero) == (2024, 3) else c for c in self.calendario]
        with self.assertRaises(ValueError):
            ciclos.validar_calendario(alterado)

    def test_rejeita_ano_incompleto(self):
        with self.assertRaises(ValueError):
            ciclos.validar_calendario([c for c in self.calendario if (c.ano, c.numero) != (2025, 7)])

    def test_status_inicial(self):
        ref = date(2026, 11, 21)
        self.assertEqual(ciclos.status_inicial(self.por_chave[(2025, 10)], ref), "historico")
        self.assertEqual(ciclos.status_inicial(self.por_chave[(2026, 12)], ref), "historico")
        self.assertEqual(ciclos.status_inicial(self.por_chave[(2026, 13)], ref), "aguardando_dados")
        self.assertEqual(ciclos.status_inicial(self.por_chave[(2026, 21)], ref), "aguardando_dados")
        self.assertEqual(ciclos.status_inicial(self.por_chave[(2026, 22)], ref), "planejado")


if __name__ == "__main__":
    unittest.main()
