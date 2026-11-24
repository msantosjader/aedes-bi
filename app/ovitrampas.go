package main

import (
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// lerUnidadeOvt valida a unidade da série. O município usa o próprio código IBGE.
func lerUnidadeOvt(q url.Values) (string, int, error) {
	nivel := q.Get("nivel")
	if nivel == "" || nivel == "municipio" {
		return "municipio", 2611606, nil
	}
	if nivel != "hexagono" && nivel != "bairro" && nivel != "distrito" {
		return "", 0, errors.New("nível inválido")
	}
	id, err := strconv.Atoi(q.Get("id"))
	if err != nil || id <= 0 {
		return "", 0, errors.New("unidade inválida")
	}
	return nivel, id, nil
}

func lerCalorOvt(q url.Values) (ciclo *int, distrito *int, err error) {
	for chave, destino := range map[string]**int{"ciclo": &ciclo, "distrito": &distrito} {
		if s := q.Get(chave); s != "" {
			v, e := strconv.Atoi(s)
			if e != nil || v <= 0 {
				return nil, nil, errors.New(chave + " inválido")
			}
			*destino = &v
		}
	}
	return ciclo, distrito, nil
}

// ovitrampasSerie compara a unidade com Recife em todos os ciclos. Ciclo sem palheta fica vazio.
// tabelaIndices escolhe só entre duas fontes fixas. O padrão é o indicador oficial, sem recuperadas (D20).
func tabelaIndices(q url.Values) string {
	if q.Get("recuperadas") == "1" {
		return "gold.v_ovt_territorio_com_recuperadas"
	}
	return "gold.ovt_territorio_ciclo"
}

func (a *App) ovitrampasSerie(w http.ResponseWriter, r *http.Request) {
	nivel, id, err := lerUnidadeOvt(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `SELECT COALESCE(json_agg(json_build_object('id', m.ciclo_id, 'ano', m.ano, 'ciclo', m.ciclo,
	    'ido', u.ido, 'idv', u.idv, 'ipo', u.ipo, 'cobertura', u.cobertura, 'n', u.examinadas, 'palhetas', u.palhetas, 'positivas', u.positivas, 'ovos', u.ovos,
	    'm_ido', m.ido, 'm_idv', m.idv, 'm_ipo', m.ipo, 'm_cobertura', m.cobertura) ORDER BY m.ano, m.ciclo), '[]')::text
	  FROM `+tabelaIndices(r.URL.Query())+` m
	  LEFT JOIN `+tabelaIndices(r.URL.Query())+` u ON u.ciclo_id = m.ciclo_id AND u.nivel = $1::text AND u.territorio_id = $2::int
	  WHERE m.nivel = 'municipio'`, nivel, id)
}

var codigoOvt = regexp.MustCompile(`^[A-Z]{3}[0-9]{4}$`)

// ovitrampaPonto devolve todos os ciclos de uma armadilha. Ciclo sem palheta ou sem leitura não vira zero.
func (a *App) ovitrampaPonto(w http.ResponseWriter, r *http.Request) {
	codigo := r.PathValue("codigo")
	if !codigoOvt.MatchString(codigo) {
		erro(w, 400, "código de ovitrampa inválido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var s string
	err := a.db.QueryRow(ctx, `WITH x AS (
	    SELECT o.armadilha_id, o.codigo, o.ativa, o.bairro_id, v.endereco, v.numero, v.quarteirao, v.geom
	    FROM vig.armadilha_atual o LEFT JOIN vig.local_versao v ON v.local_id = o.local_id AND v.vigente
	    WHERE o.codigo = $1)
	  SELECT json_build_object('codigo', x.codigo, 'ativa', x.ativa, 'endereco', x.endereco, 'numero', x.numero, 'quarteirao', x.quarteirao,
	    'bairro', COALESCE(b.nome_exibicao, initcap(b.nome)), 'distrito', d.nome,
	    'lat', round(ST_Y(x.geom)::numeric, 6), 'lon', round(ST_X(x.geom)::numeric, 6),
	    'ciclos', (SELECT COALESCE(json_agg(json_build_object('id', m.ciclo_id, 'ano', m.ano, 'ciclo', m.ciclo, 'data_coleta', g.data_coleta,
	        'estado', COALESCE(g.motivo_fora, CASE WHEN g.palheta_id IS NULL THEN 'sem_palheta' ELSE 'lida' END),
	        'ovos', g.n_ovos, 'examinada', COALESCE(g.examinada, false), 'positiva', COALESCE(g.positiva, false),
	        'recuperada', COALESCE(g.recuperada, false), 'media_bairro', t.idv) ORDER BY m.ano, m.ciclo), '[]'::json)
	      FROM gold.ovt_territorio_ciclo m
	      LEFT JOIN gold.ovt_palheta_ciclo g ON g.ciclo_id = m.ciclo_id AND g.armadilha_id = x.armadilha_id
	      LEFT JOIN gold.ovt_territorio_ciclo t ON t.ciclo_id = m.ciclo_id AND t.nivel = 'bairro' AND t.territorio_id = COALESCE(g.bairro_id, x.bairro_id)
	      WHERE m.nivel = 'municipio'))::text
	  FROM x JOIN ref.bairro b ON b.id = x.bairro_id JOIN ref.distrito_sanitario d ON d.id = b.distrito_id`, codigo).Scan(&s)
	if errors.Is(err, pgx.ErrNoRows) {
		erro(w, http.StatusNotFound, "ovitrampa não encontrada")
		return
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Write([]byte(s))
}

// ovitrampasCalor monta a matriz bairro x ciclo dos últimos 24 ciclos até o ciclo escolhido.
func (a *App) ovitrampasCalor(w http.ResponseWriter, r *http.Request) {
	ciclo, distrito, err := lerCalorOvt(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `WITH todos AS (
	    SELECT c.id, c.ano, c.numero FROM vig.ciclo c WHERE c.id IN (SELECT ciclo_id FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio')
	  ), alvo AS (SELECT * FROM todos WHERE $1::int IS NULL OR id = $1::int ORDER BY ano DESC, numero DESC LIMIT 1),
	  c AS (SELECT t.* FROM todos t, alvo WHERE (t.ano, t.numero) <= (alvo.ano, alvo.numero) ORDER BY t.ano DESC, t.numero DESC LIMIT 24),
	  b AS (SELECT b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, b.distrito_id, d.nome distrito
	        FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
	        WHERE b.municipio_ibge = '2611606' AND ($2::int IS NULL OR b.distrito_id = $2::int)),
	  l AS (SELECT b.id, json_build_object('id', b.id, 'nome', b.nome, 'distrito_id', b.distrito_id, 'distrito', b.distrito,
	          'ido', json_agg(t.ido ORDER BY c.ano, c.numero), 'idv', json_agg(t.idv ORDER BY c.ano, c.numero),
	          'ipo', json_agg(t.ipo ORDER BY c.ano, c.numero), 'cobertura', json_agg(t.cobertura ORDER BY c.ano, c.numero),
	          'n', json_agg(t.examinadas ORDER BY c.ano, c.numero)) j
	        FROM b CROSS JOIN c
	        LEFT JOIN `+tabelaIndices(r.URL.Query())+` t ON t.nivel = 'bairro' AND t.territorio_id = b.id AND t.ciclo_id = c.id
	        GROUP BY b.id, b.nome, b.distrito_id, b.distrito)
	  SELECT json_build_object('ciclos', (SELECT json_agg(json_build_object('id', id, 'ano', ano, 'numero', numero) ORDER BY ano, numero) FROM c),
	    'bairros', COALESCE((SELECT json_agg(j) FROM l), '[]'))::text`, ciclo, distrito)
}
