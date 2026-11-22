package main

import "net/http"

// preparo resume os próximos 7 dias para a equipe: previsão do tempo e calendário programado de água.
func (a *App) preparo(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=300")
	a.jsonSQL(w, r, `WITH h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date hoje),
	  clima AS (
	    SELECT c.data, round(avg(c.chuva_mm)::numeric, 1) chuva, round(avg(c.tmin_c)::numeric, 1) tmin, round(avg(c.tmax_c)::numeric, 1) tmax,
	           round(avg(c.umid_med_pct)::numeric) umidade
	    FROM gold.v_clima_dia c, h WHERE c.municipio_ibge = '2611606' AND c.data BETWEEN h.hoje AND h.hoje + 6 GROUP BY c.data),
	  rel AS (SELECT x.area_id, x.bairro_id, x.economias e FROM ref.area_bairro x JOIN ref.bairro b ON b.id = x.bairro_id
	          WHERE b.municipio_ibge = '2611606' AND x.economias > 0),
	  d AS (SELECT g.area_id, g.data, g.horas_agua hs FROM gold.abastecimento_area_dia g, h
	        WHERE g.data BETWEEN h.hoje AND h.hoje + 6 AND g.situacao IN ('publicado', 'sem_periodo') AND g.horas_agua IS NOT NULL
	          AND g.area_id IN (SELECT area_id FROM rel)),
	  ar AS (SELECT d.area_id, count(*) dias, count(*) FILTER (WHERE d.hs = 0) zero,
	                bool_or(d.data = h.hoje) tem_hoje, bool_or(d.data = h.hoje AND d.hs = 0) sem_hoje
	         FROM d, h GROUP BY d.area_id),
	  ba AS (SELECT r.bairro_id, sum(r.e) FILTER (WHERE a.tem_hoje) base, COALESCE(sum(r.e) FILTER (WHERE a.sem_hoje), 0) sem,
	                sum(r.e * a.zero) / NULLIF(sum(r.e) FILTER (WHERE a.dias IS NOT NULL), 0) dias_sem
	         FROM rel r LEFT JOIN ar a USING (area_id) GROUP BY r.bairro_id),
	  li AS (SELECT b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, d.nome ds, round((ba.sem * 100 / ba.base)::numeric, 1) pct_hoje,
	                round(ba.dias_sem::numeric, 1) dias_sem
	         FROM ba JOIN ref.bairro b ON b.id = ba.bairro_id JOIN ref.distrito_sanitario d ON d.id = b.distrito_id WHERE ba.base > 0)
	  SELECT json_build_object('hoje', (SELECT hoje FROM h),
	    'clima', COALESCE((SELECT json_agg(c ORDER BY c.data) FROM clima c), '[]'),
	    'agua', json_build_object(
	      'pct_hoje', (SELECT round((sum(sem) * 100 / NULLIF(sum(base), 0))::numeric, 1) FROM ba),
	      'dias_publicados', (SELECT count(DISTINCT data) FROM d),
	      'bairros', COALESCE((SELECT json_agg(x) FROM (SELECT * FROM li ORDER BY pct_hoje DESC, dias_sem DESC NULLS LAST, nome LIMIT 8) x), '[]')))::text`)
}
