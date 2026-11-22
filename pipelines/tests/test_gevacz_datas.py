"""Regras de correção de datas por ciclo."""
import unittest
from datetime import date

from aedes import gevacz_datas as g


class TestAno(unittest.TestCase):
    def test_ano_digitado_errado(self):
        t = g.tratar_data(date(2026, 11, 27), None, date(2025, 11, 27))
        self.assertEqual((t.valor, t.ano_ajustado, t.classe, t.confianca), (date(2025, 11, 27), True, "aceita", "alta"))
        self.assertEqual(t.original, date(2026, 11, 27))
        self.assertIn("data_ano_por_ciclo", t.regras)

    def test_janeiro_do_ano_seguinte_e_legitimo(self):
        t = g.tratar_data(date(2026, 1, 14), None, date(2026, 1, 14))
        self.assertEqual((t.valor, t.ano_ajustado, t.regras), (date(2026, 1, 14), False, ()))

    def test_janeiro_digitado_com_ano_do_arquivo(self):
        t = g.tratar_data(date(2025, 1, 14), None, date(2026, 1, 14))
        self.assertEqual((t.valor, t.ano_ajustado), (date(2026, 1, 14), True))

    def test_dezembro_com_ano_seguinte(self):
        self.assertEqual(g.tratar_data(date(2025, 12, 16), None, date(2024, 12, 16)).valor, date(2024, 12, 16))

    def test_29_de_fevereiro(self):
        self.assertEqual(g.ano_mais_proximo(date(2024, 2, 29), date(2024, 3, 4)), date(2024, 2, 29))
        self.assertEqual(g.ano_mais_proximo(date(2024, 2, 29), date(2025, 3, 13)), date(2024, 2, 29))

    def test_anos_impossiveis_usam_a_referencia(self):
        t = g.tratar_data(date(5625, 4, 28), None, date(2025, 4, 28))
        self.assertEqual((t.valor, t.ano_ajustado), (date(2025, 4, 28), True))


class TestClasses(unittest.TestCase):
    ref = date(2026, 6, 25)

    def test_limites(self):
        for dias, classe, confianca in ((20, "aceita", "alta"), (-20, "aceita", "alta"), (21, "alerta", "media"), (30, "alerta", "media"), (31, "revisar", "nenhuma"), (-31, "revisar", "nenhuma")):
            d = date.fromordinal(self.ref.toordinal() + dias)
            t = g.tratar_data(d, None, self.ref)
            self.assertEqual((t.classe, t.confianca), (classe, confianca), dias)

    def test_revisao_nao_usa_data_mas_guarda_sugestao(self):
        d = date(2026, 9, 1)
        t = g.tratar_data(d, None, self.ref)
        self.assertIsNone(t.valor)
        self.assertEqual((t.original, t.sugerida), (d, d))
        self.assertIn("data_fora_do_ciclo", t.regras)

    def test_recuperacao_tardia(self):
        d = date.fromordinal(self.ref.toordinal() + 60)
        t = g.tratar_data(d, None, self.ref, "REC-2026")
        self.assertEqual((t.valor, t.classe, t.confianca), (d, "recuperacao_tardia", "media"))
        self.assertIn("data_recuperacao_tardia", t.regras)

    def test_recuperacao_tem_limite_e_nao_vale_antes_do_ciclo(self):
        depois = date.fromordinal(self.ref.toordinal() + 121)
        antes = date.fromordinal(self.ref.toordinal() - 60)
        self.assertEqual(g.tratar_data(depois, None, self.ref, "REC").classe, "revisar")
        self.assertEqual(g.tratar_data(antes, None, self.ref, "REC").classe, "revisar")

    def test_identifica_recuperada(self):
        for obs in ("REC", "REC-2025", ".REC", " rec-2026 "):
            self.assertTrue(g.eh_recuperada(obs), obs)
        for obs in ("", None, "F", "E"):
            self.assertFalse(g.eh_recuperada(obs), obs)

    def test_ciclo_sem_referencia_vai_para_revisao(self):
        t = g.tratar_data(date(2025, 1, 1), None, None)
        self.assertEqual((t.classe, t.valor, t.sugerida), ("revisar", None, date(2025, 1, 1)))

    def test_ausente(self):
        t = g.tratar_data(None, None, self.ref)
        self.assertEqual((t.classe, t.confianca), ("ausente", "nenhuma"))


class TestTexto(unittest.TestCase):
    ref = date(2024, 12, 16)

    def test_dia_mes_com_ruido(self):
        for texto in ("16/12", "16/;12", "16;/12"):
            t = g.tratar_data(None, texto, self.ref)
            self.assertEqual((t.valor, t.classe, t.confianca, t.texto_original), (date(2024, 12, 16), "aceita", "media", texto))
            self.assertIn("data_texto_dia_mes", t.regras)

    def test_texto_que_atravessa_o_ano(self):
        self.assertEqual(g.data_de_texto("02/01", date(2024, 12, 28)), date(2025, 1, 2))

    def test_texto_invalido_vai_para_revisao(self):
        for texto in ("17/140", "15/40", "0/1", "31/", "14", "REC", "1919/2"):
            t = g.tratar_data(None, texto, self.ref)
            self.assertEqual((t.classe, t.valor), ("revisar", None), texto)

    def test_nao_adivinha_inversao_de_dia_e_mes(self):
        t = g.tratar_data(date(2024, 3, 12), None, date(2024, 12, 3))
        self.assertEqual((t.classe, t.valor), ("revisar", None))


class TestFluxo(unittest.TestCase):
    def test_aponta_etapas_fora_de_ordem(self):
        datas = {"coleta": date(2026, 1, 29), "entrega_apoio": date(2026, 1, 28), "entrega_laboratorio": date(2026, 2, 5),
                 "leitura": date(2026, 2, 7), "digitacao": None, "envio_ds": date(2026, 2, 1)}
        self.assertEqual(g.alertas_fluxo(datas), ["coleta>entrega_apoio"])


if __name__ == "__main__":
    unittest.main()
