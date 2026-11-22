-- Etapas da palheta e até 3 contagens, com técnico, data e hora. Tudo entra como novo evento.
ALTER TABLE demo.evento DROP CONSTRAINT evento_tipo_check;
ALTER TABLE demo.evento ADD CONSTRAINT evento_tipo_check CHECK (tipo IN ('visita', 'etapa', 'leitura', 'devolucao'));

CREATE OR REPLACE VIEW demo.v_palheta AS
SELECT p.id, p.ciclo_id, a.codigo, a.ds, a.bairro, a.bairro_id, a.vig_armadilha_id, a.ordem, a.quarteirao, a.logradouro, a.numero, a.tipo_imovel,
       a.lat, a.lon, a.confianca, v.situacao, v.ocorrido_em AS visita_em, v.endereco_novo, v.situacoes,
       l.ovos, l.ocorrido_em AS leitura_em, d.motivo AS devolucao,
       v.situacoes > 1 AS conflito,
       v.situacao = 'visitado' AND l.ovos IS NOT NULL AND d.motivo IS NULL AS examinada,
       v.situacao IS NOT NULL AND v.situacoes = 1 AND (v.situacao <> 'visitado' OR (l.ovos IS NOT NULL AND d.motivo IS NULL)) AS completa,
       t.apoio_em, t.laboratorio_em, COALESCE(n.contagens, 0) AS contagens, l.tecnico,
       CASE WHEN v.situacao IS NULL THEN 'a_visitar'
            WHEN v.situacao <> 'visitado' THEN v.situacao
            WHEN l.ovos IS NOT NULL AND d.motivo IS NULL THEN 'lida'
            WHEN t.laboratorio_em IS NOT NULL THEN 'laboratorio'
            WHEN t.apoio_em IS NOT NULL THEN 'apoio'
            ELSE 'visitada' END AS fase
FROM demo.palheta p
JOIN demo.armadilha a ON a.id = p.armadilha_id
LEFT JOIN LATERAL (
  SELECT max(e.ocorrido_em) em FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'visita' AND e.dados->>'resolucao' = 'true'
) r ON true
LEFT JOIN LATERAL (
  SELECT (array_agg(e.dados->>'situacao' ORDER BY e.ocorrido_em DESC, e.id))[1] situacao,
         max(e.ocorrido_em) ocorrido_em,
         (array_agg(e.dados->>'endereco_novo' ORDER BY e.ocorrido_em DESC, e.id))[1] endereco_novo,
         count(DISTINCT e.dados->>'situacao') situacoes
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
