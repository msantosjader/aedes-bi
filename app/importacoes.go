package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgconn"
)

func (a *App) municipios(w http.ResponseWriter, r *http.Request) {
	a.lista(w, r, `WITH c AS (SELECT area_id, municipio_ibge FROM ref.area_municipio)
	  SELECT m.ibge, m.nome, m.uf,
	    json_build_array(ST_XMin(b), ST_YMin(b), ST_XMax(b), ST_YMax(b)) bbox,
	    EXISTS (SELECT 1 FROM ref.estacao e WHERE e.municipio_ibge = m.ibge) chuvas,
	    EXISTS (SELECT 1 FROM gold.clima_dia d WHERE d.municipio_ibge = m.ibge) clima,
	    EXISTS (SELECT 1 FROM c WHERE c.municipio_ibge = m.ibge) compesa,
	    EXISTS (SELECT 1 FROM gold.arbovirose_semana a WHERE a.municipio_ibge = m.ibge) infodengue
	  FROM ref.municipio m CROSS JOIN LATERAL (SELECT Box3D(m.geom) b) x
	  WHERE m.geom IS NOT NULL ORDER BY m.ibge = '2611606' DESC, m.nome`)
}

const resumoFila = `jsonb_build_object('total', count(*),
  'pendentes', count(*) FILTER (WHERE f.status='pendente'), 'rodando', count(*) FILTER (WHERE f.status='rodando'),
  'concluidos', count(*) FILTER (WHERE f.status='concluido'), 'falhas', count(*) FILTER (WHERE f.status='falha'),
  'cancelados', count(*) FILTER (WHERE f.status='cancelado'), 'linhas', COALESCE(sum(f.linhas), 0))`

const resumoImportacao = `i.id, CASE WHEN i.abrangencia = 'uf' THEN 'Pernambuco'
    WHEN (SELECT count(*) FROM ops.importacao_municipio x WHERE x.importacao_id = i.id) > 1
      THEN (SELECT count(*) FROM ops.importacao_municipio x WHERE x.importacao_id = i.id)::text || ' municípios'
    ELSE m.nome END municipio, i.abrangencia,
  (SELECT COALESCE(json_agg(z.nome ORDER BY z.ibge = '2611606' DESC, z.nome), '[]') FROM ops.importacao_municipio x JOIN ref.municipio z ON z.ibge = x.municipio_ibge WHERE x.importacao_id = i.id) municipios,
  i.fontes, i.data_inicial, i.data_final, i.status, i.erro, i.criado_em, i.iniciado_em, i.finalizado_em,
  (SELECT count(*) FROM ops.importacao_etapa e WHERE e.importacao_id=i.id) etapas,
  (SELECT count(*) FROM ops.importacao_etapa e WHERE e.importacao_id=i.id AND e.status IN ('sucesso','falha','ignorada')) etapas_fim,
  (SELECT COALESCE(sum(linhas_gravadas),0) FROM ops.importacao_etapa e WHERE e.importacao_id=i.id) gravadas,
  (SELECT ` + resumoFila + ` FROM ops.fila_carga f WHERE f.importacao_id=i.id) fila`

func (a *App) listarImportacoes(w http.ResponseWriter, r *http.Request) {
	a.lista(w, r, `SELECT `+resumoImportacao+` FROM ops.importacao i JOIN ref.municipio m ON m.ibge=i.municipio_ibge ORDER BY i.id DESC LIMIT 30`)
}

func (a *App) verImportacao(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		erro(w, 400, "id inválido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var s *string
	err = a.db.QueryRow(ctx, `SELECT (to_jsonb(x) || jsonb_build_object(
	  'lista',(SELECT COALESCE(jsonb_agg(to_jsonb(e) || jsonb_build_object('fila',
	    (SELECT `+resumoFila+` FROM ops.fila_carga f WHERE f.etapa_id=e.id)) ORDER BY e.ordem),'[]')
	    FROM ops.importacao_etapa e WHERE e.importacao_id=$1),
	  'motor_atual',(SELECT to_jsonb(m) FROM ops.importacao_etapa e JOIN ops.motor_execucao m
	    ON m.iniciado_em >= e.iniciado_em AND m.iniciado_em <= COALESCE(e.finalizado_em, 'infinity')
	    WHERE e.importacao_id=$1 AND e.descricao IN ('QC da chuva','Superfície de chuva') ORDER BY m.id DESC LIMIT 1),
	  'eventos',(SELECT COALESCE(jsonb_agg(v ORDER BY v.id DESC),'[]') FROM (SELECT id,nivel,mensagem,criado_em FROM ops.importacao_evento WHERE importacao_id=$1 ORDER BY id DESC LIMIT 60) v)))::text
	  FROM (SELECT `+resumoImportacao+` FROM ops.importacao i JOIN ref.municipio m ON m.ibge=i.municipio_ibge WHERE i.id=$1) x`, id).Scan(&s)
	if err != nil || s == nil {
		erro(w, 404, "importação não encontrada")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(*s))
}

func (a *App) dispararPrefect(ctx context.Context, id int64) (string, error) {
	return a.criarFlowRun(ctx, "importacao-historica/executar", map[string]any{"importacao_id": id})
}

func (a *App) disparar(w http.ResponseWriter, ctx context.Context, id int64) {
	run, err := a.dispararPrefect(ctx, id)
	if err != nil {
		a.db.Exec(ctx, `UPDATE ops.importacao SET status='falha', erro=$2, finalizado_em=now() WHERE id=$1`, id, "Não foi possível iniciar: "+err.Error())
		erro(w, 502, "não foi possível iniciar a importação no Prefect")
		return
	}
	a.db.Exec(ctx, `UPDATE ops.importacao SET prefect_flow_run_id=$2::uuid WHERE id=$1`, id, run)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(201)
	json.NewEncoder(w).Encode(map[string]any{"id": id})
}

func (a *App) criarImportacao(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Municipio   string   `json:"municipio"`
		Municipios  []string `json:"municipios"`
		UF          string   `json:"uf"`
		Fontes      []string `json:"fontes"`
		DataInicial string   `json:"data_inicial"`
		DataFinal   string   `json:"data_final"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&b); err != nil {
		erro(w, 400, "JSON inválido")
		return
	}
	if !dataValida(b.DataInicial) || !dataValida(b.DataFinal) || b.DataInicial > b.DataFinal || len(b.Fontes) == 0 {
		erro(w, 400, "informe ao menos uma fonte e um período válido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	abrangencia, ids := "municipio", b.Municipios
	if len(ids) == 0 && b.Municipio != "" {
		ids = []string{b.Municipio}
	}
	if b.UF != "" {
		if b.UF != "PE" {
			erro(w, 400, "UF indisponível")
			return
		}
		abrangencia = "uf"
		linhas, err := a.db.Query(ctx, `SELECT ibge FROM ref.municipio WHERE uf='PE' ORDER BY ibge = '2611606' DESC, ibge`)
		if err != nil {
			erroDB(w, err)
			return
		}
		ids = nil
		for linhas.Next() {
			var id string
			if linhas.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		linhas.Close()
	}
	ids, err := validarMunicipios(ids)
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	if abrangencia != "uf" && len(ids) > 1 {
		abrangencia = "municipios"
	}
	principal := ids[0]
	for _, id := range ids {
		if id == recife {
			principal = recife
		}
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var encontrados int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM ref.municipio WHERE ibge = ANY($1::text[])`, ids).Scan(&encontrados); err != nil || encontrados != len(ids) {
		erro(w, 400, "município indisponível")
		return
	}
	var id int64
	err = tx.QueryRow(ctx, `INSERT INTO ops.importacao (municipio_ibge, fontes, data_inicial, data_final, abrangencia)
	  VALUES ($1, $2::text[], $3::date, LEAST($4::date, (now() AT TIME ZONE 'America/Recife')::date), $5) RETURNING id`,
		principal, b.Fontes, b.DataInicial, b.DataFinal, abrangencia).Scan(&id)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			erro(w, 409, "já existe uma importação em andamento. Aguarde a conclusão ou cancele-a")
			return
		}
		if errors.As(err, &pg) && pg.Code == "23514" {
			erro(w, 400, "fontes ou período inválidos")
			return
		}
		erroDB(w, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO ops.importacao_municipio (importacao_id, municipio_ibge) SELECT $1, unnest($2::text[])`, id, ids); err != nil {
		erroDB(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	a.disparar(w, ctx, id)
}

func (a *App) cancelarImportacao(w http.ResponseWriter, r *http.Request) {
	ctx, c := ctxCurto(r)
	defer c()
	t, err := a.db.Exec(ctx, `UPDATE ops.importacao SET
	  status=CASE WHEN status='na_fila' THEN 'cancelada' ELSE 'cancelando' END,
	  finalizado_em=CASE WHEN status='na_fila' THEN now() END
	  WHERE id=$1 AND status IN ('na_fila','rodando')`, r.PathValue("id"))
	if err != nil {
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "esta importação não está em andamento")
		return
	}
	w.WriteHeader(204)
}

func (a *App) retomarImportacao(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		erro(w, 400, "id inválido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	t, err := a.db.Exec(ctx, `UPDATE ops.importacao SET status='na_fila', erro=NULL, finalizado_em=NULL
	  WHERE id=$1 AND status IN ('falha','concluida_com_erros','cancelada')`, id)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			erro(w, 409, "já existe uma importação em andamento. Aguarde a conclusão ou cancele-a")
			return
		}
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "esta importação não pode ser retomada")
		return
	}
	a.disparar(w, ctx, id)
}
