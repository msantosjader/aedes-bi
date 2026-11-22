-- A operação passa a usar o cadastro real, só para leitura. Os registros seguem fora de vig e gold.
DROP VIEW demo.v_palheta;

ALTER TABLE demo.armadilha
  ADD COLUMN vig_armadilha_id integer UNIQUE,
  ADD COLUMN bairro_id integer,
  ADD COLUMN lat double precision,
  ADD COLUMN lon double precision,
  ADD COLUMN confianca text,
  ALTER COLUMN quarteirao TYPE text USING quarteirao::text,
  ALTER COLUMN quarteirao DROP NOT NULL,
  ALTER COLUMN logradouro DROP NOT NULL,
  ALTER COLUMN numero DROP NOT NULL,
  ALTER COLUMN tipo_imovel DROP NOT NULL,
  DROP CONSTRAINT armadilha_tipo_imovel_check;

ALTER TABLE demo.ciclo ADD COLUMN vig_ciclo_id integer UNIQUE, DROP CONSTRAINT ciclo_status_check;
-- O ciclo fictício de teste é preservado, mas deixa de ocupar a vaga de ciclo aberto.
UPDATE demo.ciclo SET status = 'descartado' WHERE status = 'aberto';
ALTER TABLE demo.ciclo ADD CONSTRAINT ciclo_status_check CHECK (status IN ('aberto', 'fechado', 'descartado'));

CREATE FUNCTION demo.sincronizar_armadilhas() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  INSERT INTO demo.armadilha (vig_armadilha_id, codigo, ds, bairro, bairro_id, ordem, quarteirao, logradouro, numero, tipo_imovel, lat, lon, confianca)
  SELECT a.armadilha_id, a.codigo, d.nome, COALESCE(b.nome_exibicao, initcap(b.nome)), a.bairro_id,
         row_number() OVER (PARTITION BY a.bairro_id ORDER BY a.codigo)::int, a.quarteirao, a.endereco, a.numero, a.tipo_imovel,
         ST_Y(a.geom), ST_X(a.geom), a.confianca
  FROM vig.armadilha_atual a
  JOIN ref.bairro b ON b.id = a.bairro_id
  JOIN ref.distrito_sanitario d ON d.id = a.distrito_id
  WHERE a.ativa AND a.municipio_ibge = '2611606'
  ON CONFLICT (codigo) DO UPDATE SET vig_armadilha_id = EXCLUDED.vig_armadilha_id, ds = EXCLUDED.ds, bairro = EXCLUDED.bairro,
    bairro_id = EXCLUDED.bairro_id, ordem = EXCLUDED.ordem, quarteirao = EXCLUDED.quarteirao, logradouro = EXCLUDED.logradouro,
    numero = EXCLUDED.numero, tipo_imovel = EXCLUDED.tipo_imovel, lat = EXCLUDED.lat, lon = EXCLUDED.lon, confianca = EXCLUDED.confianca;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE VIEW demo.v_palheta AS
SELECT p.id, p.ciclo_id, a.codigo, a.ds, a.bairro, a.bairro_id, a.vig_armadilha_id, a.ordem, a.quarteirao, a.logradouro, a.numero, a.tipo_imovel,
       a.lat, a.lon, a.confianca, v.situacao, v.ocorrido_em AS visita_em, v.endereco_novo, v.situacoes,
       l.ovos, l.ocorrido_em AS leitura_em, d.motivo AS devolucao,
       v.situacoes > 1 AS conflito,
       v.situacao = 'visitado' AND l.ovos IS NOT NULL AND d.motivo IS NULL AS examinada,
       v.situacao IS NOT NULL AND v.situacoes = 1 AND (v.situacao <> 'visitado' OR (l.ovos IS NOT NULL AND d.motivo IS NULL)) AS completa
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
  SELECT (e.dados->>'ovos')::integer ovos, e.ocorrido_em FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'leitura' ORDER BY e.ocorrido_em DESC, e.id LIMIT 1
) l ON true
LEFT JOIN LATERAL (
  SELECT e.dados->>'motivo' motivo FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'devolucao' AND (l.ocorrido_em IS NULL OR e.ocorrido_em >= l.ocorrido_em)
  ORDER BY e.ocorrido_em DESC, e.id LIMIT 1
) d ON true;

COMMENT ON SCHEMA demo IS 'Operação sem login: lê o cadastro real e guarda registros à parte. Não alimenta vig, gold nem painéis.';
