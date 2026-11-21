-- Resultado das verificações de qualidade executadas pelo orquestrador.
CREATE TABLE ops.qualidade_resultado (
  id bigserial PRIMARY KEY,
  execucao uuid NOT NULL,
  executado_em timestamptz NOT NULL DEFAULT now(),
  regra text NOT NULL,
  dimensao text NOT NULL CHECK (dimensao IN ('atualidade', 'validade', 'completude', 'consistencia')),
  status text NOT NULL CHECK (status IN ('ok', 'alerta', 'falha')),
  valor double precision,
  limite text NOT NULL,
  detalhe text
);
CREATE INDEX ON ops.qualidade_resultado (executado_em DESC);

CREATE VIEW ops.v_qualidade_atual AS
  SELECT * FROM ops.qualidade_resultado
  WHERE execucao = (SELECT execucao FROM ops.qualidade_resultado ORDER BY id DESC LIMIT 1);
