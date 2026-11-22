-- Perfil de quem trabalha no ponto de apoio e origem das visitas de EDL digitadas da ficha em papel.
ALTER TABLE acesso.usuario DROP CONSTRAINT usuario_perfil_check;
ALTER TABLE acesso.usuario ADD CONSTRAINT usuario_perfil_check
  CHECK (perfil IN ('administrador', 'gestor', 'analista', 'supervisor', 'apoio', 'laboratorio', 'agente', 'consulta'));
ALTER TABLE acesso.sessao DROP CONSTRAINT sessao_perfil_ativo_check;
ALTER TABLE acesso.sessao ADD CONSTRAINT sessao_perfil_ativo_check
  CHECK (perfil_ativo IN ('administrador', 'gestor', 'analista', 'supervisor', 'apoio', 'laboratorio', 'agente', 'consulta'));

INSERT INTO acesso.usuario (nome, matricula, perfil, ficticio) VALUES
  ('Apoio Exemplo 1', '9000061', 'apoio', true),
  ('Apoio Exemplo 2', '9000062', 'apoio', true),
  ('Apoio Exemplo 3', '9000063', 'apoio', true);

ALTER TABLE demo.edl_visita
  ADD COLUMN origem text CHECK (origem = 'ficha_papel'),
  ADD COLUMN agente_id bigint REFERENCES acesso.usuario (id),
  ADD COLUMN agente text;
