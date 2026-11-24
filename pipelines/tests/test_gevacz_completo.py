"""Regras da reconstrução completa, sem banco."""
import unittest
from unittest.mock import patch

from aedes import gevacz_completo as g


class TestPedido(unittest.TestCase):
    def test_ensaio_nao_exige_autorizacao(self):
        g.validar_pedido("ensaio", None, None, 152515)

    def test_modo_invalido(self):
        with self.assertRaises(ValueError):
            g.validar_pedido("carga", "/dados", g.AUTORIZACAO, 0)

    def test_reconstrucao_exige_autorizacao(self):
        with self.assertRaises(PermissionError):
            g.validar_pedido("reconstrucao", "/dados", "errada", 0)

    def test_reconstrucao_exige_pasta(self):
        with self.assertRaises(ValueError):
            g.validar_pedido("reconstrucao", None, g.AUTORIZACAO, 0)

    def test_reconstrucao_recusa_base_com_palhetas(self):
        with self.assertRaises(RuntimeError):
            g.validar_pedido("reconstrucao", "/dados", g.AUTORIZACAO, 1)


class TestOrdem(unittest.TestCase):
    def test_estatisticas_antes_dos_indicadores(self):
        nomes = [n for n, _ in g._etapas_reconstrucao("/dados")]
        self.assertEqual(nomes[0], "referencias")
        self.assertLess(nomes.index("territorio"), nomes.index("ovitrampas_carga"))
        self.assertLess(nomes.index("originais"), nomes.index("ovitrampas_carga"))
        self.assertLess(nomes.index("ovitrampas_ensaio"), nomes.index("ovitrampas_carga"))
        self.assertLess(nomes.index("edls_ensaio"), nomes.index("edls_carga"))
        self.assertLess(nomes.index("estatisticas_edls"), nomes.index("indicadores"))

    def test_ensaio_nao_tem_etapa_de_gravacao(self):
        nomes = [n for n, _ in g._etapas_ensaio("/dados")]
        self.assertFalse([n for n in nomes if n.endswith("_carga") or n in ("territorio", "calendario", "indicadores")])

    def test_falha_informa_a_etapa_e_interrompe(self):
        chamadas = []
        def falha():
            raise ValueError("arquivo inválido")
        with self.assertRaisesRegex(RuntimeError, "Falha na etapa b"):
            g._rodar([("a", lambda: chamadas.append("a")), ("b", falha), ("c", lambda: chamadas.append("c"))])
        self.assertEqual(chamadas, ["a"])

    def test_contexto_e_pulado_sem_fontes(self):
        contexto = dict(g._etapas_reconstrucao("/dados"))["contexto"]
        with patch.object(g, "_contexto_disponivel", return_value=False), patch.object(g.ovt_contexto, "executar") as publicar:
            self.assertEqual(contexto()["status"], "pulado_sem_fontes_de_contexto")
        publicar.assert_not_called()


if __name__ == "__main__":
    unittest.main()
