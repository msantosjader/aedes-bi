-- Os dados de clima carregados ainda não têm mínima e máxima em todos os dias. A média e a umidade não dependem delas.
ALTER TABLE gold.ovt_contexto_ciclo ADD COLUMN com_extremos integer NOT NULL DEFAULT 0;
ALTER TABLE gold.ovt_contexto_ciclo
  ADD CHECK (com_extremos <= com_temperatura),
  ADD CHECK ((tmin_c IS NULL) = (tmax_c IS NULL)),
  ADD CHECK (tmin_c IS NULL OR com_extremos = com_temperatura);
COMMENT ON COLUMN gold.ovt_contexto_ciclo.com_extremos IS 'Palhetas com mínima e máxima em todos os dias da janela.';
COMMENT ON COLUMN gold.ovt_contexto_ciclo.tmin_c IS 'Só é preenchida quando todas as palhetas com temperatura têm mínima e máxima.';
COMMENT ON COLUMN gold.ovt_contexto_ciclo.tmax_c IS 'Só é preenchida quando todas as palhetas com temperatura têm mínima e máxima.';
