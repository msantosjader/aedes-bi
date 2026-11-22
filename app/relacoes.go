package main

import "net/http"

// relacoes entrega indicadores por ciclo e o contexto em três janelas fixas. Janela incompleta fica vazia.
func (a *App) relacoes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=300")
	a.jsonSQL(w, r, `WITH modelo AS (
	    SELECT data, avg(chuva_mm) chuva, avg(tmed_c) tmed FROM gold.v_clima_dia
	    WHERE municipio_ibge = '2611606' AND status <> 'previsto' GROUP BY 1),
	  apac AS (
	    SELECT x.data, sum(x.chuva_mm * g.area_km2) / sum(g.area_km2) chuva
	    FROM gold.chuva_celula_dia x JOIN ref.grade_chuva g ON g.id = x.celula_id
	    WHERE g.municipio_ibge = '2611606' GROUP BY 1),
	  dia AS (SELECT m.data, COALESCE(p.chuva, m.chuva) chuva, m.tmed FROM modelo m LEFT JOIN apac p USING (data)),
	  cic AS (
	    SELECT c.id, c.ano, c.numero, c.instalacao_prevista i, c.coleta_prevista f FROM vig.ciclo c
	    WHERE c.municipio_ibge = '2611606' AND c.id IN (SELECT DISTINCT ciclo_id FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio')),
	  jan AS (
	    SELECT c.id, w.nome,
	           CASE WHEN count(d.chuva) = w.ate - w.de + 1 THEN round(sum(d.chuva)::numeric, 1) END chuva,
	           CASE WHEN count(d.tmed) = w.ate - w.de + 1 THEN round(avg(d.tmed)::numeric, 2) END tmed
	    FROM cic c
	    CROSS JOIN LATERAL (VALUES ('anterior', c.i - 28, c.i - 15), ('recente', c.i - 14, c.i - 1), ('trinta', c.i - 30, c.i - 1), ('exposicao', c.i, c.f)) w(nome, de, ate)
	    LEFT JOIN dia d ON d.data BETWEEN w.de AND w.ate
	    GROUP BY c.id, w.nome, w.de, w.ate),
	  ter AS (
	    SELECT 0 id, 'Recife' nome, t.ciclo_id, t.ido, t.idv, t.examinadas FROM gold.ovt_territorio_ciclo t WHERE t.nivel = 'municipio'
	    UNION ALL
	    SELECT d.id, d.nome, t.ciclo_id, t.ido, t.idv, t.examinadas FROM gold.ovt_territorio_ciclo t
	    JOIN ref.distrito_sanitario d ON d.id = t.territorio_id WHERE t.nivel = 'distrito')
	  SELECT json_build_object(
	    'ciclos', (SELECT json_agg(json_build_object('id', c.id, 'ano', c.ano, 'ciclo', c.numero, 'janelas',
	        (SELECT json_object_agg(j.nome, json_build_object('chuva', j.chuva, 'tmed', j.tmed)) FROM jan j WHERE j.id = c.id)) ORDER BY c.ano, c.numero) FROM cic c),
	    'territorios', (SELECT json_agg(x ORDER BY x.id) FROM (
	      SELECT id, nome, json_object_agg(ciclo_id, json_build_object('ido', ido, 'idv', idv, 'n', examinadas)) valores FROM ter GROUP BY id, nome) x))::text`)
}
