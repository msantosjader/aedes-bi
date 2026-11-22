"""Integração das ovitrampas ao contrato dos motores."""
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from aedes import motores, ovt_publicacao as p
from aedes.motores import ovitrampas as o
from aedes.motores.contrato import Escopo

T = datetime(2026, 11, 22, 10, tzinfo=timezone.utc)


class TestMudanca(unittest.TestCase):
    def test_sem_publicacao_publica(self):
        self.assertTrue(p.mudou(None, None))

    def test_fonte_mais_nova_publica(self):
        self.assertTrue(p.mudou(T, T + timedelta(seconds=1)))

    def test_transacao_iniciada_pouco_antes_publica(self):
        self.assertTrue(p.mudou(T, T - timedelta(minutes=1)))

    def test_sem_mudanca_nao_publica(self):
        self.assertFalse(p.mudou(T, T - timedelta(hours=1)))
        self.assertFalse(p.mudou(T, None))


class TestMotor(unittest.TestCase):
    def test_etapa_registrada(self):
        self.assertIn("ovitrampas_gold", motores.ETAPAS)

    def test_spark_conclui_no_postgres(self):
        with patch.object(motores, "executar_local", return_value={"linhas": 1}) as local:
            r = motores.executar_etapa("ovitrampas_gold", "spark", municipios=("2611606",))
        self.assertEqual((r["motor"], r["linhas"]), ("postgres", 1))
        self.assertNotIn("motor_solicitado", r)
        self.assertEqual(local.call_args.args[:2], ("ovitrampas_gold", "postgres"))
        self.assertNotIn("solicitado", local.call_args.kwargs)

    def test_outro_municipio_nao_publica(self):
        with patch.object(o, "execucao_exclusiva") as trava:
            r = o.executar_postgres(Escopo(("2609600",)))
        self.assertEqual(r["linhas"], 0)
        trava.assert_not_called()


class TestAtualizar(unittest.TestCase):
    def test_diaria_em_andamento_aguarda(self):
        with patch.object(p.fila_carga, "prioridade_diaria") as trava, patch.object(p.motores, "executar_etapa") as etapa:
            trava.return_value.__enter__.return_value = False
            self.assertEqual(p.atualizar()["status"], "aguardando_diaria_unica")
        etapa.assert_not_called()


if __name__ == "__main__":
    unittest.main()
