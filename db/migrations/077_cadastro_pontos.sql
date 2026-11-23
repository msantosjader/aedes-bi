ALTER TABLE vig.armadilha ADD COLUMN ativado_em date, ADD COLUMN inativado_em date;
ALTER TABLE vig.edl_ponto ADD COLUMN inativado_em date;

-- Preserva os vínculos históricos. Fora do encerramento, só a data de início
-- de uma instalação aberta pode ser corrigida.
CREATE OR REPLACE FUNCTION vig.proteger_instalacao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Instalações não podem ser apagadas';
  END IF;
  IF OLD.fim IS NULL AND NEW.fim IS NOT NULL
     AND (to_jsonb(NEW) - 'fim') = (to_jsonb(OLD) - 'fim') THEN
    RETURN NEW;
  END IF;
  IF OLD.fim IS NULL AND NEW.fim IS NULL
     AND (to_jsonb(NEW) - 'inicio' - 'precisao_data') = (to_jsonb(OLD) - 'inicio' - 'precisao_data') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A instalação só permite corrigir a data inicial ou registrar o encerramento';
END $$;

CREATE TABLE vig.cadastro_ponto_evento (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  armadilha_id integer REFERENCES vig.armadilha (id) ON DELETE RESTRICT,
  edl_ponto_id integer REFERENCES vig.edl_ponto (id) ON DELETE RESTRICT,
  registrado_em timestamptz NOT NULL DEFAULT now(),
  autor text NOT NULL,
  motivo text NOT NULL,
  antes jsonb,
  depois jsonb NOT NULL,
  CHECK ((armadilha_id IS NOT NULL) <> (edl_ponto_id IS NOT NULL))
);
CREATE INDEX ON vig.cadastro_ponto_evento (armadilha_id, id) WHERE armadilha_id IS NOT NULL;
CREATE INDEX ON vig.cadastro_ponto_evento (edl_ponto_id, id) WHERE edl_ponto_id IS NOT NULL;
CREATE TRIGGER cadastro_ponto_evento_protegido BEFORE UPDATE OR DELETE ON vig.cadastro_ponto_evento
  FOR EACH ROW EXECUTE FUNCTION vig.proteger_historico_edl();
CREATE TRIGGER cadastro_ponto_evento_sem_truncate BEFORE TRUNCATE ON vig.cadastro_ponto_evento
  FOR EACH STATEMENT EXECUTE FUNCTION vig.proteger_historico_edl();
