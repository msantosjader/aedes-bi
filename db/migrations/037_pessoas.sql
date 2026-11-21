-- Pessoas com matrícula e nome. Perfis e login ficam para uma etapa posterior.
CREATE SCHEMA org;
COMMENT ON SCHEMA org IS 'Pessoas envolvidas na vigilância. Dados pessoais fora dos painéis abertos.';

CREATE TABLE org.pessoa (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  matricula text UNIQUE CHECK (matricula ~ '^[0-9]{6,7}$'),
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  nome_normalizado text NOT NULL CHECK (nome_normalizado = upper(nome_normalizado) AND btrim(nome_normalizado) <> ''),
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pessoa_sem_matricula_nome ON org.pessoa (nome_normalizado) WHERE matricula IS NULL;
CREATE INDEX ON org.pessoa (nome_normalizado);

-- Cada grafia encontrada fica ligada à pessoa, sem alterar o texto original.
CREATE TABLE org.pessoa_alias (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pessoa_id integer NOT NULL REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  fonte text NOT NULL CHECK (fonte IN ('planilha_agente', 'planilha_tecnico', 'georreferenciamento', 'app')),
  texto_original text NOT NULL,
  nome_normalizado text NOT NULL,
  matricula_original text,
  status text NOT NULL DEFAULT 'revisar' CHECK (status IN ('automatico', 'revisar', 'confirmado', 'rejeitado')),
  motivo text,
  resolvido_por text,
  resolvido_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fonte, texto_original),
  CHECK (status <> 'revisar' OR nullif(btrim(motivo), '') IS NOT NULL),
  CHECK ((status IN ('confirmado', 'rejeitado')) = (resolvido_em IS NOT NULL))
);
CREATE INDEX ON org.pessoa_alias (pessoa_id);
CREATE INDEX ON org.pessoa_alias (status) WHERE status = 'revisar';

CREATE TABLE vig.armadilha_responsavel (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  armadilha_id integer NOT NULL REFERENCES vig.armadilha (id) ON DELETE RESTRICT,
  pessoa_id integer NOT NULL REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  supervisor_id integer REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  inicio date,
  fim date,
  precisao_data text NOT NULL CHECK (precisao_data IN ('exata', 'ciclo', 'mes', 'desconhecida')),
  procedencia jsonb NOT NULL DEFAULT '{}',
  registrado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (inicio IS NULL OR fim IS NULL OR fim > inicio),
  CHECK (inicio IS NOT NULL OR precisao_data = 'desconhecida'),
  EXCLUDE USING gist (armadilha_id WITH =, daterange(inicio, fim, '[)') WITH &&)
);
CREATE INDEX ON vig.armadilha_responsavel (pessoa_id);
