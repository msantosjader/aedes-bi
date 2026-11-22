-- Cadastro básico de pessoas e conferência das leituras na demonstração.
ALTER TABLE acesso.usuario
  ALTER COLUMN email DROP NOT NULL,
  ADD COLUMN nome text CHECK (nome IS NULL OR btrim(nome) <> ''),
  ADD COLUMN matricula text UNIQUE CHECK (matricula ~ '^[0-9]{4,10}$'),
  ADD COLUMN distritos integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN ficticio boolean NOT NULL DEFAULT false,
  ADD COLUMN atualizado_em timestamptz NOT NULL DEFAULT now();

-- Pessoas fictícias para a demonstração, sem email. O administrador é criado pelo app a partir da configuração.
WITH d AS (SELECT array_agg(id ORDER BY regexp_replace(nome, 'DS ', '') COLLATE "C") ids FROM ref.distrito_sanitario WHERE municipio_ibge = '2611606'),
base (nome, matricula, perfil, indice) AS (VALUES
  ('Gestor Exemplo', '9000001', 'gestor', NULL::integer),
  ('Analista Exemplo 1', '9000011', 'analista', NULL), ('Analista Exemplo 2', '9000012', 'analista', NULL), ('Analista Exemplo 3', '9000013', 'analista', NULL),
  ('Supervisor Exemplo 1', '9000021', 'supervisor', 1), ('Supervisor Exemplo 2', '9000022', 'supervisor', 2), ('Supervisor Exemplo 3', '9000023', 'supervisor', 3),
  ('Laboratório Exemplo 1', '9000031', 'laboratorio', NULL), ('Laboratório Exemplo 2', '9000032', 'laboratorio', NULL), ('Laboratório Exemplo 3', '9000033', 'laboratorio', NULL),
  ('Agente Exemplo 1', '9000041', 'agente', 1), ('Agente Exemplo 2', '9000042', 'agente', 2), ('Agente Exemplo 3', '9000043', 'agente', 3),
  ('Consulta Exemplo 1', '9000051', 'consulta', NULL), ('Consulta Exemplo 2', '9000052', 'consulta', NULL), ('Consulta Exemplo 3', '9000053', 'consulta', NULL)
)
INSERT INTO acesso.usuario (nome, matricula, perfil, distritos, ficticio)
SELECT b.nome, b.matricula, b.perfil, CASE WHEN b.indice IS NULL THEN '{}'::integer[] ELSE ARRAY[d.ids[b.indice]] END, true
FROM base b CROSS JOIN d;

ALTER TABLE demo.evento DROP CONSTRAINT evento_tipo_check;
ALTER TABLE demo.evento ADD CONSTRAINT evento_tipo_check CHECK (tipo IN ('visita', 'etapa', 'leitura', 'devolucao', 'conferencia'));

-- Nova contagem ou devolução desfaz a conferência anterior.
CREATE VIEW demo.v_conferencia AS
SELECT DISTINCT ON (c.palheta_id) c.palheta_id, c.ocorrido_em AS conferida_em,
       COALESCE(u.nome, split_part(u.email, '@', 1), 'Uso local') AS conferida_por
FROM demo.evento c
LEFT JOIN acesso.usuario u ON u.id = c.usuario_id
WHERE c.tipo = 'conferencia'
  AND c.recebido_em > COALESCE((SELECT max(x.recebido_em) FROM demo.evento x WHERE x.palheta_id = c.palheta_id AND x.tipo IN ('leitura', 'devolucao')), '-infinity'::timestamptz)
ORDER BY c.palheta_id, c.recebido_em DESC;
