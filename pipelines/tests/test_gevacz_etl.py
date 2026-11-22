"""Regras do ETL, com dados fictícios."""
import unittest
from datetime import date
from unittest.mock import patch

from aedes import gevacz_etl as e
from aedes.gevacz_cadastro import Posicao
from aedes.gevacz_datas import tratar_data
from aedes.gevacz_simulacao import Registro
from aedes.gevacz_status import tratar_status


def registro(codigo="ABC2001", ciclo=1, ovos=10.0, obs="", agente="ANA/12.345-6", data=date(2026, 1, 29), referencia=date(2026, 1, 29)):
    return Registro(codigo, 2026, ciclo, "a.xlsx", "CICLO 1", ciclo + 1, tratar_data(data, None, referencia, obs),
                    tratar_status(obs, ovos, None, data is not None), agente, "")


class TestDecisoes(unittest.TestCase):
    def test_contagem_manual_prevalece(self):
        r, _ = e.aplicar_decisoes([registro(ovos=291.0, obs="E")], {}, [e.Decisao("palheta", "ABC2001/2026/1", "n_ovos", 291)])
        s = r[0].status
        self.assertEqual((s.n_ovos, s.situacao, s.examinada, s.destino), (291, "lida", True, "aceito"))
        self.assertIn("decisao_manual", s.regras)

    def test_data_manual_prevalece(self):
        original = registro(data=date(2026, 9, 1))
        self.assertEqual(original.data.classe, "revisar")
        r, _ = e.aplicar_decisoes([original], {}, [e.Decisao("palheta", "ABC2001/2026/1", "data_coleta", "2026-01-30")])
        self.assertEqual((r[0].data.valor, r[0].data.classe, r[0].data.original), (date(2026, 1, 30), "aceita", date(2026, 9, 1)))

    def test_posicao_manual_prevalece(self):
        p = {"ABC2001": Posicao("ABC2001", -8.05, -34.9, "shapefile", "alta", ("coord_shapefile",))}
        _, saida = e.aplicar_decisoes([], p, [e.Decisao("armadilha", "ABC2001", "posicao", {"lat": -8.06, "lon": -34.91})])
        self.assertEqual((saida["ABC2001"].lat, saida["ABC2001"].fonte), (-8.06, "app"))

    def test_decisao_nao_suportada_interrompe(self):
        with self.assertRaises(ValueError):
            e.aplicar_decisoes([], {}, [e.Decisao("palheta", "x", "campo", 1)])
        with self.assertRaises(ValueError):
            e.aplicar_decisoes([], {}, [e.Decisao("armadilha", "XYZ1234", "posicao", {"lat": 1, "lon": 1})])

    def test_decisao_resolve_a_pendencia_do_mesmo_campo(self):
        pendencias = [{"tipo": "data_fora_do_ciclo", "codigo": "ABC2001", "ano": 2026, "ciclo": 1},
                      {"tipo": "status_sem_palheta_com_ovos", "codigo": "ABC2001", "ano": 2026, "ciclo": 1}]
        saida = e.filtrar_pendencias(pendencias, [e.Decisao("palheta", "ABC2001/2026/1", "data_coleta", "2026-01-30")])
        self.assertEqual([p["tipo"] for p in saida], ["status_sem_palheta_com_ovos"])


class TestDestino(unittest.TestCase):
    def test_destinos(self):
        self.assertEqual(e.destino_registro(registro()), ("aceito", None))
        self.assertEqual(e.destino_registro(registro(ovos=None, obs="REC"))[0], "aceito_alerta")
        self.assertEqual(e.destino_registro(registro(ovos=91.0, obs="F")), ("aceito_alerta", "status_sem_palheta_com_ovos"))
        self.assertEqual(e.destino_registro(registro(data=date(2026, 9, 1))), ("pendencia", "data_fora_do_ciclo"))


class TestPeriodos(unittest.TestCase):
    instalacoes = {(2026, 1): date(2026, 1, 14), (2026, 2): date(2026, 1, 29), (2026, 3): date(2026, 2, 12)}

    def test_periodos_sem_sobreposicao(self):
        saida = e.periodos([registro(ciclo=1), registro(ciclo=2, agente="ANA S/12.345-6"), registro(ciclo=3, agente="PEDRO/65.432-1")], self.instalacoes)
        self.assertEqual([(i, f) for _, _, i, f in saida], [(date(2026, 1, 14), date(2026, 2, 12)), (date(2026, 2, 12), None)])

    def test_linha_sem_agente_nao_encerra_periodo(self):
        saida = e.periodos([registro(ciclo=1), registro(ciclo=2, agente=""), registro(ciclo=3)], self.instalacoes)
        self.assertEqual(len(saida), 1)


class TestSeguranca(unittest.TestCase):
    def test_carga_exige_autorizacao(self):
        for autorizacao in (None, "", "sim", "autorizo-carga-gevacz"):
            with patch.object(e, "carregar_ciclos") as ciclos, self.assertRaises(PermissionError):
                e.executar("carga", autorizacao)
            ciclos.assert_not_called()

    def test_modo_invalido(self):
        with self.assertRaises(ValueError):
            e.executar("outro")

    def test_assinatura_muda_com_arquivo_e_decisao(self):
        catalogo = [("a.xlsx", "obj1", "planilha_ovt", 2026)]
        base = e.assinatura(catalogo, [])
        self.assertEqual(base, e.assinatura(list(catalogo), []))
        self.assertNotEqual(base, e.assinatura([("a.xlsx", "obj2", "planilha_ovt", 2026)], []))
        self.assertNotEqual(base, e.assinatura(catalogo, [e.Decisao("palheta", "x", "n_ovos", 1)]))


if __name__ == "__main__":
    unittest.main()
