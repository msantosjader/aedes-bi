package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Modo de demonstração (D38): enquanto a conta administradora o mantém ligado, qualquer pessoa entra
// como visitante, sem login, para ver as telas sem alterar nada. Nada é gravado em usuário ou sessão.
const (
	cookieVisitante   = "aedes_visitante"
	chaveVisitante    = "acesso_visitante_ate"
	validadeVisitante = 7 * 24 * time.Hour
)

func (a *App) assinaturaVisitante(expira string) string {
	m := hmac.New(sha256.New, a.auth.chave)
	m.Write([]byte("visitante\x00" + expira))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// cookieVisitanteValido confere assinatura e validade. O modo ligado é conferido à parte, a cada requisição.
func (a *App) cookieVisitanteValido(valor string, agora time.Time) bool {
	expira, assinatura, ok := strings.Cut(valor, ".")
	if !ok || len(valor) > 128 || !hmac.Equal([]byte(assinatura), []byte(a.assinaturaVisitante(expira))) {
		return false
	}
	n, err := strconv.ParseInt(expira, 10, 64)
	return err == nil && agora.Unix() < n
}

// visitanteAte devolve até quando o modo está ligado. Desligado, vencido ou ilegível devolve zero.
func (a *App) visitanteAte(ctx context.Context) (time.Time, error) {
	if !a.auth.ativo || a.db == nil {
		return time.Time{}, nil
	}
	var valor *string
	if err := a.db.QueryRow(ctx, `SELECT (SELECT valor FROM ops.configuracao WHERE chave = $1)`, chaveVisitante).Scan(&valor); err != nil {
		return time.Time{}, err
	}
	if valor == nil {
		return time.Time{}, nil
	}
	return prazoVisitante(*valor, time.Now()), nil
}

func prazoVisitante(valor string, agora time.Time) time.Time {
	t, err := time.Parse(time.RFC3339, valor)
	if err != nil || !agora.Before(t) || t.After(agora.Add(validadeVisitante+time.Minute)) {
		return time.Time{}
	}
	return t
}

// capacidadesVisitante abre as telas do painel para leitura. Toda gravação do painel é recusada à parte, em protegido.
// Ficam fora o cadastro, as tabelas, os arquivos, o Prefect, os acessos e a auditoria (sistema_real e pessoas),
// que têm dados pessoais ou executam ações. No app de campo o visitante vira um agente fictício e registra
// como ele, com as permissões de Agente: a demonstração mostra o mapa sendo pintado em tempo real.
var capacidadesVisitante = []string{"paineis", "pontos", "ocorrencias", "operacao_ver", "conferencia_ver", "pendencias_ver", "edl_ver", "rotas_ver",
	"ciclos", "digitar", "apoio", "laboratorio", "sistema_ver"}

// cookieVisitanteAgente guarda o agente fictício escolhido pelo visitante no app de campo. Não precisa de
// assinatura: qualquer visitante pode escolher qualquer agente fictício, e o servidor confere que ele existe.
const cookieVisitanteAgente = "aedes_visitante_agente"

// camposPessoais identificam quem registrou ou atendeu. O visitante não os recebe.
var camposPessoais = []string{"registrado_por", "conferida_por", "matricula", "supervisor_matricula", "email", "tecnico", "responsavel", "agente", "supervisor"}

func semPessoas(v any) any {
	switch x := v.(type) {
	case []any:
		for i := range x {
			x[i] = semPessoas(x[i])
		}
	case map[string]any:
		for _, k := range camposPessoais {
			if _, ok := x[k]; ok {
				x[k] = nil
			}
		}
		for k, y := range x {
			switch y.(type) {
			case map[string]any, []any:
				x[k] = semPessoas(y)
			}
		}
	}
	return v
}

func sessaoVisitante() *sessaoAtual {
	return &sessaoAtual{Perfil: "visitante", PerfilCadastrado: "visitante", Nome: "Visitante", Email: "Visitante", Visitante: true}
}

func (a *App) lerVisitante(r *http.Request) (*sessaoAtual, error) {
	k, err := r.Cookie(cookieVisitante)
	if err != nil || !a.cookieVisitanteValido(k.Value, time.Now()) {
		return nil, errors.New("sem visita")
	}
	ctx, c := ctxCurto(r)
	defer c()
	if ate, err := a.visitanteAte(ctx); err != nil || ate.IsZero() {
		return nil, errors.New("modo de demonstração desligado")
	}
	s := sessaoVisitante()
	if r.Header.Get(cabecalhoApp) == "campo" {
		s.Perfil = "agente"
		var escolhido int64
		if k, e := r.Cookie(cookieVisitanteAgente); e == nil {
			escolhido, _ = strconv.ParseInt(k.Value, 10, 64)
		}
		// Sem escolha válida, entra como o primeiro agente fictício, como na conta.
		if err := a.db.QueryRow(ctx, `SELECT id, nome, distritos FROM acesso.usuario WHERE ficticio AND ativo AND nome IS NOT NULL AND perfil = 'agente'
		  ORDER BY id = $1 DESC, nome LIMIT 1`, escolhido).Scan(&s.PessoaID, &s.PessoaNome, &s.PessoaDistritos); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}
	return s, nil
}

// visitanteTrocaAgente grava o agente fictício escolhido pelo visitante no app de campo.
func (a *App) visitanteTrocaAgente(w http.ResponseWriter, r *http.Request, s *sessaoAtual, agente int64) {
	ctx, c := ctxCurto(r)
	defer c()
	var ok bool
	if err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM acesso.usuario WHERE id = $1 AND ficticio AND ativo AND nome IS NOT NULL AND perfil = 'agente')`, agente).Scan(&ok); err != nil {
		erroDB(w, err)
		return
	}
	if !ok {
		erro(w, 400, "agente inválido")
		return
	}
	u, _ := url.Parse(a.auth.urlBase)
	http.SetCookie(w, &http.Cookie{Name: cookieVisitanteAgente, Value: strconv.FormatInt(agente, 10), Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Secure: u != nil && !hostLocal(u.Hostname()), Expires: time.Now().Add(validadeVisitante)})
	a.registrarSeguranca(nil, "visitante", "troca_perfil", map[string]any{"anterior": s.PessoaID, "pessoa": agente}, true)
	w.WriteHeader(204)
}

func (a *App) gravarCookieVisitante(w http.ResponseWriter, valor string, expira time.Time) {
	u, _ := url.Parse(a.auth.urlBase)
	k := &http.Cookie{Name: cookieVisitante, Value: valor, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: u != nil && !hostLocal(u.Hostname())}
	if valor == "" {
		k.MaxAge = -1
	} else {
		k.Expires = expira
	}
	http.SetCookie(w, k)
}

// authVisitanteEstado é público: a tela de login precisa saber se mostra o botão.
func (a *App) authVisitanteEstado(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx, c := ctxCurto(r)
	defer c()
	ate, err := a.visitanteAte(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	saida := map[string]any{"ativo": !ate.IsZero()}
	if s, e := a.lerConta(r); e == nil && s.AdminReal && !ate.IsZero() {
		saida["ate"] = ate
	}
	responderJSON(w, saida)
}

func (a *App) authVisitanteEntrar(w http.ResponseWriter, r *http.Request) {
	ctx, c := ctxCurto(r)
	defer c()
	ate, err := a.visitanteAte(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	if ate.IsZero() {
		erro(w, http.StatusForbidden, "o acesso como visitante está desligado")
		return
	}
	expira := strconv.FormatInt(ate.Unix(), 10)
	a.gravarCookieVisitante(w, expira+"."+a.assinaturaVisitante(expira), ate)
	a.registrarSeguranca(nil, "visitante", "visitante_entrou", map[string]any{}, true)
	responderJSON(w, map[string]bool{"ok": true})
}

func (a *App) authVisitanteDefinir(w http.ResponseWriter, r *http.Request) {
	s, err := a.lerConta(r)
	if err != nil {
		erro(w, http.StatusUnauthorized, "entre para continuar")
		return
	}
	if !s.AdminReal {
		a.registrarSeguranca(autorAuditoria(s), s.Perfil, "acesso_negado", map[string]any{"metodo": r.Method, "rota": "/api/v1/auth/visitante"}, true)
		erro(w, http.StatusForbidden, "só a conta administradora liga o modo de demonstração")
		return
	}
	var b struct {
		Ativo *bool `json:"ativo"`
	}
	if err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 256)).Decode(&b); err != nil || b.Ativo == nil {
		erro(w, 400, "informe ativo")
		return
	}
	valor, acao := "desligado", "visitante_desligado"
	if *b.Ativo {
		valor, acao = time.Now().Add(validadeVisitante).UTC().Format(time.RFC3339), "visitante_ligado"
	}
	ctx, c := ctxCurto(r)
	defer c()
	if _, err = a.db.Exec(ctx, `INSERT INTO ops.configuracao (chave, valor) VALUES ($1, $2)
	  ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()`, chaveVisitante, valor); err != nil {
		erroDB(w, err)
		return
	}
	a.auditar(ctx, s.UsuarioID, s.Perfil, acao, map[string]any{})
	a.authVisitanteEstado(w, r)
}

// visitaDe indica se a requisição é de visitante, para não listar pessoas reais.
func visitaDe(r *http.Request) bool {
	s := sessaoDe(r)
	return s != nil && s.Visitante
}
