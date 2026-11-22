package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
)

const (
	chavePrazoEdl    = "edl_prazo_manutencao_dias"
	chaveRecuperadas = "ovt_incluir_recuperadas"
	prazoDesligado   = "desligado"
	prazoEdlMaximo   = 365
	sqlPrazoEdlAtivo = `(SELECT NULLIF(valor, 'desligado')::int FROM ops.configuracao WHERE chave = 'edl_prazo_manutencao_dias')`
)

// lerPrazoEdl exige o campo prazo_dias: null desliga a regra e um inteiro de 1 a 365 a liga.
func lerPrazoEdl(corpo io.Reader) (*int, error) {
	var b struct {
		PrazoDias json.RawMessage `json:"prazo_dias"`
	}
	if err := json.NewDecoder(corpo).Decode(&b); err != nil || len(b.PrazoDias) == 0 {
		return nil, errors.New("informe prazo_dias")
	}
	if string(b.PrazoDias) == "null" {
		return nil, nil
	}
	var dias int
	if err := json.Unmarshal(b.PrazoDias, &dias); err != nil || dias < 1 || dias > prazoEdlMaximo {
		return nil, errors.New("o prazo deve ser um número inteiro de 1 a 365 dias")
	}
	return &dias, nil
}

func (a *App) configuracoes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'edl_prazo_dias', `+sqlPrazoEdlAtivo+`,
	  'edl_prazo_atualizado_em', (SELECT atualizado_em FROM ops.configuracao WHERE chave = $1),
	  'ovt_incluir_recuperadas', COALESCE((SELECT valor = '1' FROM ops.configuracao WHERE chave = $3), true),
	  'editavel', $2::boolean)::text`, chavePrazoEdl, os.Getenv("OPERACAO_DEMO") == "1", chaveRecuperadas)
}

// lerIncluirRecuperadas exige o campo incluir, para um corpo vazio não mudar a preferência.
func lerIncluirRecuperadas(corpo io.Reader) (bool, error) {
	var b struct {
		Incluir *bool `json:"incluir"`
	}
	if err := json.NewDecoder(corpo).Decode(&b); err != nil || b.Incluir == nil {
		return false, errors.New("informe incluir")
	}
	return *b.Incluir, nil
}

// definirRecuperadas guarda só a forma de exibir a aba Ovitrampas. O indicador oficial não muda (D20).
func (a *App) definirRecuperadas(w http.ResponseWriter, r *http.Request) {
	incluir, err := lerIncluirRecuperadas(http.MaxBytesReader(w, r.Body, 1024))
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	valor := "0"
	if incluir {
		valor = "1"
	}
	ctx, c := ctxCurto(r)
	defer c()
	if _, err := a.db.Exec(ctx, `INSERT INTO ops.configuracao (chave, valor) VALUES ($1, $2)
	  ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()`, chaveRecuperadas, valor); err != nil {
		erroDB(w, err)
		return
	}
	w.WriteHeader(204)
}

// definirPrazoEdl só fica disponível no modo de demonstração enquanto não houver login.
func (a *App) definirPrazoEdl(w http.ResponseWriter, r *http.Request) {
	dias, err := lerPrazoEdl(http.MaxBytesReader(w, r.Body, 1024))
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	valor := prazoDesligado
	if dias != nil {
		valor = strconv.Itoa(*dias)
	}
	ctx, c := ctxCurto(r)
	defer c()
	if _, err := a.db.Exec(ctx, `INSERT INTO ops.configuracao (chave, valor) VALUES ($1, $2)
	  ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()`, chavePrazoEdl, valor); err != nil {
		erroDB(w, err)
		return
	}
	w.WriteHeader(204)
}
