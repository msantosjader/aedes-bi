-- Palheta recuperada mantém a leitura, mas não entra em IPO, IDO e IDV.
UPDATE stg.regra SET ativa = false WHERE codigo = 'indicador_examinada' AND versao = 1;
INSERT INTO stg.regra (codigo, versao, descricao) VALUES
  ('indicador_examinada', 2, 'Considera examinada a palheta com contagem válida, inclusive zero, exceto a recuperada'),
  ('data_estimada_ciclo', 1, 'Usa a data das vizinhas ou do calendário quando a data digitada é incompatível com o ciclo');

CREATE OR REPLACE VIEW vig.palheta_indicador AS
SELECT p.id AS palheta_id, p.armadilha_id, p.ciclo_id, p.instalacao_id, p.situacao, p.recuperada,
       l.id AS leitura_id, l.versao AS versao_leitura, l.n_ovos,
       l.id IS NOT NULL AND NOT p.recuperada AS examinada,
       COALESCE(l.n_ovos > 0, false) AND NOT p.recuperada AS positiva
FROM vig.palheta p
LEFT JOIN vig.leitura l ON l.palheta_id = p.id AND l.vigente;
