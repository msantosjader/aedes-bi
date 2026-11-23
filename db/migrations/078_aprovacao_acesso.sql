-- Aprovação temporária de acesso. Só quem tem pedido aprovado recebe link e mantém sessão. O administrador sempre entra.
CREATE TABLE acesso.solicitacao_acesso (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'aprovada', 'recusada')),
  pedidos integer NOT NULL DEFAULT 1 CHECK (pedidos > 0),
  primeiro_pedido_em timestamptz NOT NULL DEFAULT now(),
  ultimo_pedido_em timestamptz NOT NULL DEFAULT now(),
  decidida_em timestamptz,
  decidida_por bigint REFERENCES acesso.usuario (id),
  aviso_enviado_em timestamptz
);
CREATE INDEX ON acesso.solicitacao_acesso (situacao, ultimo_pedido_em DESC);
