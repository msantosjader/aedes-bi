-- Calendário de ciclos editável na operação. O calendário oficial em vig.ciclo não é alterado.
ALTER TABLE demo.ciclo DROP CONSTRAINT ciclo_status_check;
ALTER TABLE demo.ciclo ADD CONSTRAINT ciclo_status_check CHECK (status IN ('planejado', 'aberto', 'fechado', 'descartado'));
ALTER TABLE demo.ciclo ADD COLUMN observacao text;
ALTER TABLE demo.ciclo ALTER COLUMN status SET DEFAULT 'planejado';

INSERT INTO demo.ciclo (ano, numero, instalacao, coleta, status, vig_ciclo_id)
SELECT c.ano, c.numero, c.instalacao_prevista, c.coleta_prevista, 'planejado', c.id
FROM vig.ciclo c
WHERE c.municipio_ibge = '2611606' AND c.status = 'aguardando_dados'
  AND NOT EXISTS (SELECT 1 FROM demo.ciclo d WHERE d.vig_ciclo_id = c.id OR (d.ano = c.ano AND d.numero = c.numero));
