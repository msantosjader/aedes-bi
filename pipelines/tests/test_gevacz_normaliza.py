"""Códigos, bairros, coordenadas e leitores, com dados fictícios."""
import io
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path

import openpyxl
import shapefile
from shapely.geometry import box

from aedes import gevacz_cadastro as cad
from aedes import gevacz_leitores as lei
from aedes import gevacz_normaliza as n

WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]'


class TestCodigos(unittest.TestCase):
    def test_de_para(self):
        casos = {
            "REC 1001": ("REC1001", "id_normalizado", "identico"),
            "DUN/2001": ("DUN2001", "id_normalizado", "identico"),
            "ND7001": ("NDT7001", "id_prefixo_antigo", "prefixo_antigo"),
            "VG 7001": ("VGM7001", "id_prefixo_antigo", "prefixo_antigo"),
            "EM4001": ("EME4001", "id_prefixo_antigo", "prefixo_antigo"),
            "IR4001": ("IRE4001", "id_prefixo_antigo", "prefixo_antigo"),
            "MG5001": ("MGR5001", "id_prefixo_antigo", "prefixo_antigo"),
            "ZU4001": ("ZUM4001", "id_prefixo_antigo", "prefixo_antigo"),
            "MC7001": ("MCN7001", "id_prefixo_antigo", "prefixo_antigo"),
            "VAR74145": ("VAR4145", "id_var_5_digitos", "var_5_digitos"),
            "MCZ7026": ("MCX7026", "id_erro_digitacao", "erro_digitacao"),
        }
        for entrada, (codigo, regra, cadastro) in casos.items():
            c = n.normalizar_codigo(entrada)
            self.assertEqual((c.codigo, c.regra, c.regra_cadastro), (codigo, regra, cadastro), entrada)

    def test_rejeita_invalidos(self):
        for entrada in ("", None, "TOTAL", "XY1234", "ABCD1234", "VAR84145", "MCZ7031X"):
            self.assertIsNone(n.normalizar_codigo(entrada), entrada)

    def test_campos_do_shapefile(self):
        for valor, esperado in (("AFR2001", "AFR2001"), ("DUN/2001", "DUN2001"), ("ENC/20001", "ENC2001"), ("id afg-5001", "AFG5001")):
            self.assertEqual(n.codigo_de_campo_shapefile(valor).codigo, esperado)
        for valor in ("JORDAO", "0", "Placemark", "planilha coordenadas MANGUEIRA", "ABC/29999"):
            self.assertIsNone(n.codigo_de_campo_shapefile(valor), valor)


class TestBairros(unittest.TestCase):
    def test_normaliza(self):
        casos = {"IBURA 01": "IBURA", "BARRO 1 12": "BARRO", "B. DO RECIFE": "RECIFE", "RECIFE ANTIGO": "RECIFE",
                 "POÇO DA PANELA": "POCO", "VÁRZEA IV (UR-7)": "VARZEA", "V. UR-7": "VARZEA", "V. CDU": "VARZEA",
                 "JARDIM S. PAULO 2": "JARDIM SAO PAULO", "ENG. DO MEIO": "ENGENHO DO MEIO",
                 "M. DA CONCEIÇÃO": "MORRO DA CONCEICAO", "VASCO DA GAMA II": "VASCO DA GAMA"}
        for entrada, esperado in casos.items():
            self.assertEqual(n.normalizar_bairro(entrada), esperado, entrada)

    def test_torroes_do_ds_ii_e_torreao(self):
        self.assertEqual(lei.bairro_do_arquivo("x/DS 2/torroes.shp", "2"), "TORREAO")
        self.assertEqual(lei.bairro_do_arquivo("x/DS 4/torroes.shp", "4"), "TORROES")


class TestCoordenadas(unittest.TestCase):
    def proximo(self, c, lat, lon):
        self.assertTrue(c.valida)
        self.assertAlmostEqual(c.lat, lat, places=5)
        self.assertAlmostEqual(c.lon, lon, places=5)

    def test_decimal_com_sujeira(self):
        for lat, lon in (("-8.0518288", "-34.8722001"), ("8. 0518288", "34. 8722001"), ("-8,0518288", "-34,8722001"),
                         ("--8.0518288 S", "-34.8722001 W"), ("-81164942", "-34.9381758")):
            self.assertTrue(n.converter_coordenada(lat, lon).valida, lat)

    def test_separador_ausente(self):
        self.proximo(n.converter_coordenada("-81164942", "-34.9381758"), -8.1164942, -34.9381758)
        self.proximo(n.converter_coordenada("-8.10960364", -3492230552), -8.10960364, -34.92230552)
        self.proximo(n.converter_coordenada("-8.10960364", -3492230552.0), -8.10960364, -34.92230552)

    def test_graus_minutos_segundos(self):
        self.proximo(n.converter_coordenada("-7. 5954795", "-34. 5516959"), -(7 + 59 / 60 + 54.795 / 3600), -(34 + 55 / 60 + 16.959 / 3600))
        self.proximo(n.converter_coordenada("-8. 017729", "-34. 5416567"), -(8 + 17.729 / 3600), -(34 + 54 / 60 + 16.567 / 3600))
        self.proximo(n.converter_coordenada("-8. 04244", "34. 5411476"), -(8 + 4.244 / 3600), -(34 + 54 / 60 + 11.476 / 3600))
        self.assertIn("coord_graus", n.converter_coordenada("-8. 017729", "-34. 5416567").regras)

    def test_latitude_decimal_nao_e_lida_como_graus(self):
        self.proximo(n.converter_coordenada("-8.017729", "-34.9416567"), -8.017729, -34.9416567)

    def test_invalidas(self):
        self.assertFalse(n.converter_coordenada("", "").valida)
        self.assertFalse(n.converter_coordenada("-8.8778073", "-34.9177224").valida)
        self.assertFalse(n.converter_coordenada("-8.05", "-34.22698").valida)

    def test_variantes_de_digito(self):
        self.assertIn(-8.078847, n.variantes_latitude("-8.088847"))
        self.assertIn(-8.0778073, n.variantes_latitude("-8.8778073"))
        self.assertNotIn(-8.088847, n.variantes_latitude("-8.088847"))


class TestLeitores(unittest.TestCase):
    def test_planilha_larga(self):
        linhas = [["cabeçalho"], ["BAIRRO", "AGENTE", "", "QT", "ID. OVT", "", "DATA", "NÚMERO OVOS", "OBS"],
                  ["CENTRO", "ANA/12.345-6", "", 7.0, "ABC1001", "", datetime(2025, 1, 20), 12.0, "", "", "", "F"],
                  ["", "ANA/12.345-6", "", 8.0, "ABC/1002", "", "17/140", "E", "e"],
                  ["FECHADO", 3.0, "", "", "", "", 9999.0, 9999.0, ""]]
        saida = lei.linhas_largas(linhas, "a.xls", "ABA", 2025, "I")
        self.assertEqual([l.id_original for l in saida], ["ABC1001", "ABC/1002"])
        self.assertEqual((saida[1].bairro, saida[0].quarteirao, saida[0].linha), ("CENTRO", "7", 3))
        c1, c2 = saida[0].ciclos
        self.assertEqual((c1.ciclo, c1.data, c1.ovos), (1, date(2025, 1, 20), 12.0))
        self.assertEqual((c2.ciclo, c2.observacao, c2.ovos), (2, "F", None))
        self.assertEqual((saida[1].ciclos[0].data_texto, saida[1].ciclos[0].ovos_texto, saida[1].ciclos[0].observacao), ("17/140", "E", "E"))

    def test_aba_com_uma_coluna_a_menos(self):
        linhas = [["BAIRRO", "AGENTE", "QT", "ID. OVT", "", "DATA", "NÚMERO OVOS", "OBS", "DATA", "NÚMERO OVOS", "OBS"],
                  ["BOA VISTA", "ANA/12.345-6", 5.0, "BVS1001", "", datetime(2024, 1, 16), 228.0, "", "", "", "F"]]
        l = lei.linhas_largas(linhas, "a.xls", "BOA VISTA", 2024, "I")[0]
        self.assertEqual((l.id_original, l.agente, l.quarteirao), ("BVS1001", "ANA/12.345-6", "5"))
        self.assertEqual([(c.ciclo, c.data, c.ovos, c.observacao) for c in l.ciclos],
                         [(1, date(2024, 1, 16), 228.0, ""), (2, None, None, "F")])

    def test_planilha_larga_com_colunas_deslocadas(self):
        linhas = [["BAIRRO", "AGENTE", "", "QT", "ID. OVT", "", "DATA", "NÚMERO OVOS", "OBS"],
                  ["CENTRO", "ANA", "", 7.0, "ABC1001", "", "", datetime(2024, 8, 29), 182.0]]
        c = lei.linhas_largas(linhas, "a.xls", "ABA", 2024, "I")[0].ciclos[0]
        self.assertEqual((c.data, c.ovos, c.observacao, c.alerta), (date(2024, 8, 29), 182.0, "", "colunas_deslocadas"))

    def _xlsx(self, abas):
        livro = openpyxl.Workbook()
        livro.remove(livro.active)
        for nome, linhas in abas.items():
            aba = livro.create_sheet(nome)
            for l in linhas:
                aba.append(l)
        saida = io.BytesIO()
        livro.save(saida)
        return saida.getvalue()

    def test_planilha_longa(self):
        cab = ["Ano", "CICLOS", "DS", "BAIRRO", "BAIRRO_AREA", "AGENTE / MATRICULA", "QT", "ID_OVT", "DT_COLETA", "DT_ENTREGA_APOIO",
               "DT_ENTREGA_LAB", "DT_LEITURA", "NM_TEC_LAB", "DT_DIG", "DT_ENVIO_DS", "N_OVOS", "OBS\nF (Fechado)"]
        dados = [2026, 2, "I", "CENTRO", "CENTRO 1", "ANA/12.345-6", 7, "ABC1001", datetime(2026, 2, 12), None, None, None, "TEC", None, None, None, "f"]
        saida = lei.ler_longo(self._xlsx({"CICLO 1": [cab, dados], "Plan1": []}), "b.xlsx")
        self.assertEqual(len(saida), 1)
        self.assertEqual((saida[0].ciclo, saida[0].coleta, saida[0].observacao, saida[0].ovos, saida[0].linha), (2, date(2026, 2, 12), "F", None, 2))

    def test_georreferenciamento(self):
        conteudo = self._xlsx({"DS II - ID OVT": [[" "], ["BAIRRO", "ID OVT", "LATITUDE", "LONGITUDE", "ENDEREÇO", "QT", "AGENTE/MATRÍCULA", "DATA"],
                                                  ["CENTRO", "ABC 1001", "-8.05", "-34.9", "Rua A, 1", 3, "ANA", None]]})
        saida = lei.ler_georreferenciamento(conteudo, "g.xlsx")
        self.assertEqual((saida[0].distrito, saida[0].id_original, saida[0].endereco, saida[0].linha), ("II", "ABC 1001", "Rua A, 1", 3))

    def _shape(self, campos, registros, prj=WGS84):
        with tempfile.TemporaryDirectory() as pasta:
            base = Path(pasta) / "centro"
            w = shapefile.Writer(str(base), shapeType=shapefile.POINT)
            for campo in campos:
                w.field(campo, "C", size=80)
            for (x, y), valores in registros:
                w.point(x, y)
                w.record(*valores)
            w.close()
            caminho = "z/DS 2/centro.shp"
            arquivos = {f"z/DS 2/centro{e}": (base.with_suffix(e)).read_bytes() for e in (".shp", ".shx", ".dbf")}
            arquivos["z/DS 2/centro.prj"] = prj.encode()
            return lei.ler_shapefile(arquivos, caminho)

    def test_shapefile_ordem_dos_campos(self):
        saida = self._shape(["Name", "FolderPath"], [((-34.9, -8.05), ("0", "ABC2001")), ((-34.91, -8.06), ("ABC2002", "BAIRRO")), ((-34.92, -8.07), ("0", "BAIRRO"))])
        self.assertEqual([p.codigo.codigo if p.codigo else None for p in saida], ["ABC2001", "ABC2002", None])
        self.assertEqual((saida[0].lat, saida[0].lon, saida[0].distrito), (-8.05, -34.9, "2"))

    def test_shapefile_aceita_ponto_com_altitude(self):
        with tempfile.TemporaryDirectory() as pasta:
            base = Path(pasta) / "centro"
            w = shapefile.Writer(str(base), shapeType=shapefile.POINTZ)
            w.field("Name", "C", size=20)
            w.pointz(-34.9, -8.05, 0)
            w.record("ABC2001")
            w.close()
            arquivos = {f"z/DS 2/centro{e}": base.with_suffix(e).read_bytes() for e in (".shp", ".shx", ".dbf")}
            arquivos["z/DS 2/centro.prj"] = WGS84.encode()
            saida = lei.ler_shapefile(arquivos, "z/DS 2/centro.shp")
        self.assertEqual((saida[0].codigo.codigo, saida[0].lat), ("ABC2001", -8.05))

    def test_shapefile_rejeita_projecao_nao_prevista(self):
        with self.assertRaises(ValueError):
            self._shape(["Name"], [((1, 1), ("ABC2001",))], 'PROJCS["UTM",GEOGCS["X"]]')


def geo(codigo, lat, lon, bairro="CENTRO", distrito="II"):
    return lei.LinhaGeorreferenciamento("g.xlsx", "DS", 1, distrito, bairro, codigo, lat, lon, "Rua", "1", "A")


def ponto(codigo, lat, lon, indice=0):
    return lei.PontoShapefile("s.shp", indice, "2", "CENTRO", n.normalizar_codigo(codigo) if codigo else None, lat, lon)


class TestPosicoes(unittest.TestCase):
    bairros = {"CENTRO": box(-34.95, -8.15, -34.85, -8.0)}

    def test_shapefile_fora_de_recife_usa_excel(self):
        p, _ = cad.resolver_posicoes([geo("ABC2001", "-8.05", "-34.90")], [ponto("ABC2001", -34.99, 0.0)], self.bairros)
        self.assertEqual((p["ABC2001"].fonte, p["ABC2001"].lat, p["ABC2001"].lon), ("excel_convertido", -8.05, -34.90))

    def test_shapefile_tem_prioridade(self):
        p, conflitos = cad.resolver_posicoes([geo("ABC2001", "-8.09", "-34.91")], [ponto("ABC2001", -8.05, -34.90)], self.bairros)
        self.assertEqual((p["ABC2001"].lat, p["ABC2001"].fonte, p["ABC2001"].confianca), (-8.05, "shapefile", "alta"))
        self.assertEqual(conflitos, [])

    def test_conflito_no_shapefile(self):
        _, conflitos = cad.resolver_posicoes([geo("ABC2001", "-8.05", "-34.90")], [ponto("ABC2001", -8.05, -34.90), ponto("ABC2001", -8.06, -34.90, 1)], self.bairros)
        self.assertEqual(conflitos, ["ABC2001"])

    def test_pareia_ponto_sem_id_no_mesmo_bairro(self):
        p, _ = cad.resolver_posicoes([geo("ABC2001", "-8.05000", "-34.90000"), geo("ABC2002", "-8.06000", "-34.91000")],
                                     [ponto(None, -8.06005, -34.91005, 0), ponto(None, -8.05005, -34.90005, 1)], self.bairros)
        self.assertEqual((p["ABC2001"].lat, p["ABC2002"].lat), (-8.05005, -8.06005))
        self.assertEqual(p["ABC2001"].fonte, "shapefile")

    def test_digito_errado_acha_ponto_mas_grava_shapefile(self):
        p, _ = cad.resolver_posicoes([geo("ABC2001", "-8.05000", "-34.90000"), geo("ABC2002", "-8.8778073", "-34.9177224")],
                                     [ponto(None, -8.05001, -34.90001, 0), ponto(None, -8.07785, -34.91770, 1)], self.bairros)
        self.assertEqual((p["ABC2002"].lat, p["ABC2002"].confianca), (-8.07785, "media"))
        self.assertIn("coord_digito_latitude", p["ABC2002"].regras)

    def test_excel_so_vale_dentro_do_bairro(self):
        p, _ = cad.resolver_posicoes([geo("ABC2001", "-8.05", "-34.90"), geo("ABC2002", "-7.95", "-34.90")], [], self.bairros)
        self.assertEqual((p["ABC2001"].fonte, p["ABC2002"].fonte), ("excel_convertido", "sem_posicao"))
        self.assertIsNone(p["ABC2002"].lat)


if __name__ == "__main__":
    unittest.main()
