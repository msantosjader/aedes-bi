CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE SCHEMA ref;
CREATE SCHEMA ops;
CREATE SCHEMA silver;
CREATE SCHEMA gold;

-- Referências ---------------------------------------------------------------
CREATE TABLE ref.limite (
  id text PRIMARY KEY,
  nome text NOT NULL,
  nivel text NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX ON ref.limite USING gist (geom);

CREATE TABLE ref.estacao (
  codigo text PRIMARY KEY,
  nome text NOT NULL,
  tipo text,
  bacia text,
  lat double precision,
  lon double precision,
  geom geometry(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)) STORED,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ref.estacao USING gist (geom);

CREATE TABLE ref.ponto_clima (
  id text PRIMARY KEY,
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  geom geometry(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)) STORED
);

CREATE TABLE ref.area_compesa (
  area_id text PRIMARY KEY,
  area_nome text,
  calendario_nome text,
  bairros text,
  sistema text,
  setor_operacional text,
  economias integer,
  matriculas double precision,
  frac_area_recife numeric(6, 4) NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  geom geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX ON ref.area_compesa USING gist (geom);

-- Operação ------------------------------------------------------------------
CREATE TABLE ops.ingestao (
  id bigserial PRIMARY KEY,
  fonte text NOT NULL,
  fluxo text,
  janela_ini timestamp,
  janela_fim timestamp,
  status text NOT NULL DEFAULT 'rodando' CHECK (status IN ('rodando', 'sucesso', 'falha')),
  objeto_bronze text,
  sha256 text,
  bytes bigint,
  linhas_lidas integer,
  linhas_gravadas integer,
  erro text,
  iniciado_em timestamptz NOT NULL DEFAULT now(),
  finalizado_em timestamptz
);
CREATE INDEX ON ops.ingestao (fonte, iniciado_em DESC);

CREATE TABLE ops.backfill_bloco (
  fonte text NOT NULL,
  bloco_ini date NOT NULL,
  bloco_fim date NOT NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'rodando', 'sucesso', 'falha')),
  tentativas integer NOT NULL DEFAULT 0,
  erro text,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fonte, bloco_ini, bloco_fim)
);

CREATE TABLE ops.fonte_status (
  fonte text PRIMARY KEY,
  ultimo_sucesso timestamptz,
  ultima_falha timestamptz,
  ultimo_dado timestamp,
  detalhe jsonb NOT NULL DEFAULT '{}'
);

-- Silver: só acrescenta -----------------------------------------------------
CREATE TABLE silver.apac_leitura (
  codigo text NOT NULL,
  data_hora timestamp NOT NULL,
  chuva_mm double precision,
  nome text,
  bruto jsonb NOT NULL,
  ingestao_id bigint REFERENCES ops.ingestao (id),
  capturado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (codigo, data_hora)
);
CREATE INDEX ON silver.apac_leitura (data_hora);

CREATE TABLE silver.apac_diario_versao (
  codigo text NOT NULL,
  data date NOT NULL,
  capturado_em timestamptz NOT NULL,
  valor_bruto text,
  chuva_mm double precision,
  ingestao_id bigint REFERENCES ops.ingestao (id),
  PRIMARY KEY (codigo, data, capturado_em)
);
CREATE INDEX ON silver.apac_diario_versao (data);

CREATE TABLE silver.clima_obs_versao (
  fonte text NOT NULL,
  ponto text NOT NULL,
  data date NOT NULL,
  capturado_em timestamptz NOT NULL,
  chuva_mm double precision,
  tmax_c double precision,
  tmin_c double precision,
  tmed_c double precision,
  umid_med_pct double precision,
  modelo text,
  lat_grade double precision,
  lon_grade double precision,
  ingestao_id bigint REFERENCES ops.ingestao (id),
  PRIMARY KEY (fonte, ponto, data, capturado_em)
);
CREATE INDEX ON silver.clima_obs_versao (data);

CREATE TABLE silver.clima_previsao (
  ponto text NOT NULL,
  emitida_em timestamptz NOT NULL,
  data date NOT NULL,
  horizonte_dias integer NOT NULL,
  chuva_mm double precision,
  tmax_c double precision,
  tmin_c double precision,
  tmed_c double precision,
  umid_med_pct double precision,
  lat_grade double precision,
  lon_grade double precision,
  ingestao_id bigint REFERENCES ops.ingestao (id),
  PRIMARY KEY (ponto, emitida_em, data)
);
CREATE INDEX ON silver.clima_previsao (data, emitida_em DESC);

CREATE TABLE silver.compesa_captura (
  id bigserial PRIMARY KEY,
  capturado_em timestamptz NOT NULL,
  area_id text NOT NULL,
  janela_ini timestamp NOT NULL,
  janela_fim timestamp NOT NULL,
  mudou boolean NOT NULL,
  n_eventos integer NOT NULL,
  hash text NOT NULL,
  ingestao_id bigint REFERENCES ops.ingestao (id)
);
CREATE INDEX ON silver.compesa_captura (area_id, capturado_em);

CREATE TABLE silver.compesa_evento (
  captura_id bigint NOT NULL REFERENCES silver.compesa_captura (id),
  area_id text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('periodo', 'servico')),
  inicio timestamp NOT NULL,
  fim timestamp NOT NULL,
  colapso integer NOT NULL DEFAULT 0,
  natureza text
);
CREATE INDEX ON silver.compesa_evento (captura_id);
CREATE INDEX ON silver.compesa_evento (area_id, inicio, fim);

CREATE TABLE silver.infodengue_versao (
  doenca text NOT NULL,
  se integer NOT NULL,
  capturado_em timestamptz NOT NULL,
  hash text NOT NULL,
  dados jsonb NOT NULL,
  ingestao_id bigint REFERENCES ops.ingestao (id),
  PRIMARY KEY (doenca, se, capturado_em)
);

-- Estado atual --------------------------------------------------------------
CREATE VIEW silver.v_apac_diario AS
  SELECT DISTINCT ON (codigo, data) * FROM silver.apac_diario_versao
  ORDER BY codigo, data, capturado_em DESC;

CREATE VIEW silver.v_clima_obs AS
  SELECT DISTINCT ON (fonte, ponto, data) * FROM silver.clima_obs_versao
  ORDER BY fonte, ponto, data, capturado_em DESC;

CREATE VIEW silver.v_infodengue AS
  SELECT DISTINCT ON (doenca, se) * FROM silver.infodengue_versao
  ORDER BY doenca, se, capturado_em DESC;
