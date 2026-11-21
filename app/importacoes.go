package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func (a *App) municipios(w http.ResponseWriter, r *http.Request) {
	a.lista(w, r, `SELECT ibge, nome, uf FROM ref.municipio WHERE ativo ORDER BY nome`)
}

const resumoImportacao = `i.id, m.nome municipio, i.fontes, i.data_inicial, i.data_final, i.status, i.erro, i.criado_em, i.iniciado_em, i.finalizado_em,
  (SELECT count(*) FROM ops.importacao_etapa e WHERE e.importacao_id=i.id) etapas,
  (SELECT count(*) FROM ops.importacao_etapa e WHERE e.importacao_id=i.id AND e.status IN ('sucesso','falha','ignorada')) etapas_fim,
  (SELECT COALESCE(sum(linhas_gravadas),0) FROM ops.importacao_etapa e WHERE e.importacao_id=i.id) gravadas`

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
	  'lista',(SELECT COALESCE(jsonb_agg(e ORDER BY e.ordem),'[]') FROM ops.importacao_etapa e WHERE e.importacao_id=$1),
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
	cli := &http.Client{Timeout: 15 * time.Second}
	req, _ := http.NewRequestWithContext(ctx, "GET", a.prefect+"/deployments/name/importacao-historica/executar", nil)
	resp, err := cli.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("deployment indisponível (%d)", resp.StatusCode)
	}
	var dep struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&dep); err != nil {
		return "", err
	}
	corpo, _ := json.Marshal(map[string]any{"parameters": map[string]any{"importacao_id": id}})
	req, _ = http.NewRequestWithContext(ctx, "POST", a.prefect+"/deployments/"+dep.ID+"/create_flow_run", bytes.NewReader(corpo))
	req.Header.Set("Content-Type", "application/json")
	r2, err := cli.Do(req)
	if err != nil {
		return "", err
	}
	defer r2.Body.Close()
	if r2.StatusCode >= 300 {
		return "", fmt.Errorf("Prefect recusou o flow run (%d)", r2.StatusCode)
	}
	var run struct {
		ID string `json:"id"`
	}
	err = json.NewDecoder(r2.Body).Decode(&run)
	return run.ID, err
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
		Fontes      []string `json:"fontes"`
		DataInicial string   `json:"data_inicial"`
		DataFinal   string   `json:"data_final"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&b); err != nil {
		erro(w, 400, "JSON inválido")
		return
	}
	if !dataValida(b.DataInicial) || !dataValida(b.DataFinal) || b.DataInicial > b.DataFinal || len(b.Fontes) == 0 {
		erro(w, 400, "informe ao menos uma fonte e um período válido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var id int64
	err := a.db.QueryRow(ctx, `INSERT INTO ops.importacao (municipio_ibge, fontes, data_inicial, data_final)
	  SELECT ibge, $2::text[], $3::date, LEAST($4::date, (now() AT TIME ZONE 'America/Recife')::date) FROM ref.municipio WHERE ibge=$1 AND ativo RETURNING id`,
		b.Municipio, b.Fontes, b.DataInicial, b.DataFinal).Scan(&id)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			erro(w, 409, "já existe uma importação ativa para este município")
			return
		}
		if errors.As(err, &pg) && pg.Code == "23514" {
			erro(w, 400, "fontes ou período inválidos")
			return
		}
		erro(w, 400, "município indisponível")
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
			erro(w, 409, "já existe uma importação ativa para este município")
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
