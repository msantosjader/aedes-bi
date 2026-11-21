package main

import (
	"net/http"
	"strings"
)

const baseJanela = `j AS (SELECT $1::date - ($2::int - 1) de, $1::date ate),
  m AS (SELECT unnest($3::text[]) municipio_ibge),
  g AS /*materialized*/ (SELECT c.id, c.municipio_ibge, c.area_km2 FROM ref.grade_chuva c JOIN m USING (municipio_ibge)
       WHERE /*bbox_filter*/),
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
// Cada hexágono-dia usa APAC quando disponível e o modelo nos demais dias.
func (a *App) mapaJanela(w http.ResponseWriter, r *http.Request, camada, ate string, dias int, ids []string, bbox string) {
	var sql string
	bboxGrade, materialized := "TRUE", ""
	if bbox != "" {
		bboxGrade = "c.geom && ST_GeomFromText($5,4326)"
		materialized = "MATERIALIZED"
	}
	janela := strings.Replace(baseJanela, "/*bbox_filter*/", bboxGrade, 1)
	janela = strings.Replace(janela, "/*materialized*/", materialized, 1)
	valores := `CASE WHEN $4::boolean THEN COALESCE((SELECT json_object_agg(id, x) FROM a), '{}')
	  ELSE COALESCE((SELECT json_object_agg(id, x) FROM u), '{}') END`
	entidade := `CASE WHEN $4::boolean THEN 'municipio' ELSE 'grade' END`
	comDados := `CASE WHEN $5::text <> '' THEN '[]'::json ELSE COALESCE((SELECT json_agg(DISTINCT municipio_ibge) FROM u), '[]') END`
	switch camada {
	case "chuva":
		sql = `WITH ` + janela + `,
		  d AS (
		    SELECT a.celula_id, a.data, a.chuva_mm, g.municipio_ibge, g.area_km2,
		      'apac'::text origem, 'consolidado'::text status
		    FROM gold.chuva_celula_dia a JOIN g ON g.id = a.celula_id, j
		    WHERE a.data BETWEEN j.de AND j.ate
		    UNION ALL
		    SELECT h.celula_id, h.data, h.chuva_mm, g.municipio_ibge, g.area_km2,
		      'modelo'::text origem, h.status
		    FROM gold.v_clima_hexagono_dia h JOIN g ON g.id = h.celula_id, j
		    WHERE h.data BETWEEN j.de AND j.ate AND h.chuva_mm IS NOT NULL
		      AND NOT EXISTS (SELECT 1 FROM gold.chuva_celula_dia a WHERE a.celula_id = h.celula_id AND a.data = h.data)
		  ),
		  v AS (
		    SELECT q.codigo, round(sum(q.chuva_aprovada_mm)::numeric, 1) x
		    FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo), j
		    WHERE q.data BETWEEN j.de AND j.ate AND q.flag_qc = 'OK' AND NOT e.alerta_vies AND t.municipio_ibge = ANY($3::text[])
		    GROUP BY 1 HAVING count(*) = $2::int
		  ), u AS (
		    SELECT d.celula_id::text id, d.municipio_ibge, d.area_km2,
		      round(sum(d.chuva_mm)::numeric, 1) x,
		      bool_or(d.origem = 'apac') apac, bool_or(d.origem = 'modelo') modelo,
		      bool_or(d.status = 'previsto') previsto, bool_or(d.status = 'provisorio') provisorio
		    FROM d, j
		    WHERE d.data BETWEEN j.de AND j.ate GROUP BY 1, 2, 3 HAVING count(*) = $2::int
		  ), orig AS (
		    SELECT CASE WHEN $4::boolean THEN municipio_ibge ELSE id END id,
		      CASE WHEN bool_or(apac) AND bool_or(modelo) THEN 'mista'
		           WHEN bool_or(apac) THEN 'apac' ELSE 'modelo' END origem
		    FROM u GROUP BY 1
		  ), ` + saidaValores + `
		  SELECT json_build_object('entidade', ` + entidade + `,
		    'fonte', CASE WHEN EXISTS (SELECT 1 FROM u WHERE apac) AND EXISTS (SELECT 1 FROM u WHERE modelo) THEN format('APAC interpolada e Open-Meteo, conforme a cobertura diária (acumulado de %s dias)', $2::int)
		                  WHEN EXISTS (SELECT 1 FROM u WHERE apac) THEN format('APAC automáticas interpoladas (acumulado de %s dias)', $2::int)
		                  ELSE format('Open-Meteo (modelo; acumulado de %s dias)', $2::int) END,
		    'status', CASE WHEN EXISTS (SELECT 1 FROM u WHERE previsto) THEN 'previsto'
		                   WHEN EXISTS (SELECT 1 FROM u WHERE provisorio) THEN 'provisorio'
		                   WHEN EXISTS (SELECT 1 FROM u) THEN 'consolidado' ELSE 'desconhecido' END,
		    'valores', ` + valores + `, 'com_dados', ` + comDados + `,
		    'origens', COALESCE((SELECT json_object_agg(id, origem) FROM orig), '{}'),
		    'estacoes', COALESCE((SELECT json_object_agg(codigo, x) FROM v), '{}'))::text`
	case "temperatura":
		sql = `WITH ` + janela + `,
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
	a.jsonSQL(w, r, sql, ate, dias, ids, len(ids) > limiteHexagonos && bbox == "", bbox)
}
