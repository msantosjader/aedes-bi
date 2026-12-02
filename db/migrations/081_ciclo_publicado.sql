-- Ciclo encerrado no app passa a ser publicado na base oficial (vig) e entra nos indicadores.
ALTER TABLE demo.ciclo ADD COLUMN IF NOT EXISTS publicado_em timestamptz;
ALTER TABLE demo.ciclo ADD COLUMN IF NOT EXISTS publicado_por bigint REFERENCES acesso.usuario(id);
