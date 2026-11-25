-- Decisão sobre uma mudança de endereço informada na visita: atualizada no cadastro ou descartada.
-- Nada é sobrescrito. A decisão entra como novo registro e resolve as informações anteriores a ela.
ALTER TABLE demo.evento DROP CONSTRAINT evento_tipo_check;
ALTER TABLE demo.evento ADD CONSTRAINT evento_tipo_check CHECK (tipo IN ('visita', 'etapa', 'leitura', 'devolucao', 'conferencia', 'endereco'));
