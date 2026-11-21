"""Fila APAC: prioridade, retomada e uma exportação por bloco."""
import unittest
from datetime import date
from unittest.mock import MagicMock, call, patch

from aedes import fila_apac


class TestFilaApac(unittest.TestCase):
    def setUp(self):
        self.c = MagicMock()
        self.c.__enter__.return_value = self.c
        self.bloco = (10, ['2611606'], date(2025, 1, 1), date(2025, 12, 31), 1, 0)
        self.patchers = [patch.object(fila_apac, 'conectar', return_value=self.c),
                         patch.object(fila_apac.fila_carga, 'recuperar'),
                         patch.object(fila_apac.fila_carga, 'proximo', return_value=self.bloco),
                         patch.object(fila_apac.fila_carga, 'iniciar'),
                         patch.object(fila_apac.fila_carga, 'concluir'),
                         patch.object(fila_apac.fila_carga, 'falhar'),
                         patch.object(fila_apac.apac, 'coletar_diario', return_value={'linhas': 42}),
                         patch.object(fila_apac.motores, 'executar_etapa'),
                         patch.object(fila_apac.log, 'exception')]
        self.mocks = [p.start() for p in self.patchers]
        self.addCleanup(lambda: [p.stop() for p in reversed(self.patchers)])

    def test_espera_diaria(self):
        self.c.execute.return_value.fetchone.return_value = None
        with patch.object(fila_apac.fila_carga, 'pendentes', return_value=2):
            self.assertEqual(fila_apac._processar(), {'status': 'aguardando_diaria', 'pendentes': 2})
        self.mocks[6].assert_not_called()

    def test_exporta_uma_vez_e_publica_depois_do_qc(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_apac.hoje()),), ('coleta',), (42,)]
        self.assertEqual(fila_apac._processar()['status'], 'concluido')
        self.mocks[6].assert_called_once_with(self.bloco[2], self.bloco[3], ('2611606',))
        self.assertEqual(self.mocks[7].call_args_list, [call('chuva_qc', municipios=('2611606',)), call('chuva_superficie', municipios=('2611606',))])
        self.mocks[4].assert_called_once_with(self.c, 'apac', 10, 42)

    def test_retomada_apos_coleta_nao_reexporta(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_apac.hoje()),), ('processamento',), (42,)]
        self.assertEqual(fila_apac._processar()['status'], 'concluido')
        self.mocks[6].assert_not_called()
        self.mocks[7].assert_called()

    def test_falha_qc_nao_publica_superficie(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_apac.hoje()),), ('coleta',)]
        self.mocks[7].side_effect = ValueError('qc')
        self.assertEqual(fila_apac._processar()['status'], 'erro')
        self.mocks[7].assert_called_once_with('chuva_qc', municipios=('2611606',))
        self.mocks[5].assert_called_once_with('apac', 10, 0, 'qc', 3)
        self.mocks[4].assert_not_called()


if __name__ == '__main__':
    unittest.main()
