package main

import "net/http"

// As medianas ignoram intervalos vazios: datas ausentes, fora de ordem ou com coleta de baixa confiança.
const camposFluxo = `count(*) palhetas, count(*) FILTER (WHERE examinada) examinadas,
	    count(*) FILTER (WHERE tem_leitura) lidas, count(coleta) coletas, count(apoio) apoio, count(laboratorio) laboratorio,
	    count(leitura) leitura, count(digitacao) digitacao, count(envio) envio,
	    count(*) FILTER (WHERE motivo_fora = 'sem_acesso') sem_acesso, count(*) FILTER (WHERE motivo_fora = 'extraviada') extraviadas,
	    count(*) FILTER (WHERE recuperada) recuperadas, count(*) FILTER (WHERE motivo_fora = 'sem_informacao') sem_informacao,
	    count(*) FILTER (WHERE fora_de_ordem) fora_de_ordem,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_coleta_apoio) d_coleta_apoio,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_apoio_laboratorio) d_apoio_laboratorio,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_laboratorio_leitura) d_laboratorio_leitura,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_leitura_digitacao) d_leitura_digitacao,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_digitacao_envio) d_digitacao_envio,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_coleta_leitura) d_coleta_leitura,
	    percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_coleta_envio) d_coleta_envio,
	    percentile_cont(0.9) WITHIN GROUP (ORDER BY dias_coleta_envio) p90_coleta_envio,
	    percentile_cont(0.9) WITHIN GROUP (ORDER BY dias_coleta_leitura) p90_coleta_leitura`

// operacaoResumo mostra o andamento do ciclo, onde ele demora e o que ainda não chegou ao sistema.
func (a *App) operacaoResumo(w http.ResponseWriter, r *http.Request) {
	c, err := lerConsultaVigilancia(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `WITH `+cicloVigilancia+`,
	  f AS (SELECT x.* FROM gold.v_ovt_fluxo x JOIN alvo ON alvo.id = x.ciclo_id),
	  g AS (SELECT distrito_id, GROUPING(distrito_id) = 1 AS total, `+camposFluxo+` FROM f GROUP BY GROUPING SETS ((distrito_id), ())),
	  ciclos AS (SELECT c.id, c.ano, c.numero FROM vig.ciclo c WHERE c.id IN (SELECT ciclo_id FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio')),
	  hist AS (
	    SELECT ciclo_id, ano, ciclo, percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_coleta_leitura) d_coleta_leitura,
	           percentile_cont(0.5) WITHIN GROUP (ORDER BY dias_coleta_envio) d_coleta_envio, count(dias_coleta_leitura) n
	    FROM gold.v_ovt_fluxo WHERE ano >= 2026 GROUP BY 1, 2, 3 HAVING count(dias_coleta_leitura) > 0
	  ),
	  atraso AS (
	    SELECT c.id, c.ano, c.numero, c.coleta_prevista FROM vig.ciclo c
	    WHERE c.municipio_ibge = '2611606' AND c.coleta_prevista < (now() AT TIME ZONE 'America/Recife')::date
	      AND NOT EXISTS (SELECT 1 FROM gold.ovt_territorio_ciclo t WHERE t.ciclo_id = c.id AND t.nivel = 'municipio')
	  )
	  SELECT json_build_object(
	    'ciclo', (SELECT json_build_object('id', id, 'ano', ano, 'numero', numero, 'instalacao', instalacao_prevista, 'coleta', coleta_prevista, 'versao', versao_publicada) FROM alvo),
	    'ciclos', (SELECT json_agg(json_build_object('id', id, 'ano', ano, 'numero', numero) ORDER BY ano, numero) FROM ciclos),
	    'municipio', (SELECT to_json(x) FROM (SELECT * FROM g WHERE total) x),
	    'distritos', COALESCE((SELECT json_agg(json_build_object('id', d.id, 'nome', d.nome, 'v', to_json(g)) ORDER BY d.nome)
	       FROM g JOIN ref.distrito_sanitario d ON d.id = g.distrito_id WHERE NOT g.total), '[]'),
	    'serie', COALESCE((SELECT json_agg(hist ORDER BY ano, ciclo) FROM hist), '[]'),
	    'sem_dados', COALESCE((SELECT json_agg(json_build_object('id', id, 'ano', ano, 'numero', numero, 'coleta', coleta_prevista) ORDER BY ano, numero) FROM atraso), '[]')
	  )::text`, c.ciclo)
}

// operacaoLeituras separa, nos últimos 24 ciclos, as palhetas examinadas das que ficaram fora do cálculo.
func (a *App) operacaoLeituras(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `SELECT COALESCE(json_agg(x ORDER BY ano, ciclo), '[]')::text FROM (
	    SELECT ano, ciclo, ciclo_id, palhetas, examinadas,
	           recuperadas_com_contagem + recuperadas_sem_contagem recuperadas, sem_acesso, extraviadas, sem_informacao
	    FROM gold.ovt_territorio_ciclo
	    WHERE nivel = 'municipio' AND municipio_ibge = '2611606'
	    ORDER BY ano DESC, ciclo DESC LIMIT 24) x`)
}
