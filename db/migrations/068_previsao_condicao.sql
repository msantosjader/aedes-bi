CREATE TABLE silver.clima_previsao_condicao (
  ponto text NOT NULL REFERENCES ref.ponto_clima(id),
  emitida_em timestamptz NOT NULL,
  data date NOT NULL,
  codigo integer,
  ingestao_id bigint REFERENCES ops.ingestao(id),
  PRIMARY KEY (ponto, emitida_em, data)
);

CREATE INDEX ON silver.clima_previsao_condicao (data, ponto, emitida_em DESC);
