package main

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

type consultaOcorrencias struct {
	ciclo  *int
	janela int
	minimo int
	tipos  []string
}

// lerConsultaOcorrencias aplica o padrão de 3 ou mais ocorrências em 12 ciclos, com todos os tipos.
func lerConsultaOcorrencias(q url.Values) (consultaOcorrencias, error) {
	c := consultaOcorrencias{janela: 12, minimo: 3, tipos: []string{"sem_acesso", "extraviada", "recuperada"}}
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
			if t != "sem_acesso" && t != "extraviada" && t != "recuperada" {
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
	    SELECT g.armadilha_id, g.ciclo_id, g.ano, g.ciclo,
	           CASE WHEN g.motivo_fora IN ('recuperada_com_contagem', 'recuperada_sem_contagem') THEN 'recuperada'
	                WHEN g.motivo_fora IN ('sem_acesso', 'extraviada') THEN g.motivo_fora END tipo
	    FROM gold.ovt_palheta_ciclo g JOIN u ON u.id = g.ciclo_id
	  ), f AS (
	    SELECT DISTINCT ON (armadilha_id, ciclo_id) * FROM o WHERE tipo = ANY($3::text[]) ORDER BY armadilha_id, ciclo_id, tipo
	  ), t AS (
	    SELECT armadilha_id, count(*) total,
	           count(*) FILTER (WHERE tipo = 'sem_acesso') sem_acesso, count(*) FILTER (WHERE tipo = 'extraviada') extraviada,
	           count(*) FILTER (WHERE tipo = 'recuperada') recuperada,
	           json_agg(json_build_object('ciclo_id', ciclo_id, 'ano', ano, 'ciclo', ciclo, 'tipo', tipo) ORDER BY ano DESC, ciclo DESC) historico
	    FROM f GROUP BY 1 HAVING count(*) >= $4::int
	  ), p AS (
	    SELECT x.armadilha_id id, x.codigo, d.nome ds, COALESCE(b.nome_exibicao, initcap(b.nome)) bairro, x.endereco, x.numero, x.quarteirao,
	           round(ST_Y(x.geom)::numeric, 6) lat, round(ST_X(x.geom)::numeric, 6) lon,
	           t.total, t.sem_acesso, t.extraviada, t.recuperada, t.historico
	    FROM t JOIN vig.armadilha_atual x ON x.armadilha_id = t.armadilha_id
	    LEFT JOIN LATERAL (SELECT g.bairro_id FROM gold.ovt_palheta_ciclo g WHERE g.armadilha_id = t.armadilha_id AND g.bairro_id IS NOT NULL ORDER BY g.ano DESC, g.ciclo DESC LIMIT 1) ub ON true
	    LEFT JOIN ref.bairro b ON b.id = COALESCE(ub.bairro_id, x.bairro_id)
	    LEFT JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
	  )
	  SELECT json_build_object(
	    'ciclos', COALESCE((SELECT json_agg(json_build_object('id', id, 'ano', ano, 'numero', numero) ORDER BY ano, numero) FROM u), '[]'),
	    'armadilhas', (SELECT count(DISTINCT armadilha_id) FROM o),
	    'ocorrencias', (SELECT count(*) FROM f),
	    'pontos', COALESCE((SELECT json_agg(p ORDER BY p.total DESC, p.ds, p.bairro, p.codigo) FROM p), '[]'))::text`,
		c.ciclo, c.janela, c.tipos, c.minimo)
}
