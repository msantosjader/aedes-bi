package main

import (
	"errors"
	"net/http"
	"strconv"
)

const pontosEdl = `p AS (
    SELECT e.id, e.categoria, COALESCE(e.quantidade_atual, 0) q, e.bairro_id, e.distrito_id, v.geom, v.confianca, h.celula_id
    FROM vig.edl_ponto e
    JOIN vig.edl_instalacao i ON i.edl_ponto_id = e.id AND i.fim IS NULL
    JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
    LEFT JOIN gold.v_edl_ponto_hexagono h ON h.local_id = i.local_id
    WHERE e.ativa AND e.municipio_ibge = '2611606'
  )`

// lerRaioEdl aceita de 50 m a 1 km. O padrão é a referência de ação da Nota Técnica nº 3/2025.
func lerRaioEdl(s string) (int, error) {
	if s == "" {
		return 200, nil
	}
	v, err := strconv.Atoi(s)
	if err != nil || v < 50 || v > 1000 {
		return 0, errors.New("raio inválido")
	}
	return v, nil
}

// edlResumo mostra onde estão as EDLs. A distância de 200 m indica proximidade, e não eficácia.
func (a *App) edlResumo(w http.ResponseWriter, r *http.Request) {
	raio, err := lerRaioEdl(r.URL.Query().Get("raio"))
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "no-store") // O prazo de manutenção pode mudar em Configurações.
	a.jsonSQL(w, r, `WITH `+pontosEdl+`,
	  o AS (
	    SELECT x.armadilha_id, x.geom, COALESCE(u.distrito_id, x.distrito_id) distrito_id, COALESCE(u.bairro_id, x.bairro_id) bairro_id
	    FROM vig.armadilha_atual x
	    LEFT JOIN LATERAL (SELECT g.distrito_id, g.bairro_id FROM gold.ovt_palheta_ciclo g WHERE g.armadilha_id = x.armadilha_id ORDER BY g.ano DESC, g.ciclo DESC LIMIT 1) u ON true
	    WHERE x.ativa AND x.geom IS NOT NULL AND x.municipio_ibge = '2611606'
	  ),
	  perto AS (
	    SELECT o.*, EXISTS (SELECT 1 FROM vig.local_versao v JOIN vig.edl_instalacao i ON i.local_id = v.local_id AND i.fim IS NULL
	      JOIN vig.edl_ponto e ON e.id = i.edl_ponto_id AND e.ativa
	      WHERE v.vigente AND v.geom && ST_Expand(o.geom, $1::float8 / 105000) AND ST_DWithin(v.geom::geography, o.geom::geography, $1::float8)) perto FROM o
	  ),
	  ds AS (
	    SELECT d.id, d.nome, d.area_km2, (SELECT count(*) FROM p WHERE p.distrito_id = d.id) pontos,
	      (SELECT COALESCE(sum(q), 0) FROM p WHERE p.distrito_id = d.id) edls,
	      (SELECT count(*) FROM p WHERE p.distrito_id = d.id AND p.geom IS NULL) sem_posicao,
	      (SELECT count(*) FROM perto x WHERE x.distrito_id = d.id) ovt,
	      (SELECT count(*) FROM perto x WHERE x.distrito_id = d.id AND x.perto) ovt_perto
	    FROM ref.distrito_sanitario d WHERE d.municipio_ibge = '2611606'
	  ),
	  ultimo AS (SELECT ciclo_id, ano, ciclo FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio' ORDER BY ano DESC, ciclo DESC LIMIT 1),
	  pri AS (
	    SELECT s.territorio_id id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, d.nome distrito, s.situacao, s.ido, s.acima_media_pct,
	      (SELECT count(*) FROM p WHERE p.bairro_id = s.territorio_id) pontos,
	      (SELECT COALESCE(sum(q), 0) FROM p WHERE p.bairro_id = s.territorio_id) edls,
	      (SELECT count(*) FROM perto x WHERE x.bairro_id = s.territorio_id) ovt,
	      (SELECT count(*) FROM perto x WHERE x.bairro_id = s.territorio_id AND x.perto) ovt_perto
	    FROM gold.v_ovt_situacao s JOIN ultimo u ON u.ciclo_id = s.ciclo_id
	    JOIN ref.bairro b ON b.id = s.territorio_id JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
	    WHERE s.nivel = 'bairro' AND s.situacao IN ('sustentada', 'atencao')
	  )
	  SELECT json_build_object(
	    'raio', $1::int, 'pontos', (SELECT count(*) FROM p), 'edls', (SELECT COALESCE(sum(q), 0) FROM p),
	    'sem_posicao', (SELECT count(*) FROM p WHERE geom IS NULL), 'baixa_confianca', (SELECT count(*) FROM p WHERE confianca = 'baixa'),
	    'area_km2', (SELECT sum(area_km2) FROM ds), 'ovt', (SELECT count(*) FROM perto), 'ovt_perto', (SELECT count(*) FROM perto WHERE perto),
	    'bairros', (SELECT count(*) FROM ref.bairro WHERE municipio_ibge = '2611606'),
	    'bairros_sem_edl', (SELECT count(*) FROM ref.bairro b WHERE b.municipio_ibge = '2611606' AND NOT EXISTS (SELECT 1 FROM p WHERE p.bairro_id = b.id)),
	    'manutencao', (SELECT json_build_object('prazo_dias', c.prazo,
	       'sem_registro', count(*) FILTER (WHERE o.edl_ponto_id IS NOT NULL AND o.ultima_manutencao IS NULL), 'com_registro', count(o.ultima_manutencao),
	       'em_dia', CASE WHEN c.prazo IS NOT NULL THEN count(*) FILTER (WHERE o.ultima_manutencao + c.prazo >= current_date) END,
	       'atrasada', CASE WHEN c.prazo IS NOT NULL THEN count(*) FILTER (WHERE o.ultima_manutencao + c.prazo < current_date) END)
	       FROM (SELECT `+sqlPrazoEdlAtivo+` prazo) c LEFT JOIN vig.edl_ponto_operacao o ON true GROUP BY c.prazo),
	    'categorias', (SELECT json_agg(x ORDER BY x.edls DESC) FROM (SELECT categoria, count(*) pontos, sum(q) edls FROM p GROUP BY 1) x),
	    'distritos', (SELECT json_agg(json_build_object('id', id, 'nome', nome, 'area_km2', round(area_km2::numeric, 2), 'pontos', pontos, 'edls', edls, 'sem_posicao', sem_posicao,
	       'densidade', round((edls / NULLIF(area_km2, 0))::numeric, 1), 'ovt', ovt, 'ovt_perto', ovt_perto) ORDER BY edls / NULLIF(area_km2, 0) DESC) FROM ds),
	    'ciclo', (SELECT json_build_object('ano', ano, 'numero', ciclo) FROM ultimo),
	    'prioridades', COALESCE((SELECT json_agg(pri ORDER BY (ovt_perto::float / NULLIF(ovt, 0)) NULLS FIRST, nome) FROM pri), '[]')
	  )::text`, raio)
}

// edlTerritorios entrega EDLs por km². Território sem EDL vem com zero, porque o cadastro é conhecido.
func (a *App) edlTerritorios(w http.ResponseWriter, r *http.Request) {
	c, err := lerConsultaVigilancia(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	var unidades, chave string
	switch c.nivel {
	case "hexagono":
		unidades, chave = `SELECT g.id, NULL::text nome, NULL::text distrito, g.area_km2 FROM ref.grade_chuva g WHERE g.municipio_ibge = '2611606'`, "celula_id"
	case "distrito":
		unidades, chave = `SELECT d.id, d.nome, d.nome distrito, d.area_km2 FROM ref.distrito_sanitario d WHERE d.municipio_ibge = '2611606'`, "distrito_id"
	default:
		unidades, chave = `SELECT b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, d.nome distrito, b.area_km2 FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id WHERE b.municipio_ibge = '2611606'`, "bairro_id"
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `WITH `+pontosEdl+`, u AS (`+unidades+`), s AS (SELECT `+chave+` id, count(*) pontos, sum(q) edls FROM p WHERE `+chave+` IS NOT NULL GROUP BY 1)
	  SELECT json_build_object('nivel', $1::text, 'valores', COALESCE(json_object_agg(u.id::text, json_build_object('valor', round((COALESCE(s.edls, 0) / NULLIF(u.area_km2, 0))::numeric, 1),
	    'pontos', COALESCE(s.pontos, 0), 'edls', COALESCE(s.edls, 0), 'nome', u.nome, 'distrito', u.distrito)), '{}'))::text
	  FROM u LEFT JOIN s ON s.id = u.id`, c.nivel)
}

// hexagonosNomes identifica cada hexágono pelo código fixo e pelo bairro com maior fração da área.
// O segundo bairro aparece quando cobre ao menos 30% do hexágono.
func (a *App) hexagonosNomes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=3600")
	a.jsonSQL(w, r, `WITH o AS (
	    SELECT h.celula_id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, h.fracao,
	           row_number() OVER (PARTITION BY h.celula_id ORDER BY h.fracao DESC, b.id) n
	    FROM ref.hexagono_bairro h JOIN ref.bairro b ON b.id = h.bairro_id)
	  SELECT COALESCE(json_object_agg(g.id::text, 'Hexágono ' || g.id || COALESCE(' · ' || p.nome ||
	    CASE WHEN s.fracao >= 0.3 THEN ' / ' || s.nome ELSE '' END, '')), '{}')::text
	  FROM ref.grade_chuva g
	  LEFT JOIN o p ON p.celula_id = g.id AND p.n = 1
	  LEFT JOIN o s ON s.celula_id = g.id AND s.n = 2
	  WHERE g.municipio_ibge = '2611606'`)
}

// edlProximidade compara ovos perto e longe das EDLs atuais. É associação descritiva: faltam datas de instalação.
// A distância é calculada em UTM 25S contra um único multiponto, o que evita comparar cada par em geografia.
func (a *App) edlProximidade(w http.ResponseWriter, r *http.Request) {
	raio, err := lerRaioEdl(r.URL.Query().Get("raio"))
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=300")
	a.jsonSQL(w, r, `WITH p AS MATERIALIZED (
	    SELECT ST_Collect(DISTINCT ST_Transform(v.geom, 31985)) g FROM vig.edl_ponto e
	    JOIN vig.edl_instalacao i ON i.edl_ponto_id = e.id AND i.fim IS NULL
	    JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
	    WHERE e.ativa AND e.municipio_ibge = '2611606' AND v.geom IS NOT NULL),
	  l AS MATERIALIZED (SELECT DISTINCT ON (i.armadilha_id) i.armadilha_id, ST_Transform(lv.geom, 31985) geom
	        FROM vig.armadilha_instalacao i JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
	        WHERE lv.geom IS NOT NULL ORDER BY i.armadilha_id, i.id DESC),
	  x AS (SELECT l.armadilha_id, ST_DWithin(l.geom, p.g, $1::float8) perto FROM l, p),
	  c AS (SELECT DISTINCT ano, ciclo FROM gold.ovt_palheta_ciclo ORDER BY ano DESC, ciclo DESC LIMIT 24),
	  s AS (SELECT g.ano, g.ciclo, x.perto, count(*) n,
	               percentile_cont(0.25) WITHIN GROUP (ORDER BY g.ovos_indicador) p25,
	               percentile_cont(0.5) WITHIN GROUP (ORDER BY g.ovos_indicador) mediana,
	               percentile_cont(0.75) WITHIN GROUP (ORDER BY g.ovos_indicador) p75
	        FROM gold.ovt_palheta_ciclo g JOIN c ON c.ano = g.ano AND c.ciclo = g.ciclo JOIN x USING (armadilha_id)
	        WHERE g.examinada GROUP BY 1, 2, 3)
	  SELECT json_build_object('raio', $1::int, 'serie', COALESCE(json_agg(s ORDER BY ano, ciclo, perto), '[]'))::text FROM s`, raio)
}
