package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	janelaAuditoria    = 10 * time.Minute
	retencaoAuditoria  = "180 days"
	maxMarcasAuditoria = 5000
)

var gruposAuditoria = map[string][]string{
	"acessos":    {"login", "logout", "troca_perfil", "acesso_aprovada", "acesso_recusada", "visitante_ligado", "visitante_desligado", "visitante_entrou"},
	"falhas":     {"login_recusado", "acesso_negado"},
	"sensiveis":  {"dados_consulta", "arquivo_visto", "arquivo_baixado", "exportacao", "enderecos_reais", "cadastro_consulta", "ferramenta_aberta"},
	"alteracoes": {"dados_criado", "dados_alterado", "dados_excluido", "cadastro_alterado", "prefect_acao", "pessoa_criada", "pessoa_alterada"},
}

// Evita que recarregar uma tela ou repetir um erro encha a auditoria com a mesma linha.
var marcasAuditoria = struct {
	sync.Mutex
	vistas map[string]time.Time
}{vistas: map[string]time.Time{}}

func primeiraNaJanela(chave string, agora time.Time) bool {
	marcasAuditoria.Lock()
	defer marcasAuditoria.Unlock()
	if t, ok := marcasAuditoria.vistas[chave]; ok && agora.Sub(t) < janelaAuditoria {
		return false
	}
	if len(marcasAuditoria.vistas) >= maxMarcasAuditoria {
		for k, t := range marcasAuditoria.vistas {
			if agora.Sub(t) >= janelaAuditoria {
				delete(marcasAuditoria.vistas, k)
			}
		}
		if len(marcasAuditoria.vistas) >= maxMarcasAuditoria {
			marcasAuditoria.vistas = map[string]time.Time{}
		}
	}
	marcasAuditoria.vistas[chave] = agora
	return true
}

// registrarSeguranca grava fora da requisição, para a auditoria não atrasar a resposta.
func (a *App) registrarSeguranca(usuario, perfil any, acao string, detalhe map[string]any, unico bool) {
	if a.db == nil {
		return
	}
	if unico {
		d, _ := json.Marshal(detalhe)
		if !primeiraNaJanela(fmt.Sprint(usuario, "|", acao, "|", string(d)), time.Now()) {
			return
		}
	}
	go func() {
		ctx, c := context.WithTimeout(context.Background(), 3*time.Second)
		defer c()
		a.auditar(ctx, usuario, perfil, acao, detalhe)
	}()
}

// auditarFalhaLogin guarda só emails do domínio, para não acumular texto digitado por terceiros.
func (a *App) auditarFalhaLogin(motivo, email string) {
	d := map[string]any{"motivo": motivo}
	if emailPermitido(email, a.auth.dominio) {
		d["email"] = email
	}
	a.registrarSeguranca(nil, nil, "login_recusado", d, true)
}

var segmentoNumerico = regexp.MustCompile(`/\d+(/|$)`)

func rotaNormalizada(c string) string {
	for segmentoNumerico.MatchString(c) {
		c = segmentoNumerico.ReplaceAllString(c, "/:id$1")
	}
	if len(c) > 160 {
		return c[:160]
	}
	return c
}

func leituraPrefect(metodo, c string) bool {
	if metodo == http.MethodGet || metodo == http.MethodHead || metodo == http.MethodOptions || strings.Contains(c, "/api/ui/") {
		return true
	}
	if metodo != http.MethodPost {
		return false
	}
	for _, s := range []string{"/filter", "/count", "/paginate", "/history", "/lateness", "/schedules", "/next", "/validate"} {
		if strings.HasSuffix(c, s) {
			return true
		}
	}
	return false
}

// eventoSensivel define o que a auditoria registra. Valores e conteúdo dos registros nunca entram.
func eventoSensivel(r *http.Request, adminReal bool) (acao string, detalhe map[string]any, unico bool) {
	c, m := r.URL.Path, r.Method
	leitura := m == http.MethodGet || m == http.MethodHead
	switch {
	case strings.HasPrefix(c, prefixoPrefect+"/"):
		if leituraPrefect(m, c) {
			return "ferramenta_aberta", map[string]any{"ferramenta": "Prefect"}, true
		}
		return "prefect_acao", map[string]any{"metodo": m, "rota": rotaNormalizada(strings.TrimPrefix(c, prefixoPrefect))}, false
	case strings.HasPrefix(c, prefixoSpark+"/"):
		return "ferramenta_aberta", map[string]any{"ferramenta": "PySpark"}, true
	case c == "/api/v1/objetos/previa":
		return "arquivo_visto", map[string]any{"arquivo": r.URL.Query().Get("chave")}, true
	case c == "/api/v1/objetos/baixar":
		return "arquivo_baixado", map[string]any{"arquivo": r.URL.Query().Get("chave")}, false
	case strings.HasPrefix(c, "/api/v1/cadastro-pontos/"):
		if leitura {
			return "cadastro_consulta", map[string]any{"rota": rotaNormalizada(c)}, true
		}
		return "cadastro_alterado", map[string]any{"metodo": m, "rota": rotaNormalizada(c)}, false
	case strings.HasPrefix(c, "/api/v1/dados/") && c != "/api/v1/dados/tabelas":
		tabela := strings.Replace(strings.TrimPrefix(c, "/api/v1/dados/"), "/", ".", 1)
		switch m {
		case http.MethodGet:
			return "dados_consulta", map[string]any{"tabela": tabela}, true
		case http.MethodPost:
			return "dados_criado", map[string]any{"tabela": tabela}, false
		case http.MethodPatch:
			return "dados_alterado", map[string]any{"tabela": tabela}, false
		case http.MethodDelete:
			return "dados_excluido", map[string]any{"tabela": tabela}, false
		}
	case adminReal && leitura && rotaComEnderecos(c):
		return "enderecos_reais", map[string]any{"rota": rotaNormalizada(c)}, true
	}
	return "", nil, false
}

type respostaComStatus struct {
	http.ResponseWriter
	status int
}

func (w *respostaComStatus) WriteHeader(s int) {
	if w.status == 0 {
		w.status = s
	}
	w.ResponseWriter.WriteHeader(s)
}

func (w *respostaComStatus) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(b)
}

// Unwrap mantém streaming e WebSocket funcionando nas ferramentas internas.
func (w *respostaComStatus) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (a *App) servirAuditado(w http.ResponseWriter, r *http.Request, prox http.Handler, s *sessaoAtual) {
	acao, detalhe, unico := eventoSensivel(r, s.AdminReal)
	if acao == "" {
		prox.ServeHTTP(w, r)
		return
	}
	// A conexão de WebSocket só termina ao fechar a tela, então é registrada ao abrir.
	if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		a.registrarSeguranca(autorAuditoria(s), s.Perfil, acao, detalhe, unico)
		prox.ServeHTTP(w, r)
		return
	}
	g := &respostaComStatus{ResponseWriter: w}
	prox.ServeHTTP(g, r)
	if g.status < 400 {
		a.registrarSeguranca(autorAuditoria(s), s.Perfil, acao, detalhe, unico)
	}
}

func (a *App) listarAuditoria(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	filtros, args := []string{"true"}, []any{}
	arg := func(v any) string { args = append(args, v); return "$" + strconv.Itoa(len(args)) }
	if g := q.Get("grupo"); g != "" {
		acoes, ok := gruposAuditoria[g]
		if !ok {
			erro(w, 400, "tipo de registro inválido")
			return
		}
		filtros = append(filtros, "a.acao = ANY("+arg(acoes)+"::text[])")
	}
	if e := strings.TrimSpace(q.Get("email")); e != "" {
		if len(e) > 120 {
			erro(w, 400, "busca muito longa")
			return
		}
		p := arg(e)
		filtros = append(filtros, "(strpos(lower(COALESCE(u.email, '')), lower("+p+")) > 0 OR strpos(lower(COALESCE(a.detalhe->>'email', '')), lower("+p+")) > 0)")
	}
	if d := q.Get("de"); d != "" {
		if !dataValida(d) {
			erro(w, 400, "data inicial inválida")
			return
		}
		filtros = append(filtros, "a.criado_em >= ("+arg(d)+"::date)::timestamp AT TIME ZONE 'America/Recife'")
	}
	if d := q.Get("ate"); d != "" {
		if !dataValida(d) {
			erro(w, 400, "data final inválida")
			return
		}
		filtros = append(filtros, "a.criado_em < ("+arg(d)+"::date + 1)::timestamp AT TIME ZONE 'America/Recife'")
	}
	pagina, _ := strconv.Atoi(q.Get("pagina"))
	if pagina < 1 || pagina > 100000 {
		pagina = 1
	}
	base := "FROM acesso.auditoria a LEFT JOIN acesso.usuario u ON u.id = a.usuario_id WHERE " + strings.Join(filtros, " AND ")
	limite, salto := arg(50), arg((pagina-1)*50)
	a.jsonSQL(w, r, `SELECT json_build_object('total', (SELECT count(*) `+base+`), 'pagina', `+strconv.Itoa(pagina)+`, 'por_pagina', 50,
	  'itens', COALESCE((SELECT json_agg(t) FROM (SELECT a.id, a.criado_em, a.acao, a.perfil, u.email, a.detalhe `+base+`
	    ORDER BY a.criado_em DESC, a.id DESC LIMIT `+limite+`::int OFFSET `+salto+`::int) t), '[]'::json))::text`, args...)
}

func (a *App) registrarExportacao(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Tipo   string `json:"tipo"`
		Linhas int    `json:"linhas"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256)).Decode(&b); err != nil || b.Tipo != "ocorrencias" || b.Linhas < 0 {
		erro(w, 400, "exportação inválida")
		return
	}
	s := sessaoDe(r)
	a.registrarSeguranca(autorAuditoria(s), s.Perfil, "exportacao", map[string]any{"tipo": b.Tipo, "linhas": b.Linhas}, false)
	responderJSON(w, map[string]bool{"ok": true})
}

func (a *App) limparAuditoria() {
	for {
		ctx, c := context.WithTimeout(context.Background(), 30*time.Second)
		if _, err := a.db.Exec(ctx, `DELETE FROM acesso.auditoria WHERE criado_em < now() - $1::interval`, retencaoAuditoria); err != nil {
			log.Println("falha ao aplicar a retenção da auditoria")
		}
		c()
		time.Sleep(24 * time.Hour)
	}
}

func (a *App) rotasAuditoria(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/auditoria", a.listarAuditoria)
	m.HandleFunc("POST /api/v1/auditoria/exportacao", a.registrarExportacao)
	if a.auth.ativo {
		go a.limparAuditoria()
	}
}
