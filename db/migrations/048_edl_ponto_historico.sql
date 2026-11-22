-- Operação de EDL por ponto estratégico. A quantidade é um agregado do ponto,
-- não um cadastro individual de cada estação disseminadora.
ALTER TABLE vig.edl_ponto
  ADD COLUMN ativado_em date,
  ADD COLUMN quantidade_atual integer CHECK (quantidade_atual >= 0),
  ADD COLUMN quantidade_atualizada_em date;

UPDATE vig.edl_ponto
SET quantidade_atual = quantidade_informada
WHERE quantidade_atual IS NULL AND quantidade_informada IS NOT NULL;

ALTER TABLE vig.edl_instalacao
  ADD CONSTRAINT edl_instalacao_id_ponto_unico UNIQUE (id, edl_ponto_id);

CREATE TABLE vig.edl_visita (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  edl_ponto_id integer NOT NULL REFERENCES vig.edl_ponto (id) ON DELETE RESTRICT,
  edl_instalacao_id integer,
  data date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('manutencao', 'inspecao', 'ajuste_quantidade', 'outro')),
  resultado text NOT NULL CHECK (resultado IN ('realizada', 'imovel_fechado', 'sem_acesso', 'recusada')),
  quantidade_total integer CHECK (quantidade_total >= 0),
  quantidade_ativa integer CHECK (quantidade_ativa >= 0),
  observacao text,
  agente_id integer REFERENCES org.pessoa (id) ON DELETE RESTRICT,
  procedencia jsonb NOT NULL DEFAULT '{}',
  registrado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, edl_ponto_id),
  FOREIGN KEY (edl_instalacao_id, edl_ponto_id)
    REFERENCES vig.edl_instalacao (id, edl_ponto_id) ON DELETE RESTRICT,
  CHECK ((quantidade_total IS NULL) = (quantidade_ativa IS NULL)),
  CHECK (quantidade_ativa IS NULL OR quantidade_ativa <= quantidade_total),
  CHECK (resultado <> 'realizada' OR (quantidade_total IS NOT NULL AND quantidade_ativa IS NOT NULL)),
  CHECK (resultado = 'realizada' OR quantidade_total IS NULL)
);
CREATE INDEX ON vig.edl_visita (edl_ponto_id, data DESC);
CREATE INDEX ON vig.edl_visita (agente_id, data DESC);

CREATE TABLE vig.edl_evento (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  edl_ponto_id integer NOT NULL REFERENCES vig.edl_ponto (id) ON DELETE RESTRICT,
  edl_visita_id bigint NOT NULL,
  tipo text NOT NULL CHECK (tipo IN (
    'manutencao', 'aumento', 'reducao', 'troca', 'reparo', 'perda', 'extravio', 'outro'
  )),
  quantidade integer NOT NULL CHECK (quantidade > 0),
  detalhe text NOT NULL CHECK (btrim(detalhe) <> ''),
  procedencia jsonb NOT NULL DEFAULT '{}',
  registrado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (edl_visita_id, edl_ponto_id)
    REFERENCES vig.edl_visita (id, edl_ponto_id) ON DELETE RESTRICT
);
CREATE INDEX ON vig.edl_evento (edl_visita_id);

CREATE FUNCTION vig.preencher_historico_edl_visita() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_ultima_data date;
BEGIN
  SELECT quantidade_atualizada_em
  INTO v_ultima_data
  FROM vig.edl_ponto
  WHERE id = NEW.edl_ponto_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ponto de EDL % não encontrado', NEW.edl_ponto_id;
  END IF;

  IF NEW.resultado = 'realizada' THEN
    IF v_ultima_data IS NULL OR NEW.data >= v_ultima_data THEN
      UPDATE vig.edl_ponto
      SET quantidade_atual = NEW.quantidade_total,
          quantidade_atualizada_em = NEW.data,
          atualizado_em = now()
      WHERE id = NEW.edl_ponto_id;
    END IF;
  ELSE
    NEW.quantidade_total := NULL;
    NEW.quantidade_ativa := NULL;
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER edl_visita_atualiza_quantidade
  BEFORE INSERT ON vig.edl_visita
  FOR EACH ROW EXECUTE FUNCTION vig.preencher_historico_edl_visita();

CREATE FUNCTION vig.validar_edl_evento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM vig.edl_visita
    WHERE id = NEW.edl_visita_id AND edl_ponto_id = NEW.edl_ponto_id AND resultado = 'realizada'
  ) THEN
    RAISE EXCEPTION 'Evento de EDL exige uma visita realizada no mesmo ponto';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER edl_evento_exige_visita_realizada
  BEFORE INSERT ON vig.edl_evento
  FOR EACH ROW EXECUTE FUNCTION vig.validar_edl_evento();

CREATE FUNCTION vig.proteger_historico_edl() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O histórico de EDL não pode ser alterado ou apagado';
END $$;

CREATE TRIGGER edl_visita_protegida BEFORE UPDATE OR DELETE ON vig.edl_visita
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_historico_edl();
CREATE TRIGGER edl_visita_sem_truncate BEFORE TRUNCATE ON vig.edl_visita
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_historico_edl();
CREATE TRIGGER edl_evento_protegido BEFORE UPDATE OR DELETE ON vig.edl_evento
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_historico_edl();
CREATE TRIGGER edl_evento_sem_truncate BEFORE TRUNCATE ON vig.edl_evento
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_historico_edl();

CREATE VIEW vig.edl_ponto_operacao AS
SELECT p.id AS edl_ponto_id, p.codigo, p.municipio_ibge, p.distrito_id, p.bairro_id,
       p.categoria, p.nome_local, p.ativa, p.ativado_em, p.quantidade_informada,
       p.quantidade_atual, p.quantidade_atualizada_em,
       v.data AS ultima_visita, v.quantidade_total AS quantidade_na_ultima_visita,
       v.quantidade_ativa AS quantidade_ativa_na_ultima_visita,
       m.data AS ultima_manutencao,
       m.data + 30 AS proxima_manutencao,
       CASE WHEN m.data IS NULL THEN 'sem_registro'
            WHEN m.data + 30 < current_date THEN 'atrasada'
            ELSE 'em_dia' END AS situacao_manutencao
FROM vig.edl_ponto p
LEFT JOIN LATERAL (
  SELECT x.data, x.quantidade_total, x.quantidade_ativa
  FROM vig.edl_visita x
  WHERE x.edl_ponto_id = p.id AND x.resultado = 'realizada'
  ORDER BY x.data DESC, x.id DESC
  LIMIT 1
) v ON true
LEFT JOIN LATERAL (
  SELECT x.data
  FROM vig.edl_visita x
  WHERE x.edl_ponto_id = p.id AND x.tipo = 'manutencao' AND x.resultado = 'realizada'
  ORDER BY x.data DESC, x.id DESC
  LIMIT 1
) m ON true;

-- A variação é calculada na consulta para continuar certa quando entra uma visita retroativa.
CREATE VIEW vig.edl_visita_variacao AS
SELECT v.id AS edl_visita_id, v.edl_ponto_id, v.data, v.quantidade_total, v.quantidade_ativa,
       COALESCE(LAG(v.quantidade_total) OVER w, p.quantidade_informada) AS quantidade_antes,
       v.quantidade_total - COALESCE(LAG(v.quantidade_total) OVER w, p.quantidade_informada) AS quantidade_variacao
FROM vig.edl_visita v
JOIN vig.edl_ponto p ON p.id = v.edl_ponto_id
WHERE v.resultado = 'realizada'
WINDOW w AS (PARTITION BY v.edl_ponto_id ORDER BY v.data, v.id);

COMMENT ON COLUMN vig.edl_ponto.ativado_em IS
  'Data de ativação do ponto estratégico; não é inferida da instalação do endereço.';
COMMENT ON COLUMN vig.edl_ponto.quantidade_informada IS
  'Quantidade recebida da fonte de cadastro, preservada como referência.';
COMMENT ON COLUMN vig.edl_ponto.quantidade_atual IS
  'Quantidade agregada atual do ponto, atualizada pela visita realizada mais recente.';
COMMENT ON TABLE vig.edl_visita IS
  'Retrato append-only de cada visita ao ponto estratégico, incluindo total e unidades ativas observadas.';
COMMENT ON TABLE vig.edl_evento IS
  'Ações e ocorrências da visita (reparo, troca, aumento, redução, perda ou extravio); a quantidade detalha o evento.';
COMMENT ON TABLE vig.edl_unidade IS
  'Estrutura legada por estação individual. O cadastro e a operação da GEVACZ são por ponto estratégico.';
COMMENT ON TABLE vig.edl_manutencao IS
  'Estrutura legada de manutenção por estação individual. Usar vig.edl_visita e vig.edl_evento no fluxo por ponto.';
