-- Estações disseminadoras de larvicida: ponto, instalação, unidades e manutenção mensal.
-- O responsável pelo imóvel não é guardado aqui, por minimização de dados pessoais.
CREATE TABLE vig.edl_ponto (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  municipio_ibge text NOT NULL REFERENCES ref.municipio (ibge),
  codigo text NOT NULL CHECK (btrim(codigo) <> ''),
  distrito_id integer NOT NULL REFERENCES ref.distrito_sanitario (id),
  bairro_id integer,
  categoria text NOT NULL CHECK (categoria IN (
    'ponto_estrategico', 'outros_equipamentos', 'unidade_saude_apoio', 'demais_unidades_saude'
  )),
  tipo_local text,
  nome_local text,
  tamanho text,
  quantidade_ideal integer CHECK (quantidade_ideal >= 0),
  quantidade_informada integer CHECK (quantidade_informada >= 0),
  ativa boolean NOT NULL DEFAULT true,
  procedencia jsonb NOT NULL DEFAULT '{}',
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipio_ibge, codigo),
  FOREIGN KEY (bairro_id, distrito_id) REFERENCES ref.bairro (id, distrito_id)
);
CREATE INDEX ON vig.edl_ponto (distrito_id);
CREATE INDEX ON vig.edl_ponto (bairro_id);
CREATE INDEX ON vig.edl_ponto (categoria);

CREATE TABLE vig.edl_instalacao (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  edl_ponto_id integer NOT NULL REFERENCES vig.edl_ponto (id) ON DELETE RESTRICT,
  local_id integer NOT NULL REFERENCES vig.local (id) ON DELETE RESTRICT,
  inicio date,
  fim date,
  precisao_data text NOT NULL CHECK (precisao_data IN ('exata', 'ciclo', 'mes', 'desconhecida')),
  motivo text,
  autor text,
  registrado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (inicio IS NULL OR fim IS NULL OR fim > inicio),
  CHECK (inicio IS NOT NULL OR precisao_data = 'desconhecida'),
  EXCLUDE USING gist (edl_ponto_id WITH =, daterange(inicio, fim, '[)') WITH &&)
);
CREATE INDEX ON vig.edl_instalacao (local_id);
CREATE TRIGGER edl_instalacao_protegida BEFORE UPDATE OR DELETE ON vig.edl_instalacao
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_instalacao();
CREATE TRIGGER edl_instalacao_sem_truncate BEFORE TRUNCATE ON vig.edl_instalacao
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_instalacao();

CREATE TABLE vig.edl_unidade (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  edl_ponto_id integer NOT NULL REFERENCES vig.edl_ponto (id) ON DELETE RESTRICT,
  numero integer NOT NULL CHECK (numero > 0),
  local_no_imovel text,
  instalada_em date,
  precisao_instalacao text NOT NULL DEFAULT 'desconhecida'
    CHECK (precisao_instalacao IN ('exata', 'mes', 'desconhecida')),
  retirada_em date,
  status text NOT NULL DEFAULT 'ativa'
    CHECK (status IN ('ativa', 'desaparecida', 'quebrada', 'retirada', 'nao_instalada')),
  procedencia jsonb NOT NULL DEFAULT '{}',
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edl_ponto_id, numero),
  CHECK ((instalada_em IS NULL) = (precisao_instalacao = 'desconhecida')),
  CHECK (retirada_em IS NULL OR instalada_em IS NULL OR retirada_em >= instalada_em),
  CHECK (retirada_em IS NULL OR status = 'retirada')
);
CREATE INDEX ON vig.edl_unidade (status);

-- Campos do Quadro 5 das Diretrizes Nacionais de 2025.
CREATE TABLE vig.edl_manutencao (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  edl_unidade_id integer NOT NULL REFERENCES vig.edl_unidade (id) ON DELETE RESTRICT,
  data date NOT NULL,
  agente_id integer REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  nivel_agua text CHECK (nivel_agua IN ('seca', 'menor_50', 'maior_igual_50')),
  tela_trocada boolean NOT NULL DEFAULT false,
  ocorrencias text[] NOT NULL DEFAULT '{}' CHECK (ocorrencias <@ ARRAY[
    'presenca_larvas', 'presenca_pupas', 'tecido_desaparecido', 'imovel_fechado',
    'nao_instalada', 'desaparecida', 'quebrada', 'retirada'
  ]::text[]),
  observacao text,
  procedencia jsonb NOT NULL DEFAULT '{}',
  registrado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edl_unidade_id, data),
  CHECK (NOT ('imovel_fechado' = ANY (ocorrencias)) OR (nivel_agua IS NULL AND NOT tela_trocada))
);
CREATE INDEX ON vig.edl_manutencao (data);
CREATE INDEX ON vig.edl_manutencao (agente_id);

-- A ocorrência da visita atualiza a situação da unidade. Imóvel fechado não conta como manutenção.
CREATE FUNCTION vig.registrar_manutencao_edl(
  p_unidade_id integer, p_data date, p_agente_id integer DEFAULT NULL, p_nivel_agua text DEFAULT NULL,
  p_tela_trocada boolean DEFAULT false, p_ocorrencias text[] DEFAULT '{}', p_observacao text DEFAULT NULL,
  p_procedencia jsonb DEFAULT '{}'
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_id bigint;
  v_status text;
BEGIN
  PERFORM 1 FROM vig.edl_unidade WHERE id = p_unidade_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unidade de EDL % não encontrada', p_unidade_id;
  END IF;
  IF cardinality(ARRAY(SELECT unnest(p_ocorrencias) INTERSECT SELECT unnest(ARRAY['nao_instalada', 'desaparecida', 'quebrada', 'retirada']))) > 1 THEN
    RAISE EXCEPTION 'Informe apenas uma ocorrência que altere a situação da EDL';
  END IF;
  INSERT INTO vig.edl_manutencao (edl_unidade_id, data, agente_id, nivel_agua, tela_trocada, ocorrencias, observacao, procedencia)
  VALUES (p_unidade_id, p_data, p_agente_id, p_nivel_agua, p_tela_trocada, COALESCE(p_ocorrencias, '{}'), p_observacao,
          COALESCE(p_procedencia, '{}'))
  RETURNING id INTO v_id;
  v_status := CASE
    WHEN 'retirada' = ANY (p_ocorrencias) THEN 'retirada'
    WHEN 'nao_instalada' = ANY (p_ocorrencias) THEN 'nao_instalada'
    WHEN 'desaparecida' = ANY (p_ocorrencias) THEN 'desaparecida'
    WHEN 'quebrada' = ANY (p_ocorrencias) THEN 'quebrada'
  END;
  IF v_status IS NOT NULL THEN
    UPDATE vig.edl_unidade
    SET status = v_status, retirada_em = CASE WHEN v_status = 'retirada' THEN p_data END, atualizado_em = now()
    WHERE id = p_unidade_id;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION vig.mudar_local_edl(
  p_edl_ponto_id integer, p_data date, p_precisao text, p_dados jsonb, p_motivo text, p_autor text,
  p_fonte text, p_confianca text, p_procedencia jsonb DEFAULT '{}'
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_municipio text;
  v_atual vig.edl_instalacao;
  v_local integer;
  v_id integer;
BEGIN
  IF p_data IS NULL OR nullif(btrim(p_motivo), '') IS NULL OR nullif(btrim(p_autor), '') IS NULL THEN
    RAISE EXCEPTION 'Mudança de local exige data, motivo e autor';
  END IF;
  SELECT municipio_ibge INTO v_municipio FROM vig.edl_ponto WHERE id = p_edl_ponto_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ponto de EDL % não encontrado', p_edl_ponto_id;
  END IF;
  SELECT * INTO v_atual FROM vig.edl_instalacao WHERE edl_ponto_id = p_edl_ponto_id AND fim IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O ponto de EDL não tem instalação aberta';
  END IF;
  IF v_atual.inicio IS NOT NULL AND p_data <= v_atual.inicio THEN
    RAISE EXCEPTION 'A mudança deve ser posterior ao início da instalação atual';
  END IF;
  v_local := vig.criar_local(v_municipio, 'edl', p_dados, p_fonte, p_confianca, p_procedencia, p_autor, p_motivo);
  UPDATE vig.edl_instalacao SET fim = p_data WHERE id = v_atual.id;
  INSERT INTO vig.edl_instalacao (edl_ponto_id, local_id, inicio, precisao_data, motivo, autor)
  VALUES (p_edl_ponto_id, v_local, p_data, p_precisao, p_motivo, p_autor)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION vig.local_da_edl(p_edl_ponto_id integer, p_data date)
RETURNS TABLE (instalacao_id integer, local_id integer, versao integer, endereco text, geom geometry)
LANGUAGE sql STABLE AS $$
  SELECT i.id, i.local_id, v.versao, v.endereco, v.geom
  FROM vig.edl_instalacao i
  JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
  WHERE i.edl_ponto_id = p_edl_ponto_id AND daterange(i.inicio, i.fim, '[)') @> p_data
$$;

CREATE VIEW vig.edl_atual AS
SELECT p.id AS edl_ponto_id, p.codigo, p.municipio_ibge, p.distrito_id, p.bairro_id, p.categoria, p.tipo_local,
       p.nome_local, p.quantidade_informada, p.ativa, i.id AS instalacao_id, i.local_id, v.versao, v.endereco,
       v.geom, v.fonte, v.confianca,
       (SELECT count(*) FROM vig.edl_unidade u WHERE u.edl_ponto_id = p.id AND u.status = 'ativa')::integer AS unidades_ativas
FROM vig.edl_ponto p
LEFT JOIN vig.edl_instalacao i ON i.edl_ponto_id = p.id AND i.fim IS NULL
LEFT JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente;

-- Sem registro não é atraso: o histórico de manutenção ainda não existe.
CREATE VIEW vig.edl_manutencao_situacao AS
SELECT u.id AS edl_unidade_id, u.edl_ponto_id, u.numero, m.ultima_manutencao,
       m.ultima_manutencao + 30 AS proxima_manutencao,
       CASE WHEN m.ultima_manutencao IS NULL THEN 'sem_registro'
            WHEN m.ultima_manutencao + 30 < current_date THEN 'atrasada'
            ELSE 'em_dia' END AS situacao
FROM vig.edl_unidade u
LEFT JOIN LATERAL (
  SELECT max(x.data) AS ultima_manutencao
  FROM vig.edl_manutencao x
  WHERE x.edl_unidade_id = u.id AND NOT ('imovel_fechado' = ANY (x.ocorrencias))
) m ON true
WHERE u.status = 'ativa';
