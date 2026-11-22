-- Indicadores de ovitrampas por palheta e bairro (O17).
-- Recuperada guarda a contagem, mas fica fora de IPO, IDO e IDV (decisão D20).
CREATE FUNCTION gold.ovt_ipo(positivas bigint, examinadas bigint) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$ SELECT round(positivas * 100.0 / NULLIF(examinadas, 0), 2) $$;

CREATE FUNCTION gold.ovt_ido(ovos bigint, positivas bigint) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$ SELECT round(ovos::numeric / NULLIF(positivas, 0), 2) $$;

CREATE FUNCTION gold.ovt_idv(ovos bigint, examinadas bigint) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$ SELECT round(ovos::numeric / NULLIF(examinadas, 0), 2) $$;

CREATE TABLE gold.ovt_palheta_ciclo (
  palheta_id bigint PRIMARY KEY,
  municipio_ibge text NOT NULL,
  ciclo_id integer NOT NULL,
  ano integer NOT NULL,
  ciclo integer NOT NULL,
  armadilha_id integer NOT NULL,
  codigo text NOT NULL,
  distrito_id integer NOT NULL,
  bairro_id integer NOT NULL,
  data_coleta date,
  confianca_data text,
  situacao text NOT NULL,
  recuperada boolean NOT NULL,
  versao_leitura integer,
  n_ovos integer CHECK (n_ovos >= 0),
  examinada boolean NOT NULL,
  positiva boolean NOT NULL,
  ovos_indicador integer,
  motivo_fora text CHECK (motivo_fora IN (
    'recuperada_com_contagem', 'recuperada_sem_contagem', 'sem_acesso', 'extraviada', 'sem_informacao'
  )),
  processamento_id bigint NOT NULL,
  UNIQUE (armadilha_id, ciclo_id),
  CHECK (examinada = (motivo_fora IS NULL)),
  CHECK (examinada = (ovos_indicador IS NOT NULL)),
  CHECK (NOT examinada OR ovos_indicador = n_ovos),
  CHECK (positiva = COALESCE(ovos_indicador > 0, false)),
  CHECK (NOT recuperada OR NOT examinada)
);
CREATE INDEX ON gold.ovt_palheta_ciclo (ano, ciclo);
CREATE INDEX ON gold.ovt_palheta_ciclo (bairro_id, ciclo_id);
CREATE INDEX ON gold.ovt_palheta_ciclo (distrito_id, ciclo_id);

CREATE TABLE gold.ovt_palheta_ciclo_carga (LIKE gold.ovt_palheta_ciclo INCLUDING DEFAULTS INCLUDING CONSTRAINTS);

COMMENT ON TABLE gold.ovt_palheta_ciclo IS
  'Uma linha por palheta e ciclo. Contém código de armadilha; não expor em painel aberto sem agregar.';
COMMENT ON COLUMN gold.ovt_palheta_ciclo.n_ovos IS 'Contagem vigente, inclusive de palheta recuperada.';
COMMENT ON COLUMN gold.ovt_palheta_ciclo.ovos_indicador IS 'Contagem usada em IPO, IDO e IDV. Vazia fora do denominador.';

-- O território vem da versão vigente do local: correção de endereço move o histórico.
CREATE VIEW gold.v_ovt_palheta_origem AS
SELECT pi.palheta_id, a.municipio_ibge, pi.ciclo_id, c.ano, c.numero AS ciclo, pi.armadilha_id, a.codigo,
       b.distrito_id, lv.bairro_id, d.data AS data_coleta, d.confianca_data, pi.situacao, pi.recuperada,
       pi.versao_leitura, pi.n_ovos, pi.examinada, pi.positiva,
       CASE WHEN pi.examinada THEN pi.n_ovos END AS ovos_indicador,
       CASE WHEN pi.examinada THEN NULL
            WHEN pi.recuperada AND pi.leitura_id IS NOT NULL THEN 'recuperada_com_contagem'
            WHEN pi.recuperada THEN 'recuperada_sem_contagem'
            WHEN pi.situacao = 'sem_acesso' THEN 'sem_acesso'
            WHEN pi.situacao = 'ovt_extraviada' THEN 'extraviada'
            ELSE 'sem_informacao' END AS motivo_fora
FROM vig.palheta_indicador pi
JOIN vig.armadilha a ON a.id = pi.armadilha_id
JOIN vig.ciclo c ON c.id = pi.ciclo_id
JOIN vig.armadilha_instalacao i ON i.id = pi.instalacao_id
JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
JOIN ref.bairro b ON b.id = lv.bairro_id
LEFT JOIN LATERAL (
  SELECT v.data, v.confianca_data
  FROM vig.visita v
  WHERE v.palheta_id = pi.palheta_id AND v.tipo = CASE WHEN pi.recuperada THEN 'recuperacao' ELSE 'coleta' END
  ORDER BY v.sequencia DESC
  LIMIT 1
) d ON true;

CREATE VIEW gold.v_ovt_bairro_ciclo AS
SELECT municipio_ibge, ano, ciclo, ciclo_id, distrito_id, bairro_id,
       count(*) AS palhetas,
       count(*) FILTER (WHERE examinada) AS examinadas,
       count(*) FILTER (WHERE positiva) AS positivas,
       COALESCE(sum(ovos_indicador), 0)::bigint AS ovos,
       count(*) FILTER (WHERE motivo_fora = 'recuperada_com_contagem') AS recuperadas_com_contagem,
       count(*) FILTER (WHERE motivo_fora = 'recuperada_sem_contagem') AS recuperadas_sem_contagem,
       count(*) FILTER (WHERE motivo_fora = 'sem_acesso') AS sem_acesso,
       count(*) FILTER (WHERE motivo_fora = 'extraviada') AS extraviadas,
       count(*) FILTER (WHERE motivo_fora = 'sem_informacao') AS sem_informacao,
       gold.ovt_ipo(count(*) FILTER (WHERE positiva), count(*) FILTER (WHERE examinada)) AS ipo,
       gold.ovt_ido(COALESCE(sum(ovos_indicador), 0)::bigint, count(*) FILTER (WHERE positiva)) AS ido,
       gold.ovt_idv(COALESCE(sum(ovos_indicador), 0)::bigint, count(*) FILTER (WHERE examinada)) AS idv
FROM gold.ovt_palheta_ciclo
GROUP BY municipio_ibge, ano, ciclo, ciclo_id, distrito_id, bairro_id;

COMMENT ON VIEW gold.v_ovt_bairro_ciclo IS
  'Indicadores por bairro e ciclo. Bairro ou ciclo sem palheta não aparece, para não virar zero.';
