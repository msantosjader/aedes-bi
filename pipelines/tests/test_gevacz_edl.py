"""Regras da importação de EDLs, com dados fictícios."""
import unittest
from datetime import date, datetime
from unittest.mock import patch

from shapely.geometry import box

from aedes import gevacz_edl as e

CAB = ["Nº", "QT.", "RESP. PELO PE", "TIPO PE.", "NOME FANTASIA/COMERCIAL", "LOGRADOURO", "BAIRRO", "COORDENADAS", "",
       "TAMANHO", "QUANT. DE EDL REAL", "DATA INSTALAÇÃO"]


def linha(ds=1, n=7, nome="Galpão Azul", logradouro="Rua das Flores, 10", bairro="Boa Vista", lat=None, lon=None, qtd=5, retirada=False):
    return e.LinhaEdl(ds, n, "ponto_estrategico", retirada, "Oficina", nome, logradouro, bairro, lat, lon, lat is not None, qtd, None, "", None)


def feicao(ds=1, i=0, nome="Galpão Azul", endereco="Rua das Flores, 10", lat=-8.05, lon=-34.9):
    return e.FeicaoEdl(ds, i, str(i), "Boa Vista", nome, endereco, lat, lon)


class TestCoordenadas(unittest.TestCase):
    def test_formatos_da_planilha(self):
        for a, b in ((-8.059653, -34.89366), (80137209.0, 348990340.0), ("8 0803258", "34 9304547"), (812371.0, -349156.0),
                     ("8º4'52.59\"S", "34º52'40.732\"W"), ("-7.9942062,  -34.9", None)):
            lat, lon = e.ler_coordenada(a, b)
            self.assertTrue(e._em_recife(lat, lon), (a, b, lat, lon))

    def test_coordenada_invalida_fica_vazia(self):
        self.assertEqual(e.ler_coordenada("S/I", "S/I"), (None, None))
        self.assertEqual(e.ler_coordenada(None, None), (None, None))

    def test_utm_25s(self):
        lat, lon = e.utm25s(292000, 9109000)
        self.assertAlmostEqual(lat, -8.06, delta=0.02)
        self.assertAlmostEqual(lon, -34.89, delta=0.02)


class TestAba(unittest.TestCase):
    def aba(self):
        vazio = [""] * 12
        return [vazio, vazio, vazio, ["EDL - PONTO ESTRATÉGICO DISTRITO"] + [""] * 11, CAB, vazio,
                [1, 2, "GEVACZ", "Oficina", "Galpão", "Rua A", "Boa Vista", -8.05, -34.9, "10m²", 6, datetime(2025, 3, 4)],
                ["EDL - OUTROS EQUIPAMENTOS"] + [""] * 11,
                [2, 3, "GEVACZ", "Escola", "", "Rua B", "Coelhos", "", "", "", 2, ""],
                ["TOTAL", 8] + [""] * 10,
                ["RETIRADO"] + [""] * 11,
                [3, 4, "GEVACZ", "Reciclagem", "Antiga", "Rua C", "Coelhos", "", "", "", 1, "RETIRADA EM 2025"]]

    def test_secoes_totais_e_retiradas(self):
        s = e._ler_aba(1, self.aba())
        self.assertEqual([(x.categoria, x.retirada, x.quantidade) for x in s],
                         [("ponto_estrategico", False, 6), ("outros_equipamentos", False, 2), ("outros_equipamentos", True, 1)])
        self.assertEqual(s[0].instalada_em, date(2025, 3, 4))
        self.assertIsNone(s[2].instalada_em)


class TestLigacao(unittest.TestCase):
    def test_coordenada_proxima_vence_texto(self):
        l = [linha(nome="Depósito Sol", logradouro="Rua X", lat=-8.05, lon=-34.9)]
        f = [feicao(i=0, nome="Outro", endereco="Rua Y"), feicao(i=1, nome="Depósito Sol", endereco="Rua X", lat=-8.06, lon=-34.91)]
        self.assertEqual(e.ligar(l, f)[0].feicao.indice, 0)

    def test_feicao_nao_e_usada_duas_vezes(self):
        s = e.ligar([linha(n=7), linha(n=8)], [feicao()])
        self.assertEqual(len(s), 1)

    def test_nome_generico_nao_liga(self):
        s = e.ligar([linha(nome="Reciclagem", logradouro="Rua Um")], [feicao(nome="Reciclagem do Norte", endereco="Avenida Longe")])
        self.assertEqual(s, {})

    def test_outro_distrito_nao_liga(self):
        self.assertEqual(e.ligar([linha(ds=1)], [feicao(ds=2)]), {})

    def test_posicao_e_confianca(self):
        l = linha(lat=-8.05, lon=-34.9)
        self.assertEqual(e.posicao(l, e.Ligacao(feicao(), "coordenada", 5.0, 1.0))[2:], ("shapefile", "alta", False))
        self.assertEqual(e.posicao(l, e.Ligacao(feicao(), "texto", 500.0, 1.0))[2:], ("shapefile", "baixa", True))
        self.assertEqual(e.posicao(l, None)[2:], ("excel_convertido", "media", False))
        self.assertEqual(e.posicao(linha(), None), (None, None, "sem_posicao", "nenhuma", False))


class TestPlano(unittest.TestCase):
    bairros = [(10, "BOA VISTA", 1, 100, box(-34.95, -8.1, -34.85, -8.0))]

    def test_retirada_nao_entra_e_resumo_e_conferido(self):
        plano = e.montar_plano([linha(), linha(n=8, nome="Antiga", retirada=True)], [feicao()],
                               {1: {"locais": 1, "edls": 6, "edls_por_categoria": 6}}, self.bairros)
        r = plano["relatorio"]
        self.assertEqual((r["pontos_ativos"], r["linhas_retiradas"], r["edls_nas_abas"], r["edls_no_resumo"]), (1, 1, 5, 6))
        self.assertTrue(r["apto_para_carga"])

    def test_total_de_pontos_diferente_reprova(self):
        plano = e.montar_plano([linha()], [], {1: {"locais": 2, "edls": 5, "edls_por_categoria": 5}}, self.bairros)
        self.assertFalse(plano["relatorio"]["apto_para_carga"])

    def test_codigo_nao_depende_da_linha(self):
        self.assertEqual(e.codigo_ponto(linha(n=7)), e.codigo_ponto(linha(n=30)))
        self.assertNotEqual(e.codigo_ponto(linha(nome="A")), e.codigo_ponto(linha(nome="B")))

    def test_bairro_pelo_poligono(self):
        self.assertEqual(e.resolver_bairro(linha(bairro="Sem Nome"), -8.05, -34.9, self.bairros), (10, "poligono"))
        self.assertEqual(e.resolver_bairro(linha(bairro="Sem Nome"), None, None, self.bairros), (None, "sem_bairro"))


class TestSeguranca(unittest.TestCase):
    def test_carga_exige_autorizacao(self):
        for autorizacao in (None, "", "sim", "AUTORIZO-CARGA-GEVACZ"):
            with patch.object(e, "preparar") as preparar, self.assertRaises(PermissionError):
                e.executar("carga", autorizacao)
            preparar.assert_not_called()


if __name__ == "__main__":
    unittest.main()
