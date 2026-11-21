CREATE TABLE gold.clima_dia (
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  ponto text NOT NULL REFERENCES ref.ponto_clima (id),
  data date NOT NULL,
  chuva_mm double precision,
  tmax_c double precision,
  tmin_c double precision,
  tmed_c double precision,
  umid_med_pct double precision,
  fonte text NOT NULL,
  modelo text,
  lat_grade double precision,
  lon_grade double precision,
  capturado_em timestamptz NOT NULL,
  previsto boolean NOT NULL,
  PRIMARY KEY (ponto, data, fonte, previsto)
);
CREATE INDEX ON gold.clima_dia (municipio_ibge, data);
CREATE INDEX ON gold.clima_dia (data);
CREATE UNLOGGED TABLE gold.clima_dia_carga (LIKE gold.clima_dia INCLUDING ALL);

-- A API de previsão não fornece a rodada efetiva. emitida_em registra a captura.
CREATE VIEW silver.v_clima_candidatos AS
  SELECT p.municipio_ibge, o.ponto, o.data, o.chuva_mm, o.tmax_c, o.tmin_c, o.tmed_c,
         o.umid_med_pct, o.fonte, o.modelo, o.lat_grade, o.lon_grade, o.capturado_em, false AS previsto
  FROM silver.v_clima_celula_dia o JOIN ref.ponto_clima p ON p.id = o.ponto
  UNION ALL
  SELECT p.municipio_ibge, f.ponto, f.data, f.chuva_mm, f.tmax_c, f.tmin_c, f.tmed_c,
         f.umid_med_pct, 'openmeteo_previsao', NULL::text, f.lat_grade, f.lon_grade, f.emitida_em, true
  FROM silver.clima_celula_previsao f JOIN ref.ponto_clima p ON p.id = f.ponto;

CREATE VIEW silver.v_clima_publicavel AS
  WITH limite AS (
    SELECT ponto, max(data) AS ultimo FROM silver.v_clima_candidatos WHERE NOT previsto GROUP BY ponto
  ), previsao AS (
    SELECT DISTINCT ON (c.ponto, c.data) c.*
    FROM silver.v_clima_candidatos c LEFT JOIN limite l USING (ponto)
    WHERE c.previsto AND (l.ultimo IS NULL OR c.data > l.ultimo)
    ORDER BY c.ponto, c.data, c.capturado_em DESC
  )
  SELECT * FROM silver.v_clima_candidatos WHERE NOT previsto
  UNION ALL SELECT * FROM previsao;

INSERT INTO gold.clima_dia SELECT * FROM silver.v_clima_publicavel;

CREATE OR REPLACE VIEW gold.v_clima_dia AS
  SELECT ponto, data, chuva_mm, tmax_c, tmin_c, tmed_c, umid_med_pct,
         CASE WHEN previsto THEN 'previsto'
              WHEN data >= (now() AT TIME ZONE 'America/Recife')::date - 15 THEN 'provisorio'
              ELSE 'consolidado' END AS status,
         municipio_ibge, fonte, modelo, lat_grade, lon_grade, capturado_em
  FROM gold.clima_dia;

CREATE VIEW ref.v_grade_ponto_clima AS
  SELECT g.id AS celula_id, c.id AS ponto
  FROM ref.grade_chuva g CROSS JOIN LATERAL (
    SELECT p.id FROM ref.ponto_clima p
    WHERE p.municipio_ibge = g.municipio_ibge AND p.area IS NOT NULL
    ORDER BY ST_Distance(p.area, ST_PointOnSurface(g.geom)), p.id
    LIMIT 1
  ) c;

CREATE VIEW gold.v_clima_hexagono_dia AS
  SELECT g.celula_id, d.*, 'ponto_na_regiao_mais_proxima'::text AS metodo_associacao
  FROM ref.v_grade_ponto_clima g JOIN gold.v_clima_dia d USING (ponto);
