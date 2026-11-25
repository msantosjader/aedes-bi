package main

import (
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

// tiposOcorrencia usa os mesmos nomes da ficha e do app de campo.
var tiposOcorrencia = []string{"fechado", "recusado", "desocupado", "ovt_extraviada", "palheta_extraviada", "ovt_seca", "recuperada"}

type consultaOcorrencias struct {
	ciclo  *int
	janela int
	minimo int
	tipos  []string
}

// lerConsultaOcorrencias aplica o padrão de 3 ou mais ocorrências em 6 ciclos, com todos os tipos (V63).
func lerConsultaOcorrencias(q url.Values) (consultaOcorrencias, error) {
	c := consultaOcorrencias{janela: 6, minimo: 3, tipos: tiposOcorrencia}
	if s := q.Get("ciclo"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil || v <= 0 {
			return c, errors.New("ciclo inválido")
		}
		c.ciclo = &v
	}
	if s := q.Get("janela"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil || (v != 6 && v != 12 && v != 24) {
			return c, errors.New("janela inválida")
		}
		c.janela = v
	}
	if s := q.Get("minimo"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil || v < 1 {
			return c, errors.New("mínimo inválido")
		}
		c.minimo = v
	}
	if c.minimo > c.janela {
		return c, errors.New("o mínimo não pode passar da janela")
	}
	if s := q.Get("tipos"); s != "" {
		vistos := map[string]bool{}
		c.tipos = nil
		for _, t := range strings.Split(s, ",") {
			if !slices.Contains(tiposOcorrencia, t) {
				return c, errors.New("tipo inválido")
			}
			if !vistos[t] {
				vistos[t] = true
				c.tipos = append(c.tipos, t)
			}
		}
	}
	return c, nil
}

// demoOcorrencias lista as ovitrampas reincidentes. Traz endereço, por isso só existe no modo local até haver login.
func (a *App) demoOcorrencias(w http.ResponseWriter, r *http.Request) {
	c, err := lerConsultaOcorrencias(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	a.jsonSQL(w, r, `WITH u AS (
	    SELECT x.id, x.ano, x.numero FROM vig.ciclo x
	    WHERE x.id IN (SELECT DISTINCT ciclo_id FROM gold.ovt_palheta_ciclo)
	      AND ($1::int IS NULL OR (x.ano, x.numero) <= (SELECT y.ano, y.numero FROM vig.ciclo y WHERE y.id = $1::int))
	    ORDER BY x.ano DESC, x.numero DESC LIMIT $2::int
	  ), o AS (
	    SELECT g.armadilha_id, g.bairro_id, g.ciclo_id, g.ano, g.ciclo,
	           CASE WHEN g.examinada THEN NULL
	                WHEN g.motivo_fora IN ('recuperada_com_contagem', 'recuperada_sem_contagem') THEN 'recuperada'
	                WHEN g.situacao = 'sem_acesso' THEN v.resultado
	                WHEN g.situacao IN ('ovt_extraviada', 'palheta_extraviada', 'ovt_seca') THEN g.situacao END tipo
	    FROM gold.ovt_palheta_ciclo g JOIN u ON u.id = g.ciclo_id
	    LEFT JOIN LATERAL (SELECT x.resultado FROM vig.visita x WHERE x.palheta_id = g.palheta_id AND x.resultado IN ('fechado', 'recusado', 'desocupado')
	      ORDER BY x.sequencia DESC, x.id DESC LIMIT 1) v ON g.situacao = 'sem_acesso'
	    WHERE $5::int[] IS NULL OR g.distrito_id = ANY($5::int[])
	  ), f AS (
	    SELECT DISTINCT ON (armadilha_id, ciclo_id) * FROM o WHERE tipo = ANY($3::text[]) ORDER BY armadilha_id, ciclo_id, tipo
	  ), t AS (
	    SELECT armadilha_id, count(*) total,
	           json_agg(json_build_object('ciclo_id', ciclo_id, 'ano', ano, 'ciclo', ciclo, 'tipo', tipo) ORDER BY ano DESC, ciclo DESC) historico
	    FROM f GROUP BY 1 HAVING count(*) >= $4::int
	  ), loc AS (
	    SELECT DISTINCT ON (armadilha_id) armadilha_id, bairro_id FROM o WHERE bairro_id IS NOT NULL ORDER BY armadilha_id, ano DESC, ciclo DESC
	  ), base AS (
	    SELECT l.armadilha_id, b.id bairro_id, COALESCE(b.nome_exibicao, initcap(b.nome)) bairro, d.id distrito_id, d.nome ds,
	           t.armadilha_id IS NOT NULL reincidente, COALESCE(n.total, 0) ocorrencias, COALESCE(pl.total, 0) palhetas
	    FROM loc l JOIN ref.bairro b ON b.id = l.bairro_id JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
	    LEFT JOIN t ON t.armadilha_id = l.armadilha_id
	    LEFT JOIN (SELECT armadilha_id, count(*) total FROM f GROUP BY 1) n ON n.armadilha_id = l.armadilha_id
	    LEFT JOIN (SELECT armadilha_id, count(*) total FROM o GROUP BY 1) pl ON pl.armadilha_id = l.armadilha_id
	  ), p AS (
	    SELECT x.armadilha_id id, x.codigo, u2.distrito_id, u2.ds, u2.bairro_id, u2.bairro, x.endereco, x.numero, x.quarteirao,
	           round(ST_Y(x.geom)::numeric, 6) lat, round(ST_X(x.geom)::numeric, 6) lon,
	           t.total, t.historico
	    FROM t JOIN vig.armadilha_atual x ON x.armadilha_id = t.armadilha_id
	    LEFT JOIN base u2 ON u2.armadilha_id = t.armadilha_id
	  )
	  SELECT json_build_object(
	    'ciclos', COALESCE((SELECT json_agg(json_build_object('id', id, 'ano', ano, 'numero', numero) ORDER BY ano, numero) FROM u), '[]'),
	    'armadilhas', (SELECT count(DISTINCT armadilha_id) FROM o),
	    'ocorrencias', (SELECT count(*) FROM f),
	    'por_tipo', COALESCE((SELECT json_object_agg(tipo, n) FROM (SELECT tipo, count(DISTINCT (armadilha_id, ciclo_id)) n FROM o WHERE tipo IS NOT NULL GROUP BY 1) x), '{}'),
	    'distritos', COALESCE((SELECT json_agg(x) FROM (SELECT distrito_id id, ds nome, count(*) armadilhas, count(*) FILTER (WHERE reincidente) reincidentes,
	       sum(ocorrencias) ocorrencias, sum(palhetas) palhetas, round(100.0 * sum(ocorrencias) / NULLIF(sum(palhetas), 0), 1) taxa, round(100.0 * count(*) FILTER (WHERE reincidente) / count(*), 1) pct FROM base GROUP BY 1, 2) x), '[]'),
	    'bairros', COALESCE((SELECT json_agg(x) FROM (SELECT bairro_id id, bairro nome, distrito_id, ds distrito, count(*) armadilhas, count(*) FILTER (WHERE reincidente) reincidentes,
	       sum(ocorrencias) ocorrencias, sum(palhetas) palhetas, round(100.0 * sum(ocorrencias) / NULLIF(sum(palhetas), 0), 1) taxa, round(100.0 * count(*) FILTER (WHERE reincidente) / count(*), 1) pct FROM base GROUP BY 1, 2, 3, 4) x), '[]'),
	    'demais', COALESCE((SELECT json_agg(json_build_object('id', x.armadilha_id, 'codigo', x.codigo, 'bairro_id', d.bairro_id,
	       'lat', round(ST_Y(x.geom)::numeric, 6), 'lon', round(ST_X(x.geom)::numeric, 6), 'total', d.ocorrencias))
	       FROM base d JOIN vig.armadilha_atual x ON x.armadilha_id = d.armadilha_id WHERE NOT d.reincidente AND x.geom IS NOT NULL), '[]'),
	    'pontos', COALESCE((SELECT json_agg(p ORDER BY p.total DESC, p.ds, p.bairro, p.codigo) FROM p), '[]'))::text`,
		c.ciclo, c.janela, c.tipos, c.minimo, limiteDistritos(sessaoDe(r)))
}
