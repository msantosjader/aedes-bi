-- Ciclos de ovitrampas. Cada ciclo vai da instalação até a coleta, que abre o ciclo seguinte.
CREATE TABLE vig.ciclo (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  ano integer NOT NULL CHECK (ano BETWEEN 2000 AND 2100),
  numero integer NOT NULL CHECK (numero BETWEEN 1 AND 26),
  instalacao_prevista date NOT NULL,
  coleta_prevista date NOT NULL,
  fonte_instalacao text NOT NULL CHECK (fonte_instalacao IN ('oficial', 'coleta_ciclo_anterior', 'estimada_15_dias')),
  fonte_coleta text NOT NULL CHECK (fonte_coleta IN ('oficial', 'mediana_coletas', 'estimada_15_dias')),
  status text NOT NULL CHECK (status IN (
    'planejado', 'aguardando_dados', 'historico', 'em_campo', 'em_coleta',
    'no_laboratorio', 'em_conferencia', 'fechado', 'publicado', 'reaberto'
  )),
  versao_publicada integer NOT NULL DEFAULT 0 CHECK (versao_publicada >= 0),
  procedencia jsonb NOT NULL DEFAULT '{}',
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipio_ibge, ano, numero),
  CHECK (coleta_prevista > instalacao_prevista),
  EXCLUDE USING gist (municipio_ibge WITH =, daterange(instalacao_prevista, coleta_prevista, '[)') WITH &&)
);
CREATE INDEX ON vig.ciclo (municipio_ibge, coleta_prevista DESC);
CREATE INDEX ON vig.ciclo (status);

CREATE TABLE vig.ciclo_distrito (
  ciclo_id integer NOT NULL REFERENCES vig.ciclo (id) ON DELETE RESTRICT,
  distrito_id integer NOT NULL REFERENCES ref.distrito_sanitario (id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN (
    'planejado', 'aguardando_dados', 'historico', 'em_campo', 'em_coleta',
    'no_laboratorio', 'em_conferencia', 'fechado', 'publicado', 'reaberto'
  )),
  fechado_por text,
  fechado_em timestamptz,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ciclo_id, distrito_id),
  CHECK ((fechado_em IS NULL) = (fechado_por IS NULL))
);
CREATE INDEX ON vig.ciclo_distrito (distrito_id, status);
