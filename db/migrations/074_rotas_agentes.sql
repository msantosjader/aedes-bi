-- Rotas por agente na demonstração e pessoa fictícia usada na sessão.
ALTER TABLE acesso.sessao ADD COLUMN pessoa_ativa_id bigint REFERENCES acesso.usuario (id);
ALTER TABLE demo.evento ADD COLUMN atuando_como bigint REFERENCES acesso.usuario (id);
ALTER TABLE demo.edl_visita ADD COLUMN atuando_como bigint REFERENCES acesso.usuario (id);

-- A rota fixa vale até ser alterada.
CREATE TABLE demo.rota (
  armadilha_id integer PRIMARY KEY REFERENCES demo.armadilha (id),
  agente_id bigint NOT NULL REFERENCES acesso.usuario (id),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON demo.rota (agente_id);

-- A substituição vale só para um ciclo.
CREATE TABLE demo.rota_substituicao (
  ciclo_id integer NOT NULL REFERENCES demo.ciclo (id),
  armadilha_id integer NOT NULL REFERENCES demo.armadilha (id),
  agente_id bigint NOT NULL REFERENCES acesso.usuario (id),
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ciclo_id, armadilha_id)
);

CREATE TABLE demo.rota_historico (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  armadilha_id integer NOT NULL REFERENCES demo.armadilha (id),
  ciclo_id integer REFERENCES demo.ciclo (id),
  antes bigint REFERENCES acesso.usuario (id),
  depois bigint REFERENCES acesso.usuario (id),
  usuario_id bigint REFERENCES acesso.usuario (id),
  perfil text,
  atuando_como bigint REFERENCES acesso.usuario (id),
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON demo.rota_historico (armadilha_id, criado_em DESC);

CREATE VIEW demo.v_rota AS
SELECT a.id AS armadilha_id, COALESCE(s.agente_id, r.agente_id) AS agente_id, r.agente_id AS agente_fixo, s.agente_id AS substituto_id, u.nome AS agente
FROM demo.armadilha a
LEFT JOIN demo.rota r ON r.armadilha_id = a.id
LEFT JOIN demo.rota_substituicao s ON s.armadilha_id = a.id
  AND s.ciclo_id = (SELECT c.id FROM demo.ciclo c WHERE c.status = 'aberto' ORDER BY c.ano DESC, c.numero DESC LIMIT 1)
LEFT JOIN acesso.usuario u ON u.id = COALESCE(s.agente_id, r.agente_id);

-- Rota inicial: cada agente fictício recebe as OVTs do seu distrito. Os demais distritos ficam para atribuir.
INSERT INTO demo.rota (armadilha_id, agente_id)
SELECT DISTINCT ON (a.id) a.id, u.id
FROM demo.armadilha a
JOIN ref.distrito_sanitario d ON d.nome = a.ds AND d.municipio_ibge = '2611606'
JOIN acesso.usuario u ON u.ficticio AND u.ativo AND u.perfil = 'agente' AND d.id = ANY (u.distritos)
ORDER BY a.id, u.nome;
