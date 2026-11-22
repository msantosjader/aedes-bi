"""Mapeamento da legenda das planilhas."""
import unittest

from aedes.gevacz_status import codigo_legenda, tratar_status as t


class TestLegenda(unittest.TestCase):
    def test_codigos(self):
        casos = {"": ("VAZIO", None), " f ": ("F", None), "R": ("R", None), "D": ("D", None), "E": ("E", None),
                 "REC": ("REC", None), ".REC": ("REC", None), "REC-2025": ("REC", 2025), "rec - 2026": ("REC", 2026),
                 "+": ("OUTRO", None), "18": ("OUTRO", None), "P -": ("OUTRO", None), "RECUSA": ("OUTRO", None)}
        for entrada, esperado in casos.items():
            self.assertEqual(codigo_legenda(entrada), esperado, entrada)


class TestLeitura(unittest.TestCase):
    def test_positiva(self):
        s = t("", 128.0)
        self.assertEqual((s.situacao, s.resultado, s.n_ovos, s.examinada, s.positiva, s.destino), ("lida", "realizada", 128, True, True, "aceito"))

    def test_zero_e_examinada_e_negativa(self):
        s = t("", 0.0)
        self.assertEqual((s.n_ovos, s.examinada, s.positiva, s.destino), (0, True, False, "aceito"))

    def test_leitura_sem_data_tem_alerta(self):
        s = t("", 12.0, tem_data=False)
        self.assertEqual((s.n_ovos, s.destino, s.motivo), (12, "aceito_alerta", "leitura_sem_data"))

    def test_sem_contagem_fica_como_sem_leitura(self):
        s = t("", None)
        self.assertEqual((s.situacao, s.examinada, s.destino, s.motivo), ("recolhida", False, "aceito_alerta", "sem_contagem"))

    def test_ovos_em_texto(self):
        s = t("", None, "646.")
        self.assertEqual((s.n_ovos, s.ovos_original, s.destino, s.motivo), (646, "646.", "aceito_alerta", "ovos_em_texto"))
        self.assertEqual(t("", None, "30.0").n_ovos, 30)
        self.assertIn("ovos_texto", s.regras)


class TestSemAcesso(unittest.TestCase):
    def test_fechado_recusado_desocupado(self):
        for codigo, resultado in (("F", "fechado"), ("R", "recusado"), ("D", "desocupado")):
            s = t(codigo, None, tem_data=False)
            self.assertEqual((s.situacao, s.resultado, s.examinada, s.destino), ("sem_acesso", resultado, False, "aceito"))

    def test_e_e_ovitrampa_extraviada(self):
        s = t("E", None, tem_data=False)
        self.assertEqual((s.situacao, s.resultado, s.examinada, s.destino), ("ovt_extraviada", "ovt_extraviada", False, "aceito"))

    def test_status_sem_palheta_com_ovos_conta_com_alerta(self):
        for codigo in ("F", "E"):
            s = t(codigo, 291.0)
            self.assertEqual((s.situacao, s.n_ovos, s.examinada, s.destino, s.motivo), ("lida", 291, True, "aceito_alerta", "status_sem_palheta_com_ovos"))
            self.assertIn("status_contradicao", s.regras)


class TestRecuperada(unittest.TestCase):
    def test_com_ovos(self):
        s = t("REC-2026", 44.0)
        self.assertEqual((s.situacao, s.tipo_visita, s.recuperada, s.ano_recuperacao, s.n_ovos, s.examinada, s.destino),
                         ("lida", "recuperacao", True, 2026, 44, False, "aceito"))

    def test_com_zero(self):
        s = t("REC", 0.0)
        self.assertEqual((s.situacao, s.recuperada, s.n_ovos, s.examinada, s.positiva), ("lida", True, 0, False, False))

    def test_sem_contagem_fica_fora_do_denominador(self):
        s = t("REC-2025", None)
        self.assertEqual((s.situacao, s.recuperada, s.n_ovos, s.examinada, s.destino, s.motivo),
                         ("recuperada", True, None, False, "aceito_alerta", "recuperada_sem_contagem"))


class TestColunasEObservacoes(unittest.TestCase):
    def test_observacao_invalida_mantem_contagem(self):
        for obs in ("+", ".", "P -", "18", "2024-10-30 00:00:00"):
            s = t(obs, 45.0)
            self.assertEqual((s.n_ovos, s.examinada, s.destino, s.motivo), (45, True, "aceito_alerta", "observacao_fora_da_legenda"), obs)

    def test_observacao_invalida_sem_contagem_fica_como_sem_leitura(self):
        s = t("0", None, tem_data=False)
        self.assertEqual((s.situacao, s.destino, s.motivo), ("planejada", "aceito_alerta", "observacao_fora_da_legenda"))

    def test_status_na_coluna_de_ovos(self):
        s = t("", None, "E")
        self.assertEqual((s.situacao, s.destino, s.motivo), ("ovt_extraviada", "aceito_alerta", "status_em_coluna_trocada"))

    def test_status_na_coluna_de_data(self):
        s = t("", None, None, True, "REC")
        self.assertEqual((s.situacao, s.recuperada, s.motivo), ("recuperada", True, "status_em_coluna_trocada"))

    def test_conflito_com_rec_vira_recuperada_sem_contagem(self):
        s = t("F", None, "REC")
        self.assertEqual((s.situacao, s.recuperada, s.examinada, s.destino, s.motivo, s.ovos_original),
                         ("recuperada", True, False, "aceito_alerta", "status_conflitante", "REC"))


if __name__ == "__main__":
    unittest.main()
