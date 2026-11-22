-- Fluxo operacional da palheta, da coleta ao envio ao distrito (O24).
-- Só 2026 registra essas datas. Intervalo negativo ou com coleta de baixa confiança fica vazio.
CREATE FUNCTION gold.ovt_dias(inicio date, fim date) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN inicio IS NOT NULL AND fim IS NOT NULL AND fim >= inicio THEN fim - inicio END $$;

CREATE VIEW gold.v_ovt_fluxo AS
WITH b AS (
  SELECT g.palheta_id, g.ciclo_id, g.ano, g.ciclo, g.distrito_id, g.palheta_id AS id, g.examinada, g.recuperada, g.motivo_fora,
         CASE WHEN v.confianca_data IN ('alta', 'media') THEN v.data END AS coleta,
         p.entrega_apoio_em AS apoio, p.entrega_laboratorio_em AS laboratorio,
         l.lida_em AS leitura, l.digitada_em AS digitacao, p.envio_ds_em AS envio, l.id IS NOT NULL AS tem_leitura
  FROM gold.ovt_palheta_ciclo g
  JOIN vig.palheta p ON p.id = g.palheta_id
  LEFT JOIN vig.visita v ON v.palheta_id = p.id AND v.tipo = 'coleta'
  LEFT JOIN vig.leitura l ON l.palheta_id = p.id AND l.vigente
)
SELECT b.*,
       gold.ovt_dias(coleta, apoio) AS dias_coleta_apoio,
       gold.ovt_dias(apoio, laboratorio) AS dias_apoio_laboratorio,
       gold.ovt_dias(laboratorio, leitura) AS dias_laboratorio_leitura,
       gold.ovt_dias(leitura, digitacao) AS dias_leitura_digitacao,
       gold.ovt_dias(digitacao, envio) AS dias_digitacao_envio,
       gold.ovt_dias(coleta, leitura) AS dias_coleta_leitura,
       gold.ovt_dias(coleta, envio) AS dias_coleta_envio,
       COALESCE(apoio < coleta, false) OR COALESCE(laboratorio < apoio, false) OR COALESCE(leitura < laboratorio, false)
         OR COALESCE(digitacao < leitura, false) OR COALESCE(envio < digitacao, false) AS fora_de_ordem
FROM b;

COMMENT ON VIEW gold.v_ovt_fluxo IS 'Datas e intervalos por palheta. Sem registro não significa que a etapa não ocorreu.';
