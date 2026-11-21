package main

import "net/http"

const statusClimaJanela = `st AS (
    SELECT CASE WHEN bool_or(status = 'previsto') THEN 'previsto' WHEN bool_or(status = 'provisorio') THEN 'provisorio'
      WHEN count(*) > 0 THEN 'consolidado' ELSE 'desconhecido' END s
    FROM gold.v_clima_dia, j WHERE data BETWEEN j.de AND j.ate
  )`

// mapaJanela agrega chuva e temperatura na janela encerrada na data.
// Acumulados exigem todos os dias, porque um dia ausente reduziria o total.
// A temperatura é média e aceita até 30% dos dias ausentes.
func (a *App) mapaJanela(w http.ResponseWriter, r *http.Request, camada, ate string, dias int) {
	var sql string
	switch camada {
	case "chuva":
		sql = `WITH j AS (SELECT $1::date - ($2::int - 1) de, $1::date ate), ` + statusClimaJanela + `,
		  v AS (
		    SELECT q.codigo, round(sum(q.chuva_aprovada_mm)::numeric, 1) m
		    FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo), j
		    WHERE q.data BETWEEN j.de AND j.ate AND q.flag_qc = 'OK' AND NOT e.alerta_vies
		    GROUP BY 1 HAVING count(*) = $2::int
		  ), i AS (
		    SELECT celula_id::text id, round(sum(chuva_mm)::numeric, 1) x FROM gold.chuva_celula_dia, j
		    WHERE data BETWEEN j.de AND j.ate GROUP BY 1 HAVING count(*) = $2::int
		  ), c AS (
		    SELECT celula_id::text id, round(sum(chuva_mm)::numeric, 1) x FROM gold.v_clima_hexagono_dia, j
		    WHERE data BETWEEN j.de AND j.ate AND chuva_mm IS NOT NULL GROUP BY 1 HAVING count(*) = $2::int
		  )
		  SELECT CASE WHEN EXISTS (SELECT 1 FROM i) THEN
		    json_build_object('entidade', 'grade', 'fonte', format('APAC automáticas interpoladas (acumulado de %s dias)', $2::int),
		      'status', CASE WHEN date_trunc('month', $1::date) = date_trunc('month', (now() AT TIME ZONE 'America/Recife')) THEN 'provisorio' ELSE 'consolidado' END,
		      'valores', COALESCE((SELECT json_object_agg(id, x) FROM i), '{}'), 'estacoes', COALESCE((SELECT json_object_agg(codigo, m) FROM v), '{}'))
		  ELSE json_build_object('entidade', 'grade', 'fonte', format('Open-Meteo (modelo; acumulado de %s dias)', $2::int),
		      'status', (SELECT s FROM st),
		      'valores', COALESCE((SELECT json_object_agg(id, x) FROM c), '{}'), 'estacoes', COALESCE((SELECT json_object_agg(codigo, m) FROM v), '{}')) END::text`
	case "temperatura":
		sql = `WITH j AS (SELECT $1::date - ($2::int - 1) de, $1::date ate), ` + statusClimaJanela + `,
		  c AS (
		    SELECT celula_id::text id, round(avg(tmed_c)::numeric, 1) x FROM gold.v_clima_hexagono_dia, j
		    WHERE data BETWEEN j.de AND j.ate AND tmed_c IS NOT NULL GROUP BY 1 HAVING count(*) >= ceil($2::numeric * 0.7)
		  )
		  SELECT json_build_object('entidade', 'grade', 'fonte', format('Open-Meteo (média de %s dias, sem correção de viés)', $2::int),
		    'status', (SELECT s FROM st), 'valores', COALESCE((SELECT json_object_agg(id, x) FROM c), '{}'))::text`
	default:
		erro(w, 404, "camada desconhecida")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, sql, ate, dias)
}
