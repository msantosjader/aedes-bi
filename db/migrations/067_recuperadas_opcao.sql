-- Recuperada é substituída por padrão. A contagem é opcional e continua fora dos índices oficiais.
CREATE OR REPLACE VIEW demo.v_palheta AS
SELECT p.id, p.ciclo_id, a.codigo, a.ds, a.bairro, a.bairro_id, a.vig_armadilha_id, a.ordem, a.quarteirao, a.logradouro, a.numero, a.tipo_imovel,
       a.lat, a.lon, a.confianca, v.situacao, v.ocorrido_em AS visita_em, v.endereco_novo, v.situacoes,
       l.ovos, l.ocorrido_em AS leitura_em, d.motivo AS devolucao,
       v.situacoes > 1 AS conflito,
       v.situacao = 'visitado' AND l.ovos IS NOT NULL AND d.motivo IS NULL AS examinada,
       v.situacao IS NOT NULL AND v.situacoes = 1 AND (v.situacao <> 'visitado' OR (l.ovos IS NOT NULL AND d.motivo IS NULL)) AS completa,
       t.apoio_em, t.laboratorio_em, COALESCE(n.contagens, 0) AS contagens, l.tecnico,
       CASE WHEN v.situacao IS NULL THEN 'a_visitar'
            WHEN v.situacao = 'recuperada' AND NOT COALESCE(v.contar, false) THEN 'substituida'
            WHEN v.situacao <> 'visitado' THEN v.situacao
            WHEN l.ovos IS NOT NULL AND d.motivo IS NULL THEN 'lida'
            WHEN t.laboratorio_em IS NOT NULL THEN 'laboratorio'
            WHEN t.apoio_em IS NOT NULL THEN 'apoio'
            ELSE 'visitada' END AS fase,
       v.situacao = 'recuperada' AND COALESCE(v.contar, false) AS recuperada_para_contagem
FROM demo.palheta p
JOIN demo.armadilha a ON a.id = p.armadilha_id
LEFT JOIN LATERAL (
  SELECT max(e.ocorrido_em) em FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'visita' AND (e.dados->>'resolucao' = 'true' OR e.dados->>'situacao' = 'recuperada')
) r ON true
LEFT JOIN LATERAL (
  SELECT (array_agg(e.dados->>'situacao' ORDER BY e.ocorrido_em DESC, e.id))[1] situacao,
         max(e.ocorrido_em) ocorrido_em,
         (array_agg(e.dados->>'endereco_novo' ORDER BY e.ocorrido_em DESC, e.id))[1] endereco_novo,
         count(DISTINCT e.dados->>'situacao') situacoes,
         (array_agg((e.dados->>'contar')::boolean ORDER BY e.ocorrido_em DESC, e.id))[1] contar
  FROM demo.evento e WHERE e.palheta_id = p.id AND e.tipo = 'visita' AND (r.em IS NULL OR e.ocorrido_em >= r.em)
) v ON true
LEFT JOIN LATERAL (
  SELECT (e.dados->>'ovos')::integer ovos, e.ocorrido_em, e.dados->>'tecnico' tecnico FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'leitura' ORDER BY e.ocorrido_em DESC, e.id LIMIT 1
) l ON true
LEFT JOIN LATERAL (
  SELECT e.dados->>'motivo' motivo FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'devolucao' AND (l.ocorrido_em IS NULL OR e.ocorrido_em >= l.ocorrido_em)
  ORDER BY e.ocorrido_em DESC, e.id LIMIT 1
) d ON true
LEFT JOIN LATERAL (
  SELECT max(e.ocorrido_em) FILTER (WHERE e.dados->>'etapa' = 'apoio') apoio_em,
         max(e.ocorrido_em) FILTER (WHERE e.dados->>'etapa' = 'laboratorio') laboratorio_em
  FROM demo.evento e WHERE e.palheta_id = p.id AND e.tipo = 'etapa'
) t ON true
LEFT JOIN LATERAL (
  SELECT count(*)::int contagens FROM demo.evento e WHERE e.palheta_id = p.id AND e.tipo = 'leitura'
) n ON true;

-- Cenário de comparação: recalcula os índices somando as recuperadas com contagem. Não substitui o oficial (D20).
CREATE VIEW gold.v_ovt_territorio_com_recuperadas AS
WITH p AS (
  SELECT *, examinada OR motivo_fora = 'recuperada_com_contagem' AS conta,
         COALESCE(n_ovos, 0) > 0 AND (examinada OR motivo_fora = 'recuperada_com_contagem') AS pos
  FROM gold.ovt_palheta_ciclo
), t AS (
  SELECT 'hexagono'::text nivel, celula_id territorio_id, ciclo_id, ano, ciclo, count(*) palhetas, count(*) FILTER (WHERE conta) n, count(*) FILTER (WHERE pos) positivas, COALESCE(sum(n_ovos) FILTER (WHERE conta), 0)::bigint ovos
  FROM p WHERE celula_id IS NOT NULL GROUP BY celula_id, ciclo_id, ano, ciclo
  UNION ALL
  SELECT 'bairro', bairro_id, ciclo_id, ano, ciclo, count(*), count(*) FILTER (WHERE conta), count(*) FILTER (WHERE pos), COALESCE(sum(n_ovos) FILTER (WHERE conta), 0)::bigint FROM p GROUP BY bairro_id, ciclo_id, ano, ciclo
  UNION ALL
  SELECT 'distrito', distrito_id, ciclo_id, ano, ciclo, count(*), count(*) FILTER (WHERE conta), count(*) FILTER (WHERE pos), COALESCE(sum(n_ovos) FILTER (WHERE conta), 0)::bigint FROM p GROUP BY distrito_id, ciclo_id, ano, ciclo
  UNION ALL
  SELECT 'municipio', municipio_ibge::integer, ciclo_id, ano, ciclo, count(*), count(*) FILTER (WHERE conta), count(*) FILTER (WHERE pos), COALESCE(sum(n_ovos) FILTER (WHERE conta), 0)::bigint FROM p GROUP BY municipio_ibge, ciclo_id, ano, ciclo
)
SELECT nivel, territorio_id, ciclo_id, ano, ciclo, palhetas, n AS examinadas, positivas, ovos,
       gold.ovt_ipo(positivas, n) ipo, gold.ovt_ido(ovos, positivas) ido, gold.ovt_idv(ovos, n) idv,
       round(n * 100.0 / palhetas, 2) cobertura
FROM t;
COMMENT ON VIEW gold.v_ovt_territorio_com_recuperadas IS 'Cenário com recuperadas contadas. O indicador oficial do projeto continua em gold.ovt_territorio_ciclo (D20).';
