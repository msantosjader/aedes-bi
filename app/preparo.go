package main

import "net/http"

// preparo resume a chuva observada na última semana, a previsão de 7 dias e o calendário programado de água.
func (a *App) preparo(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=300")
	a.jsonSQL(w, r, `WITH h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date hoje),
	  clima AS (
	    SELECT CASE WHEN c.status = 'previsto' THEN 'previsto' ELSE 'observado' END tipo, c.data,
	           round(avg(c.chuva_mm)::numeric, 1) chuva, round(avg(c.tmin_c)::numeric, 1) tmin, round(avg(c.tmax_c)::numeric, 1) tmax,
	           round(avg(c.umid_med_pct)::numeric) umidade
	    FROM gold.v_clima_dia c, h
	    WHERE c.municipio_ibge = '2611606' AND (
	      (c.status IN ('provisorio', 'consolidado') AND c.data BETWEEN h.hoje - 7 AND h.hoje - 1) OR
	      (c.status = 'previsto' AND c.data BETWEEN h.hoje AND h.hoje + 6))
	    GROUP BY 1, c.data),
	  rel AS (SELECT x.area_id, x.bairro_id, x.economias e FROM ref.area_bairro x JOIN ref.bairro b ON b.id = x.bairro_id
	          WHERE b.municipio_ibge = '2611606' AND x.economias > 0),
	  d AS (SELECT g.area_id, g.data, g.horas_agua hs FROM gold.abastecimento_area_dia g, h
	        WHERE g.data BETWEEN h.hoje - 7 AND h.hoje + 6 AND g.situacao IN ('publicado', 'sem_periodo') AND g.horas_agua IS NOT NULL
	          AND g.area_id IN (SELECT area_id FROM rel)),
	  ar AS (SELECT d.area_id,
	                count(*) FILTER (WHERE d.data < h.hoje) dias_ultimos, count(*) FILTER (WHERE d.data < h.hoje AND d.hs = 0) zero_ultimos,
	                count(*) FILTER (WHERE d.data >= h.hoje) dias_proximos, count(*) FILTER (WHERE d.data >= h.hoje AND d.hs = 0) zero_proximos,
	                bool_or(d.data = h.hoje) tem_hoje, bool_or(d.data = h.hoje AND d.hs = 0) sem_hoje
	         FROM d, h GROUP BY d.area_id),
	  ba AS (SELECT r.bairro_id, sum(r.e) FILTER (WHERE a.tem_hoje) base_hoje, COALESCE(sum(r.e) FILTER (WHERE a.sem_hoje), 0) sem_hoje,
	                sum(r.e) FILTER (WHERE a.dias_ultimos > 0) base_ultimos,
	                COALESCE(sum(r.e) FILTER (WHERE a.zero_ultimos > 0), 0) economias_sem_ultimos,
	                sum(r.e * a.zero_ultimos) / NULLIF(sum(r.e) FILTER (WHERE a.dias_ultimos > 0), 0) media_ultimos,
	                sum(r.e) FILTER (WHERE a.dias_proximos > 0) base_proximos,
	                COALESCE(sum(r.e) FILTER (WHERE a.zero_proximos > 0), 0) economias_sem_proximos,
	                sum(r.e * a.zero_proximos) / NULLIF(sum(r.e) FILTER (WHERE a.dias_proximos > 0), 0) media_proximos
	         FROM rel r LEFT JOIN ar a USING (area_id) GROUP BY r.bairro_id),
	  diario AS (SELECT r.bairro_id, d.data, round((100.0 * sum(r.e) FILTER (WHERE d.hs = 0) / NULLIF(sum(r.e), 0))::numeric, 1) pct_sem,
	                    round((100.0 * sum(r.e) FILTER (WHERE d.hs >= 23.9) / NULLIF(sum(r.e), 0))::numeric, 1) pct_integral,
	                    round((100.0 * sum(r.e) / NULLIF((SELECT sum(r2.e) FROM rel r2 WHERE r2.bairro_id = r.bairro_id), 0))::numeric, 1) cobertura
	             FROM rel r JOIN d USING (area_id) GROUP BY r.bairro_id, d.data),
	  li AS (SELECT b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, d.nome ds,
	                round((ba.sem_hoje * 100 / NULLIF(ba.base_hoje, 0))::numeric, 1) pct_hoje,
	                round((ba.economias_sem_ultimos * 100 / NULLIF(ba.base_ultimos, 0))::numeric, 1) pct_ultimos,
	                round(ba.media_ultimos::numeric, 1) dias_sem_ultimos,
	                round((ba.economias_sem_proximos * 100 / NULLIF(ba.base_proximos, 0))::numeric, 1) pct_proximos,
	                round(ba.media_proximos::numeric, 1) dias_sem_proximos,
	                COALESCE((SELECT json_agg(json_build_object('data', z.data, 'pct_sem', COALESCE(z.pct_sem, 0), 'pct_integral', COALESCE(z.pct_integral, 0), 'cobertura', z.cobertura) ORDER BY z.data) FROM diario z WHERE z.bairro_id = b.id), '[]') dias
	         FROM ba JOIN ref.bairro b ON b.id = ba.bairro_id JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
	         WHERE ba.base_ultimos > 0 OR ba.base_proximos > 0)
	  SELECT json_build_object('hoje', (SELECT hoje FROM h),
	    'clima', COALESCE((SELECT json_agg(json_build_object('data', c.data, 'chuva', c.chuva, 'tmin', c.tmin, 'tmax', c.tmax, 'umidade', c.umidade) ORDER BY c.data) FROM clima c WHERE c.tipo = 'previsto'), '[]'),
	    'chuva_observada', COALESCE((SELECT json_agg(json_build_object('data', c.data, 'chuva', c.chuva) ORDER BY c.data) FROM clima c WHERE c.tipo = 'observado'), '[]'),
	    'agua', json_build_object(
	      'pct_hoje', (SELECT round((sum(sem_hoje) * 100 / NULLIF(sum(base_hoje), 0))::numeric, 1) FROM ba),
	      'dias_ultimos', (SELECT count(DISTINCT data) FROM d, h WHERE d.data < h.hoje),
	      'dias_proximos', (SELECT count(DISTINCT data) FROM d, h WHERE d.data >= h.hoje),
	      'bairros', COALESCE((SELECT json_agg(x ORDER BY x.nome) FROM li x), '[]')))::text`)
}
