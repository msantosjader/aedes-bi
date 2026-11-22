-- Situação de cada território no ciclo, comparada ao próprio histórico recente (O22).
-- Uma alta isolada é comum: a variação mediana entre ciclos chega a 29% nos bairros.
CREATE VIEW gold.v_ovt_situacao AS
WITH base AS (
  SELECT t.nivel, t.territorio_id, t.municipio_ibge, t.distrito_id, t.ciclo_id, t.ano, t.ciclo, t.palhetas, t.examinadas, t.positivas, t.ovos,
         t.ipo, t.ido, t.idv, t.cobertura, t.recuperadas_com_contagem, t.recuperadas_sem_contagem, t.sem_acesso, t.extraviadas, t.sem_informacao,
         lag(t.ido) OVER w AS ido_anterior,
         lag(t.examinadas) OVER w AS examinadas_anterior,
         avg(t.ido) OVER (w ROWS BETWEEN 6 PRECEDING AND 1 PRECEDING) AS media_6,
         count(t.ido) OVER (w ROWS BETWEEN 6 PRECEDING AND 1 PRECEDING) AS ciclos_base
  FROM gold.ovt_territorio_ciclo t
  WINDOW w AS (PARTITION BY t.nivel, t.territorio_id ORDER BY t.ano, t.ciclo)
)
SELECT b.*,
       a.ido AS ido_ano_anterior,
       round((b.ido - b.ido_anterior) * 100 / NULLIF(b.ido_anterior, 0), 1) AS variacao_pct,
       round((b.ido - a.ido) * 100 / NULLIF(a.ido, 0), 1) AS variacao_ano_pct,
       round((b.ido - b.media_6) * 100 / NULLIF(b.media_6, 0), 1) AS acima_media_pct,
       CASE WHEN b.ido IS NULL OR b.examinadas < 10 THEN 'amostra_baixa'
            WHEN b.ciclos_base < 6 THEN 'sem_base'
            WHEN b.ido >= b.media_6 * 1.25 AND b.ido_anterior >= b.media_6 * 1.25 AND b.examinadas_anterior >= 10 THEN 'sustentada'
            WHEN b.ido >= b.media_6 * 1.25 THEN 'atencao'
            ELSE 'dentro_do_padrao' END AS situacao
FROM base b
LEFT JOIN gold.ovt_territorio_ciclo a
  ON a.nivel = b.nivel AND a.territorio_id = b.territorio_id AND a.ano = b.ano - 1 AND a.ciclo = b.ciclo;

COMMENT ON VIEW gold.v_ovt_situacao IS
  'sustentada: dois ciclos seguidos 25% acima da média dos 6 ciclos anteriores, com n >= 10. atencao: só o ciclo atual. É critério de priorização, não meta.';
