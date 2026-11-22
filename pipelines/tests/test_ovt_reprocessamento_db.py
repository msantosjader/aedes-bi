"""Correção e mudança de local até os indicadores. Cada teste termina com rollback."""
import os
import unittest

from psycopg.types.json import Jsonb

from aedes import ovt_contexto, ovt_gold
from aedes.comum import conectar

RECIFE = "2611606"


@unittest.skipUnless(os.getenv("RUN_VIG_DB") == "1", "requer RUN_VIG_DB=1 e banco de desenvolvimento")
class TestReprocessamento(unittest.TestCase):
    def setUp(self):
        self.c = conectar()
        self.c.execute("SELECT pg_advisory_xact_lock(%s)", (ovt_gold.TRAVA_PUBLICACAO,))
        linha = self.c.execute("""
            SELECT g.armadilha_id, i.local_id, g.bairro_id, g.distrito_id, g.celula_id
            FROM gold.ovt_palheta_ciclo g
            JOIN vig.armadilha_instalacao i ON i.armadilha_id = g.armadilha_id AND i.fim IS NULL
            WHERE g.examinada AND g.celula_id IS NOT NULL
            GROUP BY 1, 2, 3, 4, 5 HAVING count(DISTINCT g.ciclo_id) >= 40 ORDER BY 1 LIMIT 1""").fetchone()
        if not linha:
            self.c.rollback()
            self.c.close()
            self.skipTest("sem palhetas publicadas")
        self.armadilha, self.local, self.bairro, self.distrito, self.celula = linha
        self.novo_bairro, self.novo_distrito, lat, lon = self.c.execute("""
            SELECT b.id, b.distrito_id, ST_Y(p), ST_X(p)
            FROM ref.bairro b CROSS JOIN LATERAL ST_PointOnSurface(b.geom) p
            WHERE b.municipio_ibge = %s AND b.distrito_id <> %s AND b.area_km2 > 1
              AND EXISTS (SELECT 1 FROM ref.grade_chuva g WHERE g.municipio_ibge = %s AND ST_Covers(g.geom, p))
            ORDER BY b.id LIMIT 1""", (RECIFE, self.distrito, RECIFE)).fetchone()
        self.destino = {"bairro_id": self.novo_bairro, "lat": lat, "lon": lon}
        self.total = self.totais()
        self.processamento = self.c.execute("""INSERT INTO vig.processamento (fluxo, modo, versao_codigo, versao_regras)
            VALUES ('teste', 'simulacao', 'teste', 'teste') RETURNING id""").fetchone()[0]
        self.versoes = dict(self.c.execute("SELECT id, versao_publicada FROM vig.ciclo").fetchall())
        self.ciclos = dict(self.c.execute("""SELECT ciclo_id, c.instalacao_prevista FROM gold.ovt_palheta_ciclo g
            JOIN vig.ciclo c ON c.id = g.ciclo_id WHERE g.armadilha_id = %s""", (self.armadilha,)).fetchall())

    def tearDown(self):
        if not self.c.closed:
            self.c.rollback()
            self.c.close()

    def totais(self):
        return self.c.execute("""SELECT sum(palhetas), sum(examinadas), sum(positivas), sum(ovos)
                                 FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio'""").fetchone()

    def republicar(self):
        r = ovt_gold.publicar(self.c.cursor(), self.processamento)
        ovt_contexto.calcular(self.c.cursor(), self.processamento)
        self.assertEqual(self.totais(), self.total)
        return r

    def territorios(self):
        return dict(self.c.execute("SELECT ciclo_id, bairro_id FROM gold.ovt_palheta_ciclo WHERE armadilha_id = %s",
                                   (self.armadilha,)).fetchall())

    def corrigir(self, dados):
        self.c.execute("SELECT vig.corrigir_local(%s, %s, 'Ponto registrado errado', 'teste', 'app', 'alta')",
                       (self.local, Jsonb(dados)))

    def mudar(self, data):
        self.c.execute("""SELECT vig.mudar_local_armadilha(%s, %s, 'exata', %s, 'Armadilha movida', 'teste', 'app', 'alta')""",
                       (self.armadilha, data, Jsonb(self.destino)))

    def test_correcao_move_todo_o_historico(self):
        self.corrigir(self.destino)
        r = self.republicar()
        self.assertEqual(set(self.territorios().values()), {self.novo_bairro})
        self.assertEqual(set(r["ciclos_alterados"]), set(self.ciclos))
        novas = dict(self.c.execute("SELECT id, versao_publicada FROM vig.ciclo").fetchall())
        for ciclo, versao in self.versoes.items():
            self.assertEqual(novas[ciclo] - versao, 1 if ciclo in self.ciclos else 0)

    def test_mudanca_preserva_o_passado(self):
        datas = sorted(self.ciclos.values())
        corte = datas[len(datas) // 2]
        self.mudar(corte)
        r = self.republicar()
        saida = self.territorios()
        for ciclo, inicio in self.ciclos.items():
            self.assertEqual(saida[ciclo], self.novo_bairro if inicio >= corte else self.bairro)
        self.assertEqual(set(r["ciclos_alterados"]), {c for c, d in self.ciclos.items() if d >= corte})

    def test_mudanca_futura_nao_altera_publicado(self):
        self.mudar(max(self.ciclos.values()).replace(year=2030))
        r = self.republicar()
        self.assertEqual(set(self.territorios().values()), {self.bairro})
        self.assertEqual(r["ciclos_alterados"], [])

    def test_correcao_depois_de_mudanca_afeta_so_o_periodo_antigo(self):
        datas = sorted(self.ciclos.values())
        corte = datas[len(datas) // 2]
        self.mudar(corte)
        self.corrigir({"quarteirao": "99", "bairro_id": self.novo_bairro})
        self.republicar()
        self.assertEqual(set(self.territorios().values()), {self.novo_bairro})
        self.assertEqual(self.c.execute("""SELECT count(*) FROM vig.local_versao WHERE local_id = %s""", (self.local,)).fetchone()[0], 2)

    def test_local_sem_bairro_usa_poligono(self):
        self.corrigir({**self.destino, "bairro_id": None})
        self.republicar()
        self.assertEqual(set(self.territorios().values()), {self.novo_bairro})

    def test_republicar_sem_mudanca_nao_sobe_versao(self):
        self.assertEqual(self.republicar()["ciclos_alterados"], [])
        self.assertEqual(dict(self.c.execute("SELECT id, versao_publicada FROM vig.ciclo").fetchall()),
                         {c: v + (1 if v == 0 and c in dict(self.c.execute("SELECT DISTINCT ciclo_id, 1 FROM gold.ovt_palheta_ciclo").fetchall()) else 0)
                          for c, v in self.versoes.items()})


if __name__ == "__main__":
    unittest.main()
