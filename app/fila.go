package main

import "net/http"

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
	    'dias_estimados', ceil((SELECT c FROM pend) / GREATEST((SELECT dia FROM l) - (SELECT n FROM rec), 1)),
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
