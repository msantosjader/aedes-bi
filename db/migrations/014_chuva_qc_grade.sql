-- QC da chuva por estação e grade de 500 m usada na interpolação (IDW).
CREATE TABLE silver.chuva_estacao_qc (
  codigo text NOT NULL,
  data date NOT NULL,
  flag_qc text NOT NULL CHECK (flag_qc IN ('OK', 'FALTANTE_APAC', 'MES_AUSENTE', 'FORA_OPERACAO', 'PICO_ESPURIO', 'ZERO_FALSO', 'ESTACAO_EXCLUIDA')),
  chuva_bruta_mm double precision,
  chuva_aprovada_mm double precision,
  provisorio boolean NOT NULL DEFAULT false,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (codigo, data)
);
CREATE INDEX ON silver.chuva_estacao_qc (data, flag_qc);

CREATE TABLE gold.estacao_qc (
  codigo text PRIMARY KEY,
  dias_ok integer NOT NULL,
  dias_operacao integer NOT NULL,
  pct_aprovado numeric(5, 1),
  razao_rede numeric(6, 2),
  alerta_vies boolean NOT NULL DEFAULT false,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ref.grade_chuva (
  id integer PRIMARY KEY,
  area_km2 double precision NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX ON ref.grade_chuva USING gist (geom);

CREATE TABLE ref.grade_estacao (
  celula_id integer NOT NULL REFERENCES ref.grade_chuva (id) ON DELETE CASCADE,
  codigo text NOT NULL,
  dist_m double precision NOT NULL,
  PRIMARY KEY (celula_id, codigo)
);
CREATE INDEX ON ref.grade_estacao (celula_id, dist_m);

CREATE FUNCTION ref.atualizar_grade_chuva() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.limite WHERE id = '2611606') THEN
    RETURN 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ref.grade_chuva) THEN
    INSERT INTO ref.grade_chuva (id, area_km2, geom)
    WITH l AS (
      SELECT ST_Transform(ST_MakeValid(geom), 31985) AS g FROM ref.limite WHERE id = '2611606'
    ), h AS (
      SELECT x.i, x.j, ST_CollectionExtract(ST_Intersection(x.geom, l.g), 3) AS g
      FROM l CROSS JOIN LATERAL ST_HexagonGrid(500, l.g) x
      WHERE ST_Intersects(x.geom, l.g)
    )
    SELECT row_number() OVER (ORDER BY i, j), ST_Area(g) / 1e6, ST_Multi(ST_Transform(g, 4326))
    FROM h WHERE NOT ST_IsEmpty(g) AND ST_Area(g) > 1000;
  END IF;
  DELETE FROM ref.grade_estacao;
  INSERT INTO ref.grade_estacao (celula_id, codigo, dist_m)
  SELECT c.id, e.codigo, ST_Distance(ST_PointOnSurface(c.geom)::geography, e.geom::geography)
  FROM ref.grade_chuva c CROSS JOIN ref.estacao e WHERE e.lat IS NOT NULL AND e.lon IS NOT NULL;
  SELECT count(*) INTO n FROM ref.grade_chuva;
  RETURN n;
END $$;

SELECT ref.atualizar_grade_chuva();
