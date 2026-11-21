"""Regressões do processamento da fila após generalização por fonte."""
import unittest
from unittest.mock import MagicMock, patch

import httpx

from aedes import fila_clima


class TestFilaClima(unittest.TestCase):
    def setUp(self):
        self.conexao = MagicMock()
        self.conexao.__enter__.return_value = self.conexao
        self.patchers = [patch.object(fila_clima, 'conectar', return_value=self.conexao),
                         patch.object(fila_clima, '_config', return_value=str(fila_clima.hoje())),
                         patch.object(fila_clima, 'saldo', return_value=100),
                         patch.object(fila_clima.fila_carga, 'recuperar'),
                         patch.object(fila_clima.fila_carga, 'proximo'),
                         patch.object(fila_clima.fila_carga, 'iniciar'),
                         patch.object(fila_clima.fila_carga, 'concluir'),
                         patch.object(fila_clima, '_devolver'),
                         patch.object(fila_clima, '_falhar'),
                         patch.object(fila_clima.openmeteo, 'coletar_observado'),
                         patch.object(fila_clima.openmeteo, 'publicar_clima')]
        self.mocks = [p.start() for p in self.patchers]
        self.addCleanup(lambda: [p.stop() for p in reversed(self.patchers)])
        self.bloco = (10, ['2611606'], '2025-01-01', '2025-12-31', 20, 0)

    def test_sucesso_publica_e_nao_repete(self):
        self.mocks[4].side_effect = [self.bloco, None]
        self.mocks[9].return_value = {'linhas': 12}
        r = fila_clima._processar()
        self.assertEqual((r['blocos'], r['municipios']), (1, 1))
        self.mocks[6].assert_called_once_with(self.conexao, 'openmeteo', 10, 12)
        self.mocks[10].assert_called_once_with({}, ('2611606',))

    def test_sem_saldo_preserva_bloco(self):
        self.mocks[4].return_value = self.bloco
        self.mocks[2].return_value = 0
        self.assertEqual(fila_clima._processar()['status'], 'saldo de chamadas esgotado')
        self.mocks[5].assert_not_called()
        self.mocks[9].assert_not_called()

    def test_429_devolve_bloco_e_para(self):
        self.mocks[4].return_value = self.bloco
        request = httpx.Request('GET', 'https://example.org')
        self.mocks[9].side_effect = httpx.HTTPStatusError('limite', request=request, response=httpx.Response(429, request=request))
        self.assertEqual(fila_clima._processar()['status'], 'limite da API')
        self.mocks[7].assert_called_once()
        self.mocks[8].assert_not_called()

    def test_aguarda_diaria(self):
        self.mocks[1].return_value = '2020-01-01'
        with patch.object(fila_clima.fila_carga, 'pendentes', return_value=2):
            self.assertEqual(fila_clima._processar(), {'status': 'aguardando_diaria', 'pendentes': 2})
        self.mocks[4].assert_not_called()

    def test_indisponibilidade_devolve_bloco(self):
        self.mocks[4].return_value = self.bloco
        self.mocks[9].side_effect = httpx.ConnectError('sem conexão')
        self.assertEqual(fila_clima._processar()['status'], 'API indisponível')
        self.mocks[7].assert_called_once()
        self.mocks[8].assert_not_called()

    def test_erro_registrado_e_proximo_bloco_processado(self):
        self.mocks[4].side_effect = [self.bloco, None]
        self.mocks[9].side_effect = ValueError('erro')
        fila_clima._processar()
        self.mocks[8].assert_called_once_with(10, 0, 'erro')
        self.mocks[10].assert_not_called()


if __name__ == '__main__':
    unittest.main()
