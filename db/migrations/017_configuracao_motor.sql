-- Configurações alteradas pelo web app e progresso dos motores de transformação.
CREATE TABLE ops.configuracao (
  chave text PRIMARY KEY,
  valor text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ops.configuracao (chave, valor) VALUES ('motor_transformacao', 'postgres');
ALTER TABLE ops.configuracao ADD CONSTRAINT configuracao_motor_valido
  CHECK (chave <> 'motor_transformacao' OR valor IN ('postgres', 'spark'));

CREATE TABLE ops.motor_execucao (
  id bigserial PRIMARY KEY,
  motor text NOT NULL CHECK (motor IN ('postgres', 'spark')),
  motor_solicitado text NOT NULL CHECK (motor_solicitado IN ('postgres', 'spark')),
  status text NOT NULL DEFAULT 'rodando' CHECK (status IN ('rodando', 'sucesso', 'falha')),
  fases text[] NOT NULL,
  fase_indice integer NOT NULL DEFAULT 0,
  tarefas_ok integer NOT NULL DEFAULT 0,
  tarefas_total integer NOT NULL DEFAULT 0,
  linhas bigint,
  segundos double precision,
  mensagem text,
  iniciado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  finalizado_em timestamptz
);
CREATE INDEX ON ops.motor_execucao (id DESC);
