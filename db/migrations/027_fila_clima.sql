-- Consumo da Open-Meteo e fila do histórico, processada depois da atualização diária.
CREATE TABLE ops.api_consumo (
  id bigserial PRIMARY KEY,
  fonte text NOT NULL,
  em timestamptz NOT NULL DEFAULT now(),
  chamadas numeric(10,2) NOT NULL CHECK (chamadas >= 0)
);
CREATE INDEX ON ops.api_consumo (fonte, em DESC);

CREATE TABLE ops.fila_clima (
  id bigserial PRIMARY KEY,
  importacao_id bigint NOT NULL REFERENCES ops.importacao (id) ON DELETE CASCADE,
  etapa_id bigint NOT NULL REFERENCES ops.importacao_etapa (id) ON DELETE CASCADE,
  municipios text[] NOT NULL CHECK (cardinality(municipios) > 0),
  inicio date NOT NULL,
  fim date NOT NULL,
  custo numeric(10,2) NOT NULL CHECK (custo > 0),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'rodando', 'concluido', 'falha', 'cancelado')),
  tentativas integer NOT NULL DEFAULT 0,
  linhas integer NOT NULL DEFAULT 0,
  mensagem text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  iniciado_em timestamptz,
  finalizado_em timestamptz,
  CHECK (inicio <= fim),
  UNIQUE (etapa_id, municipios, inicio, fim)
);
CREATE INDEX ON ops.fila_clima (status, fim DESC, id);

-- Margem de 10% sobre os limites gratuitos de 10 mil por dia e 5 mil por hora.
INSERT INTO ops.configuracao (chave, valor) VALUES
  ('openmeteo_limite_dia', '9000'),
  ('openmeteo_limite_hora', '4500'),
  ('clima_diario_ultima', '')
ON CONFLICT (chave) DO NOTHING;
