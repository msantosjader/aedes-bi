-- Operação do ciclo em modo de demonstração (O65). Dados fictícios, isolados de vig e gold.
CREATE SCHEMA demo;

CREATE TABLE demo.armadilha (
  id serial PRIMARY KEY,
  codigo text NOT NULL UNIQUE,
  ds text NOT NULL,
  bairro text NOT NULL,
  ordem integer NOT NULL,
  quarteirao integer NOT NULL,
  logradouro text NOT NULL,
  numero text NOT NULL,
  tipo_imovel text NOT NULL CHECK (tipo_imovel IN ('R', 'C', 'O'))
);

INSERT INTO demo.armadilha (codigo, ds, bairro, ordem, quarteirao, logradouro, numero, tipo_imovel)
SELECT 'DEM' || (b.n * 1000 + i), b.ds, b.bairro, i, 10 + i, 'Rua de Demonstração ' || i, (i * 7)::text,
       (ARRAY['R', 'C', 'O'])[1 + i % 3]
FROM (VALUES (1, 'DS I', 'Bairro Exemplo A'), (2, 'DS IV', 'Bairro Exemplo B'), (3, 'DS VIII', 'Bairro Exemplo C')) b(n, ds, bairro),
     generate_series(1, 10) i;

CREATE TABLE demo.ciclo (
  id serial PRIMARY KEY,
  ano integer NOT NULL,
  numero integer NOT NULL CHECK (numero > 0),
  instalacao date NOT NULL,
  coleta date NOT NULL,
  status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'fechado')),
  versao integer NOT NULL DEFAULT 1,
  aberto_em timestamptz NOT NULL DEFAULT now(),
  fechado_em timestamptz,
  UNIQUE (ano, numero),
  CHECK (coleta > instalacao)
);
CREATE UNIQUE INDEX demo_um_ciclo_aberto ON demo.ciclo (status) WHERE status = 'aberto';

CREATE TABLE demo.palheta (
  id bigserial PRIMARY KEY,
  ciclo_id integer NOT NULL REFERENCES demo.ciclo (id),
  armadilha_id integer NOT NULL REFERENCES demo.armadilha (id),
  UNIQUE (ciclo_id, armadilha_id)
);

-- Eventos só entram. O id vem do aparelho, então reenviar não duplica.
CREATE TABLE demo.evento (
  id uuid PRIMARY KEY,
  palheta_id bigint NOT NULL REFERENCES demo.palheta (id),
  tipo text NOT NULL CHECK (tipo IN ('visita', 'leitura', 'devolucao')),
  ocorrido_em timestamptz NOT NULL,
  recebido_em timestamptz NOT NULL DEFAULT now(),
  dados jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX ON demo.evento (palheta_id, tipo, ocorrido_em);

CREATE FUNCTION demo.bloquear_alteracao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'eventos da demonstração só podem ser incluídos'; END $$;
CREATE TRIGGER evento_so_inclui BEFORE UPDATE OR DELETE ON demo.evento
  FOR EACH ROW EXECUTE FUNCTION demo.bloquear_alteracao();

CREATE TABLE demo.resultado (
  ciclo_id integer NOT NULL REFERENCES demo.ciclo (id),
  versao integer NOT NULL,
  palhetas integer NOT NULL,
  examinadas integer NOT NULL,
  positivas integer NOT NULL,
  ovos bigint NOT NULL,
  ipo numeric,
  ido numeric,
  idv numeric,
  fechado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ciclo_id, versao)
);

-- Regras: recuperada fica fora dos indicadores (D20); situações divergentes viram conflito.
CREATE VIEW demo.v_palheta AS
SELECT p.id, p.ciclo_id, a.codigo, a.ds, a.bairro, a.ordem, a.quarteirao, a.logradouro, a.numero, a.tipo_imovel,
       v.situacao, v.ocorrido_em AS visita_em, v.endereco_novo, v.situacoes,
       l.ovos, l.ocorrido_em AS leitura_em, d.motivo AS devolucao,
       v.situacoes > 1 AS conflito,
       v.situacao = 'visitado' AND l.ovos IS NOT NULL AND d.motivo IS NULL AS examinada,
       v.situacao IS NOT NULL AND v.situacoes = 1 AND (v.situacao <> 'visitado' OR (l.ovos IS NOT NULL AND d.motivo IS NULL)) AS completa
FROM demo.palheta p
JOIN demo.armadilha a ON a.id = p.armadilha_id
LEFT JOIN LATERAL (
  SELECT (array_agg(e.dados->>'situacao' ORDER BY e.ocorrido_em DESC, e.id))[1] situacao,
         max(e.ocorrido_em) ocorrido_em,
         (array_agg(e.dados->>'endereco_novo' ORDER BY e.ocorrido_em DESC, e.id))[1] endereco_novo,
         count(DISTINCT e.dados->>'situacao') situacoes
  FROM demo.evento e WHERE e.palheta_id = p.id AND e.tipo = 'visita'
) v ON true
LEFT JOIN LATERAL (
  SELECT (e.dados->>'ovos')::integer ovos, e.ocorrido_em FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'leitura' ORDER BY e.ocorrido_em DESC, e.id LIMIT 1
) l ON true
LEFT JOIN LATERAL (
  SELECT e.dados->>'motivo' motivo FROM demo.evento e
  WHERE e.palheta_id = p.id AND e.tipo = 'devolucao' AND (l.ocorrido_em IS NULL OR e.ocorrido_em >= l.ocorrido_em)
  ORDER BY e.ocorrido_em DESC, e.id LIMIT 1
) d ON true;

COMMENT ON SCHEMA demo IS 'Demonstração da operação, com dados fictícios. Não alimenta painéis nem indicadores oficiais.';
