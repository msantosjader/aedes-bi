package main

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
)

type consultaVigilancia struct {
	ciclo *int
	nivel string
}

func lerConsultaVigilancia(q url.Values) (consultaVigilancia, error) {
	c := consultaVigilancia{nivel: "bairro"}
	if s := q.Get("ciclo"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil || v <= 0 {
			return c, errors.New("ciclo inválido")
		}
		c.ciclo = &v
	}
	if s := q.Get("nivel"); s != "" {
		if s != "hexagono" && s != "bairro" && s != "distrito" {
			return c, errors.New("nível inválido")
		}
		c.nivel = s
	}
	return c, nil
}

const cicloVigilancia = `alvo AS (
    SELECT c.id, c.ano, c.numero, c.instalacao_prevista, c.coleta_prevista, c.versao_publicada
    FROM vig.ciclo c
    WHERE c.id IN (SELECT ciclo_id FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio')
      AND ($1::int IS NULL OR c.id = $1::int)
    ORDER BY c.ano DESC, c.numero DESC LIMIT 1
  )`

const nomesVigilancia = `nomes AS (
    SELECT 'bairro' nivel, b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, d.nome distrito
    FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id WHERE b.municipio_ibge = '2611606'
    UNION ALL SELECT 'distrito', d.id, d.nome, d.nome FROM ref.distrito_sanitario d WHERE d.municipio_ibge = '2611606'
  )`

// vigilanciaResumo responde à pergunta da Visão Geral: onde a infestação sobe e onde agir neste ciclo.
func (a *App) vigilanciaResumo(w http.ResponseWriter, r *http.Request) {
	c, err := lerConsultaVigilancia(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, `WITH `+cicloVigilancia+`, `+nomesVigilancia+`,
	  s AS (SELECT * FROM gold.v_ovt_situacao),
	  m AS (SELECT s.* FROM s JOIN alvo ON alvo.id = s.ciclo_id WHERE s.nivel = 'municipio'),
	  u AS (SELECT s.*, n.nome, n.distrito FROM s JOIN alvo ON alvo.id = s.ciclo_id
	        JOIN nomes n ON n.nivel = s.nivel AND n.id = s.territorio_id WHERE s.nivel IN ('bairro', 'distrito')),
	  ctx AS (SELECT x.* FROM gold.ovt_contexto_ciclo x JOIN alvo ON alvo.id = x.ciclo_id WHERE x.nivel = 'municipio'),
	  ciclos AS (SELECT c.id, c.ano, c.numero, c.coleta_prevista FROM vig.ciclo c
	             WHERE c.id IN (SELECT ciclo_id FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio'))
	  SELECT json_build_object(
	    'ciclo', (SELECT json_build_object('id', id, 'ano', ano, 'numero', numero, 'instalacao', instalacao_prevista, 'coleta', coleta_prevista, 'versao', versao_publicada) FROM alvo),
	    'ciclos', (SELECT json_agg(json_build_object('id', id, 'ano', ano, 'numero', numero) ORDER BY ano, numero) FROM ciclos),
	    'ultimo_ciclo', (SELECT id FROM ciclos ORDER BY ano DESC, numero DESC LIMIT 1),
	    'dificuldades', COALESCE((SELECT json_agg(x ORDER BY x.sem_acesso + x.extraviadas DESC, x.nome) FROM (
	      SELECT COALESCE(b.nome_exibicao, initcap(b.nome)) nome, d.nome distrito, t.sem_acesso, t.extraviadas, t.palhetas
	      FROM gold.ovt_territorio_ciclo t JOIN alvo ON alvo.id = t.ciclo_id
	      JOIN ref.bairro b ON b.id = t.territorio_id JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
	      WHERE t.nivel = 'bairro' AND t.sem_acesso + t.extraviadas > 0
	      ORDER BY t.sem_acesso + t.extraviadas DESC, nome LIMIT 3) x), '[]'),
	    'municipio', (SELECT json_build_object('ido', ido, 'ido_anterior', ido_anterior, 'ido_ano_anterior', ido_ano_anterior, 'variacao_pct', variacao_pct,
	       'variacao_ano_pct', variacao_ano_pct, 'ipo', ipo, 'idv', idv, 'cobertura', cobertura, 'palhetas', palhetas, 'examinadas', examinadas, 'positivas', positivas, 'ovos', ovos,
	       'recuperadas', recuperadas_com_contagem + recuperadas_sem_contagem, 'recuperadas_com_contagem', recuperadas_com_contagem,
	       'sem_acesso', sem_acesso, 'extraviadas', extraviadas, 'sem_informacao', sem_informacao) FROM m),
	    'cobertura_anterior', (SELECT s.cobertura FROM s JOIN m ON s.nivel = 'municipio' AND s.territorio_id = m.territorio_id
	       WHERE (s.ano, s.ciclo) < (m.ano, m.ciclo) ORDER BY s.ano DESC, s.ciclo DESC LIMIT 1),
	    'serie', (SELECT json_agg(x ORDER BY x.ano, x.ciclo) FROM (
	       SELECT s.ciclo_id id, s.ano, s.ciclo, s.ido, s.examinadas FROM s JOIN alvo c ON (s.ano, s.ciclo) <= (c.ano, c.numero)
	       WHERE s.nivel = 'municipio' ORDER BY s.ano DESC, s.ciclo DESC LIMIT 30) x),
	    'contagem', (SELECT json_build_object(
	       'bairros', count(*) FILTER (WHERE nivel = 'bairro'),
	       'sustentada', count(*) FILTER (WHERE nivel = 'bairro' AND situacao = 'sustentada'),
	       'atencao', count(*) FILTER (WHERE nivel = 'bairro' AND situacao = 'atencao'),
	       'amostra_baixa', count(*) FILTER (WHERE nivel = 'bairro' AND situacao IN ('amostra_baixa', 'sem_base')),
	       'sem_armadilha', (SELECT count(*) FROM ref.bairro b WHERE b.municipio_ibge = '2611606') - count(*) FILTER (WHERE nivel = 'bairro')) FROM u),
	    'prioridades', COALESCE((SELECT json_agg(json_build_object('id', territorio_id, 'nome', nome, 'distrito', distrito, 'distrito_id', distrito_id, 'situacao', situacao,
	       'ido', ido, 'media_6', round(media_6, 1), 'acima_media_pct', acima_media_pct, 'variacao_pct', variacao_pct, 'examinadas', examinadas)
	       ORDER BY situacao = 'sustentada' DESC, acima_media_pct DESC, nome) FROM u WHERE nivel = 'bairro' AND situacao IN ('sustentada', 'atencao')), '[]'),
	    'distritos', COALESCE((SELECT json_agg(json_build_object('id', territorio_id, 'nome', nome, 'situacao', situacao, 'ido', ido, 'variacao_pct', variacao_pct,
	       'acima_media_pct', acima_media_pct, 'cobertura', cobertura, 'examinadas', examinadas) ORDER BY ido DESC NULLS LAST) FROM u WHERE nivel = 'distrito'), '[]'),
	    'contexto', (SELECT json_build_object('chuva_mm', chuva_mm, 'tmed_c', tmed_c, 'horas_agua_dia', horas_agua_dia, 'janela_dias', janela_dias, 'com_abastecimento', com_abastecimento) FROM ctx)
	  )::text`, c.ciclo)
}

// vigilanciaTerritorios entrega o IDO do ciclo por unidade. Sem armadilha não vem na lista, para não virar zero.
func (a *App) vigilanciaTerritorios(w http.ResponseWriter, r *http.Request) {
	c, err := lerConsultaVigilancia(r.URL.Query())
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	// A situação do bairro continua sendo a oficial. O cenário muda só os valores exibidos.
	f, juncao := "s", ""
	if r.URL.Query().Get("recuperadas") == "1" {
		f, juncao = "x", "LEFT JOIN gold.v_ovt_territorio_com_recuperadas x ON x.ciclo_id = s.ciclo_id AND x.nivel = s.nivel AND x.territorio_id = s.territorio_id"
	}
	a.jsonSQL(w, r, `WITH `+cicloVigilancia+`, `+nomesVigilancia+`
	  SELECT json_build_object('nivel', $2::text, 'ciclo', (SELECT id FROM alvo), 'valores', COALESCE(json_object_agg(s.territorio_id::text,
	    json_build_object('ido', `+f+`.ido, 'idv', `+f+`.idv, 'ipo', `+f+`.ipo, 'cobertura', `+f+`.cobertura, 'n', `+f+`.examinadas, 'palhetas', s.palhetas,
	      'situacao', s.situacao, 'variacao_pct', s.variacao_pct, 'nome', n.nome, 'distrito', n.distrito, 'distrito_id', s.distrito_id))
	    FILTER (WHERE s.territorio_id IS NOT NULL), '{}'))::text
	  FROM alvo LEFT JOIN gold.v_ovt_situacao s ON s.ciclo_id = alvo.id AND s.nivel = $2::text
	  LEFT JOIN nomes n ON n.nivel = s.nivel AND n.id = s.territorio_id `+juncao, c.ciclo, c.nivel)
}
