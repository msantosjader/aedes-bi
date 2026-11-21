"""A diária tenta todas as fontes e mantém histórico bloqueado até o final."""
import unittest
from contextlib import contextmanager
from unittest.mock import patch

from aedes import diaria_unica, fila_apac, fila_clima, fila_compesa, fila_infodengue


class TestDiariaUnica(unittest.TestCase):
    def test_falha_isolada_e_disparo_depois_da_barreira(self):
        eventos = []
        @contextmanager
        def barreira(exclusiva=False):
            self.assertTrue(exclusiva)
            eventos.append('trava')
            try:
                yield True
            finally:
                eventos.append('libera')
        def fonte(nome, falha=False):
            def executar():
                eventos.append(nome)
                if falha:
                    raise RuntimeError('erro')
                return {}
            return executar
        with patch.object(diaria_unica.fila_carga, 'prioridade_diaria', barreira), patch.object(diaria_unica.log, 'exception'):
            resultado = diaria_unica.executar([('apac', fonte('apac', True)), ('openmeteo', fonte('clima'))],
                                               [('fila', lambda: eventos.append('fila'))])
        self.assertEqual(eventos, ['trava', 'apac', 'clima', 'libera', 'fila'])
        self.assertEqual(resultado['apac']['status'], 'falha')
        self.assertEqual(resultado['openmeteo']['status'], 'sucesso')

    def test_falha_parcial_infodengue_visivel(self):
        @contextmanager
        def barreira(exclusiva=False):
            yield True
        with patch.object(diaria_unica.fila_carga, 'prioridade_diaria', barreira):
            resultado = diaria_unica.executar([('infodengue', lambda: {'dengue': {'falhas': 1}})], [])
        self.assertEqual(resultado['infodengue']['status'], 'parcial')

    def test_filas_nao_iniciam_durante_diaria(self):
        @contextmanager
        def bloqueada(exclusiva=False):
            yield False
        for fila in (fila_apac, fila_clima, fila_compesa, fila_infodengue):
            with self.subTest(fila=fila.__name__), patch.object(fila.fila_carga, 'prioridade_diaria', bloqueada), \
                 patch.object(fila, '_processar_com_trava') as processar:
                self.assertEqual(fila.processar()['status'], 'aguardando_diaria_unica')
                processar.assert_not_called()


if __name__ == '__main__':
    unittest.main()
