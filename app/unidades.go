package main

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
)

const coberturaMinimaUnidade = 0.7

type consultaUnidade struct {
	dias     int
	nivel    string
	distrito *int
}

// lerConsultaUnidade valida nível, janela e o distrito usado para abrir os bairros.
func lerConsultaUnidade(q url.Values) (consultaUnidade, error) {
	c := consultaUnidade{dias: 7, nivel: "distrito"}
	if s := q.Get("dias"); s != "" {
		d, err := strconv.Atoi(s)
		// As janelas do ciclo têm duração própria. Os mapas seguem com os períodos fixos.
		fixo := d == 7 || d == 15 || d == 30
		if err != nil || (!fixo && !(q.Get("janela") == "ciclo" && d >= 1 && d <= 45)) {
			return c, errors.New("período inválido")
		}
		c.dias = d
	}
	if s := q.Get("nivel"); s != "" {
		if s != "distrito" && s != "bairro" {
			return c, errors.New("nível inválido")
		}
		c.nivel = s
	}
	if s := q.Get("distrito"); s != "" {
		d, err := strconv.Atoi(s)
		if err != nil || d <= 0 {
			return c, errors.New("distrito inválido")
		}
		if c.nivel != "bairro" {
			return c, errors.New("distrito só filtra o nível de bairro")
		}
		c.distrito = &d
	}
	return c, nil
}

const unidadesChuva = `rel AS (SELECT h.celula_id::text chave, h.bairro_id, h.area_km2 peso FROM ref.hexagono_bairro h
    JOIN ref.bairro b ON b.id = h.bairro_id WHERE b.municipio_ibge = '2611606'),
  d AS (
    SELECT a.celula_id, a.data, a.chuva_mm, 'apac'::text origem, 'consolidado'::text status
    FROM gold.chuva_celula_dia a JOIN ref.grade_chuva g ON g.id = a.celula_id, j
    WHERE g.municipio_ibge = '2611606' AND a.data BETWEEN j.de AND j.ate
    UNION ALL
    SELECT h.celula_id, h.data, h.chuva_mm, 'modelo'::text, h.status
    FROM gold.v_clima_hexagono_dia h, j
    WHERE h.municipio_ibge = '2611606' AND h.data BETWEEN j.de AND j.ate AND h.chuva_mm IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM gold.chuva_celula_dia a WHERE a.celula_id = h.celula_id AND a.data = h.data)
  ),
  v AS (
    SELECT celula_id::text chave, sum(chuva_mm)::double precision x,
      CASE WHEN bool_or(status = 'previsto') THEN 'previsto' WHEN bool_or(status = 'provisorio') THEN 'provisorio' ELSE 'consolidado' END st,
      CASE WHEN bool_or(origem = 'apac') AND bool_or(origem = 'modelo') THEN 'mista' WHEN bool_or(origem = 'apac') THEN 'apac' ELSE 'modelo' END origem,
      false falta
    FROM d GROUP BY 1 HAVING count(*) = $2::int
  )`

const unidadesTemperatura = `rel AS (SELECT h.celula_id::text chave, h.bairro_id, h.area_km2 peso FROM ref.hexagono_bairro h
    JOIN ref.bairro b ON b.id = h.bairro_id WHERE b.municipio_ibge = '2611606'),
  v AS (
    SELECT h.celula_id::text chave, avg(h.tmed_c)::double precision x,
      CASE WHEN bool_or(h.status = 'previsto') THEN 'previsto' WHEN bool_or(h.status = 'provisorio') THEN 'provisorio' ELSE 'consolidado' END st,
      'modelo'::text origem, false falta
    FROM gold.v_clima_hexagono_dia h, j
    WHERE h.municipio_ibge = '2611606' AND h.data BETWEEN j.de AND j.ate AND h.tmed_c IS NOT NULL
    GROUP BY 1 HAVING count(*) >= ceil($2::numeric * 0.7)
  )`

const unidadesAbastecimento = `rel AS (SELECT x.area_id chave, x.bairro_id, x.economias peso FROM ref.area_bairro x
    JOIN ref.bairro b ON b.id = x.bairro_id WHERE b.municipio_ibge = '2611606' AND x.economias > 0),
  v AS (
    SELECT g.area_id chave, avg(g.horas_agua)::double precision x,
      CASE WHEN bool_or(g.status = 'previsto') THEN 'previsto' WHEN bool_or(g.status = 'provisorio') THEN 'provisorio' ELSE 'consolidado' END st,
      'compesa'::text origem, bool_or(g.horas_agua = 0) falta
    FROM gold.abastecimento_area_dia g, j
    WHERE g.area_id IN (SELECT chave FROM rel) AND g.data BETWEEN j.de AND j.ate AND g.horas_agua IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM gold.abastecimento_area_dia p WHERE p.area_id = g.area_id AND p.data = j.ate AND p.situacao = 'nao_publicado')
    GROUP BY 1 HAVING count(*) >= ceil($2::numeric * 0.7)
  )`

// A saída soma pesos e valores antes de dividir em cada nível. Nunca faz média de médias.
const saidaUnidades = `,
  x AS (SELECT r.bairro_id, b.distrito_id, r.peso, v.x, v.st, v.origem, v.falta
        FROM rel r JOIN ref.bairro b ON b.id = r.bairro_id LEFT JOIN v USING (chave)),
  agr AS (
    SELECT CASE WHEN $3::text = 'bairro' THEN bairro_id ELSE distrito_id END id, sum(peso) total,
      sum(peso) FILTER (WHERE x IS NOT NULL) coberto, sum(x * peso) FILTER (WHERE x IS NOT NULL) soma,
      sum(peso) FILTER (WHERE falta) com_falta,
      CASE WHEN bool_or(origem = 'mista') OR (bool_or(origem = 'apac') AND bool_or(origem = 'modelo')) THEN 'mista'
           ELSE max(origem) END origem
    FROM x GROUP BY 1
  ),
  un AS (
    SELECT b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, b.distrito_id, d.nome distrito FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
    WHERE b.municipio_ibge = '2611606' AND $3::text = 'bairro' AND ($4::int IS NULL OR b.distrito_id = $4::int)
    UNION ALL
    SELECT d.id, d.nome, d.id, d.nome FROM ref.distrito_sanitario d WHERE d.municipio_ibge = '2611606' AND $3::text = 'distrito'
  ),
  s AS (
    SELECT u.id, u.nome, u.distrito_id, u.distrito, a.origem,
      CASE WHEN a.coberto / NULLIF(a.total, 0) >= $5::float8 THEN round((a.soma / a.coberto)::numeric, 1) END valor,
      round((100 * COALESCE(a.coberto, 0) / NULLIF(a.total, 0))::numeric, 1) cobertura,
      CASE WHEN $6::text = 'abastecimento' AND a.coberto / NULLIF(a.total, 0) >= $5::float8 THEN round((100 * COALESCE(a.com_falta, 0) / a.coberto)::numeric, 1) END pct_com_falta
    FROM un u LEFT JOIN agr a ON a.id = u.id
  ),
  m AS (SELECT sum(peso) total, sum(peso) FILTER (WHERE x IS NOT NULL) coberto, sum(x * peso) FILTER (WHERE x IS NOT NULL) soma,
               sum(peso) FILTER (WHERE falta) com_falta FROM x)
  SELECT json_build_object('camada', $6::text, 'nivel', $3::text, 'distrito', $4::int, 'dias', $2::int,
    'de', (SELECT de FROM j), 'ate', (SELECT ate FROM j), 'unidade', $7::text, 'fonte', $8::text,
    'status', (SELECT CASE WHEN bool_or(st = 'previsto') THEN 'previsto' WHEN bool_or(st = 'provisorio') THEN 'provisorio'
                           WHEN count(st) > 0 THEN 'consolidado' ELSE 'desconhecido' END FROM x),
    'cobertura_minima', round(($5::float8 * 100)::numeric, 0),
    'municipio', (SELECT json_build_object(
       'valor', CASE WHEN coberto / NULLIF(total, 0) >= $5::float8 THEN round((soma / coberto)::numeric, 1) END,
       'cobertura', round((100 * COALESCE(coberto, 0) / NULLIF(total, 0))::numeric, 1),
       'pct_com_falta', CASE WHEN $6::text = 'abastecimento' AND coberto / NULLIF(total, 0) >= $5::float8 THEN round((100 * COALESCE(com_falta, 0) / coberto)::numeric, 1) END) FROM m),
    'unidades', COALESCE((SELECT json_agg(s ORDER BY s.valor DESC NULLS LAST, s.nome) FROM s), '[]'))::text`

// unidades entrega chuva, temperatura e abastecimento por distrito ou bairro de Recife.
func (a *App) unidades(w http.ResponseWriter, r *http.Request) {
	camada, ate := r.PathValue("camada"), r.PathValue("data")
	if !dataValida(ate) {
		erro(w, 400, "data inválida")
		return
	}
	c, err := lerConsultaUnidade(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	if len(ids) != 1 || ids[0] != recife {
		erro(w, 400, "distritos e bairros estão disponíveis só para Recife")
		return
	}
	var base, medida, fonte string
	switch camada {
	case "chuva":
		base, medida, fonte = unidadesChuva, "mm", "APAC interpolada e Open-Meteo, ponderadas pela área"
	case "temperatura":
		base, medida, fonte = unidadesTemperatura, "°C", "Open-Meteo, ponderado pela área"
	case "abastecimento":
		base, medida, fonte = unidadesAbastecimento, "h/dia", "Compesa (calendário programado), ponderada pelas economias"
	default:
		erro(w, 404, "camada desconhecida")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `WITH j AS (SELECT $1::date - ($2::int - 1) de, $1::date ate), `+base+saidaUnidades,
		ate, c.dias, c.nivel, c.distrito, coberturaMinimaUnidade, camada, medida, fonte)
}
