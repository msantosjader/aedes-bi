"""Republica as ovitrampas quando leituras, locais ou dados de contexto mudam."""
from __future__ import annotations

from datetime import datetime, timedelta

from . import fila_carga, motores
from .comum import conectar
from .motores.contrato import MUNICIPIO_PADRAO
from .motores.ovitrampas import ETAPA

MARGEM = timedelta(minutes=5)  # Cobre transação iniciada antes da publicação e confirmada durante ela.
CONSULTA = """
SELECT (SELECT max(iniciado_em) FROM ops.motor_execucao WHERE etapa = %s AND status = 'sucesso'),
       GREATEST(
         (SELECT max(finalizado_em) FROM ops.motor_execucao
          WHERE etapa IN ('chuva_superficie', 'clima_gold', 'abastecimento_gold') AND status = 'sucesso'),
         (SELECT max(finalizado_em) FROM vig.processamento
          WHERE fluxo IN ('gevacz-etl', 'gevacz-edl') AND modo = 'carga' AND status = 'sucesso'),
         (SELECT max(registrado_em) FROM vig.leitura),
         (SELECT max(registrado_em) FROM vig.visita),
         (SELECT max(registrado_em) FROM vig.local_versao),
         (SELECT max(registrado_em) FROM vig.armadilha_instalacao),
         (SELECT max(registrado_em) FROM vig.edl_instalacao))"""


def mudou(ultima: datetime | None, fontes: datetime | None) -> bool:
    """Compara com o início da última publicação, com margem. Na dúvida, publica de novo."""
    return ultima is None or (fontes is not None and fontes > ultima - MARGEM)


def atualizar(forcar: bool = False) -> dict:
    with fila_carga.prioridade_diaria() as livre:
        if not livre:
            return {"status": "aguardando_diaria_unica"}
        with conectar() as c:
            ultima, fontes = c.execute(CONSULTA, (ETAPA,)).fetchone()
        if not forcar and not mudou(ultima, fontes):
            return {"status": "sem_mudancas"}
        return {"status": "publicado", **motores.executar_etapa(ETAPA, municipios=(MUNICIPIO_PADRAO,))}
