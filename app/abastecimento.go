package main

import (
	"net/http"
	"strconv"
)

// abastecimentoJanela resume a regularidade da água por área em uma janela encerrada na data.
// O nível é uma hipótese de tendência a estocar água e ainda não foi validado com ovitrampas.
func (a *App) abastecimentoJanela(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	ate := q.Get("ate")
	dias, err := strconv.Atoi(q.Get("dias"))
	if !dataValida(ate) || err != nil || (dias != 7 && dias != 15 && dias != 30) {
		erro(w, 400, "parâmetros inválidos")
		return
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	a.jsonSQL(w, r, `WITH e AS (
	    SELECT area_id, sum(frac) frac FROM ref.area_municipio WHERE municipio_ibge = ANY($3::text[]) GROUP BY 1
	  ), d AS (
	    SELECT area_id, data, horas_agua h, horas_agua = 0 AS sem FROM gold.abastecimento_area_dia JOIN e USING (area_id)
	    WHERE data BETWEEN $1::date - ($2::int - 1) AND $1::date AND horas_agua IS NOT NULL
	  ), i AS (
	    SELECT area_id, sem, data - (row_number() OVER (PARTITION BY area_id, sem ORDER BY data))::int g FROM d
	  ), q AS (
	    SELECT area_id, sem, g, count(*)::int n FROM i GROUP BY 1, 2, 3
	  ), s AS (
	    SELECT area_id, COALESCE(max(n) FILTER (WHERE sem), 0) seq_sem, COALESCE(max(n) FILTER (WHERE NOT sem), 0) seq_com FROM q GROUP BY 1
	  ), m AS (
	    SELECT area_id, avg(h) h, count(*) FILTER (WHERE sem)::int dias_sem, count(*)::int dias FROM d GROUP BY 1
	  ), p AS (
	    SELECT area_id, ultimo_horas FROM gold.abastecimento_area_dia JOIN e USING (area_id)
	    WHERE data = $1::date AND situacao = 'nao_publicado'
	  ), t AS (
	    SELECT m.area_id id, round(m.h::numeric, 1) h, m.dias_sem, m.dias, s.seq_sem, s.seq_com,
	      COALESCE(x.economias, 0) * e.frac peso,
	      CASE WHEN s.seq_sem >= 3 THEN 4 WHEN s.seq_sem >= 1 THEN 3 WHEN m.h >= 23.9 THEN 0 WHEN m.h <= 12.001 THEN 2 ELSE 1 END nivel
	    FROM m JOIN s USING (area_id) JOIN ref.area_abastecimento x USING (area_id) JOIN e USING (area_id)
	    WHERE m.dias >= ceil($2::numeric * 0.7)
	      AND NOT EXISTS (SELECT 1 FROM p WHERE p.area_id = m.area_id)
	  ), n AS (
	    SELECT nivel, count(*)::int areas, round((100 * sum(peso) / NULLIF((SELECT sum(peso) FROM t), 0))::numeric, 1) pct FROM t GROUP BY 1
	  )
	  SELECT json_build_object(
	    'entidade', 'area', 'fonte', 'Compesa (calendário programado)',
	    'status', (SELECT CASE WHEN count(horas_agua) > 0 THEN 'publicado'
	                           WHEN count(*) FILTER (WHERE situacao = 'nao_publicado') > 0 THEN 'nao_publicado'
	                           ELSE 'desconhecido' END
	               FROM gold.abastecimento_area_dia JOIN e USING (area_id) WHERE data = $1::date),
	    'dias', $2::int, 'de', $1::date - ($2::int - 1), 'ate', $1::date, 'areas', (SELECT count(*) FROM t),
	    'com_dados', COALESCE((SELECT json_agg(DISTINCT z.municipio_ibge) FROM ref.area_municipio z
	      WHERE z.municipio_ibge = ANY($3::text[]) AND (z.area_id IN (SELECT id FROM t) OR z.area_id IN (SELECT area_id FROM p))), '[]'),
	    'detalhe', COALESCE((SELECT json_object_agg(id, json_build_object('h', h, 'dias_sem', dias_sem, 'dias', dias, 'seq_sem', seq_sem, 'seq_com', seq_com, 'nivel', nivel)) FROM t), '{}'),
	    'pendentes', COALESCE((SELECT json_object_agg(area_id, ultimo_horas) FROM p), '{}'),
	    'conferencia', COALESCE((SELECT json_object_agg(k.area_id, k.resultado) FROM gold.abastecimento_conferencia_mes k
	      WHERE k.ano = extract(year FROM $1::date)::int AND k.mes = extract(month FROM $1::date)::int), '{}'),
	    'resumo', COALESCE((SELECT json_agg(n ORDER BY nivel) FROM n), '[]'))::text`, ate, dias, ids)
}
