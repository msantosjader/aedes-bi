-- Divisões sanitárias por município e relação com os hexágonos de 500 m.
CREATE TABLE ref.distrito_sanitario (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  codigo text NOT NULL,
  nome text NOT NULL,
  area_km2 double precision NOT NULL CHECK (area_km2 > 0),
  geom geometry(MultiPolygon, 4326) NOT NULL,
  ingestao_id bigint NOT NULL REFERENCES ops.ingestao (id),
  fonte_registro text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipio_ibge, codigo)
);
CREATE INDEX ON ref.distrito_sanitario USING gist (geom);

CREATE TABLE ref.bairro (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  codigo text NOT NULL,
  nome text NOT NULL,
  distrito_id integer NOT NULL REFERENCES ref.distrito_sanitario (id),
  area_km2 double precision NOT NULL CHECK (area_km2 > 0),
  geom geometry(MultiPolygon, 4326) NOT NULL,
  ingestao_id bigint NOT NULL REFERENCES ops.ingestao (id),
  fonte_registro text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipio_ibge, codigo)
);
CREATE INDEX ON ref.bairro (distrito_id);
CREATE INDEX ON ref.bairro USING gist (geom);

-- Preenchida pelo ETL das planilhas, a partir de BAIRRO_AREA.
CREATE TABLE ref.microarea (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bairro_id integer NOT NULL REFERENCES ref.bairro (id),
  nome text NOT NULL,
  UNIQUE (bairro_id, nome)
);

CREATE TABLE ref.hexagono_distrito (
  celula_id integer NOT NULL REFERENCES ref.grade_chuva (id) ON DELETE CASCADE,
  distrito_id integer NOT NULL REFERENCES ref.distrito_sanitario (id) ON DELETE CASCADE,
  area_km2 double precision NOT NULL CHECK (area_km2 > 0),
  fracao double precision NOT NULL CHECK (fracao > 0 AND fracao <= 1.000000001),
  PRIMARY KEY (celula_id, distrito_id)
);
CREATE INDEX ON ref.hexagono_distrito (distrito_id);

-- A fração é a parte do hexágono coberta pelos distritos que pertence a cada distrito.
CREATE FUNCTION ref.atualizar_hexagono_distrito(p_municipio_ibge text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM ref.hexagono_distrito h
  USING ref.grade_chuva g
  WHERE h.celula_id = g.id AND g.municipio_ibge = p_municipio_ibge;

  INSERT INTO ref.hexagono_distrito (celula_id, distrito_id, area_km2, fracao)
  WITH partes AS (
    SELECT g.id AS celula_id, d.id AS distrito_id,
           ST_Area(ST_CollectionExtract(ST_Intersection(
             ST_Transform(ST_MakeValid(g.geom), 31985),
             ST_Transform(ST_MakeValid(d.geom), 31985)), 3)) / 1e6 AS area_km2
    FROM ref.grade_chuva g
    JOIN ref.distrito_sanitario d
      ON d.municipio_ibge = g.municipio_ibge AND ST_Intersects(g.geom, d.geom)
    WHERE g.municipio_ibge = p_municipio_ibge
  ), validas AS (
    SELECT * FROM partes WHERE area_km2 >= 0.000001
  )
  SELECT celula_id, distrito_id, area_km2,
         area_km2 / sum(area_km2) OVER (PARTITION BY celula_id)
  FROM validas;

  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
