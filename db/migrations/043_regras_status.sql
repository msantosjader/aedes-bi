-- Regras complementares do mapeamento de status.
INSERT INTO stg.regra (codigo, versao, descricao) VALUES
  ('status_contradicao', 1, 'Envia para revisão o registro sem acesso ou extraviado que tem contagem de ovos'),
  ('status_observacao_invalida', 1, 'Mantém a contagem e registra alerta quando a observação não pertence à legenda'),
  ('status_em_coluna_trocada', 1, 'Lê a legenda digitada na coluna de ovos ou de data'),
  ('ovos_texto', 1, 'Lê contagem numérica gravada como texto');
