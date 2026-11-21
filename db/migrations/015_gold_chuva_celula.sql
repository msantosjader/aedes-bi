-- Chuva por hexágono e dia, gerada em lote pelo job PySpark.
CREATE TABLE gold.chuva_celula_dia (
  celula_id integer NOT NULL REFERENCES ref.grade_chuva (id),
  data date NOT NULL,
  chuva_mm double precision NOT NULL,
  n_estacoes integer NOT NULL,
  dist_media_km double precision NOT NULL,
  processado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (celula_id, data)
);
CREATE INDEX ON gold.chuva_celula_dia (data);

CREATE UNLOGGED TABLE gold.chuva_celula_dia_carga (
  celula_id integer NOT NULL,
  data date NOT NULL,
  chuva_mm double precision NOT NULL,
  n_estacoes integer NOT NULL,
  dist_media_km double precision NOT NULL
);
