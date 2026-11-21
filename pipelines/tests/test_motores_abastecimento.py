"""Paridade das regras de calendário usadas pelo motor de abastecimento."""
import unittest
from datetime import date, datetime

import pandas as pd

from aedes.motores.abastecimento import transformar_area


def linha(tipo_linha, **valores):
    return {"area_id": "A1", "municipio_ibge": "2611606", "tipo_linha": tipo_linha,
            "inicio": None, "fim": None, "tipo": None, "colapso": None, "natureza": None,
            "mes_publicado": None, **valores}


class TestMotorAbastecimento(unittest.TestCase):
    def entradas(self, mes_publicado=False):
        return pd.DataFrame([
            linha("area"),
            linha("evento", tipo="periodo", inicio=datetime(2026, 1, 1, 8), fim=datetime(2026, 1, 1, 10), colapso=0),
            linha("evento", tipo="periodo", inicio=datetime(2026, 1, 1, 9), fim=datetime(2026, 1, 1, 12), colapso=0),
            linha("evento", tipo="servico", inicio=datetime(2026, 1, 1, 10), fim=datetime(2026, 1, 1, 11), natureza="Manutenção"),
            linha("captura", inicio=datetime(2026, 1, 1), fim=datetime(2026, 1, 3)),
            *([linha("mes", inicio=date(2026, 1, 1), mes_publicado=True)] if mes_publicado else []),
        ])

    def test_une_periodos_sobrepostos_e_marca_servico(self):
        r = transformar_area(self.entradas(), date(2026, 1, 1), date(2026, 1, 2), date(2026, 1, 2))
        self.assertEqual(r.loc[0, "horas_agua"], 4.0)
        self.assertTrue(r.loc[0, "manutencao"])
        self.assertEqual(r.loc[0, "natureza"], "Manutenção")
        self.assertEqual(r.loc[0, "situacao"], "publicado")
        self.assertEqual(r.loc[1, "situacao"], "nao_publicado")
        self.assertEqual(r.loc[1, "ultimo_dia"], date(2026, 1, 1))
        self.assertEqual(r.loc[1, "ultimo_horas"], 0.1)

    def test_mes_publicado_marca_dia_sem_periodo_como_zero(self):
        r = transformar_area(self.entradas(mes_publicado=True), date(2026, 1, 1), date(2026, 1, 2), date(2026, 1, 2))
        self.assertEqual(r.loc[1, "horas_agua"], 0.0)
        self.assertEqual(r.loc[1, "situacao"], "sem_periodo")
        self.assertEqual(r.loc[1, "status"], "provisorio")


if __name__ == "__main__":
    unittest.main()
