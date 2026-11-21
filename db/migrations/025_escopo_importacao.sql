-- Seleção territorial: importação por lista de municípios e fontes generalizadas.
-- Recife é preservado: nenhuma regra abaixo muda o resultado de um município já carregado.

ALTER TABLE ops.importacao DROP CONSTRAINT importacao_abrangencia_check;
ALTER TABLE ops.importacao ADD CONSTRAINT importacao_abrangencia_check
  CHECK (abrangencia IN ('municipio', 'municipios', 'uf'));

CREATE TABLE ops.importacao_municipio (
  importacao_id bigint NOT NULL REFERENCES ops.importacao (id) ON DELETE CASCADE,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  PRIMARY KEY (importacao_id, municipio_ibge)
);
-- Importações estaduais antigas não guardaram a lista e continuam identificadas pela abrangência.
INSERT INTO ops.importacao_municipio (importacao_id, municipio_ibge)
SELECT id, municipio_ibge FROM ops.importacao WHERE abrangencia = 'municipio';

-- Falha parcial: guarda quem falhou para a retomada não repetir quem já terminou.
ALTER TABLE ops.importacao_etapa ADD COLUMN municipios_pendentes text[];

-- As cargas compartilham tabelas e limites das APIs, então roda uma importação por vez.
DROP INDEX ops.importacao_uma_ativa_por_municipio;
CREATE UNIQUE INDEX importacao_uma_ativa ON ops.importacao ((1))
  WHERE status IN ('na_fila', 'rodando', 'cancelando');

-- Uma área da Compesa pode cruzar municípios: cada parte tem sua fração e sua geometria.
CREATE TABLE ref.area_municipio (
  area_id text NOT NULL REFERENCES ref.area_abastecimento (area_id) ON DELETE CASCADE,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  frac numeric(6,4) NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL,
  PRIMARY KEY (area_id, municipio_ibge)
);
CREATE INDEX ON ref.area_municipio (municipio_ibge);
CREATE INDEX ON ref.area_municipio USING gist (geom);
INSERT INTO ref.area_municipio (area_id, municipio_ibge, frac, geom)
SELECT area_id, municipio_ibge, frac_municipio, geom FROM ref.area_abastecimento;

-- Rede de chuva: as estações do município e, quando ele tem menos de 5 automáticas,
-- as automáticas já carregadas a até 20 km. Recife tem rede própria completa.
CREATE TABLE ref.rede_chuva (
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  codigo text NOT NULL REFERENCES ref.estacao (codigo) ON DELETE CASCADE,
  PRIMARY KEY (municipio_ibge, codigo)
);
CREATE INDEX ON ref.rede_chuva (codigo);

CREATE FUNCTION ref.atualizar_rede_chuva(p_municipio_ibge text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM ref.rede_chuva WHERE municipio_ibge = p_municipio_ibge;
  INSERT INTO ref.rede_chuva (municipio_ibge, codigo)
  SELECT p_municipio_ibge, codigo FROM ref.estacao
  WHERE municipio_ibge = p_municipio_ibge AND lat IS NOT NULL AND lon IS NOT NULL;

  IF (SELECT count(*) FROM ref.estacao
      WHERE municipio_ibge = p_municipio_ibge AND tipo <> 'convencional' AND lat IS NOT NULL AND lon IS NOT NULL) < 5 THEN
    INSERT INTO ref.rede_chuva (municipio_ibge, codigo)
    SELECT p_municipio_ibge, e.codigo
    FROM ref.estacao e, ref.municipio m
    WHERE m.ibge = p_municipio_ibge AND e.municipio_ibge <> p_municipio_ibge
      AND e.tipo <> 'convencional' AND e.lat IS NOT NULL AND e.lon IS NOT NULL
      AND ST_DWithin(e.geom::geography, m.geom::geography, 20000)
    ON CONFLICT DO NOTHING;
  END IF;
  SELECT count(*) INTO n FROM ref.rede_chuva WHERE municipio_ibge = p_municipio_ibge;
  RETURN n;
END $$;

SELECT ref.atualizar_rede_chuva(m) FROM (SELECT DISTINCT municipio_ibge m FROM ref.estacao) x;

-- A associação hexágono-ponto passa a ser materializada para funcionar com muitos municípios.
CREATE TABLE ref.grade_ponto_clima (
  celula_id integer PRIMARY KEY REFERENCES ref.grade_chuva (id) ON DELETE CASCADE,
  ponto text NOT NULL REFERENCES ref.ponto_clima (id)
);
CREATE INDEX ON ref.grade_ponto_clima (ponto);
INSERT INTO ref.grade_ponto_clima (celula_id, ponto) SELECT celula_id, ponto FROM ref.v_grade_ponto_clima;
CREATE OR REPLACE VIEW ref.v_grade_ponto_clima AS SELECT celula_id, ponto FROM ref.grade_ponto_clima;

CREATE FUNCTION ref.atualizar_grade_ponto_clima(p_municipio_ibge text)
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
    ORDER BY ST_Distance(p.area, ST_PointOnSurface(g.geom)), p.id
    LIMIT 1
  ) c
  WHERE g.municipio_ibge = p_municipio_ibge;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION ref.atualizar_grade_chuva(p_municipio_ibge text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  ultimo_id integer;
  n integer;
BEGIN
  -- Os IDs são globais e referenciados pelas superfícies já publicadas.
  PERFORM pg_advisory_xact_lock(748201);

  INSERT INTO ref.limite (id, nome, nivel, geom)
  SELECT ibge, nome, 'municipio', geom FROM ref.municipio
  WHERE ibge = p_municipio_ibge AND geom IS NOT NULL
  ON CONFLICT (id) DO NOTHING;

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

  PERFORM ref.atualizar_rede_chuva(p_municipio_ibge);

  DELETE FROM ref.grade_estacao d USING ref.grade_chuva c
  WHERE d.celula_id = c.id AND c.municipio_ibge = p_municipio_ibge;

  INSERT INTO ref.grade_estacao (celula_id, codigo, dist_m)
  SELECT c.id, e.codigo, ST_Distance(ST_PointOnSurface(c.geom)::geography, e.geom::geography)
  FROM ref.grade_chuva c
  JOIN ref.rede_chuva r ON r.municipio_ibge = c.municipio_ibge
  JOIN ref.estacao e ON e.codigo = r.codigo
  WHERE c.municipio_ibge = p_municipio_ibge;

  PERFORM ref.atualizar_grade_ponto_clima(p_municipio_ibge);

  SELECT count(*) INTO n FROM ref.grade_chuva WHERE municipio_ibge = p_municipio_ibge;
  RETURN n;
END $$;

-- As regiões de Voronoi valem só para os nove pontos do modelo em Recife.
-- Nos demais municípios, o ponto representa a área inteira do município.
CREATE OR REPLACE FUNCTION ref.atualizar_celulas()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.limite WHERE id = '2611606') THEN
    RETURN;
  END IF;
  WITH l AS (
    SELECT ST_MakeValid(geom) AS geom FROM ref.limite WHERE id = '2611606'
  ), pontos AS (
    SELECT id, geom FROM ref.ponto_clima WHERE municipio_ibge = '2611606'
  ), v AS (
    SELECT (ST_Dump(ST_VoronoiPolygons((SELECT ST_Collect(geom) FROM pontos), 0, ST_Expand(l.geom, 0.3)))).geom AS c FROM l
  ), x AS (
    SELECT p.id, ST_Multi(ST_CollectionExtract(ST_Intersection(v.c, l.geom), 3)) AS a
    FROM pontos p JOIN v ON ST_Intersects(v.c, p.geom) CROSS JOIN l
  ), y AS (
    SELECT id, CASE WHEN ST_IsEmpty(a) THEN NULL ELSE a END AS a FROM x
  ), t AS (
    SELECT sum(ST_Area(a::geography)) AS total FROM y
  )
  UPDATE ref.ponto_clima p
  SET area = y.a, peso = COALESCE(ST_Area(y.a::geography) / NULLIF(t.total, 0), 0)
  FROM y, t WHERE y.id = p.id;
END $$;

-- O mês publicado passa a ser avaliado por município, para uma cidade não alterar a outra.
CREATE OR REPLACE FUNCTION gold.atualizar_abastecimento(p_ini date, p_fim date)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  v_hoje date := (now() AT TIME ZONE 'America/Recife')::date;
BEGIN
  CREATE TEMP TABLE _ev ON COMMIT DROP AS
    SELECT area_id, tipo, inicio, fim, colapso, natureza, g::date AS data
    FROM silver.v_abastecimento_evento e
    CROSS JOIN LATERAL generate_series(
      GREATEST(e.inicio::date, p_ini)::timestamp,
      LEAST((e.fim - interval '1 microsecond')::date, p_fim)::timestamp,
      interval '1 day') g
    WHERE e.fim > e.inicio AND e.inicio < (p_fim + 1)::timestamp AND e.fim > p_ini::timestamp;

  DELETE FROM gold.abastecimento_area_dia WHERE data BETWEEN p_ini AND p_fim;

  INSERT INTO gold.abastecimento_area_dia (area_id, data, horas_agua, manutencao, natureza, status, situacao, ultimo_dia, ultimo_horas)
  WITH dias AS (
    SELECT g::date AS data FROM generate_series(p_ini::timestamp, p_fim::timestamp, interval '1 day') g
  ), meses AS (
    -- O calendário sai por mês: conta como publicado quando ao menos metade das áreas do município tem período iniciado nele.
    SELECT a.municipio_ibge, date_trunc('month', e.inicio)::date AS mes
    FROM silver.v_abastecimento_evento e JOIN ref.area_abastecimento a USING (area_id)
    WHERE e.tipo = 'periodo' AND e.colapso = 0
    GROUP BY 1, 2
    HAVING count(DISTINCT e.area_id) >= 0.5 * (SELECT count(*) FROM ref.area_abastecimento x WHERE x.municipio_ibge = a.municipio_ibge)
  ), ext AS (
    SELECT area_id, min(inicio)::date AS ini, max(fim)::date AS fim, max(fim) AS fim_ts
    FROM silver.v_abastecimento_evento WHERE tipo = 'periodo' AND colapso = 0 GROUP BY 1
  ), regime AS (
    -- Média de horas por dia nos últimos 28 dias publicados da área.
    SELECT area_id, sum(extract(epoch FROM upper(r) - lower(r))) / 3600 / 28 AS h
    FROM (
      SELECT v.area_id, unnest(range_agg(tsrange(GREATEST(v.inicio, x.fim_ts - interval '28 days'), LEAST(v.fim, x.fim_ts)))) AS r
      FROM silver.v_abastecimento_evento v JOIN ext x USING (area_id)
      WHERE v.tipo = 'periodo' AND v.colapso = 0 AND v.fim > v.inicio AND v.fim > x.fim_ts - interval '28 days'
      GROUP BY v.area_id
    ) u GROUP BY 1
  ), horas AS (
    SELECT area_id, data, sum(extract(epoch FROM upper(r) - lower(r))) / 3600 AS h
    FROM (
      SELECT area_id, data, unnest(range_agg(tsrange(GREATEST(inicio, data::timestamp), LEAST(fim, (data + 1)::timestamp)))) AS r
      FROM _ev WHERE tipo = 'periodo' AND colapso = 0 GROUP BY area_id, data
    ) u GROUP BY 1, 2
  ), serv AS (
    SELECT area_id, data, string_agg(DISTINCT natureza, '; ') AS natureza
    FROM _ev WHERE tipo = 'servico' GROUP BY 1, 2
  ), base AS (
    SELECT a.area_id, d.data, x.fim AS ultimo_dia, m.mes IS NOT NULL AS mes_publicado, hx.h IS NOT NULL AS tem_periodo, x.ini, x.fim,
      EXISTS (
        SELECT 1 FROM silver.abastecimento_captura c
        WHERE c.area_id = a.area_id AND c.janela_ini <= d.data::timestamp AND c.janela_fim >= (d.data + 1)::timestamp
      ) AS coberto
    FROM ref.area_abastecimento a CROSS JOIN dias d
    LEFT JOIN meses m ON m.municipio_ibge = a.municipio_ibge AND m.mes = date_trunc('month', d.data)::date
    LEFT JOIN horas hx ON hx.area_id = a.area_id AND hx.data = d.data
    LEFT JOIN ext x ON x.area_id = a.area_id
  ), c AS (
    SELECT *, (coberto AND (mes_publicado OR tem_periodo)) AS conhecido,
      (coberto AND NOT (mes_publicado OR tem_periodo)) AS nao_publicado FROM base
  )
  SELECT c.area_id, c.data,
    CASE WHEN c.conhecido THEN round(COALESCE(h.h, 0)::numeric, 3)::double precision END,
    s.area_id IS NOT NULL, s.natureza,
    CASE WHEN NOT c.conhecido THEN 'desconhecido'
         WHEN c.data > v_hoje THEN 'previsto'
         WHEN c.data >= v_hoje - 45 THEN 'provisorio'
         ELSE 'consolidado' END,
    CASE WHEN c.conhecido AND h.h IS NULL THEN 'sem_periodo' WHEN c.conhecido THEN 'publicado' WHEN c.nao_publicado THEN 'nao_publicado' ELSE 'sem_dados' END,
    CASE WHEN c.nao_publicado AND c.data > c.fim THEN c.ultimo_dia END,
    CASE WHEN c.nao_publicado AND c.data > c.fim THEN round(g.h::numeric, 1)::double precision END
  FROM c
  LEFT JOIN horas h ON h.area_id = c.area_id AND h.data = c.data
  LEFT JOIN serv s ON s.area_id = c.area_id AND s.data = c.data
  LEFT JOIN regime g ON g.area_id = c.area_id;

  GET DIAGNOSTICS n = ROW_COUNT;
  DROP TABLE _ev;
  RETURN n;
END $$;
