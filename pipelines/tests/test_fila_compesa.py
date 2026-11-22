"""Regressões da fila Compesa: lotes, ordem e isolamento de publicação."""
import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from aedes import fila_compesa


class TestFilaCompesa(unittest.TestCase):
    def setUp(self):
        self.c = MagicMock()
        self.c.__enter__.return_value = self.c
        self.bloco = (10, ['2611606'], date(2025, 1, 1), date(2025, 12, 31), 1, 0)
        self.patchers = [patch.object(fila_compesa, 'conectar', return_value=self.c),
                         patch.object(fila_compesa.fila_carga, 'recuperar'),
                         patch.object(fila_compesa.fila_carga, 'proximo', return_value=self.bloco),
                         patch.object(fila_compesa.fila_carga, 'iniciar'),
                         patch.object(fila_compesa.fila_carga, 'concluir'),
                         patch.object(fila_compesa.fila_carga, 'falhar'),
                         patch.object(fila_compesa.compesa, 'coletar_calendario', return_value={'linhas': 4}),
                         patch.object(fila_compesa.compesa, 'publicar_areas'),
                         patch.object(fila_compesa.compesa, '_ids_area_proprias', return_value=['a', 'b']),
                         patch.object(fila_compesa.log, 'exception')]
        self.mocks = [p.start() for p in self.patchers]
        self.addCleanup(lambda: [p.stop() for p in reversed(self.patchers)])

    def respostas(self, fase, restantes, areas):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_compesa.hoje()),),
            (50, 'calendario', ['a'], fase), (restantes,), (areas,), (4,)]

    def test_espera_diaria(self):
        self.c.execute.return_value.fetchone.return_value = None
        with patch.object(fila_compesa.fila_carga, 'pendentes', return_value=2):
            self.assertEqual(fila_compesa._processar(), {'status': 'aguardando_diaria', 'pendentes': 2})
        self.mocks[6].assert_not_called()

    def test_falha_na_coleta_pausa_a_fila(self):
        self.respostas('coleta', 1, ['a'])
        self.mocks[6].side_effect = RuntimeError('Compesa recusou a consulta')
        with patch.object(fila_compesa, 'pausar') as pausar:
            self.assertEqual(fila_compesa._processar()['status'], 'erro')
        pausar.assert_called_once_with('Compesa recusou a consulta')

    def test_fila_pausada_nao_coleta(self):
        self.c.execute.return_value.fetchone.return_value = (True,)
        with patch.object(fila_compesa, 'pausa', return_value='recusa'), patch.object(fila_compesa, '_processar') as proc:
            self.assertEqual(fila_compesa._processar_com_trava()['status'], 'pausada')
        proc.assert_not_called()

    def test_lote_intermediario_nao_publica(self):
        self.respostas('coleta', 1, ['a'])
        r = fila_compesa._processar()
        self.assertFalse(r['publicado'])
        self.mocks[6].assert_called_once_with(self.bloco[2], self.bloco[3], municipios=('2611606',), areas=('a',), publicar=False)
        self.mocks[7].assert_not_called()
        self.mocks[4].assert_called_once_with(self.c, 'compesa', 10, 4)

    def test_ultimo_lote_publica_apenas_areas_autorizadas(self):
        self.respostas('coleta', 0, ['a', 'b', 'outra'])
        self.assertTrue(fila_compesa._processar()['publicado'])
        self.mocks[7].assert_called_once_with('calendario', self.bloco[2], self.bloco[3], ['a', 'b'])

    def test_retomada_nao_recoleta(self):
        self.respostas('processamento', 0, ['a'])
        self.assertTrue(fila_compesa._processar()['publicado'])
        self.mocks[6].assert_not_called()

    def test_falha_na_coleta_nao_publica(self):
        self.c.execute.return_value.fetchone.side_effect = [(str(fila_compesa.hoje()),), (50, 'calendario', ['a'], 'coleta')]
        self.mocks[6].side_effect = ValueError('erro')
        self.assertEqual(fila_compesa._processar()['status'], 'erro')
        self.mocks[7].assert_not_called()
        self.mocks[5].assert_called_once_with('compesa', 10, 0, 'erro', 3)


if __name__ == '__main__':
    unittest.main()
