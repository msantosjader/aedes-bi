-- Consulta da auditoria de segurança por data e por tipo de ação.
CREATE INDEX auditoria_criado_em_idx ON acesso.auditoria (criado_em DESC);
CREATE INDEX auditoria_acao_criado_em_idx ON acesso.auditoria (acao, criado_em DESC);
