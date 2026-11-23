package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// Limita a fila, porque qualquer email do domínio pode pedir acesso.
const maxSolicitacoesPendentes = 300

func (a *App) acessoAprovado(ctx context.Context, email string) (bool, error) {
	if email == a.auth.admin {
		return true, nil
	}
	var ok bool
	err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM acesso.solicitacao_acesso WHERE email = $1 AND situacao = 'aprovada')`, email).Scan(&ok)
	return ok, err
}

// registrarPedidoAcesso guarda a tentativa e diz se o email já pode receber o link.
func (a *App) registrarPedidoAcesso(ctx context.Context, email string) (bool, error) {
	if email == a.auth.admin {
		return true, nil
	}
	var situacao string
	err := a.db.QueryRow(ctx, `UPDATE acesso.solicitacao_acesso SET pedidos = pedidos + 1, ultimo_pedido_em = now()
	  WHERE email = $1 RETURNING situacao`, email).Scan(&situacao)
	if err == nil {
		if situacao == "recusada" {
			a.auditarFalhaLogin("acesso_recusado", email)
		}
		return situacao == "aprovada", nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	_, err = a.db.Exec(ctx, `INSERT INTO acesso.solicitacao_acesso (email) SELECT $1::text
	  WHERE (SELECT count(*) FROM acesso.solicitacao_acesso WHERE situacao = 'pendente') < $2
	  ON CONFLICT (email) DO NOTHING`, email, maxSolicitacoesPendentes)
	return false, err
}

func (a *App) listarAcessos(w http.ResponseWriter, r *http.Request) {
	a.lista(w, r, `SELECT s.id, s.email, s.situacao, s.pedidos, s.primeiro_pedido_em, s.ultimo_pedido_em, s.decidida_em,
	    d.email decidida_por, s.aviso_enviado_em, u.ultimo_acesso
	  FROM acesso.solicitacao_acesso s
	  LEFT JOIN acesso.usuario d ON d.id = s.decidida_por
	  LEFT JOIN acesso.usuario u ON u.email = s.email
	  ORDER BY s.situacao = 'pendente' DESC, s.ultimo_pedido_em DESC`)
}

func (a *App) avisarAprovacao(r *http.Request, id int64, email string) bool {
	texto := fmt.Sprintf("Olá,\r\n\r\nSeu acesso ao Aedes BI foi aprovado.\r\n\r\nPara entrar, abra %s, informe este e-mail e use o link ou o código que enviaremos.\r\n", a.auth.urlBase)
	if err := a.enviarEmail(email, "Seu acesso ao Aedes BI foi aprovado", texto); err != nil {
		log.Println("falha ao enviar aviso de aprovação")
		return false
	}
	ctx, c := ctxCurto(r)
	defer c()
	if _, err := a.db.Exec(ctx, `UPDATE acesso.solicitacao_acesso SET aviso_enviado_em = now() WHERE id = $1`, id); err != nil {
		log.Println("falha ao registrar aviso de aprovação")
	}
	return true
}

func (a *App) decidirAcesso(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		erro(w, 400, "solicitação inválida")
		return
	}
	var b struct {
		Situacao string `json:"situacao"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256)).Decode(&b); err != nil || (b.Situacao != "aprovada" && b.Situacao != "recusada") {
		erro(w, 400, "decisão inválida")
		return
	}
	var por any
	if s := sessaoDe(r); s != nil && s.UsuarioID != 0 {
		por = s.UsuarioID
	}
	ctx, c := ctxCurto(r)
	defer c()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var email string
	err = tx.QueryRow(ctx, `UPDATE acesso.solicitacao_acesso SET situacao = $2, decidida_em = now(), decidida_por = $3, aviso_enviado_em = NULL
	  WHERE id = $1 AND situacao <> $2 RETURNING email`, id, b.Situacao, por).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		erro(w, http.StatusConflict, "solicitação não encontrada ou já decidida")
		return
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	if b.Situacao == "recusada" {
		if _, err = tx.Exec(ctx, `UPDATE acesso.sessao SET revogada_em = now() WHERE revogada_em IS NULL
		  AND usuario_id IN (SELECT id FROM acesso.usuario WHERE email = $1)`, email); err != nil {
			erroDB(w, err)
			return
		}
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	a.auditar(ctx, por, nil, "acesso_"+b.Situacao, map[string]any{"email": email})
	avisado := false
	if b.Situacao == "aprovada" {
		avisado = a.avisarAprovacao(r, id, email)
	}
	responderJSON(w, map[string]bool{"ok": true, "avisado": avisado})
}

func (a *App) reenviarAvisoAcesso(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		erro(w, 400, "solicitação inválida")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var email string
	err = a.db.QueryRow(ctx, `SELECT email FROM acesso.solicitacao_acesso WHERE id = $1 AND situacao = 'aprovada'`, id).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		erro(w, http.StatusConflict, "só é possível avisar um acesso aprovado")
		return
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	responderJSON(w, map[string]bool{"ok": true, "avisado": a.avisarAprovacao(r, id, email)})
}
