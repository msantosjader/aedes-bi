package main

import (
	"net/http"
	"time"
)

const dias = `d AS (SELECT g::date AS data FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') g)`

// serie devolve o detalhe de um ponto do mapa. A comparação APAC x modelo usa todo o histórico disponível.
func (a *App) serie(w http.ResponseWriter, r *http.Request) {
	de, ate := r.URL.Query().Get("de"), r.URL.Query().Get("ate")
	if !dataValida(de) || !dataValida(ate) || de > ate {
		erro(w, 400, "período inválido")
		return
	}
	t0, _ := time.Parse("2006-01-02", de)
	t1, _ := time.Parse("2006-01-02", ate)
	if t1.Sub(t0) > 3700*24*time.Hour {
		erro(w, 400, "período longo demais")
		return
	}
	consultas := map[string]string{
		"estacao": `WITH e AS (SELECT * FROM ref.estacao WHERE codigo=$1),
		c AS (SELECT p.id, p.tipo FROM ref.ponto_clima p, e WHERE p.area IS NOT NULL ORDER BY ST_Distance(p.area, e.geom) LIMIT 1), ` + dias + `,
		a AS (SELECT data, chuva_mm FROM silver.v_chuva_estacao_dia WHERE codigo=$1),
		m AS (SELECT data, chuva_mm, status FROM gold.v_clima_dia WHERE ponto=(SELECT id FROM c)),
		j AS (SELECT a.chuva_mm x, m.chuva_mm y FROM a JOIN m USING (data)
		      WHERE a.chuva_mm IS NOT NULL AND m.chuva_mm IS NOT NULL AND m.status <> 'previsto')
		SELECT json_build_object(
		  'info', (SELECT json_build_object('id', e.codigo, 'nome', e.nome, 'tipo', e.tipo, 'bacia', e.bacia,
		    'celula', (SELECT id FROM c), 'celula_tipo', (SELECT tipo FROM c),
		    'apac_ini', (SELECT min(data) FROM a WHERE chuva_mm IS NOT NULL), 'apac_fim', (SELECT max(data) FROM a WHERE chuva_mm IS NOT NULL)) FROM e),
		  'comparacao', (SELECT json_build_object('dias', count(*), 'corr', round(corr(x, y)::numeric, 2),
		    'razao', round((sum(x) / NULLIF(sum(y), 0))::numeric, 2), 'erro_mm', round(avg(abs(x - y))::numeric, 1),
		    'soma_apac', round(sum(x)::numeric), 'soma_modelo', round(sum(y)::numeric)) FROM j),
		  'linhas', (SELECT COALESCE(json_agg(json_build_object('data', d.data, 'apac', a.chuva_mm, 'modelo', m.chuva_mm, 'status', m.status) ORDER BY d.data), '[]')
		    FROM d LEFT JOIN a USING (data) LEFT JOIN m USING (data)))::text`,
		"grade": `WITH x AS (SELECT * FROM ref.grade_chuva WHERE id=$1::int), ` + dias + `,
		c AS (SELECT ponto AS id FROM ref.v_grade_ponto_clima WHERE celula_id=$1::int),
		q AS (SELECT s.data, s.codigo, s.chuva_aprovada_mm m FROM silver.chuva_estacao_qc s JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
		      WHERE s.data BETWEEN $2::date AND $3::date AND s.flag_qc='OK' AND NOT e.alerta_vies AND t.tipo <> 'convencional'),
		rede AS (SELECT data, count(*) n FROM q GROUP BY 1),
		i AS (SELECT data, round(chuva_mm::numeric, 1) idw, n_estacoes n, round(dist_media_km::numeric, 1) dist FROM gold.chuva_celula_dia
		      WHERE celula_id=$1::int AND data BETWEEN $2::date AND $3::date),
		m AS (SELECT data, chuva_mm, tmed_c, tmin_c, tmax_c, status, fonte, modelo, capturado_em
		      FROM gold.v_clima_hexagono_dia WHERE celula_id=$1::int AND data BETWEEN $2::date AND $3::date)
		SELECT json_build_object(
		  'info', (SELECT json_build_object('id', x.id, 'celula', (SELECT id FROM c), 'area_km2', round(x.area_km2::numeric, 2)) FROM x),
		  'linhas', (SELECT COALESCE(json_agg(json_build_object('data', d.data, 'apac', CASE WHEN rede.n >= 5 THEN i.idw END,
		    'modelo', m.chuva_mm, 'tmed', m.tmed_c, 'tmin', m.tmin_c, 'tmax', m.tmax_c, 'status', m.status,
		    'fonte_clima', m.fonte, 'modelo_clima', m.modelo, 'capturado_em', m.capturado_em, 'n', CASE WHEN rede.n >= 5 THEN i.n END, 'dist_km', CASE WHEN rede.n >= 5 THEN i.dist END) ORDER BY d.data), '[]')
		    FROM d LEFT JOIN rede USING (data) LEFT JOIN i USING (data) LEFT JOIN m USING (data)))::text`,
		"celula": `WITH p AS (SELECT * FROM ref.ponto_clima WHERE id=$1), ` + dias + `,
		c AS (SELECT * FROM gold.v_clima_dia WHERE ponto=$1)
		SELECT json_build_object(
		  'info', (SELECT json_build_object('id', p.id, 'tipo', p.tipo, 'lat', p.lat, 'lon', p.lon, 'peso_pct', round((p.peso * 100)::numeric, 1)) FROM p),
		  'linhas', (SELECT COALESCE(json_agg(json_build_object('data', d.data, 'chuva', c.chuva_mm, 'tmed', c.tmed_c, 'tmax', c.tmax_c, 'tmin', c.tmin_c, 'umid', c.umid_med_pct, 'status', c.status) ORDER BY d.data), '[]')
		    FROM d LEFT JOIN c USING (data)))::text`,
		"area": `WITH p AS (SELECT * FROM ref.area_abastecimento WHERE area_id=$1), ` + dias + `,
		c AS (SELECT * FROM gold.abastecimento_area_dia WHERE area_id=$1)
		SELECT json_build_object(
		  'info', (SELECT json_build_object('id', p.area_id, 'nome', p.area_nome, 'bairros', p.bairros, 'sistema', p.sistema,
		    'economias', p.economias, 'frac_pct', round(p.frac_municipio * 100, 0)) FROM p),
		  'relatorio', (SELECT COALESCE(json_agg(x), '[]') FROM (
		    SELECT r.ano, r.mes, r.dias_com_agua, r.dias_sem_agua, r.horas_com_agua, k.resultado, k.dias_comparados, k.dias_divergentes
		    FROM silver.v_abastecimento_relatorio r
		    LEFT JOIN gold.abastecimento_conferencia_mes k ON k.area_id = r.area_id AND k.ano = r.ano AND k.mes = r.mes
		    WHERE r.area_id = $1 ORDER BY r.ano DESC, r.mes DESC LIMIT 6) x),
		  'linhas', (SELECT COALESCE(json_agg(json_build_object('data', d.data, 'horas', c.horas_agua, 'manutencao', c.manutencao, 'natureza', c.natureza, 'status', CASE WHEN c.horas_agua IS NOT NULL THEN 'publicado' ELSE c.situacao END, 'situacao', c.situacao, 'ultimo_dia', c.ultimo_dia, 'ultimo_horas', c.ultimo_horas) ORDER BY d.data), '[]')
		    FROM d LEFT JOIN c USING (data)))::text`,
	}
	q, ok := consultas[r.PathValue("tipo")]
	if !ok {
		erro(w, 404, "tipo desconhecido")
		return
	}
	a.jsonSQL(w, r, q, r.PathValue("id"), de, ate)
}
