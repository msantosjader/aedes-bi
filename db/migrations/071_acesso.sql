-- Login por magic link e autoria dos registros da demonstração. Guarda só hashes de tokens, códigos e sessões.
CREATE SCHEMA acesso;

CREATE TABLE acesso.usuario (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  perfil text NOT NULL DEFAULT 'consulta' CHECK (perfil IN ('administrador', 'gestor', 'analista', 'supervisor', 'laboratorio', 'agente', 'consulta')),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  ultimo_acesso timestamptz
);

CREATE TABLE acesso.token_login (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL CHECK (email = lower(email)),
  token_hash bytea NOT NULL UNIQUE,
  codigo_hash bytea NOT NULL,
  expira_em timestamptz NOT NULL,
  usado_em timestamptz,
  tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON acesso.token_login (email, criado_em DESC);

CREATE TABLE acesso.sessao (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES acesso.usuario (id),
  token_hash bytea NOT NULL UNIQUE,
  perfil_ativo text CHECK (perfil_ativo IN ('administrador', 'gestor', 'analista', 'supervisor', 'laboratorio', 'agente', 'consulta')),
  expira_em timestamptz NOT NULL,
  revogada_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON acesso.sessao (usuario_id);

CREATE TABLE acesso.auditoria (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id bigint REFERENCES acesso.usuario (id),
  perfil text,
  acao text NOT NULL,
  detalhe jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON acesso.auditoria (usuario_id, criado_em DESC);

ALTER TABLE demo.evento
  ADD COLUMN usuario_id bigint REFERENCES acesso.usuario (id),
  ADD COLUMN perfil text;
ALTER TABLE demo.edl_visita
  ADD COLUMN usuario_id bigint REFERENCES acesso.usuario (id),
  ADD COLUMN perfil text;
