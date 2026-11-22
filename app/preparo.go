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
	  condicao_ponto AS (SELECT DISTINCT ON (f.ponto, f.data) f.ponto, f.data, f.codigo FROM silver.clima_previsao_condicao f
	                    JOIN ref.ponto_clima p ON p.id = f.ponto, h
	                    WHERE p.municipio_ibge = '2611606' AND f.data BETWEEN h.hoje AND h.hoje + 6 AND f.emitida_em >= now() - interval '48 hours'
	                    ORDER BY f.ponto, f.data, f.emitida_em DESC),
	  condicao AS (SELECT DISTINCT ON (data) data, codigo FROM condicao_ponto WHERE codigo IS NOT NULL
	               GROUP BY data, codigo ORDER BY data, count(*) DESC, codigo DESC),
	  rel AS (SELECT x.area_id, x.bairro_id, x.economias e FROM ref.area_bairro x JOIN ref.bairro b ON b.id = x.bairro_id
	          WHERE b.municipio_ibge = '2611606' AND x.economias > 0),
	  agua_hoje AS (SELECT sum(r.e) base, sum(r.e) FILTER (WHERE g.horas_agua = 0) sem
	                FROM rel r JOIN gold.abastecimento_area_dia g USING (area_id), h
	                WHERE g.data = h.hoje AND g.situacao IN ('publicado', 'sem_periodo') AND g.horas_agua IS NOT NULL)
	  SELECT json_build_object('hoje', (SELECT hoje FROM h),
	    'clima', COALESCE((SELECT json_agg(json_build_object('data', c.data, 'chuva', c.chuva, 'tmin', c.tmin, 'tmax', c.tmax, 'umidade', c.umidade, 'codigo', z.codigo) ORDER BY c.data) FROM clima c LEFT JOIN condicao z USING (data) WHERE c.tipo = 'previsto'), '[]'),
	    'chuva_observada', COALESCE((SELECT json_agg(json_build_object('data', c.data, 'chuva', c.chuva) ORDER BY c.data) FROM clima c WHERE c.tipo = 'observado'), '[]'),
	    'agua', json_build_object('pct_hoje', (SELECT round((100.0 * COALESCE(sem, 0) / NULLIF(base, 0))::numeric, 1) FROM agua_hoje)))::text`)
}
