-- Início e fim são o planejado. Abrir e fechar registram as datas reais.
ALTER TABLE demo.ciclo ALTER COLUMN aberto_em DROP NOT NULL, ALTER COLUMN aberto_em DROP DEFAULT;
UPDATE demo.ciclo SET aberto_em = NULL WHERE status IN ('planejado', 'historico');
COMMENT ON COLUMN demo.ciclo.instalacao IS 'Início planejado do ciclo.';
COMMENT ON COLUMN demo.ciclo.coleta IS 'Fim planejado do ciclo.';
COMMENT ON COLUMN demo.ciclo.aberto_em IS 'Quando o ciclo foi formalmente aberto.';
COMMENT ON COLUMN demo.ciclo.fechado_em IS 'Quando o ciclo foi formalmente fechado.';
