-- Segue o critério dos resumos da GEVACZ: palheta recuperada com contagem entra nos indicadores.
-- O tema permanece em discussão, e a marca `recuperada` permite recalcular sem essas palhetas.
UPDATE stg.regra SET ativa = false WHERE codigo = 'indicador_examinada' AND versao = 2;
INSERT INTO stg.regra (codigo, versao, descricao) VALUES
  ('indicador_examinada', 3, 'Considera examinada a palheta com contagem válida, inclusive zero e recuperada');

CREATE OR REPLACE VIEW vig.palheta_indicador AS
SELECT p.id AS palheta_id, p.armadilha_id, p.ciclo_id, p.instalacao_id, p.situacao, p.recuperada,
       l.id AS leitura_id, l.versao AS versao_leitura, l.n_ovos,
       l.id IS NOT NULL AS examinada,
       COALESCE(l.n_ovos > 0, false) AS positiva
FROM vig.palheta p
LEFT JOIN vig.leitura l ON l.palheta_id = p.id AND l.vigente;
