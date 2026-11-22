"""Consolidação e verificações da simulação, com dados fictícios."""
import unittest
import unittest.mock
from datetime import date, datetime

from shapely.geometry import box

from aedes import gevacz_leitores as lei
from aedes import gevacz_normaliza as n
from aedes import gevacz_simulacao as s


def celula(ciclo=1, data=date(2026, 1, 29), ovos=10.0, obs=""):
    return lei.CelulaCiclo(ciclo, data, None, ovos, None, obs)


def larga(codigo="ABC2001", ano=2026, celulas=None, linha=3, agente="ANA SOUZA/12.345-6"):
    return lei.LinhaLarga("a.xls", "CENTRO", linha, ano, "II", "CENTRO", agente, "7", codigo, tuple(celulas or [celula()]))


def longa(codigo="ABC2001", ciclo=2, ovos=20.0, obs="", agente="ANA SOUZA/12.345-6", ds="II", bairro="CENTRO", coleta=date(2026, 2, 12)):
    return lei.LinhaLonga("b.xlsx", "CICLO 1", ciclo + 1, 2026, ciclo, ds, bairro, "CENTRO 1", agente, "7", codigo, coleta, None, None,
                          None, "TEC", None, None, ovos, obs)


def geo(codigo="ABC2001"):
    return lei.LinhaGeorreferenciamento("g.xlsx", "DS II", 1, "II", "CENTRO", codigo, "-8.05", "-34.90", "Rua", "7", "A")


def ponto(codigo="ABC2001"):
    return lei.PontoShapefile("s.shp", 0, "2", "CENTRO", n.normalizar_codigo(codigo), -8.05, -34.90)


REFERENCIAS = {(2026, 1): date(2026, 1, 29), (2026, 2): date(2026, 2, 12)}
BAIRROS = {"CENTRO": box(-34.95, -8.15, -34.85, -8.0)}
DISTRITOS = {"CENTRO": "II"}


class TestConsolidacao(unittest.TestCase):
    def test_copia_identica_conta_uma_vez(self):
        r = s.registros_largos([larga(linha=3), larga(linha=9)], REFERENCIAS)
        unicos, identicas, divergentes = s.consolidar_registros(r)
        self.assertEqual((len(unicos), identicas, divergentes), (1, 1, []))

    def test_copia_mantem_a_linha_com_agente(self):
        r = s.registros_largos([larga(linha=3, agente=""), larga(linha=9)], REFERENCIAS)
        unicos, removidas, divergentes = s.consolidar_registros(r)
        self.assertEqual((len(unicos), removidas, divergentes, unicos[0].linha), (1, 1, [], 9))
        self.assertTrue(unicos[0].agente)

    def test_desconsidera_linha_sem_valor_em_qualquer_ordem(self):
        vazia = larga(linha=3, celulas=[celula(ovos=None)])
        cheia = larga(linha=9, celulas=[celula(ovos=44.0)])
        for linhas in ([vazia, cheia], [cheia, vazia]):
            unicos, removidas, divergentes = s.consolidar_registros(s.registros_largos(linhas, REFERENCIAS))
            self.assertEqual((len(unicos), removidas, divergentes, unicos[0].status.n_ovos, unicos[0].linha), (1, 1, [], 44, 9))

    def test_status_nao_e_tratado_como_linha_sem_valor(self):
        r = s.registros_largos([larga(linha=3, celulas=[celula(ovos=None, obs="F")]), larga(linha=9)], REFERENCIAS)
        _, _, divergentes = s.consolidar_registros(r)
        self.assertEqual(len(divergentes), 1)

    def test_copia_divergente_vai_para_revisao(self):
        r = s.registros_largos([larga(linha=3), larga(linha=9, celulas=[celula(ovos=99.0)])], REFERENCIAS)
        unicos, identicas, divergentes = s.consolidar_registros(r)
        self.assertEqual((len(unicos), identicas, len(divergentes)), (1, 0, 1))
        self.assertEqual(unicos[0].status.n_ovos, 10)

    def test_codigo_antigo_e_novo_viram_a_mesma_armadilha(self):
        r = s.registros_largos([larga("ND7001", celulas=[celula(1)])], REFERENCIAS) + s.registros_longos([longa("NDT7001", 2)], REFERENCIAS)
        unicos, _, _ = s.consolidar_registros(r)
        self.assertEqual({x.codigo for x in unicos}, {"NDT7001"})
        self.assertEqual(len(unicos), 2)

    def test_periodos_do_responsavel(self):
        r = s.registros_longos([longa(ciclo=1, agente="ANA/12.345-6"), longa(ciclo=2, agente="ANA S/12.345-6"),
                                longa(ciclo=3, agente="PEDRO/65.432-1"), longa(ciclo=4, agente="")], REFERENCIAS)
        self.assertEqual(s.periodos_responsavel(r), 2)


class TestPlanejamento(unittest.TestCase):
    def planejar(self, largas=None, longas=None):
        with unittest.mock.patch.dict(s.ESPERADO, {"armadilhas": 1, "codigos_originais": 1, "leituras": 2, "registros": 2}):
            return s.planejar([larga()] if largas is None else largas, [longa()] if longas is None else longas, [geo()], [ponto()], BAIRROS, DISTRITOS, REFERENCIAS)

    def test_caso_coerente_fica_apto(self):
        relatorio, pendencias = self.planejar()
        self.assertTrue(relatorio["apto_para_carga"], relatorio["verificacoes"])
        self.assertEqual(pendencias, [])
        self.assertEqual((relatorio["tabelas"]["vig.palheta"], relatorio["tabelas"]["vig.leitura"], relatorio["tabelas"]["org.pessoa"]), (2, 2, 2))

    def test_distrito_divergente_bloqueia(self):
        relatorio, _ = self.planejar(longas=[longa(ds="III")])
        self.assertFalse(relatorio["apto_para_carga"])
        self.assertFalse(relatorio["verificacoes"]["distrito_diverge_do_bairro"]["ok"])

    def test_bairro_desconhecido_bloqueia(self):
        relatorio, _ = self.planejar(longas=[longa(bairro="OUTRO")])
        self.assertFalse(relatorio["verificacoes"]["armadilhas_sem_bairro_oficial"]["ok"])

    def test_ciclo_sem_calendario_bloqueia(self):
        relatorio, _ = self.planejar(longas=[longa(ciclo=9)])
        self.assertFalse(relatorio["verificacoes"]["registros_sem_ciclo"]["ok"])

    def test_registro_divergente_bloqueia_e_lista(self):
        relatorio, pendencias = self.planejar(largas=[larga(), larga(linha=9, celulas=[celula(ovos=50.0)])])
        self.assertFalse(relatorio["verificacoes"]["registros_divergentes"]["ok"])
        self.assertEqual(pendencias[0]["tipo"], "registro_divergente")

    def test_pendencias_nao_bloqueiam_por_si(self):
        relatorio, pendencias = self.planejar(longas=[longa(ovos=None, obs="E"), longa(ciclo=1, ovos=None, obs="F", coleta=None)], largas=[])
        self.assertEqual(pendencias, [])
        self.assertEqual(relatorio["situacoes"], {"ovt_extraviada": 1, "sem_acesso": 1})

    def test_contradicao_conta_e_vai_para_conferencia(self):
        relatorio, pendencias = self.planejar(longas=[longa(ovos=91.0, obs="F")])
        self.assertEqual((pendencias, relatorio["situacoes"]["lida"]), ([], 2))
        ajustes = s.listar_ajustes(s.registros_longos([longa(ovos=91.0, obs="F")], REFERENCIAS), REFERENCIAS)
        self.assertEqual(ajustes[0]["tipo"], "status_sem_palheta_com_ovos")

    def test_data_fora_do_ciclo_vira_estimada_com_original(self):
        vizinhas = [self._registro(f"ABC200{i}", date(2026, 1, 28)) for i in range(1, 4)]
        fora = self._registro("ABC2009", date(2026, 9, 1))
        r = [x for x in s.aplicar_datas_propostas(vizinhas + [fora], REFERENCIAS) if x.codigo == "ABC2009"][0]
        self.assertEqual((r.data.valor, r.data.original, r.data.classe, r.data.confianca), (date(2026, 1, 28), date(2026, 9, 1), "estimada", "baixa"))
        self.assertIn("data_estimada_ciclo", r.data.regras)

    def test_recuperada_nunca_fica_antes_do_ciclo(self):
        self.assertEqual(s.primeira_data_depois(date(2025, 1, 3), date(2024, 6, 27)), date(2025, 1, 3))
        self.assertEqual(s.primeira_data_depois(date(2024, 1, 3), date(2024, 6, 27)), date(2025, 1, 3))
        self.assertEqual(s.primeira_data_depois(date(2026, 10, 15), date(2025, 4, 16)), date(2025, 10, 15))

    def test_pendencia_informa_celulas_da_planilha(self):
        linha = lei.LinhaLonga("b.xlsx", "CICLO 1", 8, 2026, 2, "II", "CENTRO", "CENTRO 1", "ANA", "7", "ABC2001", date(2026, 2, 12), None, None,
                               None, "TEC", None, None, 91.0, "F", (8, 15, 16))
        p = s.listar_ajustes(s.registros_longos([linha], REFERENCIAS), REFERENCIAS)[0]
        self.assertEqual((p["celula_data"], p["celula_ovos"], p["celula_obs"], p["valor_ovos"], p["valor_obs"]), ("I8", "P8", "Q8", 91, "F"))

    def test_celulas_de_aba_com_tres_colunas_por_ciclo(self):
        linhas = [["BAIRRO", "AGENTE", "", "QT", "ID. OVT", "", "DATA", "NÚMERO OVOS", "OBS", "DATA", "NÚMERO OVOS", "OBS"],
                  ["CENTRO", "ANA", "", 7.0, "ABC2001", "", "", "", "", date(2026, 2, 12), 20.0, ""]]
        r = s.registros_largos(lei.linhas_largas(linhas, "a.xls", "CENTRO", 2026, "II"), REFERENCIAS)[0]
        c = s.celulas_excel(r)
        self.assertEqual((c["celula_data"], c["celula_ovos"], c["celula_obs"]), ("J2", "K2", "L2"))

    def test_celulas_quando_colunas_estao_deslocadas(self):
        linhas = [["BAIRRO", "AGENTE", "", "QT", "ID. OVT", "", "DATA", "NÚMERO OVOS", "OBS"],
                  ["CENTRO", "ANA", "", 7.0, "ABC2001", "", "", datetime(2026, 1, 29), 201.0]]
        r = s.registros_largos(lei.linhas_largas(linhas, "a.xls", "CENTRO", 2026, "II"), REFERENCIAS)[0]
        c = s.celulas_excel(r)
        self.assertEqual((c["celula_data"], c["celula_ovos"], c["celula_obs"], c["valor_ovos"]), ("H2", "I2", "", 201))

    def _registro(self, codigo, data, agente="ANA/12.345-6", obs="", ciclo=1):
        return s.registros_largos([larga(codigo, celulas=[celula(ciclo, data, 10.0, obs)], agente=agente)], REFERENCIAS)[0]

    def test_proposta_usa_vizinhas_do_mesmo_agente(self):
        vizinhas = [self._registro(f"ABC200{i}", date(2026, 1, 28)) for i in range(1, 4)]
        fora = self._registro("ABC2009", date(2026, 9, 1))
        p = s.propor_datas(vizinhas + [fora], REFERENCIAS)[("ABC2009", 2026, 1)]
        self.assertEqual((p["data_proposta"], p["base_proposta"], p["vizinhas_na_data"]), (date(2026, 1, 28), "mesmo_agente", "3 de 3"))

    def test_proposta_usa_calendario_sem_vizinhas_suficientes(self):
        fora = self._registro("ABC2009", date(2026, 9, 1))
        p = s.propor_datas([self._registro("ABC2001", date(2026, 1, 28)), fora], REFERENCIAS)[("ABC2009", 2026, 1)]
        self.assertEqual((p["data_proposta"], p["base_proposta"]), (date(2026, 1, 29), "calendario"))

    def test_proposta_mantem_data_da_recuperada(self):
        vizinhas = [self._registro(f"ABC200{i}", date(2026, 1, 28)) for i in range(1, 4)]
        fora = self._registro("ABC2009", date(2026, 9, 1), obs="REC")
        p = s.propor_datas(vizinhas + [fora], REFERENCIAS)[("ABC2009", 2026, 1)]
        self.assertEqual((p["data_proposta"], p["base_proposta"]), (date(2026, 9, 1), "mantida_recuperada"))

    def test_relatorio_nao_tem_nome_de_pessoa(self):
        relatorio, pendencias = self.planejar()
        self.assertNotIn("ANA", str(relatorio) + str(pendencias))


if __name__ == "__main__":
    unittest.main()
