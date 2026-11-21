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
// Cada hexágono-dia usa APAC quando disponível e o modelo nos demais dias.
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
		  ), u AS (
		    SELECT d.celula_id::text id, g.municipio_ibge, g.area_km2,
		      round(sum(d.chuva_mm)::numeric, 1) x,
		      bool_or(d.origem = 'apac') apac, bool_or(d.origem = 'modelo') modelo,
		      bool_or(d.status = 'previsto') previsto, bool_or(d.status = 'provisorio') provisorio
		    FROM gold.v_chuva_hexagono_dia d JOIN g ON g.id = d.celula_id, j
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
