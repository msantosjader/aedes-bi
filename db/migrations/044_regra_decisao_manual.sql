-- Registra a aplicação de uma decisão humana pelo ETL.
INSERT INTO stg.regra (codigo, versao, descricao) VALUES
  ('decisao_manual', 1, 'Aplica uma decisão ativa de stg.decisao_manual sobre o valor da fonte');
