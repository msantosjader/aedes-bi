-- Relaciona hexágonos e áreas da Compesa a bairros (O44). O distrito vem do bairro, então os níveis se encaixam.
CREATE TABLE ref.hexagono_bairro (
  celula_id integer NOT NULL REFERENCES ref.grade_chuva (id) ON DELETE CASCADE,
  bairro_id integer NOT NULL REFERENCES ref.bairro (id) ON DELETE CASCADE,
  area_km2 double precision NOT NULL CHECK (area_km2 > 0),
  fracao double precision NOT NULL CHECK (fracao > 0 AND fracao <= 1.000000001),
  PRIMARY KEY (celula_id, bairro_id)
);
CREATE INDEX ON ref.hexagono_bairro (bairro_id);

CREATE TABLE ref.area_bairro (
  area_id text NOT NULL REFERENCES ref.area_abastecimento (area_id) ON DELETE CASCADE,
  bairro_id integer NOT NULL REFERENCES ref.bairro (id) ON DELETE CASCADE,
  area_km2 double precision NOT NULL CHECK (area_km2 >= 0),
  fracao double precision NOT NULL CHECK (fracao > 0 AND fracao <= 1.000000001),
  economias double precision NOT NULL CHECK (economias >= 0),
  origem text NOT NULL CHECK (origem IN ('intersecao', 'proximo')),
  PRIMARY KEY (area_id, bairro_id)
);
CREATE INDEX ON ref.area_bairro (bairro_id);

COMMENT ON TABLE ref.hexagono_bairro IS 'Fração de cada hexágono em cada bairro, sobre a parte coberta pelos bairros. Soma 1 por hexágono.';
COMMENT ON TABLE ref.area_bairro IS 'Fração da parte municipal de cada área da Compesa em cada bairro. Soma 1 por área.';
COMMENT ON COLUMN ref.area_bairro.economias IS 'Economias da área × fração no município × fração no bairro.';
COMMENT ON COLUMN ref.area_bairro.origem IS 'proximo: a área não toca nenhum bairro e usa o mais próximo, até 250 m.';

CREATE FUNCTION ref.atualizar_relacoes_bairro(p_municipio_ibge text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  r jsonb;
BEGIN
  DELETE FROM ref.hexagono_bairro h USING ref.bairro b WHERE h.bairro_id = b.id AND b.municipio_ibge = p_municipio_ibge;
  DELETE FROM ref.area_bairro a USING ref.bairro b WHERE a.bairro_id = b.id AND b.municipio_ibge = p_municipio_ibge;

  INSERT INTO ref.hexagono_bairro (celula_id, bairro_id, area_km2, fracao)
  WITH partes AS (
    SELECT g.id AS celula_id, b.id AS bairro_id,
           ST_Area(ST_CollectionExtract(ST_Intersection(
             ST_Transform(ST_MakeValid(g.geom), 31985),
             ST_Transform(ST_MakeValid(b.geom), 31985)), 3)) / 1e6 AS area_km2
    FROM ref.grade_chuva g
    JOIN ref.bairro b ON b.municipio_ibge = g.municipio_ibge AND ST_Intersects(g.geom, b.geom)
    WHERE g.municipio_ibge = p_municipio_ibge
  ), validas AS (
    SELECT * FROM partes WHERE area_km2 >= 0.000001
  )
  SELECT celula_id, bairro_id, area_km2, area_km2 / sum(area_km2) OVER (PARTITION BY celula_id) FROM validas;

  INSERT INTO ref.area_bairro (area_id, bairro_id, area_km2, fracao, economias, origem)
  WITH partes AS (
    SELECT am.area_id, b.id AS bairro_id, am.frac, a.economias,
           ST_Area(ST_CollectionExtract(ST_Intersection(
             ST_Transform(ST_MakeValid(am.geom), 31985),
             ST_Transform(ST_MakeValid(b.geom), 31985)), 3)) / 1e6 AS area_km2
    FROM ref.area_municipio am
    JOIN ref.area_abastecimento a USING (area_id)
    JOIN ref.bairro b ON b.municipio_ibge = am.municipio_ibge AND ST_Intersects(am.geom, b.geom)
    WHERE am.municipio_ibge = p_municipio_ibge
  ), validas AS (
    SELECT *, area_km2 / sum(area_km2) OVER (PARTITION BY area_id) AS fracao FROM partes WHERE area_km2 >= 0.000001
  )
  SELECT area_id, bairro_id, area_km2, fracao, COALESCE(economias, 0) * frac * fracao, 'intersecao' FROM validas;

  INSERT INTO ref.area_bairro (area_id, bairro_id, area_km2, fracao, economias, origem)
  SELECT am.area_id, x.id, 0, 1, COALESCE(a.economias, 0) * am.frac, 'proximo'
  FROM ref.area_municipio am
  JOIN ref.area_abastecimento a USING (area_id)
  CROSS JOIN LATERAL (
    SELECT b.id, ST_Distance(b.geom::geography, am.geom::geography) AS distancia
    FROM ref.bairro b WHERE b.municipio_ibge = am.municipio_ibge
    ORDER BY b.geom <-> am.geom, b.id LIMIT 1
  ) x
  WHERE am.municipio_ibge = p_municipio_ibge AND x.distancia <= 250
    AND NOT EXISTS (SELECT 1 FROM ref.area_bairro z WHERE z.area_id = am.area_id);

  SELECT jsonb_build_object(
    'hexagonos', (SELECT count(*) FROM ref.grade_chuva WHERE municipio_ibge = p_municipio_ibge),
    'hexagonos_sem_bairro', (SELECT count(*) FROM ref.grade_chuva g WHERE g.municipio_ibge = p_municipio_ibge
                             AND NOT EXISTS (SELECT 1 FROM ref.hexagono_bairro h WHERE h.celula_id = g.id)),
    'hexagono_bairro', (SELECT count(*) FROM ref.hexagono_bairro h JOIN ref.bairro b ON b.id = h.bairro_id WHERE b.municipio_ibge = p_municipio_ibge),
    'areas', (SELECT count(*) FROM ref.area_municipio WHERE municipio_ibge = p_municipio_ibge),
    'areas_sem_bairro', (SELECT count(*) FROM ref.area_municipio am WHERE am.municipio_ibge = p_municipio_ibge
                         AND NOT EXISTS (SELECT 1 FROM ref.area_bairro x JOIN ref.bairro b ON b.id = x.bairro_id
                                         WHERE x.area_id = am.area_id AND b.municipio_ibge = p_municipio_ibge)),
    'areas_proximas', (SELECT count(*) FROM ref.area_bairro x JOIN ref.bairro b ON b.id = x.bairro_id
                       WHERE b.municipio_ibge = p_municipio_ibge AND x.origem = 'proximo'),
    'maior_erro', GREATEST(
      (SELECT COALESCE(max(abs(s - 1)), 0) FROM (SELECT sum(h.fracao) s FROM ref.hexagono_bairro h JOIN ref.bairro b ON b.id = h.bairro_id
       WHERE b.municipio_ibge = p_municipio_ibge GROUP BY h.celula_id) x),
      (SELECT COALESCE(max(abs(s - 1)), 0) FROM (SELECT sum(a.fracao) s FROM ref.area_bairro a JOIN ref.bairro b ON b.id = a.bairro_id
       WHERE b.municipio_ibge = p_municipio_ibge GROUP BY a.area_id) y))
  ) INTO r;
  RETURN r;
END $$;

SELECT ref.atualizar_relacoes_bairro(municipio_ibge) FROM (SELECT DISTINCT municipio_ibge FROM ref.bairro) m;
