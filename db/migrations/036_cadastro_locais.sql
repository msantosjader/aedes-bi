-- Cadastro de ovitrampas e locais versionados.
-- Correção cria nova versão do mesmo local. Mudança física abre nova instalação em outro local.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Preserva o cadastro provisório, criado antes das migrações, até o ETL reconstruir os dados.
DO $$
BEGIN
  IF to_regclass('vig.armadilha_local') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'vig_provisorio') THEN
      RAISE EXCEPTION 'O schema vig_provisorio já existe';
    END IF;
    ALTER SCHEMA vig RENAME TO vig_provisorio;
    COMMENT ON SCHEMA vig_provisorio IS 'Cadastro provisório preservado. Não usar em painéis ou no ETL final.';
  END IF;
END $$;

CREATE SCHEMA vig;
COMMENT ON SCHEMA vig IS 'Vigilância entomológica: cadastro, locais e operação.';

ALTER TABLE ref.bairro ADD CONSTRAINT bairro_id_distrito_unico UNIQUE (id, distrito_id);

CREATE TABLE vig.local (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  tipo text NOT NULL CHECK (tipo IN ('ovitrampa', 'edl', 'compartilhado')),
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vig.local_versao (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  local_id integer NOT NULL REFERENCES vig.local (id) ON DELETE RESTRICT,
  versao integer NOT NULL CHECK (versao > 0),
  endereco text,
  numero text,
  bairro_id integer REFERENCES ref.bairro (id),
  microarea_id integer REFERENCES ref.microarea (id),
  quarteirao text,
  tipo_imovel text,
  geom geometry(Point, 4326),
  tipo_alteracao text NOT NULL CHECK (tipo_alteracao IN ('inicial', 'correcao')),
  motivo text,
  fonte text NOT NULL CHECK (fonte IN ('shapefile', 'excel_convertido', 'geocodificador', 'rua_osm', 'app', 'sem_posicao')),
  confianca text NOT NULL CHECK (confianca IN ('alta', 'media', 'baixa', 'nenhuma')),
  procedencia jsonb NOT NULL DEFAULT '{}',
  autor text,
  registrado_em timestamptz NOT NULL DEFAULT now(),
  vigente boolean NOT NULL DEFAULT true,
  substituida_em timestamptz,
  UNIQUE (local_id, versao),
  CHECK ((geom IS NULL) = (fonte = 'sem_posicao')),
  CHECK (vigente = (substituida_em IS NULL)),
  CHECK (tipo_alteracao = 'inicial' OR (nullif(btrim(motivo), '') IS NOT NULL AND nullif(btrim(autor), '') IS NOT NULL))
);
CREATE UNIQUE INDEX local_versao_vigente ON vig.local_versao (local_id) WHERE vigente;
CREATE INDEX ON vig.local_versao USING gist (geom) WHERE vigente;
CREATE INDEX ON vig.local_versao (bairro_id) WHERE vigente;

CREATE TABLE vig.armadilha (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  codigo text NOT NULL UNIQUE CHECK (codigo ~ '^[A-Z]{3}[0-9]{4}$'),
  distrito_id integer NOT NULL REFERENCES ref.distrito_sanitario (id),
  bairro_id integer NOT NULL,
  microarea_id integer REFERENCES ref.microarea (id),
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (bairro_id, distrito_id) REFERENCES ref.bairro (id, distrito_id)
);
CREATE INDEX ON vig.armadilha (distrito_id);
CREATE INDEX ON vig.armadilha (bairro_id);

CREATE TABLE vig.armadilha_codigo (
  codigo_original text PRIMARY KEY,
  armadilha_id integer NOT NULL REFERENCES vig.armadilha (id) ON DELETE RESTRICT,
  regra text NOT NULL CHECK (regra IN ('identico', 'prefixo_antigo', 'var_5_digitos', 'erro_digitacao')),
  confirmado boolean NOT NULL DEFAULT false,
  procedencia jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX ON vig.armadilha_codigo (armadilha_id);

CREATE TABLE vig.armadilha_instalacao (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  armadilha_id integer NOT NULL REFERENCES vig.armadilha (id) ON DELETE RESTRICT,
  local_id integer NOT NULL REFERENCES vig.local (id) ON DELETE RESTRICT,
  inicio date,
  fim date,
  precisao_data text NOT NULL CHECK (precisao_data IN ('exata', 'ciclo', 'mes', 'desconhecida')),
  motivo text,
  autor text,
  registrado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (inicio IS NULL OR fim IS NULL OR fim > inicio),
  CHECK (inicio IS NOT NULL OR precisao_data = 'desconhecida'),
  EXCLUDE USING gist (armadilha_id WITH =, daterange(inicio, fim, '[)') WITH &&)
);
CREATE INDEX ON vig.armadilha_instalacao (local_id);

CREATE TABLE vig.pendencia_cadastro (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  armadilha_id integer REFERENCES vig.armadilha (id) ON DELETE RESTRICT,
  local_id integer REFERENCES vig.local (id) ON DELETE RESTRICT,
  tipo text NOT NULL,
  detalhe text,
  status text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'resolvida', 'descartada')),
  resolucao text,
  resolvido_por text,
  criada_em timestamptz NOT NULL DEFAULT now(),
  resolvida_em timestamptz,
  CHECK (armadilha_id IS NOT NULL OR local_id IS NOT NULL),
  CHECK ((status = 'aberta') = (resolvida_em IS NULL)),
  UNIQUE NULLS NOT DISTINCT (armadilha_id, local_id, tipo, detalhe)
);
CREATE INDEX ON vig.pendencia_cadastro (tipo, status);

-- Histórico protegido: uma versão só pode deixar de ser vigente.
CREATE FUNCTION vig.proteger_local_versao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Versões de local não podem ser apagadas';
  END IF;
  IF NOT (OLD.vigente AND NOT NEW.vigente)
     OR (to_jsonb(NEW) - 'vigente' - 'substituida_em') IS DISTINCT FROM (to_jsonb(OLD) - 'vigente' - 'substituida_em') THEN
    RAISE EXCEPTION 'Versões de local não podem ser alteradas. Registre uma correção.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER local_versao_protegida BEFORE UPDATE OR DELETE ON vig.local_versao
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_local_versao();
CREATE TRIGGER local_versao_sem_truncate BEFORE TRUNCATE ON vig.local_versao
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_local_versao();

-- Uma instalação só pode ser encerrada.
CREATE FUNCTION vig.proteger_instalacao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Instalações não podem ser apagadas';
  END IF;
  IF OLD.fim IS NOT NULL OR NEW.fim IS NULL
     OR (to_jsonb(NEW) - 'fim') IS DISTINCT FROM (to_jsonb(OLD) - 'fim') THEN
    RAISE EXCEPTION 'Uma instalação só pode ser encerrada uma vez';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER instalacao_protegida BEFORE UPDATE OR DELETE ON vig.armadilha_instalacao
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_instalacao();
CREATE TRIGGER instalacao_sem_truncate BEFORE TRUNCATE ON vig.armadilha_instalacao
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_instalacao();

CREATE FUNCTION vig._ponto(p_dados jsonb, p_atual geometry DEFAULT NULL)
RETURNS geometry LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_lat double precision;
  v_lon double precision;
BEGIN
  IF NOT (p_dados ? 'lat' OR p_dados ? 'lon') THEN
    RETURN p_atual;
  END IF;
  IF NOT (p_dados ? 'lat' AND p_dados ? 'lon') THEN
    RAISE EXCEPTION 'Informe latitude e longitude juntas';
  END IF;
  IF jsonb_typeof(p_dados -> 'lat') = 'null' AND jsonb_typeof(p_dados -> 'lon') = 'null' THEN
    RETURN NULL;
  END IF;
  v_lat := (p_dados ->> 'lat')::double precision;
  v_lon := (p_dados ->> 'lon')::double precision;
  IF v_lat IS NULL OR v_lon IS NULL OR v_lat NOT BETWEEN -90 AND 90 OR v_lon NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordenada inválida';
  END IF;
  RETURN ST_SetSRID(ST_MakePoint(v_lon, v_lat), 4326);
END $$;

CREATE FUNCTION vig._validar_campos(p_dados jsonb) RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_campo text;
BEGIN
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'Os dados do local devem ser um objeto';
  END IF;
  SELECT k INTO v_campo FROM jsonb_object_keys(p_dados) k
  WHERE k NOT IN ('endereco', 'numero', 'bairro_id', 'microarea_id', 'quarteirao', 'tipo_imovel', 'lat', 'lon')
  LIMIT 1;
  IF v_campo IS NOT NULL THEN
    RAISE EXCEPTION 'Campo de local desconhecido: %', v_campo;
  END IF;
END $$;

CREATE FUNCTION vig.criar_local(
  p_municipio_ibge text, p_tipo text, p_dados jsonb, p_fonte text, p_confianca text,
  p_procedencia jsonb DEFAULT '{}', p_autor text DEFAULT NULL, p_motivo text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_local integer;
BEGIN
  PERFORM vig._validar_campos(p_dados);
  INSERT INTO vig.local (municipio_ibge, tipo) VALUES (p_municipio_ibge, p_tipo) RETURNING id INTO v_local;
  INSERT INTO vig.local_versao (local_id, versao, endereco, numero, bairro_id, microarea_id, quarteirao, tipo_imovel,
                                geom, tipo_alteracao, motivo, fonte, confianca, procedencia, autor)
  VALUES (v_local, 1, p_dados ->> 'endereco', p_dados ->> 'numero', (p_dados ->> 'bairro_id')::integer,
          (p_dados ->> 'microarea_id')::integer, p_dados ->> 'quarteirao', p_dados ->> 'tipo_imovel',
          vig._ponto(p_dados), 'inicial', p_motivo, p_fonte, p_confianca, COALESCE(p_procedencia, '{}'), p_autor);
  RETURN v_local;
END $$;

-- Correção: todo o histórico ligado a este local passa a usar a nova versão.
CREATE FUNCTION vig.corrigir_local(
  p_local_id integer, p_alteracoes jsonb, p_motivo text, p_autor text, p_fonte text, p_confianca text,
  p_procedencia jsonb DEFAULT '{}'
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  a vig.local_versao;
  n vig.local_versao;
  v_id integer;
BEGIN
  PERFORM vig._validar_campos(p_alteracoes);
  PERFORM 1 FROM vig.local WHERE id = p_local_id FOR UPDATE;
  SELECT * INTO a FROM vig.local_versao WHERE local_id = p_local_id AND vigente;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Local % não encontrado', p_local_id;
  END IF;

  n := a;
  IF p_alteracoes ? 'endereco' THEN n.endereco := p_alteracoes ->> 'endereco'; END IF;
  IF p_alteracoes ? 'numero' THEN n.numero := p_alteracoes ->> 'numero'; END IF;
  IF p_alteracoes ? 'bairro_id' THEN n.bairro_id := (p_alteracoes ->> 'bairro_id')::integer; END IF;
  IF p_alteracoes ? 'microarea_id' THEN n.microarea_id := (p_alteracoes ->> 'microarea_id')::integer; END IF;
  IF p_alteracoes ? 'quarteirao' THEN n.quarteirao := p_alteracoes ->> 'quarteirao'; END IF;
  IF p_alteracoes ? 'tipo_imovel' THEN n.tipo_imovel := p_alteracoes ->> 'tipo_imovel'; END IF;
  n.geom := vig._ponto(p_alteracoes, a.geom);

  IF (n.endereco, n.numero, n.bairro_id, n.microarea_id, n.quarteirao, n.tipo_imovel)
       IS NOT DISTINCT FROM (a.endereco, a.numero, a.bairro_id, a.microarea_id, a.quarteirao, a.tipo_imovel)
     AND ST_AsEWKB(n.geom) IS NOT DISTINCT FROM ST_AsEWKB(a.geom) THEN
    RAISE EXCEPTION 'A correção não altera o local';
  END IF;

  UPDATE vig.local_versao SET vigente = false, substituida_em = now() WHERE id = a.id;
  INSERT INTO vig.local_versao (local_id, versao, endereco, numero, bairro_id, microarea_id, quarteirao, tipo_imovel,
                                geom, tipo_alteracao, motivo, fonte, confianca, procedencia, autor)
  VALUES (p_local_id, a.versao + 1, n.endereco, n.numero, n.bairro_id, n.microarea_id, n.quarteirao, n.tipo_imovel,
          n.geom, 'correcao', p_motivo, p_fonte, p_confianca, COALESCE(p_procedencia, '{}'), p_autor)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Mudança física: o passado continua no local anterior.
CREATE FUNCTION vig.mudar_local_armadilha(
  p_armadilha_id integer, p_data date, p_precisao text, p_dados jsonb, p_motivo text, p_autor text,
  p_fonte text, p_confianca text, p_procedencia jsonb DEFAULT '{}'
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_municipio text;
  v_atual vig.armadilha_instalacao;
  v_local integer;
  v_id integer;
BEGIN
  IF p_data IS NULL OR nullif(btrim(p_motivo), '') IS NULL OR nullif(btrim(p_autor), '') IS NULL THEN
    RAISE EXCEPTION 'Mudança de local exige data, motivo e autor';
  END IF;
  SELECT municipio_ibge INTO v_municipio FROM vig.armadilha WHERE id = p_armadilha_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Armadilha % não encontrada', p_armadilha_id;
  END IF;
  SELECT * INTO v_atual FROM vig.armadilha_instalacao WHERE armadilha_id = p_armadilha_id AND fim IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A armadilha não tem instalação aberta';
  END IF;
  IF v_atual.inicio IS NOT NULL AND p_data <= v_atual.inicio THEN
    RAISE EXCEPTION 'A mudança deve ser posterior ao início da instalação atual';
  END IF;

  v_local := vig.criar_local(v_municipio, 'ovitrampa', p_dados, p_fonte, p_confianca, p_procedencia, p_autor, p_motivo);
  UPDATE vig.armadilha_instalacao SET fim = p_data WHERE id = v_atual.id;
  INSERT INTO vig.armadilha_instalacao (armadilha_id, local_id, inicio, precisao_data, motivo, autor)
  VALUES (p_armadilha_id, v_local, p_data, p_precisao, p_motivo, p_autor)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Local de uma armadilha em uma data, sempre com a versão corrigida mais recente.
CREATE FUNCTION vig.local_da_armadilha(p_armadilha_id integer, p_data date)
RETURNS TABLE (instalacao_id integer, local_id integer, versao integer, endereco text, geom geometry)
LANGUAGE sql STABLE AS $$
  SELECT i.id, i.local_id, v.versao, v.endereco, v.geom
  FROM vig.armadilha_instalacao i
  JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
  WHERE i.armadilha_id = p_armadilha_id AND daterange(i.inicio, i.fim, '[)') @> p_data
$$;

CREATE VIEW vig.armadilha_atual AS
SELECT a.id AS armadilha_id, a.codigo, a.municipio_ibge, a.distrito_id, a.bairro_id, a.microarea_id, a.ativa,
       i.id AS instalacao_id, i.local_id, i.inicio, i.precisao_data, v.versao, v.endereco, v.numero, v.quarteirao,
       v.tipo_imovel, v.geom, v.fonte, v.confianca, v.procedencia
FROM vig.armadilha a
LEFT JOIN vig.armadilha_instalacao i ON i.armadilha_id = a.id AND i.fim IS NULL
LEFT JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente;
