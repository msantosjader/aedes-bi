-- Importações históricas iniciadas pelo web app.
DROP TABLE ops.backfill_bloco;

CREATE TABLE ref.municipio (
  ibge text PRIMARY KEY,
  nome text NOT NULL,
  uf char(2) NOT NULL,
  ativo boolean NOT NULL DEFAULT true
);
INSERT INTO ref.municipio (ibge, nome, uf) VALUES ('2611606', 'Recife', 'PE');

CREATE TABLE ops.importacao (
  id bigserial PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  fontes text[] NOT NULL CHECK (
    cardinality(fontes) > 0 AND fontes <@ ARRAY['chuvas', 'clima', 'compesa', 'infodengue']::text[]
  ),
  data_inicial date NOT NULL,
  data_final date NOT NULL,
  status text NOT NULL DEFAULT 'na_fila' CHECK (
    status IN ('na_fila', 'rodando', 'concluida', 'concluida_com_erros', 'falha', 'cancelando', 'cancelada')
  ),
  prefect_flow_run_id uuid,
  erro text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  iniciado_em timestamptz,
  finalizado_em timestamptz,
  CHECK (data_inicial <= data_final)
);
CREATE INDEX ON ops.importacao (criado_em DESC);
CREATE UNIQUE INDEX importacao_uma_ativa_por_municipio ON ops.importacao (municipio_ibge)
  WHERE status IN ('na_fila', 'rodando', 'cancelando');

CREATE TABLE ops.importacao_etapa (
  id bigserial PRIMARY KEY,
  importacao_id bigint NOT NULL REFERENCES ops.importacao (id) ON DELETE CASCADE,
  ordem integer NOT NULL,
  fonte text NOT NULL,
  descricao text NOT NULL,
  bloco_ini date NOT NULL,
  bloco_fim date NOT NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (
    status IN ('pendente', 'rodando', 'sucesso', 'falha', 'cancelada', 'ignorada')
  ),
  tentativas integer NOT NULL DEFAULT 0,
  linhas_lidas integer NOT NULL DEFAULT 0,
  linhas_gravadas integer NOT NULL DEFAULT 0,
  mensagem text,
  iniciado_em timestamptz,
  finalizado_em timestamptz,
  UNIQUE (importacao_id, ordem)
);
CREATE INDEX ON ops.importacao_etapa (importacao_id, status);

CREATE TABLE ops.importacao_evento (
  id bigserial PRIMARY KEY,
  importacao_id bigint NOT NULL REFERENCES ops.importacao (id) ON DELETE CASCADE,
  etapa_id bigint REFERENCES ops.importacao_etapa (id) ON DELETE CASCADE,
  nivel text NOT NULL DEFAULT 'info' CHECK (nivel IN ('info', 'aviso', 'erro')),
  mensagem text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ops.importacao_evento (importacao_id, id);
