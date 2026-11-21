-- Palheta por ciclo, visitas de campo e leituras versionadas.
-- Remessa em lote e aprovação entram com os fluxos do app e de perfis.
ALTER TABLE vig.armadilha_instalacao
  ADD CONSTRAINT armadilha_instalacao_id_armadilha_unico UNIQUE (id, armadilha_id);

CREATE TABLE vig.palheta (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  armadilha_id integer NOT NULL REFERENCES vig.armadilha (id) ON DELETE RESTRICT,
  ciclo_id integer NOT NULL REFERENCES vig.ciclo (id) ON DELETE RESTRICT,
  instalacao_id integer NOT NULL,
  situacao text NOT NULL DEFAULT 'planejada' CHECK (situacao IN (
    'planejada', 'instalada', 'recolhida', 'em_laboratorio', 'lida', 'sem_acesso',
    'ovt_seca', 'ovt_extraviada', 'palheta_extraviada', 'recuperada'
  )),
  recuperada boolean NOT NULL DEFAULT false,
  ciclo_recuperacao_id integer REFERENCES vig.ciclo (id) ON DELETE RESTRICT,
  entrega_apoio_em date,
  entrega_laboratorio_em date,
  envio_ds_em date,
  procedencia jsonb NOT NULL DEFAULT '{}',
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (armadilha_id, ciclo_id),
  FOREIGN KEY (instalacao_id, armadilha_id) REFERENCES vig.armadilha_instalacao (id, armadilha_id),
  CHECK (ciclo_recuperacao_id IS NULL OR recuperada),
  CHECK (situacao <> 'recuperada' OR recuperada)
);
CREATE INDEX ON vig.palheta (ciclo_id, situacao);
CREATE INDEX ON vig.palheta (instalacao_id);

CREATE TABLE vig.visita (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  palheta_id bigint NOT NULL REFERENCES vig.palheta (id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo IN ('instalacao', 'coleta', 'recuperacao')),
  sequencia integer NOT NULL DEFAULT 1 CHECK (sequencia > 0),
  data date,
  data_original text,
  regra_data text,
  confianca_data text NOT NULL DEFAULT 'alta' CHECK (confianca_data IN ('alta', 'media', 'baixa', 'nenhuma')),
  agente_id integer REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  resultado text NOT NULL CHECK (resultado IN (
    'realizada', 'fechado', 'recusado', 'desocupado', 'ovt_seca',
    'ovt_extraviada', 'palheta_extraviada', 'sem_informacao'
  )),
  observacao text,
  procedencia jsonb NOT NULL DEFAULT '{}',
  registrado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (palheta_id, tipo, sequencia),
  CHECK (data IS NOT NULL OR confianca_data = 'nenhuma')
);
CREATE INDEX ON vig.visita (agente_id);
CREATE INDEX ON vig.visita (data);

CREATE TABLE vig.leitura (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  palheta_id bigint NOT NULL REFERENCES vig.palheta (id) ON DELETE RESTRICT,
  versao integer NOT NULL CHECK (versao > 0),
  n_ovos integer NOT NULL CHECK (n_ovos >= 0),
  tecnico_id integer REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  lida_em date,
  digitada_em date,
  tipo_alteracao text NOT NULL CHECK (tipo_alteracao IN ('inicial', 'correcao')),
  motivo text,
  autor text,
  procedencia jsonb NOT NULL DEFAULT '{}',
  registrado_em timestamptz NOT NULL DEFAULT now(),
  vigente boolean NOT NULL DEFAULT true,
  substituida_em timestamptz,
  UNIQUE (palheta_id, versao),
  CHECK (vigente = (substituida_em IS NULL)),
  CHECK (tipo_alteracao = 'inicial' OR (nullif(btrim(motivo), '') IS NOT NULL AND nullif(btrim(autor), '') IS NOT NULL))
);
CREATE UNIQUE INDEX leitura_vigente ON vig.leitura (palheta_id) WHERE vigente;
CREATE INDEX ON vig.leitura (tecnico_id);

-- Uma leitura registrada só pode deixar de ser vigente.
CREATE FUNCTION vig.proteger_leitura() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Leituras não podem ser apagadas';
  END IF;
  IF NOT (OLD.vigente AND NOT NEW.vigente)
     OR (to_jsonb(NEW) - 'vigente' - 'substituida_em') IS DISTINCT FROM (to_jsonb(OLD) - 'vigente' - 'substituida_em') THEN
    RAISE EXCEPTION 'Leituras não podem ser alteradas. Registre uma correção.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER leitura_protegida BEFORE UPDATE OR DELETE ON vig.leitura
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_leitura();
CREATE TRIGGER leitura_sem_truncate BEFORE TRUNCATE ON vig.leitura
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_leitura();

CREATE FUNCTION vig.registrar_leitura(
  p_palheta_id bigint, p_n_ovos integer, p_tecnico_id integer DEFAULT NULL, p_lida_em date DEFAULT NULL,
  p_digitada_em date DEFAULT NULL, p_procedencia jsonb DEFAULT '{}'
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_situacao text;
  v_id bigint;
BEGIN
  SELECT situacao INTO v_situacao FROM vig.palheta WHERE id = p_palheta_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Palheta % não encontrada', p_palheta_id;
  END IF;
  IF v_situacao IN ('sem_acesso', 'ovt_extraviada', 'palheta_extraviada') THEN
    RAISE EXCEPTION 'Palheta na situação % não pode receber leitura', v_situacao;
  END IF;
  IF EXISTS (SELECT 1 FROM vig.leitura WHERE palheta_id = p_palheta_id) THEN
    RAISE EXCEPTION 'A palheta já tem leitura. Registre uma correção.';
  END IF;
  INSERT INTO vig.leitura (palheta_id, versao, n_ovos, tecnico_id, lida_em, digitada_em, tipo_alteracao, procedencia)
  VALUES (p_palheta_id, 1, p_n_ovos, p_tecnico_id, p_lida_em, p_digitada_em, 'inicial', COALESCE(p_procedencia, '{}'))
  RETURNING id INTO v_id;
  UPDATE vig.palheta SET situacao = 'lida', atualizado_em = now() WHERE id = p_palheta_id;
  RETURN v_id;
END $$;

CREATE FUNCTION vig.corrigir_leitura(
  p_palheta_id bigint, p_n_ovos integer, p_motivo text, p_autor text, p_procedencia jsonb DEFAULT '{}'
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  a vig.leitura;
  v_id bigint;
BEGIN
  PERFORM 1 FROM vig.palheta WHERE id = p_palheta_id FOR UPDATE;
  SELECT * INTO a FROM vig.leitura WHERE palheta_id = p_palheta_id AND vigente;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A palheta não tem leitura para corrigir';
  END IF;
  IF a.n_ovos = p_n_ovos THEN
    RAISE EXCEPTION 'A correção não altera a contagem';
  END IF;
  UPDATE vig.leitura SET vigente = false, substituida_em = now() WHERE id = a.id;
  INSERT INTO vig.leitura (palheta_id, versao, n_ovos, tecnico_id, lida_em, digitada_em, tipo_alteracao,
                           motivo, autor, procedencia)
  VALUES (p_palheta_id, a.versao + 1, p_n_ovos, a.tecnico_id, a.lida_em, a.digitada_em, 'correcao',
          p_motivo, p_autor, COALESCE(p_procedencia, '{}'))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Base dos indicadores: zero é negativa e examinada; sem contagem fica fora do denominador.
CREATE VIEW vig.palheta_indicador AS
SELECT p.id AS palheta_id, p.armadilha_id, p.ciclo_id, p.instalacao_id, p.situacao, p.recuperada,
       l.id AS leitura_id, l.versao AS versao_leitura, l.n_ovos,
       l.id IS NOT NULL AS examinada,
       COALESCE(l.n_ovos > 0, false) AS positiva
FROM vig.palheta p
LEFT JOIN vig.leitura l ON l.palheta_id = p.id AND l.vigente;
