package main

import "net/http"

const baseJanela = `j AS (SELECT $1::date - ($2::int - 1) de, $1::date ate),
  m AS (SELECT unnest($3::text[]) municipio_ibge),
  g AS (SELECT c.id, c.municipio_ibge, c.area_km2 FROM ref.grade_chuva c JOIN m USING (municipio_ibge)),
  st AS (
    SELECT CASE WHEN bool_or(status = 'previsto') THEN 'previsto'
      WHEN count(*) > 0 THEN 'consolidado' ELSE 'desconhecido' END s
    FROM gold.v_clima_dia, j WHERE data BETWEEN j.de AND j.ate AND municipio_ibge = ANY($3::text[])
  )`

const saidaValores = `a AS (
    SELECT municipio_ibge id, round((sum(x * area_km2) / NULLIF(sum(area_km2), 0))::numeric, 1) x FROM u GROUP BY 1
  )`

// mapaJanela agrega chuva e temperatura na janela encerrada na data.
// Acumulados exigem todos os dias, porque um dia ausente reduziria o total.
// A temperatura é média e aceita até 30% dos dias ausentes.
// Cada município usa a superfície APAC quando a tem e o modelo quando não a tem.
func (a *App) mapaJanela(w http.ResponseWriter, r *http.Request, camada, ate string, dias int, ids []string) {
	var sql string
	valores := `CASE WHEN $4::boolean THEN COALESCE((SELECT json_object_agg(id, x) FROM a), '{}')
	  ELSE COALESCE((SELECT json_object_agg(id, x) FROM u), '{}') END`
	entidade := `CASE WHEN $4::boolean THEN 'municipio' ELSE 'grade' END`
	comDados := `COALESCE((SELECT json_agg(DISTINCT municipio_ibge) FROM u), '[]')`
	switch camada {
	case "chuva":
		sql = `WITH ` + baseJanela + `,
		  v AS (
		    SELECT q.codigo, round(sum(q.chuva_aprovada_mm)::numeric, 1) x
		    FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo), j
		    WHERE q.data BETWEEN j.de AND j.ate AND q.flag_qc = 'OK' AND NOT e.alerta_vies AND t.municipio_ibge = ANY($3::text[])
		    GROUP BY 1 HAVING count(*) = $2::int
		  ), i AS (
		    SELECT d.celula_id::text id, g.municipio_ibge, g.area_km2, round(sum(d.chuva_mm)::numeric, 1) x
		    FROM gold.chuva_celula_dia d JOIN g ON g.id = d.celula_id, j
		    WHERE d.data BETWEEN j.de AND j.ate GROUP BY 1, 2, 3 HAVING count(*) = $2::int
		  ), c AS (
		    SELECT h.celula_id::text id, g.municipio_ibge, g.area_km2, round(sum(h.chuva_mm)::numeric, 1) x
		    FROM gold.v_clima_hexagono_dia h JOIN g ON g.id = h.celula_id, j
		    WHERE h.data BETWEEN j.de AND j.ate AND h.chuva_mm IS NOT NULL
		      AND g.municipio_ibge NOT IN (SELECT municipio_ibge FROM i)
		    GROUP BY 1, 2, 3 HAVING count(*) = $2::int
		  ), u AS (SELECT * FROM i UNION ALL SELECT * FROM c), ` + saidaValores + `
		  SELECT json_build_object('entidade', ` + entidade + `,
		    'fonte', CASE WHEN EXISTS (SELECT 1 FROM i) AND EXISTS (SELECT 1 FROM c) THEN format('APAC interpolada e Open-Meteo, conforme a cobertura (acumulado de %s dias)', $2::int)
		                  WHEN EXISTS (SELECT 1 FROM i) THEN format('APAC automáticas interpoladas (acumulado de %s dias)', $2::int)
		                  ELSE format('Open-Meteo (modelo; acumulado de %s dias)', $2::int) END,
		    'status', CASE WHEN EXISTS (SELECT 1 FROM i) AND NOT EXISTS (SELECT 1 FROM c) THEN 'consolidado' ELSE (SELECT s FROM st) END,
		    'valores', ` + valores + `, 'com_dados', ` + comDados + `,
		    'estacoes', COALESCE((SELECT json_object_agg(codigo, x) FROM v), '{}'))::text`
	case "temperatura":
		sql = `WITH ` + baseJanela + `,
		  u AS (
		    SELECT h.celula_id::text id, g.municipio_ibge, g.area_km2, round(avg(h.tmed_c)::numeric, 1) x
		    FROM gold.v_clima_hexagono_dia h JOIN g ON g.id = h.celula_id, j
		    WHERE h.data BETWEEN j.de AND j.ate AND h.tmed_c IS NOT NULL
		    GROUP BY 1, 2, 3 HAVING count(*) >= ceil($2::numeric * 0.7)
		  ), ` + saidaValores + `
		  SELECT json_build_object('entidade', ` + entidade + `,
		    'fonte', format('Open-Meteo (média de %s dias, sem correção de viés)', $2::int),
		    'status', (SELECT s FROM st), 'valores', ` + valores + `, 'com_dados', ` + comDados + `)::text`
	default:
		erro(w, 404, "camada desconhecida")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, sql, ate, dias, ids, len(ids) > limiteHexagonos)
}
