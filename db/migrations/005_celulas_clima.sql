-- Grade real do ECMWF IFS sobre Recife: 7 células de terra e 2 costeiras.
ALTER TABLE ref.ponto_clima
  ADD COLUMN tipo text NOT NULL DEFAULT 'terra' CHECK (tipo IN ('terra', 'costeira')),
  ADD COLUMN area geometry(MultiPolygon, 4326),
  ADD COLUMN peso double precision;

INSERT INTO ref.ponto_clima (id, lat, lon, tipo) VALUES
  ('recife_1', -7.9789, -34.9701, 'terra'),
  ('recife_2', -8.0492, -34.9231, 'terra'),
  ('recife_3', -7.9789, -34.8933, 'terra'),
  ('recife_4', -8.1195, -34.9530, 'terra'),
  ('recife_5', -8.0492, -35.0000, 'terra'),
  ('recife_6', -7.9086, -34.9403, 'terra'),
  ('recife_7', -7.9086, -35.0171, 'terra'),
  ('recife_8', -8.1195, -34.8760, 'costeira'),
  ('recife_9', -8.0492, -34.8461, 'costeira')
ON CONFLICT (id) DO UPDATE SET tipo = EXCLUDED.tipo;

-- Área de influência de cada célula, recortada pelo município. O peso entra na média da cidade.
CREATE FUNCTION ref.atualizar_celulas() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.limite WHERE id = '2611606') THEN
    RETURN;
  END IF;
  WITH l AS (
    SELECT ST_MakeValid(geom) AS geom FROM ref.limite WHERE id = '2611606'
  ), v AS (
    SELECT (ST_Dump(ST_VoronoiPolygons((SELECT ST_Collect(geom) FROM ref.ponto_clima), 0, ST_Expand(l.geom, 0.3)))).geom AS c FROM l
  ), x AS (
    SELECT p.id, ST_Multi(ST_CollectionExtract(ST_Intersection(v.c, l.geom), 3)) AS a
    FROM ref.ponto_clima p JOIN v ON ST_Intersects(v.c, p.geom) CROSS JOIN l
  ), y AS (
    SELECT id, CASE WHEN ST_IsEmpty(a) THEN NULL ELSE a END AS a FROM x
  ), t AS (
    SELECT sum(ST_Area(a::geography)) AS total FROM y
  )
  UPDATE ref.ponto_clima p
  SET area = y.a, peso = COALESCE(ST_Area(y.a::geography) / NULLIF(t.total, 0), 0)
  FROM y, t WHERE y.id = p.id;
END $$;

SELECT ref.atualizar_celulas();

UPDATE ops.importacao_etapa SET descricao = replace(descricao, 'COMPESA', 'Compesa') WHERE descricao LIKE '%COMPESA%';
UPDATE ops.importacao_evento SET mensagem = replace(mensagem, 'COMPESA', 'Compesa') WHERE mensagem LIKE '%COMPESA%';
