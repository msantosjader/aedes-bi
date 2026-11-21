"""Fila InfoDengue: retomada por município e prioridade à diária."""
import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from aedes import fila_infodengue


class TestFilaInfoDengue(unittest.TestCase):
    def setUp(self):
        self.c = MagicMock()
        self.c.__enter__.return_value = self.c
        self.bloco = (10, ['2611606'], date(2025, 1, 1), date(2025, 12, 31), 1, 0)
        self.patchers = [patch.object(fila_infodengue, 'conectar', return_value=self.c),
                         patch.object(fila_infodengue.fila_carga, 'recuperar'),
                         patch.object(fila_infodengue.fila_carga, 'proximo'),
                         patch.object(fila_infodengue.fila_carga, 'iniciar'),
                         patch.object(fila_infodengue.fila_carga, 'concluir'),
                         patch.object(fila_infodengue.fila_carga, 'falhar'),
                         patch.object(fila_infodengue.infodengue, 'coletar', return_value={'linhas': 42, 'municipios_falha': []}),
                         patch.object(fila_infodengue.motores, 'executar_etapa'),
                         patch.object(fila_infodengue.time, 'sleep'),
                         patch.object(fila_infodengue.log, 'exception')]
        self.mocks = [p.start() for p in self.patchers]
        self.addCleanup(lambda: [p.stop() for p in reversed(self.patchers)])

    def test_espera_diaria(self):
        self.c.execute.return_value.fetchone.return_value = None
        with patch.object(fila_infodengue.fila_carga, 'pendentes', return_value=2):
            self.assertEqual(fila_infodengue._processar(), {'status': 'aguardando_diaria', 'pendentes': 2})
        self.mocks[6].assert_not_called()

    def test_um_municipio_por_bloco(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_infodengue.hoje()),), ('dengue','coleta'), (42,)]
        self.mocks[2].side_effect = [self.bloco, None]
        self.assertEqual(fila_infodengue._processar()['blocos'], 1)
        self.mocks[6].assert_called_once_with('dengue', self.bloco[2], self.bloco[3], ['2611606'])
        self.mocks[7].assert_called_once_with('infodengue_gold', municipios=('2611606',))
        self.mocks[4].assert_called_once_with(self.c, 'infodengue', 10, 42)

    def test_retomada_nao_recoleta(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_infodengue.hoje()),), ('dengue','processamento'), (42,)]
        self.mocks[2].side_effect = [self.bloco, None]
        self.assertEqual(fila_infodengue._processar()['blocos'], 1)
        self.mocks[6].assert_not_called()

    def test_falha_pausa_sem_publicar(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_infodengue.hoje()),), ('dengue','coleta')]
        self.mocks[2].return_value = self.bloco
        self.mocks[6].side_effect = ValueError('fonte fora')
        self.assertEqual(fila_infodengue._processar()['status'], 'erro')
        self.mocks[5].assert_called_once_with('infodengue', 10, 0, 'fonte fora', 3)
        self.mocks[7].assert_not_called()


if __name__ == '__main__':
    unittest.main()
