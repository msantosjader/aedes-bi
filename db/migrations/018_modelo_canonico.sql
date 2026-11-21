-- Modelo canônico: dimensões com território e fonte; fatos sem nome de fornecedor.
CREATE TABLE ref.fonte (
  id text PRIMARY KEY,
  nome text NOT NULL,
  dominio text NOT NULL CHECK (dominio IN ('chuva', 'clima', 'abastecimento', 'arboviroses')),
  abrangencia text NOT NULL,
  adaptador text NOT NULL,
  ativo boolean NOT NULL DEFAULT true
);
INSERT INTO ref.fonte (id, nome, dominio, abrangencia, adaptador) VALUES
  ('apac', 'APAC / CEMADEN', 'chuva', 'Pernambuco', 'aedes.apac'),
  ('openmeteo', 'Open-Meteo', 'clima', 'Global', 'aedes.openmeteo'),
  ('compesa', 'Compesa', 'abastecimento', 'Pernambuco', 'aedes.compesa'),
  ('infodengue', 'InfoDengue', 'arboviroses', 'Brasil', 'aedes.infodengue');

CREATE TABLE ref.fonte_municipio (
  fonte_id text NOT NULL REFERENCES ref.fonte (id),
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  parametros jsonb NOT NULL DEFAULT '{}',
  ativo boolean NOT NULL DEFAULT true,
  PRIMARY KEY (fonte_id, municipio_ibge)
);
INSERT INTO ref.fonte_municipio (fonte_id, municipio_ibge, parametros) VALUES
  ('apac', '2611606', '{"mesorregiao": "Metropolitana de Recife", "microrregiao": "Recife", "municipio": "Recife", "prefixo_estacao": "261160"}'),
  ('openmeteo', '2611606', '{"modelo": "ecmwf_ifs"}'),
  ('compesa', '2611606', '{"fracao_minima": 0.05}'),
  ('infodengue', '2611606', '{}');

ALTER TABLE ref.municipio ADD COLUMN geom geometry(MultiPolygon, 4326), ADD COLUMN populacao integer;
CREATE INDEX ON ref.municipio USING gist (geom);
UPDATE ref.municipio m SET geom = l.geom FROM ref.limite l WHERE l.id = m.ibge;

-- Dimensões. O id interno é estável; (fonte_id, id externo) identifica o registro no fornecedor.
ALTER TABLE ref.estacao ADD COLUMN municipio_ibge text REFERENCES ref.municipio (ibge), ADD COLUMN fonte_id text REFERENCES ref.fonte (id), ADD COLUMN codigo_externo text;
UPDATE ref.estacao SET municipio_ibge = '2611606', fonte_id = 'apac', codigo_externo = codigo;
ALTER TABLE ref.estacao ALTER municipio_ibge SET NOT NULL, ALTER fonte_id SET NOT NULL, ALTER codigo_externo SET NOT NULL, ADD UNIQUE (fonte_id, codigo_externo);
CREATE INDEX ON ref.estacao (municipio_ibge);

ALTER TABLE ref.ponto_clima ADD COLUMN municipio_ibge text REFERENCES ref.municipio (ibge), ADD COLUMN fonte_id text REFERENCES ref.fonte (id), ADD COLUMN codigo_externo text;
UPDATE ref.ponto_clima SET municipio_ibge = '2611606', fonte_id = 'openmeteo', codigo_externo = id;
ALTER TABLE ref.ponto_clima ALTER municipio_ibge SET NOT NULL, ALTER fonte_id SET NOT NULL, ALTER codigo_externo SET NOT NULL, ADD UNIQUE (fonte_id, codigo_externo);
CREATE INDEX ON ref.ponto_clima (municipio_ibge);

ALTER TABLE ref.area_compesa RENAME TO area_abastecimento;
ALTER TABLE ref.area_abastecimento RENAME COLUMN frac_area_recife TO frac_municipio;
ALTER TABLE ref.area_abastecimento ADD COLUMN municipio_ibge text REFERENCES ref.municipio (ibge), ADD COLUMN fonte_id text REFERENCES ref.fonte (id), ADD COLUMN id_externo text;
UPDATE ref.area_abastecimento SET municipio_ibge = '2611606', fonte_id = 'compesa', id_externo = area_id;
ALTER TABLE ref.area_abastecimento ALTER municipio_ibge SET NOT NULL, ALTER fonte_id SET NOT NULL, ALTER id_externo SET NOT NULL, ADD UNIQUE (fonte_id, id_externo);
CREATE INDEX ON ref.area_abastecimento (municipio_ibge);

ALTER TABLE ref.grade_chuva ADD COLUMN municipio_ibge text REFERENCES ref.municipio (ibge);
UPDATE ref.grade_chuva SET municipio_ibge = '2611606';
ALTER TABLE ref.grade_chuva ALTER municipio_ibge SET NOT NULL;
CREATE INDEX ON ref.grade_chuva (municipio_ibge);

-- Fatos: nomes por assunto, território e fonte herdados da dimensão.
ALTER TABLE silver.apac_diario_versao RENAME TO chuva_estacao_dia_versao;
ALTER VIEW silver.v_apac_diario RENAME TO v_chuva_estacao_dia;
ALTER TABLE silver.apac_leitura RENAME TO chuva_estacao_leitura;
ALTER TABLE silver.clima_obs_versao RENAME TO clima_celula_dia_versao;
ALTER VIEW silver.v_clima_obs RENAME TO v_clima_celula_dia;
ALTER TABLE silver.clima_previsao RENAME TO clima_celula_previsao;
ALTER TABLE silver.compesa_captura RENAME TO abastecimento_captura;
ALTER TABLE silver.compesa_evento RENAME TO abastecimento_evento;
ALTER VIEW silver.v_compesa_evento RENAME TO v_abastecimento_evento;
ALTER TABLE silver.compesa_relatorio_versao RENAME TO abastecimento_relatorio_versao;
ALTER VIEW silver.v_compesa_relatorio RENAME TO v_abastecimento_relatorio;
ALTER VIEW silver.v_compesa_relatorio_dia RENAME TO v_abastecimento_relatorio_dia;
ALTER TABLE gold.compesa_area_dia RENAME TO abastecimento_area_dia;
ALTER TABLE gold.compesa_conferencia_mes RENAME TO abastecimento_conferencia_mes;

ALTER TABLE silver.chuva_estacao_dia_versao ADD FOREIGN KEY (codigo) REFERENCES ref.estacao (codigo);
ALTER TABLE silver.chuva_estacao_qc ADD FOREIGN KEY (codigo) REFERENCES ref.estacao (codigo);
ALTER TABLE silver.clima_celula_dia_versao ADD FOREIGN KEY (ponto) REFERENCES ref.ponto_clima (id);
ALTER TABLE silver.clima_celula_previsao ADD FOREIGN KEY (ponto) REFERENCES ref.ponto_clima (id);
ALTER TABLE silver.abastecimento_captura ADD FOREIGN KEY (area_id) REFERENCES ref.area_abastecimento (area_id);
ALTER TABLE silver.abastecimento_relatorio_versao ADD FOREIGN KEY (area_id) REFERENCES ref.area_abastecimento (area_id);
ALTER TABLE gold.abastecimento_area_dia ADD FOREIGN KEY (area_id) REFERENCES ref.area_abastecimento (area_id);

-- Arboviroses: campos comuns em colunas; o registro original continua em dados.
DROP VIEW silver.v_infodengue;
ALTER TABLE silver.infodengue_versao RENAME TO arbovirose_semana_versao;
ALTER TABLE silver.arbovirose_semana_versao
  ADD COLUMN municipio_ibge text REFERENCES ref.municipio (ibge), ADD COLUMN fonte_id text REFERENCES ref.fonte (id),
  ADD COLUMN data_inicio date, ADD COLUMN casos numeric, ADD COLUMN casos_est numeric, ADD COLUMN casos_est_min numeric,
  ADD COLUMN casos_est_max numeric, ADD COLUMN rt numeric, ADD COLUMN nivel integer, ADD COLUMN populacao numeric;
UPDATE silver.arbovirose_semana_versao SET municipio_ibge = '2611606', fonte_id = 'infodengue',
  data_inicio = (to_timestamp((dados->>'data_iniSE')::bigint / 1000) AT TIME ZONE 'UTC')::date,
  casos = NULLIF(dados->>'casos', 'NaN')::numeric, casos_est = NULLIF(dados->>'casos_est', 'NaN')::numeric,
  casos_est_min = NULLIF(dados->>'casos_est_min', 'NaN')::numeric, casos_est_max = NULLIF(dados->>'casos_est_max', 'NaN')::numeric,
  rt = NULLIF(dados->>'Rt', 'NaN')::numeric, nivel = NULLIF(dados->>'nivel', 'NaN')::numeric::int, populacao = NULLIF(dados->>'pop', 'NaN')::numeric;
ALTER TABLE silver.arbovirose_semana_versao ALTER municipio_ibge SET NOT NULL, ALTER fonte_id SET NOT NULL, ALTER data_inicio SET NOT NULL;
ALTER TABLE silver.arbovirose_semana_versao DROP CONSTRAINT infodengue_versao_pkey, ADD PRIMARY KEY (municipio_ibge, doenca, se, capturado_em);
CREATE INDEX ON silver.arbovirose_semana_versao (doenca, se);
CREATE VIEW silver.v_arbovirose_semana AS
  SELECT DISTINCT ON (municipio_ibge, doenca, se) * FROM silver.arbovirose_semana_versao
  ORDER BY municipio_ibge, doenca, se, capturado_em DESC;

DROP FUNCTION gold.atualizar_compesa(date, date);
CREATE FUNCTION gold.atualizar_abastecimento(p_ini date, p_fim date) RETURNS integer
LANGUAGE plpgsql AS $$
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
    -- O calendário sai por mês: o mês conta como publicado quando ao menos metade das áreas tem período iniciado nele.
    SELECT date_trunc('month', inicio)::date AS mes
    FROM silver.v_abastecimento_evento WHERE tipo = 'periodo' AND colapso = 0
    GROUP BY 1 HAVING count(DISTINCT area_id) >= 0.5 * (SELECT count(*) FROM ref.area_abastecimento)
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
    LEFT JOIN meses m ON m.mes = date_trunc('month', d.data)::date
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

CREATE OR REPLACE FUNCTION gold.atualizar_conferencia() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM gold.abastecimento_conferencia_mes;
  INSERT INTO gold.abastecimento_conferencia_mes (area_id, ano, mes, dias_comparados, dias_divergentes, resultado)
  SELECT area_id, extract(year FROM data)::int, extract(month FROM data)::int, count(*),
    count(*) FILTER (WHERE abs(calendario - relatorio) > 1),
    CASE WHEN count(*) FILTER (WHERE abs(calendario - relatorio) > 1) > 0 THEN 'contradiz' ELSE 'confirma' END
  FROM (
    SELECT g.area_id, g.data, g.horas_agua AS calendario,
      CASE WHEN r.tem_agua = 0 THEN 0 ELSE r.horas::double precision END AS relatorio
    FROM gold.abastecimento_area_dia g
    JOIN silver.v_abastecimento_relatorio_dia r USING (area_id, data)
    WHERE g.horas_agua IS NOT NULL
  ) x
  WHERE relatorio IS NOT NULL
  GROUP BY 1, 2, 3;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION ref.atualizar_grade_chuva() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.limite WHERE id = '2611606') THEN
    RETURN 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ref.grade_chuva) THEN
    INSERT INTO ref.grade_chuva (id, area_km2, geom, municipio_ibge)
    WITH l AS (
      SELECT ST_Transform(ST_MakeValid(geom), 31985) AS g FROM ref.limite WHERE id = '2611606'
    ), h AS (
      SELECT x.i, x.j, ST_CollectionExtract(ST_Intersection(x.geom, l.g), 3) AS g
      FROM l CROSS JOIN LATERAL ST_HexagonGrid(500, l.g) x
      WHERE ST_Intersects(x.geom, l.g)
    )
    SELECT row_number() OVER (ORDER BY i, j), ST_Area(g) / 1e6, ST_Multi(ST_Transform(g, 4326)), '2611606'
    FROM h WHERE NOT ST_IsEmpty(g) AND ST_Area(g) > 1000;
  END IF;
  DELETE FROM ref.grade_estacao;
  INSERT INTO ref.grade_estacao (celula_id, codigo, dist_m)
  SELECT c.id, e.codigo, ST_Distance(ST_PointOnSurface(c.geom)::geography, e.geom::geography)
  FROM ref.grade_chuva c CROSS JOIN ref.estacao e WHERE e.lat IS NOT NULL AND e.lon IS NOT NULL;
  SELECT count(*) INTO n FROM ref.grade_chuva;
  RETURN n;
END $$;
