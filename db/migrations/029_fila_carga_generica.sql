-- Conserva IDs, estados, tentativas e vínculos da fila existente.
ALTER TABLE ops.fila_clima RENAME TO fila_carga;
ALTER TABLE ops.fila_carga ADD COLUMN fonte text NOT NULL DEFAULT 'openmeteo';
ALTER TABLE ops.fila_carga ADD CONSTRAINT fila_carga_fonte_check
  CHECK (fonte IN ('openmeteo', 'apac', 'compesa', 'infodengue'));
ALTER TABLE ops.fila_carga DROP CONSTRAINT fila_clima_etapa_id_municipios_inicio_fim_key;
ALTER TABLE ops.fila_carga ADD CONSTRAINT fila_carga_bloco_key
  UNIQUE (fonte, etapa_id, municipios, inicio, fim);
CREATE INDEX fila_carga_prioridade ON ops.fila_carga (fonte, status, fim DESC, id);

-- Leitura legada durante a transição; escritas devem usar fila_carga.
CREATE VIEW ops.fila_clima AS SELECT id, importacao_id, etapa_id, municipios, inicio, fim,
  custo, status, tentativas, linhas, mensagem, criado_em, iniciado_em, finalizado_em
  FROM ops.fila_carga WHERE fonte = 'openmeteo';
