-- Pontos ECMWF distribuídos em quadrados de 20 km por Pernambuco.
-- Mantém os pontos antigos para preservar as observações históricas já referenciadas.
ALTER TABLE ref.ponto_clima DROP CONSTRAINT ponto_clima_tipo_check;
ALTER TABLE ref.ponto_clima ADD CONSTRAINT ponto_clima_tipo_check
  CHECK (tipo IN ('terra', 'costeira', 'terra_20km'));

CREATE FUNCTION ref.atualizar_pontos_clima_20km()
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(748211);

  IF EXISTS (SELECT 1 FROM ref.ponto_clima WHERE tipo = 'terra_20km') THEN
    SELECT count(*) INTO n FROM ref.ponto_clima WHERE tipo = 'terra_20km';
    RETURN n;
  END IF;

  WITH pe AS (
    SELECT ST_Union(ST_Transform(geom, 31985)) AS geom
    FROM ref.municipio WHERE uf = 'PE' AND geom IS NOT NULL
  ), grade AS (
    SELECT q.i, q.j, q.geom
    FROM pe CROSS JOIN LATERAL ST_SquareGrid(20000, pe.geom) q
  ), recortes AS (
    SELECT m.ibge, g.i, g.j,
           ST_CollectionExtract(ST_Intersection(ST_Transform(m.geom, 31985), g.geom), 3) AS geom
    FROM ref.municipio m
    JOIN grade g ON ST_Intersects(ST_Transform(m.geom, 31985), g.geom)
    WHERE m.uf = 'PE' AND m.ibge <> '2611606' AND m.geom IS NOT NULL
  ), validos AS (
    SELECT ibge, i, j, geom, ST_Area(geom) AS area_m2
    FROM recortes
    WHERE NOT ST_IsEmpty(geom) AND ST_Area(geom) >= 100000000
  ), ponderados AS (
    SELECT *, area_m2 / NULLIF(sum(area_m2) OVER (PARTITION BY ibge), 0) AS peso
    FROM validos
  )
  INSERT INTO ref.ponto_clima (id, lat, lon, tipo, area, peso, municipio_ibge, fonte_id, codigo_externo)
  SELECT format('pe20_%s_%s_%s', ibge, i, j),
         ST_Y(localizacao), ST_X(localizacao), 'terra_20km',
         ST_Multi(ST_Transform(geom, 4326)), peso, ibge, 'openmeteo', format('pe20_%s_%s_%s', ibge, i, j)
  FROM (
    SELECT *, ST_Transform(ST_PointOnSurface(geom), 4326) AS localizacao FROM ponderados
  ) p
  ON CONFLICT (id) DO NOTHING;

  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Cada hexágono usa o recorte de 20 km mais próximo dentro do município.
CREATE OR REPLACE FUNCTION ref.atualizar_grade_ponto_clima(p_municipio_ibge text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM ref.grade_ponto_clima d USING ref.grade_chuva g
  WHERE d.celula_id = g.id AND g.municipio_ibge = p_municipio_ibge;

  INSERT INTO ref.grade_ponto_clima (celula_id, ponto)
  SELECT g.id, c.id
  FROM ref.grade_chuva g CROSS JOIN LATERAL (
    SELECT p.id FROM ref.ponto_clima p
    WHERE p.municipio_ibge = g.municipio_ibge AND p.area IS NOT NULL
      AND (p.tipo = 'terra_20km' OR NOT EXISTS (
        SELECT 1 FROM ref.ponto_clima grade
        WHERE grade.municipio_ibge = p_municipio_ibge AND grade.tipo = 'terra_20km'
      ))
    ORDER BY ST_Distance(p.area, ST_PointOnSurface(g.geom)), p.id
    LIMIT 1
  ) c
  WHERE g.municipio_ibge = p_municipio_ibge;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

SELECT ref.atualizar_pontos_clima_20km();
SELECT ref.atualizar_grade_ponto_clima(ibge) FROM ref.municipio WHERE uf = 'PE';
