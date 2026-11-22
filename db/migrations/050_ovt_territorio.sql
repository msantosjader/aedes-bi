-- Agregação das ovitrampas por hexágono, bairro, distrito e município (O18).
-- Cada nível soma as palhetas e recalcula os indicadores. Não há média de médias.
ALTER TABLE gold.ovt_palheta_ciclo
  ADD COLUMN celula_id integer,
  ADD COLUMN origem_hexagono text NOT NULL DEFAULT 'sem_hexagono'
    CHECK (origem_hexagono IN ('contido', 'proximo', 'sem_hexagono')),
  ADD CHECK ((celula_id IS NULL) = (origem_hexagono = 'sem_hexagono'));
CREATE INDEX ON gold.ovt_palheta_ciclo (celula_id, ciclo_id);

ALTER TABLE gold.ovt_palheta_ciclo_carga
  ADD COLUMN celula_id integer,
  ADD COLUMN origem_hexagono text NOT NULL DEFAULT 'sem_hexagono'
    CHECK (origem_hexagono IN ('contido', 'proximo', 'sem_hexagono')),
  ADD CHECK ((celula_id IS NULL) = (origem_hexagono = 'sem_hexagono'));

-- Ponto até 250 m fora da grade usa o hexágono mais próximo. Além disso, fica sem hexágono.
CREATE VIEW gold.v_ovt_local_hexagono AS
SELECT i.local_id, h.celula_id, COALESCE(h.origem, 'sem_hexagono') AS origem, h.distancia_m
FROM (SELECT DISTINCT local_id FROM vig.armadilha_instalacao) i
JOIN vig.local l ON l.id = i.local_id
JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
LEFT JOIN LATERAL (
  SELECT x.celula_id, x.origem, x.distancia_m
  FROM (
    SELECT g.id AS celula_id, CASE WHEN ST_Covers(g.geom, lv.geom) THEN 'contido' ELSE 'proximo' END AS origem,
           ST_Distance(g.geom::geography, lv.geom::geography) AS distancia_m
    FROM ref.grade_chuva g
    WHERE g.municipio_ibge = l.municipio_ibge
    ORDER BY g.geom <-> lv.geom, g.id
    LIMIT 1
  ) x
  WHERE x.distancia_m <= 250
) h ON true;

CREATE OR REPLACE VIEW gold.v_ovt_palheta_origem AS
SELECT pi.palheta_id, a.municipio_ibge, pi.ciclo_id, c.ano, c.numero AS ciclo, pi.armadilha_id, a.codigo,
       b.distrito_id, lv.bairro_id, d.data AS data_coleta, d.confianca_data, pi.situacao, pi.recuperada,
       pi.versao_leitura, pi.n_ovos, pi.examinada, pi.positiva,
       CASE WHEN pi.examinada THEN pi.n_ovos END AS ovos_indicador,
       CASE WHEN pi.examinada THEN NULL
            WHEN pi.recuperada AND pi.leitura_id IS NOT NULL THEN 'recuperada_com_contagem'
            WHEN pi.recuperada THEN 'recuperada_sem_contagem'
            WHEN pi.situacao = 'sem_acesso' THEN 'sem_acesso'
            WHEN pi.situacao = 'ovt_extraviada' THEN 'extraviada'
            ELSE 'sem_informacao' END AS motivo_fora,
       h.celula_id, h.origem AS origem_hexagono
FROM vig.palheta_indicador pi
JOIN vig.armadilha a ON a.id = pi.armadilha_id
JOIN vig.ciclo c ON c.id = pi.ciclo_id
JOIN vig.armadilha_instalacao i ON i.id = pi.instalacao_id
JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
JOIN ref.bairro b ON b.id = lv.bairro_id
JOIN gold.v_ovt_local_hexagono h ON h.local_id = i.local_id
LEFT JOIN LATERAL (
  SELECT v.data, v.confianca_data
  FROM vig.visita v
  WHERE v.palheta_id = pi.palheta_id AND v.tipo = CASE WHEN pi.recuperada THEN 'recuperacao' ELSE 'coleta' END
  ORDER BY v.sequencia DESC
  LIMIT 1
) d ON true;

-- A tabela por território substitui a visão por bairro da O17.
DROP VIEW gold.v_ovt_bairro_ciclo;

CREATE TABLE gold.ovt_territorio_ciclo (
  nivel text NOT NULL CHECK (nivel IN ('hexagono', 'bairro', 'distrito', 'municipio')),
  territorio_id integer NOT NULL,
  municipio_ibge text NOT NULL,
  distrito_id integer,
  ciclo_id integer NOT NULL,
  ano integer NOT NULL,
  ciclo integer NOT NULL,
  palhetas integer NOT NULL CHECK (palhetas > 0),
  examinadas integer NOT NULL CHECK (examinadas >= 0),
  positivas integer NOT NULL CHECK (positivas >= 0 AND positivas <= examinadas),
  ovos bigint NOT NULL CHECK (ovos >= 0),
  recuperadas_com_contagem integer NOT NULL,
  recuperadas_sem_contagem integer NOT NULL,
  sem_acesso integer NOT NULL,
  extraviadas integer NOT NULL,
  sem_informacao integer NOT NULL,
  palhetas_sem_hexagono integer NOT NULL DEFAULT 0,
  ipo numeric,
  ido numeric,
  idv numeric,
  cobertura numeric,
  processamento_id bigint NOT NULL,
  PRIMARY KEY (ciclo_id, nivel, territorio_id),
  CHECK (palhetas = examinadas + recuperadas_com_contagem + recuperadas_sem_contagem + sem_acesso + extraviadas + sem_informacao),
  CHECK ((nivel = 'bairro') = (distrito_id IS NOT NULL) OR nivel = 'distrito')
);
CREATE INDEX ON gold.ovt_territorio_ciclo (nivel, territorio_id, ano, ciclo);
CREATE INDEX ON gold.ovt_territorio_ciclo (nivel, ano, ciclo);

COMMENT ON TABLE gold.ovt_territorio_ciclo IS
  'Indicadores por território e ciclo. Território ou ciclo sem palheta não tem linha, para não virar zero.';
COMMENT ON COLUMN gold.ovt_territorio_ciclo.territorio_id IS
  'Célula da grade, bairro, distrito ou código IBGE, conforme o nível.';
COMMENT ON COLUMN gold.ovt_territorio_ciclo.cobertura IS 'Examinadas × 100 / palhetas do ciclo.';
