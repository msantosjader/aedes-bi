-- Regras complementares do tratamento de datas.
INSERT INTO stg.regra (codigo, versao, descricao) VALUES
  ('data_texto_dia_mes', 1, 'Lê texto no formato dia/mês e define o ano pela referência do ciclo'),
  ('data_recuperacao_tardia', 1, 'Aceita com alerta a coleta de palheta recuperada até 120 dias depois da referência'),
  ('data_fora_do_ciclo', 1, 'Envia para revisão a data incompatível com o ciclo, sem usá-la nas análises');
