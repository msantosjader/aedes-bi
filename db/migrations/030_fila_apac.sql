-- Retomada de um bloco APAC depois da coleta, sem repetir exportações já concluídas.
ALTER TABLE ops.fila_carga ADD COLUMN fase text NOT NULL DEFAULT 'coleta'
  CHECK (fase IN ('coleta', 'processamento'));
