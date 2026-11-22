-- Contexto das ovitrampas na janela de exposição (O19).
-- Os valores descrevem o que as palhetas examinadas viveram. Lacuna fica vazia, sem estimativa.
CREATE FUNCTION gold.ovt_fim_janela(coleta date, confianca text, instalacao date, prevista date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN coleta > instalacao AND confianca IN ('alta', 'media') THEN coleta ELSE prevista END
$$;

CREATE VIEW gold.v_edl_ponto_hexagono AS
SELECT i.local_id, h.celula_id, COALESCE(h.origem, 'sem_hexagono') AS origem
FROM (SELECT DISTINCT local_id FROM vig.edl_instalacao) i
JOIN vig.local l ON l.id = i.local_id
JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
LEFT JOIN LATERAL (
  SELECT x.celula_id, x.origem
  FROM (
    SELECT g.id AS celula_id, CASE WHEN ST_Covers(g.geom, lv.geom) THEN 'contido' ELSE 'proximo' END AS origem,
           ST_Distance(g.geom::geography, lv.geom::geography) AS distancia_m
    FROM ref.grade_chuva g
    WHERE g.municipio_ibge = l.municipio_ibge AND lv.geom IS NOT NULL
    ORDER BY g.geom <-> lv.geom, g.id
    LIMIT 1
  ) x
  WHERE x.distancia_m <= 250
) h ON true;

CREATE TABLE gold.ovt_contexto_ciclo (
  nivel text NOT NULL CHECK (nivel IN ('hexagono', 'bairro', 'distrito', 'municipio')),
  territorio_id integer NOT NULL,
  municipio_ibge text NOT NULL,
  ciclo_id integer NOT NULL,
  ano integer NOT NULL,
  ciclo integer NOT NULL,
  examinadas integer NOT NULL CHECK (examinadas >= 0),
  janela_dias numeric,
  palhetas_janela_prevista integer NOT NULL DEFAULT 0,
  com_chuva integer NOT NULL DEFAULT 0,
  chuva_mm numeric CHECK (chuva_mm >= 0),
  pct_chuva_modelo numeric CHECK (pct_chuva_modelo BETWEEN 0 AND 100),
  com_temperatura integer NOT NULL DEFAULT 0,
  tmed_c numeric,
  tmin_c numeric,
  tmax_c numeric,
  umidade_pct numeric CHECK (umidade_pct BETWEEN 0 AND 100),
  com_abastecimento integer NOT NULL DEFAULT 0,
  horas_agua_dia numeric CHECK (horas_agua_dia BETWEEN 0 AND 24),
  edl_pontos_confirmados integer NOT NULL DEFAULT 0,
  edl_pontos_sem_data integer NOT NULL DEFAULT 0,
  processamento_id bigint NOT NULL,
  PRIMARY KEY (ciclo_id, nivel, territorio_id),
  CHECK (com_chuva <= examinadas AND com_temperatura <= examinadas AND com_abastecimento <= examinadas),
  CHECK ((com_chuva = 0) = (chuva_mm IS NULL)),
  CHECK ((com_temperatura = 0) = (tmed_c IS NULL)),
  CHECK ((com_abastecimento = 0) = (horas_agua_dia IS NULL))
);
CREATE INDEX ON gold.ovt_contexto_ciclo (nivel, territorio_id, ano, ciclo);
CREATE INDEX ON gold.ovt_contexto_ciclo (nivel, ano, ciclo);

COMMENT ON TABLE gold.ovt_contexto_ciclo IS
  'Média da exposição das palhetas examinadas, por território e ciclo. Mostra associação, não causa.';
COMMENT ON COLUMN gold.ovt_contexto_ciclo.chuva_mm IS 'Chuva acumulada média na janela, só com todos os dias disponíveis.';
COMMENT ON COLUMN gold.ovt_contexto_ciclo.horas_agua_dia IS
  'Horas médias de água por dia, com 70% dos dias e 70% das economias do hexágono cobertos.';
COMMENT ON COLUMN gold.ovt_contexto_ciclo.edl_pontos_confirmados IS 'Pontos com data de instalação confirmada ativos no ciclo.';
COMMENT ON COLUMN gold.ovt_contexto_ciclo.edl_pontos_sem_data IS
  'Pontos cadastrados sem data. Não se sabe se estavam ativos no ciclo.';
