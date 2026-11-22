-- Mostra o calendário inteiro: ciclos com dados ficam como histórico, sem edição.
ALTER TABLE demo.ciclo DROP CONSTRAINT ciclo_status_check;
ALTER TABLE demo.ciclo ADD CONSTRAINT ciclo_status_check CHECK (status IN ('historico', 'planejado', 'aberto', 'fechado', 'descartado'));

-- O ciclo fictício do primeiro teste continua guardado, fora da lista e sem ocupar um número real.
UPDATE demo.ciclo SET observacao = 'Teste fictício', numero = 9000 + id WHERE status = 'descartado' AND vig_ciclo_id IS NULL;

INSERT INTO demo.ciclo (ano, numero, instalacao, coleta, status, vig_ciclo_id)
SELECT c.ano, c.numero, c.instalacao_prevista, c.coleta_prevista, CASE WHEN c.status = 'historico' THEN 'historico' ELSE 'planejado' END, c.id
FROM vig.ciclo c
WHERE c.municipio_ibge = '2611606' AND c.instalacao_prevista IS NOT NULL AND c.coleta_prevista > c.instalacao_prevista
  AND NOT EXISTS (SELECT 1 FROM demo.ciclo d WHERE d.vig_ciclo_id = c.id OR (d.ano = c.ano AND d.numero = c.numero AND d.vig_ciclo_id IS NOT NULL));

