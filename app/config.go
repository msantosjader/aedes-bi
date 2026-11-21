package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

func (a *App) sparkOnline(ctx context.Context) bool {
	c, cancelar := context.WithTimeout(ctx, 2*time.Second)
	defer cancelar()
	req, _ := http.NewRequestWithContext(c, "GET", a.prefect+"/work_pools/aedes/queues/spark", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	var fila struct {
		Status string `json:"status"`
	}
	return resp.StatusCode == 200 && json.NewDecoder(resp.Body).Decode(&fila) == nil && fila.Status == "READY"
}

func (a *App) processamento(w http.ResponseWriter, r *http.Request) {
	online := a.sparkOnline(r.Context())
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'motor', (SELECT valor FROM ops.configuracao WHERE chave='motor_transformacao'),
	  'spark_online', $1::boolean,
	  'atual', (SELECT row_to_json(m) FROM ops.motor_execucao m WHERE status='rodando' AND atualizado_em > now() - interval '10 minutes' ORDER BY id DESC LIMIT 1),
	  'execucoes', (SELECT COALESCE(json_agg(x), '[]') FROM (SELECT * FROM ops.motor_execucao ORDER BY id DESC LIMIT 8) x))::text`, online)
}

func (a *App) definirMotor(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Motor string `json:"motor"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&b); err != nil || (b.Motor != "postgres" && b.Motor != "spark") {
		erro(w, 400, "motor inválido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	if _, err := a.db.Exec(ctx, `UPDATE ops.configuracao SET valor=$1, atualizado_em=now() WHERE chave='motor_transformacao'`, b.Motor); err != nil {
		erroDB(w, err)
		return
	}
	w.WriteHeader(204)
}

func (a *App) processarAgora(w http.ResponseWriter, r *http.Request) {
	ctx, c := ctxCurto(r)
	defer c()
	var ativo bool
	if err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM ops.motor_execucao WHERE status='rodando' AND atualizado_em > now() - interval '10 minutes')`).Scan(&ativo); err != nil {
		erroDB(w, err)
		return
	}
	if ativo {
		erro(w, 409, "já existe um processamento em andamento")
		return
	}
	if _, err := a.criarFlowRun(ctx, "qc-chuva/recalculo", map[string]any{}); err != nil {
		erro(w, 502, "não foi possível iniciar o processamento no Prefect")
		return
	}
	w.WriteHeader(202)
}

func (a *App) criarFlowRun(ctx context.Context, deployment string, parametros map[string]any) (string, error) {
	cli := &http.Client{Timeout: 15 * time.Second}
	req, _ := http.NewRequestWithContext(ctx, "GET", a.prefect+"/deployments/name/"+deployment, nil)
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
	corpo, _ := json.Marshal(map[string]any{"parameters": parametros})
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
