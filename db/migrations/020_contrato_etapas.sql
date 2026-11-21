-- Contrato único das etapas: cada execução registra o que calculou e para qual território.
ALTER TABLE ops.motor_execucao
  ADD COLUMN etapa text NOT NULL DEFAULT 'chuva_superficie',
  ADD COLUMN escopo text NOT NULL DEFAULT '2611606';
CREATE INDEX motor_execucao_etapa_idx ON ops.motor_execucao (etapa, id DESC);

-- O QC passa pelo mesmo caminho da superfície: carga, validação e publicação atômica.
CREATE UNLOGGED TABLE silver.chuva_estacao_qc_carga (
  codigo text NOT NULL,
  data date NOT NULL,
  flag_qc text NOT NULL,
  chuva_bruta_mm double precision,
  chuva_aprovada_mm double precision,
  provisorio boolean NOT NULL
);

CREATE UNLOGGED TABLE gold.estacao_qc_carga (
  codigo text NOT NULL,
  dias_ok integer NOT NULL,
  dias_operacao integer NOT NULL,
  pct_aprovado numeric(5,1),
  razao_rede numeric(6,2),
  alerta_vies boolean NOT NULL
);
