package main

import "net/http"

func (a *App) filasCarga(w http.ResponseWriter, r *http.Request) {
	a.jsonSQL(w, r, `WITH fontes(fonte, chave, por_rodada) AS (VALUES
	  ('apac', 'apac_diaria_ultima', 1), ('openmeteo', 'clima_diario_ultima', 0),
	  ('compesa', 'compesa_diaria_ultima', 4), ('infodengue', 'infodengue_diaria_ultima', 10)),
	h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date d),
	f AS (SELECT fonte, count(*) FILTER (WHERE status='pendente') pendentes,
	  count(*) FILTER (WHERE status='rodando') rodando, count(*) FILTER (WHERE status='concluido') concluidos,
	  count(*) FILTER (WHERE status='falha') falhas, count(*) FILTER (WHERE status='cancelado') cancelados,
	  count(*) FILTER (WHERE status='concluido' AND (finalizado_em AT TIME ZONE 'America/Recife')::date=(SELECT d FROM h)) feitos_hoje,
	  COALESCE(sum(custo) FILTER (WHERE status IN ('pendente','rodando')),0) custo_pendente
	  FROM ops.fila_carga GROUP BY fonte)
	SELECT COALESCE(json_agg(json_build_object(
	  'fonte', x.fonte, 'pendentes', COALESCE(f.pendentes,0), 'rodando', COALESCE(f.rodando,0),
	  'concluidos', COALESCE(f.concluidos,0), 'falhas', COALESCE(f.falhas,0), 'cancelados', COALESCE(f.cancelados,0),
	  'feitos_hoje', COALESCE(f.feitos_hoje,0), 'custo_pendente', COALESCE(f.custo_pendente,0),
	  'por_rodada', x.por_rodada, 'diaria_hoje', COALESCE((SELECT valor=(SELECT d::text FROM h) FROM ops.configuracao WHERE chave=x.chave),false),
	  'pausa', CASE WHEN x.fonte = 'compesa' THEN (SELECT valor FROM ops.configuracao WHERE chave = 'compesa_fila_pausa') END,
	  'aviso', (SELECT mensagem FROM ops.fila_carga z WHERE z.fonte=x.fonte AND z.status IN ('pendente','falha') AND z.mensagem IS NOT NULL ORDER BY z.id DESC LIMIT 1)
	) ORDER BY x.fonte), '[]')::text FROM fontes x LEFT JOIN f USING(fonte)`)
}

func (a *App) acaoFilaCarga(w http.ResponseWriter, r *http.Request) {
	fonte, acao := r.PathValue("fonte"), r.PathValue("acao")
	if fonte != "apac" && fonte != "openmeteo" && fonte != "compesa" && fonte != "infodengue" {
		erro(w, 404, "fonte desconhecida")
		return
	}
	var sql string
	switch acao {
	case "cancelar":
		sql = `UPDATE ops.fila_carga SET status='cancelado', finalizado_em=now() WHERE fonte=$1 AND status='pendente'`
	case "retomar":
		sql = `UPDATE ops.fila_carga SET status='pendente', tentativas=0, mensagem=NULL, finalizado_em=NULL WHERE fonte=$1 AND status IN ('falha','cancelado')`
	default:
		erro(w, 404, "ação desconhecida")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	if _, err := a.db.Exec(ctx, sql, fonte); err != nil {
		erroDB(w, err)
		return
	}
	if fonte == "compesa" && acao == "retomar" {
		if _, err := a.db.Exec(ctx, `DELETE FROM ops.configuracao WHERE chave = 'compesa_fila_pausa'`); err != nil {
			erroDB(w, err)
			return
		}
	}
	w.WriteHeader(204)
}

func (a *App) filaClima(w http.ResponseWriter, r *http.Request) {
	a.jsonSQL(w, r, `WITH h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date d),
	  f AS (SELECT status, count(*)::int n, COALESCE(sum(custo), 0) custo FROM ops.fila_clima GROUP BY 1),
	  l AS (SELECT (SELECT valor::numeric FROM ops.configuracao WHERE chave='openmeteo_limite_dia') dia),
	  u AS (SELECT COALESCE(sum(chamadas), 0) n FROM ops.api_consumo, h WHERE fonte='openmeteo' AND (em AT TIME ZONE 'America/Recife')::date = h.d),
	  rec AS (SELECT count(*) * 31.0 / 14 n FROM ref.ponto_clima p JOIN ref.fonte_municipio x ON x.municipio_ibge = p.municipio_ibge
	          WHERE x.fonte_id = 'openmeteo' AND x.ativo),
	  pend AS (SELECT COALESCE(sum(custo), 0) c FROM f WHERE status IN ('pendente', 'rodando'))
	  SELECT json_build_object(
	    'pendentes', COALESCE((SELECT sum(n) FROM f WHERE status IN ('pendente', 'rodando')), 0),
	    'concluidos', COALESCE((SELECT n FROM f WHERE status = 'concluido'), 0),
	    'falhas', COALESCE((SELECT n FROM f WHERE status = 'falha'), 0),
	    'chamadas_pendentes', round((SELECT c FROM pend)),
	    'consumo_hoje', round((SELECT n FROM u)), 'limite_dia', (SELECT dia FROM l), 'recorrente_dia', round((SELECT n FROM rec)),
	    'dias_estimados', GREATEST(ceil((SELECT c FROM pend) / GREATEST((SELECT dia FROM l) - (SELECT n FROM rec), 1)),
	      ceil(COALESCE((SELECT sum(n) FROM f WHERE status IN ('pendente','rodando')), 0)::numeric / 24)),
	    'diaria_hoje', (SELECT valor FROM ops.configuracao WHERE chave = 'clima_diario_ultima') = (SELECT d::text FROM h),
	    'aviso', (SELECT mensagem FROM ops.fila_clima WHERE status = 'pendente' AND mensagem IS NOT NULL ORDER BY id DESC LIMIT 1))::text`)
}

func (a *App) cancelarFilaClima(w http.ResponseWriter, r *http.Request) {
	ctx, c := ctxCurto(r)
	defer c()
	if _, err := a.db.Exec(ctx, `UPDATE ops.fila_clima SET status='cancelado', finalizado_em=now() WHERE status='pendente'`); err != nil {
		erroDB(w, err)
		return
	}
	w.WriteHeader(204)
}

// blocosFila mostra bloco a bloco o que já foi coletado e o que falta. É só leitura.
func (a *App) blocosFila(w http.ResponseWriter, r *http.Request) {
	fonte := r.PathValue("fonte")
	if fonte != "apac" && fonte != "openmeteo" && fonte != "compesa" && fonte != "infodengue" {
		erro(w, 404, "fonte desconhecida")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	a.lista(w, r, `SELECT f.id, f.importacao_id, e.descricao etapa, f.tipo, f.inicio, f.fim, f.status, f.linhas, f.tentativas,
	    cardinality(f.areas) areas, f.finalizado_em, left(f.mensagem, 160) mensagem
	  FROM ops.fila_carga f JOIN ops.importacao_etapa e ON e.id = f.etapa_id
	  WHERE f.fonte = $1
	  ORDER BY CASE f.status WHEN 'rodando' THEN 0 WHEN 'falha' THEN 1 WHEN 'concluido' THEN 2 WHEN 'pendente' THEN 3 ELSE 4 END,
	           f.finalizado_em DESC NULLS LAST, f.fim DESC, f.id
	  LIMIT 200`, fonte)
}
