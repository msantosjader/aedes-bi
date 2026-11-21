"""Motor padrão: interpolação em SQL, sem dependências adicionais."""
from __future__ import annotations

from ..comum import conectar, ingestao
from .contrato import Escopo, execucao_exclusiva, limpar_carga, publicar
from .progresso import Progresso

SQL = """
INSERT INTO gold.chuva_celula_dia_carga (celula_id, data, chuva_mm, n_estacoes, dist_media_km)
WITH a AS (
  SELECT q.codigo, q.data, q.chuva_aprovada_mm m FROM silver.chuva_estacao_qc q
  JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
  WHERE q.flag_qc = 'OK' AND NOT e.alerta_vies AND t.tipo <> 'convencional'
), e AS (
  SELECT r.municipio_ibge, a.* FROM a JOIN ref.rede_chuva r USING (codigo)
  WHERE r.municipio_ibge = ANY(%(municipios)s)
), d AS (SELECT municipio_ibge, data FROM e GROUP BY 1, 2 HAVING count(*) >= 5),
r AS (
  SELECT g.celula_id, e.data, e.m, g.dist_m,
    row_number() OVER (PARTITION BY g.celula_id, e.data ORDER BY g.dist_m, e.codigo) rn
  FROM e JOIN d USING (municipio_ibge, data)
  JOIN ref.grade_chuva c ON c.municipio_ibge = e.municipio_ibge
  JOIN ref.grade_estacao g ON g.celula_id = c.id AND g.codigo = e.codigo
  WHERE g.dist_m <= 20000
)
SELECT celula_id, data,
  round((sum(m / power(GREATEST(dist_m, 50), 2)) / sum(1 / power(GREATEST(dist_m, 50), 2)))::numeric, 3)::double precision,
  count(*), round((avg(dist_m) / 1000)::numeric, 3)::double precision
FROM r WHERE rn <= 4 GROUP BY 1, 2
"""


FASES = ["Preparar", "Calcular no banco", "Validar e publicar"]


def executar(escopo: Escopo = Escopo(), solicitado: str | None = None, mensagem: str | None = None) -> dict:
    with execucao_exclusiva():
        return _executar(escopo, solicitado, mensagem)


def _executar(escopo: Escopo, solicitado: str | None, mensagem: str | None) -> dict:
    prog = Progresso("postgres", FASES, solicitado, mensagem, "chuva_superficie", escopo.rotulo)
    try:
        with ingestao("gold_chuva", "gold-chuva-postgres") as ing:
            limpar_carga()
            prog.fase("Calcular no banco")
            with conectar() as c:
                ing.lidas = c.execute(SQL, {"municipios": list(escopo.municipios)}).rowcount
                ing.ultimo_dado = c.execute("SELECT max(data) FROM gold.chuva_celula_dia_carga").fetchone()[0]
            prog.fase("Validar e publicar")
            ing.gravadas = publicar(escopo)
            return {"linhas": ing.gravadas, "gravadas": ing.gravadas, "segundos": prog.concluir(ing.gravadas)}
    except Exception as e:
        prog.falhar(e)
        raise
