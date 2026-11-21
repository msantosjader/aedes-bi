-- Procedência do ETL: arquivo, linha, regra, decisão, destino e execução.
CREATE SCHEMA stg;
COMMENT ON SCHEMA stg IS 'Área de importação. Pode conter dados pessoais e não deve ser exposta em painéis.';

CREATE TABLE vig.processamento (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fluxo text NOT NULL,
  flow_run_id text,
  modo text NOT NULL CHECK (modo IN ('simulacao', 'carga', 'reprocessamento', 'fechamento')),
  status text NOT NULL DEFAULT 'rodando' CHECK (status IN ('rodando', 'sucesso', 'falha', 'cancelado')),
  versao_codigo text NOT NULL,
  versao_regras text NOT NULL,
  ciclo_id integer REFERENCES vig.ciclo (id) ON DELETE RESTRICT,
  versao_ciclo integer CHECK (versao_ciclo > 0),
  insumos jsonb NOT NULL DEFAULT '{}',
  totais jsonb NOT NULL DEFAULT '{}',
  erro text,
  iniciado_em timestamptz NOT NULL DEFAULT now(),
  finalizado_em timestamptz,
  CHECK ((status = 'rodando') = (finalizado_em IS NULL)),
  CHECK (status <> 'falha' OR erro IS NOT NULL)
);
CREATE INDEX ON vig.processamento (fluxo, iniciado_em DESC);
CREATE INDEX ON vig.processamento (ciclo_id);

CREATE TABLE stg.gevacz_arquivo (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  caminho_original text NOT NULL,
  objeto text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint NOT NULL CHECK (bytes >= 0),
  tipo text NOT NULL CHECK (tipo IN ('planilha_ovt', 'georreferenciamento', 'shapefile', 'edl', 'consolidado', 'documento', 'outro')),
  ano integer CHECK (ano BETWEEN 2000 AND 2100),
  recebido_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sha256, caminho_original)
);
CREATE INDEX ON stg.gevacz_arquivo (tipo, ano);

CREATE TABLE stg.gevacz_linha (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  arquivo_id integer NOT NULL REFERENCES stg.gevacz_arquivo (id) ON DELETE RESTRICT,
  aba text NOT NULL DEFAULT '',
  linha integer NOT NULL CHECK (linha >= 0),
  dados jsonb NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (arquivo_id, aba, linha)
);

CREATE TABLE stg.regra (
  codigo text NOT NULL,
  versao integer NOT NULL CHECK (versao > 0),
  descricao text NOT NULL,
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (codigo, versao)
);
CREATE UNIQUE INDEX regra_ativa ON stg.regra (codigo) WHERE ativa;

INSERT INTO stg.regra (codigo, versao, descricao) VALUES
  ('id_normalizado', 1, 'Remove espaços e pontuação do código da ovitrampa'),
  ('id_prefixo_antigo', 1, 'Converte prefixo antigo de 2 letras para o código atual de 3 letras'),
  ('id_var_5_digitos', 1, 'Converte VAR7xxxx em VARxxxx'),
  ('id_erro_digitacao', 1, 'Converte MCZ7026 a MCZ7030 em MCX7026 a MCX7030'),
  ('coord_shapefile', 1, 'Usa a posição do shapefile quando a ovitrampa se relaciona a ele'),
  ('coord_excel_limpeza', 1, 'Limpa separadores, sinal e letras das coordenadas do Excel'),
  ('coord_graus', 1, 'Converte graus, minutos e segundos sem separador'),
  ('coord_digito_latitude', 1, 'Corrige dígito da latitude apenas para localizar o ponto do shapefile'),
  ('data_ano_por_ciclo', 1, 'Escolhe o ano mais próximo da referência do ciclo'),
  ('status_planilha', 1, 'Mapeia F, R, D, E e REC para a situação da palheta'),
  ('pessoa_matricula', 1, 'Identifica a pessoa pela matrícula e envia divergências para revisão'),
  ('indicador_examinada', 1, 'Considera examinada a palheta com contagem válida, inclusive zero');

CREATE TABLE stg.correcao (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  processamento_id bigint NOT NULL REFERENCES vig.processamento (id) ON DELETE RESTRICT,
  linha_id bigint NOT NULL REFERENCES stg.gevacz_linha (id) ON DELETE RESTRICT,
  entidade text NOT NULL,
  chave text NOT NULL,
  campo text NOT NULL,
  coluna_origem text,
  valor_original text,
  valor_final text,
  regra_codigo text NOT NULL,
  regra_versao integer NOT NULL,
  confianca text NOT NULL CHECK (confianca IN ('alta', 'media', 'baixa', 'nenhuma')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (regra_codigo, regra_versao) REFERENCES stg.regra (codigo, versao),
  UNIQUE (processamento_id, linha_id, entidade, chave, campo)
);
CREATE INDEX ON stg.correcao (entidade, chave);
CREATE INDEX ON stg.correcao (regra_codigo, regra_versao);

CREATE TABLE stg.destino_registro (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  processamento_id bigint NOT NULL REFERENCES vig.processamento (id) ON DELETE RESTRICT,
  linha_id bigint NOT NULL REFERENCES stg.gevacz_linha (id) ON DELETE RESTRICT,
  entidade text NOT NULL,
  chave text NOT NULL,
  entidade_id bigint,
  destino text NOT NULL CHECK (destino IN ('aceito', 'aceito_alerta', 'pendencia', 'rejeitado')),
  motivo text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (processamento_id, linha_id, entidade, chave),
  CHECK (destino = 'aceito' OR nullif(btrim(motivo), '') IS NOT NULL)
);
CREATE INDEX ON stg.destino_registro (entidade, entidade_id);
CREATE INDEX ON stg.destino_registro (entidade, chave);
CREATE INDEX ON stg.destino_registro (processamento_id, destino);

-- Decisões humanas são reaplicadas pelo ETL e só podem ser revogadas.
CREATE TABLE stg.decisao_manual (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entidade text NOT NULL,
  chave text NOT NULL,
  campo text NOT NULL,
  valor jsonb NOT NULL,
  motivo text NOT NULL CHECK (btrim(motivo) <> ''),
  autor text NOT NULL CHECK (btrim(autor) <> ''),
  criado_em timestamptz NOT NULL DEFAULT now(),
  revogada_em timestamptz,
  revogada_por text,
  CHECK ((revogada_em IS NULL) = (revogada_por IS NULL))
);
CREATE UNIQUE INDEX decisao_manual_ativa ON stg.decisao_manual (entidade, chave, campo) WHERE revogada_em IS NULL;

CREATE TABLE stg.pendencia (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entidade text NOT NULL,
  chave text NOT NULL,
  tipo text NOT NULL,
  severidade text NOT NULL DEFAULT 'media' CHECK (severidade IN ('baixa', 'media', 'alta')),
  detalhe text,
  linha_id bigint REFERENCES stg.gevacz_linha (id) ON DELETE RESTRICT,
  primeiro_processamento_id bigint NOT NULL REFERENCES vig.processamento (id) ON DELETE RESTRICT,
  ultimo_processamento_id bigint NOT NULL REFERENCES vig.processamento (id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'resolvida', 'descartada')),
  resolucao text,
  resolvido_por text,
  resolvida_em timestamptz,
  criada_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entidade, chave, tipo),
  CHECK ((status = 'aberta') = (resolvida_em IS NULL))
);
CREATE INDEX ON stg.pendencia (status, severidade);

CREATE FUNCTION stg.proteger_linha() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A linha original não pode ser alterada ou apagada';
END $$;
CREATE TRIGGER gevacz_linha_protegida BEFORE UPDATE OR DELETE ON stg.gevacz_linha
  FOR EACH ROW EXECUTE FUNCTION stg.proteger_linha();
CREATE TRIGGER gevacz_linha_sem_truncate BEFORE TRUNCATE ON stg.gevacz_linha
  FOR EACH STATEMENT EXECUTE FUNCTION stg.proteger_linha();

-- Resultados de simulação podem ser limpos. Os de carga real ficam permanentes.
CREATE FUNCTION stg.proteger_resultado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM vig.processamento p WHERE p.id = OLD.processamento_id AND p.modo = 'simulacao'
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Resultados de carga não podem ser alterados ou apagados';
END $$;
CREATE TRIGGER correcao_protegida BEFORE UPDATE OR DELETE ON stg.correcao
  FOR EACH ROW EXECUTE FUNCTION stg.proteger_resultado();
CREATE TRIGGER destino_protegido BEFORE UPDATE OR DELETE ON stg.destino_registro
  FOR EACH ROW EXECUTE FUNCTION stg.proteger_resultado();

CREATE FUNCTION stg.proteger_decisao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.revogada_em IS NULL AND NEW.revogada_em IS NOT NULL
     AND (to_jsonb(NEW) - 'revogada_em' - 'revogada_por') = (to_jsonb(OLD) - 'revogada_em' - 'revogada_por') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Decisões manuais só podem ser revogadas';
END $$;
CREATE TRIGGER decisao_protegida BEFORE UPDATE OR DELETE ON stg.decisao_manual
  FOR EACH ROW EXECUTE FUNCTION stg.proteger_decisao();

-- Caminho completo de um registro final até a origem.
CREATE FUNCTION stg.rastrear(p_entidade text, p_entidade_id bigint)
RETURNS TABLE (
  processamento_id bigint, fluxo text, modo text, versao_codigo text, versao_regras text, destino text,
  arquivo text, objeto text, sha256 text, aba text, linha integer, correcoes jsonb
) LANGUAGE sql STABLE AS $$
  SELECT p.id, p.fluxo, p.modo, p.versao_codigo, p.versao_regras, d.destino,
         a.caminho_original, a.objeto, a.sha256, l.aba, l.linha,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'campo', c.campo, 'coluna', c.coluna_origem, 'original', c.valor_original, 'final', c.valor_final,
             'regra', c.regra_codigo, 'versao_regra', c.regra_versao, 'confianca', c.confianca
           ) ORDER BY c.campo)
           FROM stg.correcao c
           WHERE c.processamento_id = d.processamento_id AND c.linha_id = d.linha_id
             AND c.entidade = d.entidade AND c.chave = d.chave
         ), '[]'::jsonb)
  FROM stg.destino_registro d
  JOIN vig.processamento p ON p.id = d.processamento_id
  JOIN stg.gevacz_linha l ON l.id = d.linha_id
  JOIN stg.gevacz_arquivo a ON a.id = l.arquivo_id
  WHERE d.entidade = p_entidade AND d.entidade_id = p_entidade_id
  ORDER BY p.id DESC, a.caminho_original, l.aba, l.linha
$$;
