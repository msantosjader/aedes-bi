CREATE FUNCTION ref.atualizar_grade_chuva(p_municipio_ibge text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  ultimo_id integer;
  n integer;
BEGIN
  -- Os IDs são globais e referenciados pelas superfícies já publicadas.
  PERFORM pg_advisory_xact_lock(748201);

  IF NOT EXISTS (SELECT 1 FROM ref.limite WHERE id = p_municipio_ibge) THEN
    RETURN 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM ref.grade_chuva WHERE municipio_ibge = p_municipio_ibge) THEN
    SELECT coalesce(max(id), 0) INTO ultimo_id FROM ref.grade_chuva;

    INSERT INTO ref.grade_chuva (id, area_km2, geom, municipio_ibge)
    WITH limite AS (
      SELECT ST_Transform(ST_MakeValid(geom), 31985) AS geom
      FROM ref.limite WHERE id = p_municipio_ibge
    ), hexagonos AS (
      SELECT h.i, h.j, ST_CollectionExtract(ST_Intersection(h.geom, l.geom), 3) AS geom
      FROM limite l CROSS JOIN LATERAL ST_HexagonGrid(500, l.geom) h
      WHERE ST_Intersects(h.geom, l.geom)
    )
    SELECT ultimo_id + row_number() OVER (ORDER BY i, j),
           ST_Area(geom) / 1e6, ST_Multi(ST_Transform(geom, 4326)), p_municipio_ibge
    FROM hexagonos WHERE NOT ST_IsEmpty(geom) AND ST_Area(geom) > 1000;
  END IF;

  DELETE FROM ref.grade_estacao d USING ref.grade_chuva c
  WHERE d.celula_id = c.id AND c.municipio_ibge = p_municipio_ibge;

  INSERT INTO ref.grade_estacao (celula_id, codigo, dist_m)
  SELECT c.id, e.codigo, ST_Distance(ST_PointOnSurface(c.geom)::geography, e.geom::geography)
  FROM ref.grade_chuva c CROSS JOIN ref.estacao e
  WHERE c.municipio_ibge = p_municipio_ibge AND e.lat IS NOT NULL AND e.lon IS NOT NULL;

  SELECT count(*) INTO n FROM ref.grade_chuva WHERE municipio_ibge = p_municipio_ibge;
  RETURN n;
END $$;

-- Compatibilidade com workers que ainda chamam a função sem argumentos.
CREATE OR REPLACE FUNCTION ref.atualizar_grade_chuva()
RETURNS integer LANGUAGE sql AS $$
  SELECT ref.atualizar_grade_chuva('2611606')
$$;
