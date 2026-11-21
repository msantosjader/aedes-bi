-- Arboviroses por município, com consolidado, e importação por município ou estado.
ALTER TABLE ops.importacao ADD COLUMN abrangencia text NOT NULL DEFAULT 'municipio' CHECK (abrangencia IN ('municipio', 'uf'));

CREATE TABLE gold.arbovirose_semana (
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  doenca text NOT NULL CHECK (doenca IN ('dengue', 'chikungunya', 'zika', 'todas')),
  se integer NOT NULL,
  data_inicio date NOT NULL,
  casos numeric,
  casos_est numeric,
  casos_est_min numeric,
  casos_est_max numeric,
  rt numeric,
  nivel integer,
  doenca_nivel text,
  populacao numeric,
  PRIMARY KEY (municipio_ibge, doenca, se)
);
CREATE INDEX ON gold.arbovirose_semana (doenca, se);
CREATE INDEX ON gold.arbovirose_semana (data_inicio);

-- O consolidado soma casos e estimativas. Rt e intervalos não são somáveis e ficam nulos.
CREATE FUNCTION gold.atualizar_arboviroses() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM gold.arbovirose_semana;
  INSERT INTO gold.arbovirose_semana (municipio_ibge, doenca, se, data_inicio, casos, casos_est, casos_est_min, casos_est_max, rt, nivel, doenca_nivel, populacao)
  SELECT municipio_ibge, doenca, se, data_inicio, casos, casos_est, casos_est_min, casos_est_max, rt, nivel, doenca, populacao
  FROM silver.v_arbovirose_semana;
  INSERT INTO gold.arbovirose_semana (municipio_ibge, doenca, se, data_inicio, casos, casos_est, nivel, doenca_nivel, populacao)
  SELECT municipio_ibge, 'todas', se, min(data_inicio), sum(casos), sum(casos_est), max(nivel),
    (array_agg(doenca ORDER BY nivel DESC NULLS LAST, casos_est DESC NULLS LAST))[1], max(populacao)
  FROM silver.v_arbovirose_semana GROUP BY municipio_ibge, se;
  SELECT count(*) INTO n FROM gold.arbovirose_semana;
  RETURN n;
END $$;

SELECT gold.atualizar_arboviroses();
