package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"math/big"
	"mime"
	"net"
	"net/http"
	"net/smtp"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	cookieSessao    = "aedes_sessao"
	cabecalhoApp    = "X-Aedes-App" // O app de campo se identifica para atuar sempre como Agente.
	validadeToken   = 15 * time.Minute
	validadeSessao  = 7 * 24 * time.Hour
	maxTentativas   = 5
	maxPedidosEmail = 3
	maxPedidosIP    = 30
)

// capacidadesPerfil é a matriz de docs/proposta-login-perfis.md. Quem não está aqui não acessa.
var capacidadesPerfil = map[string][]string{
	"administrador": {"paineis", "pontos", "ocorrencias", "operacao_ver", "ciclos", "laboratorio", "conferencia", "conferencia_ver", "pendencias", "pendencias_ver", "edl", "edl_ver", "campo", "config", "sistema_ver", "digitar", "apoio", "rotas", "rotas_ver", "exportar_planilha"},
	"gestor":        {"paineis", "pontos", "ocorrencias", "operacao_ver", "ciclos", "laboratorio", "conferencia", "conferencia_ver", "pendencias", "pendencias_ver", "edl", "edl_ver", "campo", "config", "digitar", "apoio", "rotas", "rotas_ver", "exportar_planilha"},
	"analista":      {"paineis", "pontos", "ocorrencias", "operacao_ver", "conferencia_ver", "pendencias_ver", "edl_ver", "digitar", "rotas_ver"},
	"supervisor":    {"paineis", "pontos", "ocorrencias", "operacao_ver", "pendencias", "pendencias_ver", "edl", "edl_ver", "campo", "digitar", "apoio", "rotas", "rotas_ver"},
	"apoio":         {"paineis", "operacao_ver", "digitar", "apoio", "edl_ver"},
	"laboratorio":   {"paineis", "operacao_ver", "laboratorio"},
	"agente":        {"campo", "digitar", "edl_ver"},
	"consulta":      {"paineis"},
}

type configAuth struct {
	ativo                               bool
	dominio, admin, urlBase             string
	urlsExtras                          []string // Outros endereços públicos aceitos, além do principal.
	chave                               []byte
	emailHost, emailPorta, emailUsuario string
	emailSenha, emailRemetente          string
	confiaProxy                         bool
}

type sessaoAtual struct {
	ID, UsuarioID    int64
	Email, Perfil    string
	Nome             string
	PessoaID         int64
	PessoaNome       string
	PessoaDistritos  []int
	AdminConta       bool // É a conta administradora, em qualquer visão.
	AdminReal        bool // É a conta administradora na visão de administrador.
	PerfilCadastrado string
	Local            bool
	Visitante        bool // Modo de demonstração, sem conta.
}

type chaveContexto struct{}

func sessaoDe(r *http.Request) *sessaoAtual {
	s, _ := r.Context().Value(chaveContexto{}).(*sessaoAtual)
	return s
}

func carregarAuth() configAuth {
	c := configAuth{ativo: os.Getenv("AUTH_ATIVO") == "1", dominio: "cesar.school", admin: strings.ToLower(strings.TrimSpace(os.Getenv("AUTH_ADMIN_INICIAL"))),
		urlBase: strings.TrimRight(os.Getenv("AUTH_URL_BASE"), "/"), emailHost: os.Getenv("EMAIL_HOST"), emailPorta: os.Getenv("EMAIL_PORT"),
		emailUsuario: os.Getenv("EMAIL_HOST_USER"), emailSenha: os.Getenv("EMAIL_HOST_PASSWORD"), emailRemetente: os.Getenv("EMAIL_FROM"), confiaProxy: os.Getenv("AUTH_CONFIA_PROXY") == "1"}
	if c.emailPorta == "" {
		c.emailPorta = "587"
	}
	if c.emailRemetente == "" {
		c.emailRemetente = c.emailUsuario
	}
	c.chave = make([]byte, 32)
	if s := os.Getenv("AUTH_SEGREDO"); len(s) >= 32 {
		h := sha256.Sum256([]byte(s))
		c.chave = h[:]
	} else if _, err := rand.Read(c.chave); err != nil {
		log.Fatal("não foi possível gerar a chave de acesso")
	}
	if !c.ativo {
		return c
	}
	if !urlPublicaValida(c.urlBase) {
		log.Fatal("AUTH_URL_BASE deve ser uma URL https sem caminho")
	}
	extras, ok := lerUrlsExtras(os.Getenv("AUTH_URLS_EXTRAS"))
	if !ok {
		log.Fatal("AUTH_URLS_EXTRAS deve ter URLs https sem caminho, separadas por vírgula")
	}
	c.urlsExtras = extras
	if !emailPermitido(c.admin, c.dominio) || c.emailHost == "" || c.emailRemetente == "" || (c.emailSenha == "" && !hostLocal(c.emailHost)) {
		log.Fatal("login ativo exige AUTH_ADMIN_INICIAL do domínio e EMAIL_HOST, EMAIL_HOST_USER e EMAIL_HOST_PASSWORD")
	}
	return c
}

var formatoEmail = regexp.MustCompile(`^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]+$`)

func normalizarEmail(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

func emailPermitido(email, dominio string) bool {
	return len(email) <= 254 && formatoEmail.MatchString(email) && strings.HasSuffix(email, "@"+dominio)
}

func urlPublicaValida(s string) bool {
	u, err := url.Parse(s)
	return err == nil && u.Host != "" && (u.Scheme == "https" || hostLocal(u.Hostname())) && u.Path == "" && u.RawQuery == "" && u.Fragment == ""
}

// lerUrlsExtras lê a lista de endereços adicionais, separados por vírgula.
func lerUrlsExtras(s string) ([]string, bool) {
	var urls []string
	for _, p := range strings.Split(s, ",") {
		p = strings.TrimRight(strings.TrimSpace(p), "/")
		if p == "" {
			continue
		}
		if !urlPublicaValida(p) {
			return nil, false
		}
		urls = append(urls, p)
	}
	return urls, true
}

// origemPermitida aceita o endereço principal e os adicionais.
func (c configAuth) origemPermitida(o string) bool {
	if o == c.urlBase {
		return true
	}
	for _, u := range c.urlsExtras {
		if o == u {
			return true
		}
	}
	return false
}

// baseDe devolve o endereço por onde a pessoa entrou, para o link do e-mail abrir no mesmo site.
func (c configAuth) baseDe(r *http.Request) string {
	if o := r.Header.Get("Origin"); o != "" && c.origemPermitida(o) {
		return o
	}
	return c.urlBase
}

func hostLocal(h string) bool { return h == "localhost" || h == "127.0.0.1" || h == "::1" }

// requisicaoLocal só aceita acesso direto à máquina. Atrás de proxy, o app sem login fica bloqueado.
func requisicaoLocal(r *http.Request) bool {
	h, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		h = r.Host
	}
	h = strings.Trim(h, "[]")
	return hostLocal(h) && r.Header.Get("X-Forwarded-For") == "" && r.Header.Get("Forwarded") == "" && r.Header.Get("X-Real-IP") == "" && r.Header.Get("X-Forwarded-Host") == ""
}

// regraRota devolve as capacidades que liberam a rota. Rota desconhecida exige o administrador real.
func regraRota(metodo, caminho string) []string {
	leitura := metodo == http.MethodGet || metodo == http.MethodHead
	switch {
	case strings.HasPrefix(caminho, "/sistema/"):
		return []string{"sistema_real"}
	case caminho == "/api/v1/auditoria/exportacao" && metodo == http.MethodPost:
		return []string{"exportar"}
	case strings.HasPrefix(caminho, "/api/v1/exportar/") && leitura:
		return []string{"exportar_planilha"}
	case caminho == "/api/v1/auditoria":
		return []string{"sistema_real"}
	case caminho == "/geo/ovitrampas.json" || caminho == "/geo/edls.json" || strings.HasPrefix(caminho, "/api/v1/ovitrampas/ponto/"):
		return []string{"pontos"}
	case caminho == "/geo/bairros_rotulos.json" && leitura:
		return []string{"autenticado"} // Nomes públicos, usados também no app de campo.
	case strings.HasPrefix(caminho, "/geo/") || strings.HasPrefix(caminho, "/tiles/"):
		if leitura {
			return []string{"paineis"}
		}
		return []string{"sistema_real"}
	case strings.HasPrefix(caminho, "/api/v1/demo/"):
		return regraDemo(metodo, strings.TrimPrefix(caminho, "/api/v1/demo/"))
	case caminho == "/api/v1/pessoas" || strings.HasPrefix(caminho, "/api/v1/pessoas/"):
		return []string{"pessoas"}
	case strings.HasPrefix(caminho, "/api/v1/cadastro-pontos/"):
		return []string{"sistema_real"}
	case strings.HasPrefix(caminho, "/api/v1/dados/") || strings.HasPrefix(caminho, "/api/v1/objetos"):
		return []string{"sistema_real"}
	case caminho == "/api/v1/configuracoes" && leitura:
		return []string{"autenticado"}
	case strings.HasPrefix(caminho, "/api/v1/configuracoes/") && metodo == http.MethodPut:
		return []string{"config"}
	case !leitura:
		return []string{"sistema_real"}
	}
	for _, p := range []string{"/api/v1/importacoes", "/api/v1/fila-clima", "/api/v1/filas", "/api/v1/processamento", "/api/v1/qualidade"} {
		if caminho == p || strings.HasPrefix(caminho, p+"/") {
			return []string{"sistema_ver"}
		}
	}
	for _, p := range []string{"/api/v1/meta", "/api/v1/mapa/", "/api/v1/unidades/", "/api/v1/vigilancia/", "/api/v1/ovitrampas/", "/api/v1/operacao/", "/api/v1/edl/", "/api/v1/preparo", "/api/v1/hexagonos/", "/api/v1/cidade", "/api/v1/epi", "/api/v1/arboviroses/", "/api/v1/abastecimento/", "/api/v1/serie/", "/api/v1/municipios"} {
		if caminho == p || strings.HasPrefix(caminho, p) {
			return []string{"paineis"}
		}
	}
	return []string{"sistema_real"}
}

func regraDemo(metodo, resto string) []string {
	leitura := metodo == http.MethodGet || metodo == http.MethodHead
	partes := strings.Split(resto, "/")
	switch {
	case resto == "estado" && leitura:
		return []string{"autenticado"}
	case resto == "rotas" && leitura:
		return []string{"rotas", "rotas_ver"}
	case resto == "rotas" && metodo == http.MethodPut:
		return []string{"rotas"}
	case resto == "pessoas" && leitura:
		return []string{"digitar", "laboratorio"}
	case resto == "ocorrencias" && leitura:
		return []string{"ocorrencias"}
	case resto == "eventos" && metodo == http.MethodPost:
		return []string{"autenticado"} // Cada evento é conferido em permiteEvento.
	case resto == "recuperacoes" && leitura:
		return []string{"operacao_ver", "campo"}
	case resto == "edls" && leitura:
		return []string{"edl_ver", "campo"}
	case partes[0] == "palhetas" && len(partes) == 3 && partes[2] == "eventos" && leitura:
		return []string{"operacao_ver"}
	case partes[0] == "ciclos" && len(partes) >= 3 && partes[2] == "palhetas" && leitura:
		return []string{"operacao_ver", "digitar"}
	case partes[0] == "ciclos" && len(partes) >= 3 && (partes[2] == "bairros" || partes[2] == "rota") && leitura:
		return []string{"campo"}
	case partes[0] == "ciclos" && !leitura:
		return []string{"ciclos"}
	}
	return []string{"sistema_real"}
}

// perfilEfetivo decide o perfil no servidor (D37): ninguém escolhe. Só a conta administradora alterna
// entre administrador e gestor. O app de campo usa Agente, que tem menos permissões que os dois.
func perfilEfetivo(adminConta bool, visao string, campo bool) (perfil string, adminReal bool) {
	perfil = "gestor"
	if adminConta && visao != "gestor" {
		perfil, adminReal = "administrador", true
	}
	if campo {
		perfil = "agente"
	}
	return perfil, adminReal
}

func capacidades(s *sessaoAtual) []string {
	if s == nil {
		return nil
	}
	if s.Visitante {
		if s.Perfil == "agente" { // App de campo: registra como Agente, nada além.
			return slices.Clone(capacidadesPerfil["agente"])
		}
		return slices.Clone(capacidadesVisitante)
	}
	l := slices.Clone(capacidadesPerfil[s.Perfil])
	// O cadastro segue o perfil em uso: quem demonstra outro perfil vê só o que ele pode.
	if (s.Perfil == "administrador" || s.Perfil == "gestor") && (s.AdminReal || s.PerfilCadastrado == "gestor") {
		l = append(l, "pessoas")
	}
	if s.AdminReal {
		l = append(l, "exportar")
		if s.Perfil == "administrador" {
			l = append(l, "sistema_real")
		}
	}
	return l
}

func permitido(s *sessaoAtual, regras []string) bool {
	if s == nil || s.Perfil == "" {
		return false
	}
	caps := capacidades(s)
	for _, r := range regras {
		if r == "autenticado" || slices.Contains(caps, r) {
			return true
		}
	}
	return false
}

// permiteEvento confere o tipo de registro, porque a rota de eventos recebe todos os tipos.
func permiteEvento(s *sessaoAtual, tipo, etapa string) bool {
	if s != nil && s.Visitante && s.Perfil != "agente" {
		return false
	}
	switch tipo {
	case "visita", "edl_visita":
		return permitido(s, []string{"campo", "pendencias", "digitar"})
	case "etapa":
		if etapa == "apoio" {
			return permitido(s, []string{"apoio"})
		}
		return etapa == "laboratorio" && permitido(s, []string{"laboratorio"})
	case "leitura":
		return permitido(s, []string{"laboratorio"})
	case "devolucao", "conferencia":
		return permitido(s, []string{"conferencia"})
	case "endereco":
		return permitido(s, []string{"pendencias"})
	}
	return false
}

func autorDoEvento(s *sessaoAtual) (any, any) {
	if s != nil && s.Visitante {
		return nil, "visitante"
	}
	if s == nil || s.Local || s.UsuarioID == 0 {
		return nil, nil
	}
	return s.UsuarioID, s.Perfil
}

// pessoaAtuando devolve a pessoa fictícia escolhida na demonstração.
func pessoaAtuando(s *sessaoAtual) any {
	if s == nil || s.PessoaID == 0 {
		return nil
	}
	return s.PessoaID
}

func rotaComEnderecos(caminho string) bool {
	if caminho == "/geo/ovitrampas.json" || caminho == "/geo/edls.json" || strings.HasPrefix(caminho, "/api/v1/ovitrampas/ponto/") {
		return true
	}
	return strings.HasPrefix(caminho, "/api/v1/demo/") && caminho != "/api/v1/demo/estado" && caminho != "/api/v1/demo/eventos" && caminho != "/api/v1/demo/pessoas"
}

var numeroFinal = regexp.MustCompile(`(?i)\s+(n[º°.o]?\s*)?\d+[a-z-]*\s*$`)

// semNumero tira número e complemento, que identificam o imóvel.
func semNumero(s string) string {
	if i := strings.Index(s, ","); i >= 0 {
		s = s[:i]
	}
	return strings.TrimSpace(numeroFinal.ReplaceAllString(s, ""))
}

func numeroDe(v any) (float64, bool) {
	switch x := v.(type) {
	case json.Number:
		f, err := x.Float64()
		return f, err == nil
	case float64:
		return x, true
	}
	return 0, false
}

// deslocar move o ponto de 120 a 250 m. É estável, para o mesmo local cair sempre no mesmo lugar.
func deslocar(lat, lon float64, chave []byte) (float64, float64) {
	m := hmac.New(sha256.New, chave)
	fmt.Fprintf(m, "%.6f,%.6f", lat, lon)
	h := m.Sum(nil)
	angulo := float64(binary.BigEndian.Uint32(h[:4])) / math.MaxUint32 * 2 * math.Pi
	distancia := 120 + float64(binary.BigEndian.Uint32(h[4:8])%131)
	nLat := lat + distancia*math.Cos(angulo)/111320
	nLon := lon + distancia*math.Sin(angulo)/(111320*math.Cos(lat*math.Pi/180))
	return math.Round(nLat*1e6) / 1e6, math.Round(nLon*1e6) / 1e6
}

// mascarar remove o que identifica um imóvel. Sem endereço, tira também rua e posição.
func mascarar(v any, semEndereco bool, chave []byte) any {
	return mascararCom(v, semEndereco, false, chave)
}

// mascararCom mantém a mudança de endereço e a observação da visita para quem decide sobre elas: o Gestor.
func mascararCom(v any, semEndereco, comMudanca bool, chave []byte) any {
	switch x := v.(type) {
	case []any:
		for i := range x {
			x[i] = mascararCom(x[i], semEndereco, comMudanca, chave)
		}
	case map[string]any:
		if x["type"] == "Point" {
			if c, ok := x["coordinates"].([]any); ok && len(c) >= 2 {
				lon, ok1 := numeroDe(c[0])
				lat, ok2 := numeroDe(c[1])
				if ok1 && ok2 {
					nLat, nLon := deslocar(lat, lon, chave)
					x["coordinates"] = []any{nLon, nLat}
				}
			}
			return x
		}
		lat, ok1 := numeroDe(x["lat"])
		lon, ok2 := numeroDe(x["lon"])
		if ok1 && ok2 {
			if semEndereco {
				x["lat"], x["lon"] = nil, nil
			} else {
				x["lat"], x["lon"] = deslocar(lat, lon, chave)
			}
		}
		_, temRua := x["logradouro"]
		_, temEndereco := x["endereco"]
		if temRua || temEndereco {
			x["numero"] = nil
			for _, k := range []string{"logradouro", "endereco"} {
				if s, ok := x[k].(string); ok {
					if semEndereco {
						x[k] = nil
					} else {
						x[k] = semNumero(s)
					}
				}
			}
		}
		for _, k := range []string{"endereco_novo", "endereco_informado", "complemento", "observacao", "nome_local"} {
			if comMudanca && (k == "endereco_novo" || k == "endereco_informado" || k == "observacao") {
				continue
			}
			if _, ok := x[k]; ok {
				x[k] = nil
			}
		}
		for k, y := range x {
			switch y.(type) {
			case map[string]any, []any:
				x[k] = mascararCom(y, semEndereco, comMudanca, chave)
			}
		}
	}
	return v
}

type respostaGuardada struct {
	http.ResponseWriter
	status int
	corpo  bytes.Buffer
}

func (w *respostaGuardada) WriteHeader(s int)           { w.status = s }
func (w *respostaGuardada) Write(b []byte) (int, error) { return w.corpo.Write(b) }

func (a *App) responderMascarado(w http.ResponseWriter, r *http.Request, prox http.Handler, s *sessaoAtual) {
	g := &respostaGuardada{ResponseWriter: w, status: 200}
	prox.ServeHTTP(g, r)
	corpo := g.corpo.Bytes()
	if g.status == 200 {
		d := json.NewDecoder(bytes.NewReader(corpo))
		d.UseNumber()
		var v any
		if err := d.Decode(&v); err != nil {
			erro(w, 500, "falha ao preparar os dados")
			return
		}
		v = mascararCom(v, !permitido(s, []string{"pontos", "campo", "digitar"}), (s.Perfil == "gestor" || s.Perfil == "supervisor" || s.Perfil == "analista") && !s.Visitante, a.auth.chave)
		if s.Visitante {
			v = semPessoas(v)
		}
		saida, err := json.Marshal(v)
		if err != nil {
			erro(w, 500, "falha ao preparar os dados")
			return
		}
		corpo = saida
		w.Header().Set("Cache-Control", "no-store")
	}
	w.Header().Del("Content-Length")
	w.WriteHeader(g.status)
	w.Write(corpo)
}

// protegido é a entrada de todas as requisições: nada de dados passa sem sessão e permissão.
func (a *App) protegido(prox http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		c := r.URL.Path
		if strings.HasPrefix(c, "/sistema/") {
			w.Header().Set("X-Frame-Options", "SAMEORIGIN") // Prefect e Spark abrem dentro da Administração.
		} else {
			w.Header().Set("X-Frame-Options", "DENY")
		}
		w.Header().Set("Referrer-Policy", "no-referrer")
		if !a.auth.ativo {
			if !requisicaoLocal(r) {
				http.Error(w, "Acesso indisponível: login desativado fora do ambiente local.", http.StatusServiceUnavailable)
				return
			}
			s := &sessaoAtual{Email: "local", Nome: "Uso local", Perfil: "administrador", PerfilCadastrado: "administrador", AdminReal: true, Local: true}
			prox.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), chaveContexto{}, s)))
			return
		}
		websocket := strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
		if (websocket || (r.Method != http.MethodGet && r.Method != http.MethodHead)) && !a.auth.origemPermitida(r.Header.Get("Origin")) {
			erro(w, http.StatusForbidden, "origem não permitida")
			return
		}
		if strings.HasPrefix(c, "/api/v1/auth/") || !(strings.HasPrefix(c, "/api/") || strings.HasPrefix(c, "/geo/") || strings.HasPrefix(c, "/tiles/") || strings.HasPrefix(c, "/sistema/")) {
			prox.ServeHTTP(w, r)
			return
		}
		s, err := a.lerSessao(r)
		if err != nil {
			erro(w, http.StatusUnauthorized, "entre para continuar")
			return
		}
		// No app de campo o visitante registra como agente fictício; no painel, só visualiza.
		if s.Visitante && (websocket || (r.Method != http.MethodGet && r.Method != http.MethodHead && s.Perfil != "agente")) {
			erro(w, http.StatusForbidden, "visitante só pode visualizar")
			return
		}
		if !permitido(s, regraRota(r.Method, c)) {
			a.registrarSeguranca(autorAuditoria(s), s.Perfil, "acesso_negado", map[string]any{"metodo": r.Method, "rota": rotaNormalizada(c)}, true)
			erro(w, http.StatusForbidden, "seu perfil não tem acesso a esta função")
			return
		}
		if painelSoLeitura(s, r) {
			erro(w, http.StatusForbidden, "Demonstração: nada foi gravado. No painel dá para navegar e clicar em tudo; só o app de campo registra.")
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), chaveContexto{}, s))
		if rotaComEnderecos(c) && !s.AdminReal {
			a.responderMascarado(w, r, prox, s)
			return
		}
		a.servirAuditado(w, r, prox, s)
	})
}

// painelSoLeitura: na demonstração, quem não é a conta administradora navega pelo painel sem gravar.
// O app de campo continua registrando em tempo real. Registrar uma exportação não altera dados.
func painelSoLeitura(s *sessaoAtual, r *http.Request) bool {
	if os.Getenv("OPERACAO_DEMO") != "1" || s.Local || s.AdminConta || r.Method == http.MethodGet || r.Method == http.MethodHead {
		return false
	}
	if r.Header.Get(cabecalhoApp) == "campo" || r.URL.Path == "/api/v1/auditoria/exportacao" {
		return false
	}
	return true
}

func hashToken(t string) []byte {
	h := sha256.Sum256([]byte(t))
	return h[:]
}

func (a *App) hashCodigo(email, codigo string) []byte {
	m := hmac.New(sha256.New, a.auth.chave)
	fmt.Fprintf(m, "%s\x00%s", email, codigo)
	return m.Sum(nil)
}

// lerSessao aceita a conta e, com o modo de demonstração ligado, o visitante. A conta tem precedência.
func (a *App) lerSessao(r *http.Request) (*sessaoAtual, error) {
	s, err := a.lerConta(r)
	if err == nil {
		return s, nil
	}
	if v, e := a.lerVisitante(r); e == nil {
		return v, nil
	}
	return nil, err
}

func (a *App) lerConta(r *http.Request) (*sessaoAtual, error) {
	k, err := r.Cookie(cookieSessao)
	if err != nil || len(k.Value) < 32 || len(k.Value) > 128 {
		return nil, errors.New("sem sessão")
	}
	ctx, c := ctxCurto(r)
	defer c()
	s := &sessaoAtual{}
	campo := r.Header.Get(cabecalhoApp) == "campo"
	var visao string
	err = a.db.QueryRow(ctx, `SELECT s.id, u.id, u.email, COALESCE(s.perfil_ativo, ''), u.perfil, COALESCE(u.nome, split_part(u.email, '@', 1)), COALESCE(p.id, 0), COALESCE(p.nome, ''), p.distritos FROM acesso.sessao s JOIN acesso.usuario u ON u.id = s.usuario_id
	  LEFT JOIN LATERAL (SELECT x.id, x.nome, x.distritos FROM acesso.usuario x WHERE $3::boolean AND x.ficticio AND x.ativo AND x.nome IS NOT NULL AND x.perfil = 'agente'
	    ORDER BY x.id = s.pessoa_ativa_id DESC NULLS LAST, x.nome LIMIT 1) p ON true
	  WHERE s.token_hash = $1 AND s.revogada_em IS NULL AND s.expira_em > now() AND u.ativo
	    AND (u.email = $2 OR EXISTS (SELECT 1 FROM acesso.solicitacao_acesso a WHERE a.email = u.email AND a.situacao = 'aprovada'))`, hashToken(k.Value), a.auth.admin, campo).Scan(&s.ID, &s.UsuarioID, &s.Email, &visao, &s.PerfilCadastrado, &s.Nome, &s.PessoaID, &s.PessoaNome, &s.PessoaDistritos)
	if err != nil {
		return nil, err
	}
	s.AdminConta = s.Email == a.auth.admin
	s.Perfil, s.AdminReal = perfilEfetivo(s.AdminConta, visao, campo)
	return s, nil
}

func (a *App) auditar(ctx context.Context, usuario any, perfil any, acao string, detalhe map[string]any) {
	d, _ := json.Marshal(detalhe)
	if _, err := a.db.Exec(ctx, `INSERT INTO acesso.auditoria (usuario_id, perfil, acao, detalhe) VALUES ($1, $2, $3, $4::jsonb)`, usuario, perfil, acao, string(d)); err != nil {
		log.Println("falha ao registrar auditoria:", acao)
	}
}

type limitadorIP struct {
	sync.Mutex
	marcas map[string][]time.Time
}

var limiteIP = limitadorIP{marcas: map[string][]time.Time{}}

func (l *limitadorIP) permite(ip string, agora time.Time) bool {
	l.Lock()
	defer l.Unlock()
	corte := agora.Add(-validadeToken)
	for k, v := range l.marcas {
		v = slices.DeleteFunc(v, func(t time.Time) bool { return t.Before(corte) })
		if len(v) == 0 {
			delete(l.marcas, k)
		} else {
			l.marcas[k] = v
		}
	}
	if len(l.marcas[ip]) >= maxPedidosIP {
		return false
	}
	l.marcas[ip] = append(l.marcas[ip], agora)
	return true
}

func (a *App) ipDe(r *http.Request) string {
	if a.auth.confiaProxy {
		if p := strings.Split(r.Header.Get("X-Forwarded-For"), ","); strings.TrimSpace(p[len(p)-1]) != "" {
			return strings.TrimSpace(p[len(p)-1])
		}
	}
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}

func (a *App) rotasAcesso(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/auth/sessao", a.authSessao)
	m.HandleFunc("POST /api/v1/auth/pedir", a.authPedir)
	m.HandleFunc("POST /api/v1/auth/entrar", a.authEntrar)
	m.HandleFunc("PUT /api/v1/auth/perfil", a.authPerfil)
	m.HandleFunc("POST /api/v1/auth/sair", a.authSair)
	m.HandleFunc("GET /api/v1/auth/visitante", a.authVisitanteEstado)
	m.HandleFunc("POST /api/v1/auth/visitante", a.authVisitanteEntrar)
	m.HandleFunc("PUT /api/v1/auth/visitante", a.authVisitanteDefinir)
	m.HandleFunc("GET /api/v1/acessos", a.listarAcessos)
	m.HandleFunc("PUT /api/v1/acessos/{id}", a.decidirAcesso)
	m.HandleFunc("POST /api/v1/acessos/{id}/aviso", a.reenviarAvisoAcesso)
}

func (a *App) authSessao(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	s := sessaoDe(r)
	if s == nil {
		var err error
		if s, err = a.lerSessao(r); err != nil {
			erro(w, http.StatusUnauthorized, "entre para continuar")
			return
		}
	}
	caps := capacidades(s)
	if caps == nil {
		caps = []string{}
	}
	agentes := []map[string]any{}
	if s.Perfil == "agente" { // Só o app de campo troca de agente.
		if linhas, e := a.db.Query(r.Context(), `SELECT id, nome FROM acesso.usuario WHERE ficticio AND ativo AND nome IS NOT NULL AND perfil = 'agente' ORDER BY nome`); e == nil {
			defer linhas.Close()
			for linhas.Next() {
				var id int64
				var nome string
				if linhas.Scan(&id, &nome) == nil {
					agentes = append(agentes, map[string]any{"id": id, "nome": nome})
				}
			}
		}
	}
	var pessoa any
	if s.PessoaID != 0 {
		pessoa = map[string]any{"id": s.PessoaID, "nome": s.PessoaNome}
	}
	var meusDistritos any
	if d, ok := distritosLimitados(s); ok {
		nomes := []string{}
		if linhas, e := a.db.Query(r.Context(), `SELECT nome FROM ref.distrito_sanitario WHERE id = ANY($1::int[]) ORDER BY array_position(ARRAY['DS I','DS II','DS III','DS IV','DS V','DS VI','DS VII','DS VIII'], nome)`, d); e == nil {
			defer linhas.Close()
			for linhas.Next() {
				var n string
				if linhas.Scan(&n) == nil {
					nomes = append(nomes, n)
				}
			}
		}
		meusDistritos = nomes
	}
	responderJSON(w, map[string]any{"distritos_limitados": meusDistritos, "pessoa": pessoa, "agentes": agentes, "usuario_id": s.UsuarioID, "nome": s.Nome, "email": s.Email, "perfil": s.Perfil, "capacidades": caps, "admin_real": s.AdminReal, "alterna_visao": s.AdminConta && !s.Local, "visitante": s.Visitante, "painel_so_leitura": os.Getenv("OPERACAO_DEMO") == "1" && !s.Local && !s.AdminConta && !s.Visitante, "mascarado": !s.AdminReal, "sem_login": s.Local})
}

func (a *App) authPedir(w http.ResponseWriter, r *http.Request) {
	if !a.auth.ativo {
		erro(w, http.StatusConflict, "login desativado neste ambiente")
		return
	}
	var b struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&b); err != nil {
		erro(w, 400, "informe o e-mail")
		return
	}
	email := normalizarEmail(b.Email)
	if !emailPermitido(email, a.auth.dominio) {
		a.auditarFalhaLogin("dominio_nao_permitido", "")
		erro(w, 400, "Use um email do Cesar School.")
		return
	}
	if !limiteIP.permite(a.ipDe(r), time.Now()) {
		a.auditarFalhaLogin("limite_tentativas", email)
		erro(w, http.StatusTooManyRequests, "muitas tentativas. Aguarde alguns minutos")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	liberado, err := a.registrarPedidoAcesso(ctx, email)
	if err != nil {
		erroDB(w, err)
		return
	}
	if !liberado {
		responderJSON(w, map[string]bool{"ok": true, "aguardando": true})
		return
	}
	var recentes int
	if err := a.db.QueryRow(ctx, `SELECT count(*) FROM acesso.token_login WHERE email = $1 AND criado_em > now() - interval '15 minutes'`, email).Scan(&recentes); err != nil {
		erroDB(w, err)
		return
	}
	if recentes >= maxPedidosEmail {
		responderJSON(w, map[string]bool{"ok": true}) // A resposta é igual, para não revelar o estado da conta.
		return
	}
	bruto := make([]byte, 32)
	if _, err := rand.Read(bruto); err != nil {
		erro(w, 500, "não foi possível gerar o acesso")
		return
	}
	token := base64.RawURLEncoding.EncodeToString(bruto)
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		erro(w, 500, "não foi possível gerar o acesso")
		return
	}
	codigo := fmt.Sprintf("%06d", n.Int64())
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `UPDATE acesso.token_login SET usado_em = now() WHERE email = $1 AND usado_em IS NULL`, email); err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO acesso.token_login (email, token_hash, codigo_hash, expira_em) VALUES ($1, $2, $3, now() + $4::interval)`, email, hashToken(token), a.hashCodigo(email, codigo), "15 minutes")
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	base := a.auth.baseDe(r)
	go func() {
		if err := a.enviarEmailLogin(email, token, codigo, base); err != nil {
			log.Println("falha ao enviar e-mail de acesso")
		}
	}()
	responderJSON(w, map[string]bool{"ok": true})
}

func (a *App) enviarEmailLogin(email, token, codigo, base string) error {
	link := base + "/entrar?token=" + url.QueryEscape(token)
	texto := fmt.Sprintf("Olá,\r\n\r\nUse este link para entrar no Aedes BI:\r\n%s\r\n\r\nOu digite o código: %s\r\n\r\nO acesso vale por 15 minutos e só pode ser usado uma vez.\r\nSe você não pediu, ignore este e-mail.\r\n", link, codigo)
	return a.enviarEmail(email, "Seu acesso ao Aedes BI", texto)
}

func (a *App) enviarEmail(email, assunto, texto string) error {
	cab := fmt.Sprintf("From: Aedes BI <%s>\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n",
		a.auth.emailRemetente, email, mime.QEncoding.Encode("utf-8", assunto), time.Now().Format(time.RFC1123Z))
	con, err := net.DialTimeout("tcp", net.JoinHostPort(a.auth.emailHost, a.auth.emailPorta), 10*time.Second)
	if err != nil {
		return err
	}
	defer con.Close()
	con.SetDeadline(time.Now().Add(30 * time.Second))
	cli, err := smtp.NewClient(con, a.auth.emailHost)
	if err != nil {
		return err
	}
	defer cli.Close()
	if err = cli.Hello("aedes-bi"); err != nil {
		return err
	}
	if ok, _ := cli.Extension("STARTTLS"); ok {
		if err = cli.StartTLS(&tls.Config{ServerName: a.auth.emailHost, MinVersion: tls.VersionTLS12}); err != nil {
			return err
		}
	} else if !hostLocal(a.auth.emailHost) {
		return errors.New("servidor de e-mail sem TLS")
	}
	if a.auth.emailSenha != "" {
		if err = cli.Auth(smtp.PlainAuth("", a.auth.emailUsuario, a.auth.emailSenha, a.auth.emailHost)); err != nil {
			return err
		}
	}
	if err = cli.Mail(a.auth.emailRemetente); err != nil {
		return err
	}
	if err = cli.Rcpt(email); err != nil {
		return err
	}
	d, err := cli.Data()
	if err != nil {
		return err
	}
	if _, err = d.Write([]byte(cab + texto)); err != nil {
		return err
	}
	if err = d.Close(); err != nil {
		return err
	}
	return cli.Quit()
}

func (a *App) authEntrar(w http.ResponseWriter, r *http.Request) {
	if !a.auth.ativo {
		erro(w, http.StatusConflict, "login desativado neste ambiente")
		return
	}
	var b struct {
		Token  string `json:"token"`
		Email  string `json:"email"`
		Codigo string `json:"codigo"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&b); err != nil {
		erro(w, 400, "dados de acesso inválidos")
		return
	}
	if !limiteIP.permite(a.ipDe(r), time.Now()) {
		a.auditarFalhaLogin("limite_tentativas", normalizarEmail(b.Email))
		erro(w, http.StatusTooManyRequests, "muitas tentativas. Aguarde alguns minutos")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	email, err := a.consumirAcesso(ctx, b.Token, normalizarEmail(b.Email), strings.TrimSpace(b.Codigo))
	if err != nil {
		a.auditarFalhaLogin("codigo_invalido", normalizarEmail(b.Email))
		erro(w, http.StatusUnauthorized, "link ou código inválido ou expirado")
		return
	}
	if liberado, e := a.acessoAprovado(ctx, email); e != nil || !liberado {
		a.auditarFalhaLogin("acesso_nao_aprovado", email)
		erro(w, http.StatusUnauthorized, "link ou código inválido ou expirado")
		return
	}
	perfilBase := "consulta"
	if email == a.auth.admin {
		perfilBase = "administrador"
	}
	var usuario int64
	var ativo bool
	if err = a.db.QueryRow(ctx, `INSERT INTO acesso.usuario (email, perfil, ultimo_acesso) VALUES ($1, $2, now())
	  ON CONFLICT (email) DO UPDATE SET ultimo_acesso = now() RETURNING id, ativo`, email, perfilBase).Scan(&usuario, &ativo); err != nil {
		erroDB(w, err)
		return
	}
	if !ativo {
		erro(w, http.StatusForbidden, "usuário desativado")
		return
	}
	bruto := make([]byte, 32)
	if _, err = rand.Read(bruto); err != nil {
		erro(w, 500, "não foi possível iniciar a sessão")
		return
	}
	valor := base64.RawURLEncoding.EncodeToString(bruto)
	expira := time.Now().Add(validadeSessao)
	if _, err = a.db.Exec(ctx, `INSERT INTO acesso.sessao (usuario_id, token_hash, expira_em) VALUES ($1, $2, $3)`, usuario, hashToken(valor), expira); err != nil {
		erroDB(w, err)
		return
	}
	a.auditar(ctx, usuario, nil, "login", map[string]any{})
	a.gravarCookieVisitante(w, "", time.Time{})
	u, _ := url.Parse(a.auth.urlBase)
	http.SetCookie(w, &http.Cookie{Name: cookieSessao, Value: valor, Path: "/", Expires: expira, HttpOnly: true, Secure: !hostLocal(u.Hostname()), SameSite: http.SameSiteLaxMode})
	responderJSON(w, map[string]bool{"ok": true})
}

// consumirAcesso aceita o token do link ou o código. Os dois são de uso único.
func (a *App) consumirAcesso(ctx context.Context, token, email, codigo string) (string, error) {
	if token != "" {
		var e string
		err := a.db.QueryRow(ctx, `UPDATE acesso.token_login SET usado_em = now() WHERE token_hash = $1 AND usado_em IS NULL AND expira_em > now() RETURNING email`, hashToken(token)).Scan(&e)
		return e, err
	}
	if !emailPermitido(email, a.auth.dominio) || len(codigo) != 6 {
		return "", errors.New("acesso inválido")
	}
	var id int64
	var salvo []byte
	err := a.db.QueryRow(ctx, `UPDATE acesso.token_login SET tentativas = tentativas + 1 WHERE id = (
	    SELECT id FROM acesso.token_login WHERE email = $1 AND usado_em IS NULL AND expira_em > now() AND tentativas < $2 ORDER BY criado_em DESC LIMIT 1 FOR UPDATE
	  ) RETURNING id, codigo_hash`, email, maxTentativas).Scan(&id, &salvo)
	if err != nil {
		return "", err
	}
	if !hmac.Equal(salvo, a.hashCodigo(email, codigo)) {
		return "", pgx.ErrNoRows
	}
	var e string
	err = a.db.QueryRow(ctx, `UPDATE acesso.token_login SET usado_em = now() WHERE id = $1 AND usado_em IS NULL RETURNING email`, id).Scan(&e)
	return e, err
}

func (a *App) authPerfil(w http.ResponseWriter, r *http.Request) {
	if !a.auth.ativo {
		erro(w, http.StatusConflict, "login desativado neste ambiente")
		return
	}
	s, err := a.lerConta(r)
	if err != nil {
		s, err = a.lerVisitante(r)
	}
	if err != nil {
		erro(w, http.StatusUnauthorized, "entre para continuar")
		return
	}
	var b struct {
		Visao    string `json:"visao"`
		AgenteID int64  `json:"agente_id"`
	}
	if err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 256)).Decode(&b); err != nil || (b.Visao == "") == (b.AgenteID == 0) {
		erro(w, 400, "troca inválida")
		return
	}
	if s.Visitante {
		if s.Perfil != "agente" || b.AgenteID == 0 {
			erro(w, http.StatusForbidden, "a troca de agente é feita no app de campo")
			return
		}
		a.visitanteTrocaAgente(w, r, s, b.AgenteID)
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	if b.Visao != "" {
		if b.Visao != "administrador" && b.Visao != "gestor" {
			erro(w, 400, "visão inválida")
			return
		}
		if !s.AdminConta {
			a.registrarSeguranca(autorAuditoria(s), s.Perfil, "acesso_negado", map[string]any{"metodo": r.Method, "rota": "/api/v1/auth/perfil"}, true)
			erro(w, http.StatusForbidden, "só a conta administradora alterna a visão")
			return
		}
		if _, err = a.db.Exec(ctx, `UPDATE acesso.sessao SET perfil_ativo = $2 WHERE id = $1`, s.ID, b.Visao); err != nil {
			erroDB(w, err)
			return
		}
		a.auditar(ctx, s.UsuarioID, b.Visao, "troca_perfil", map[string]any{"anterior": s.Perfil})
		w.WriteHeader(204)
		return
	}
	if s.Perfil != "agente" {
		erro(w, http.StatusForbidden, "a troca de agente é feita no app de campo")
		return
	}
	// Só agentes fictícios e ativos podem ser usados na demonstração.
	tag, err := a.db.Exec(ctx, `UPDATE acesso.sessao SET pessoa_ativa_id = $2 WHERE id = $1 AND EXISTS (SELECT 1 FROM acesso.usuario u WHERE u.id = $2 AND u.ficticio AND u.ativo AND u.nome IS NOT NULL AND u.perfil = 'agente')`, s.ID, b.AgenteID)
	if err != nil {
		erroDB(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		erro(w, 400, "agente inválido")
		return
	}
	a.auditar(ctx, s.UsuarioID, s.Perfil, "troca_perfil", map[string]any{"anterior": s.PessoaID, "pessoa": b.AgenteID})
	w.WriteHeader(204)
}

func (a *App) authSair(w http.ResponseWriter, r *http.Request) {
	if a.auth.ativo {
		if s, err := a.lerConta(r); err == nil {
			ctx, c := ctxCurto(r)
			defer c()
			if _, err = a.db.Exec(ctx, `UPDATE acesso.sessao SET revogada_em = now() WHERE id = $1`, s.ID); err != nil {
				erroDB(w, err)
				return
			}
			a.auditar(ctx, s.UsuarioID, s.Perfil, "logout", map[string]any{})
		}
		a.gravarCookieVisitante(w, "", time.Time{})
		http.SetCookie(w, &http.Cookie{Name: cookieSessao, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	}
	w.WriteHeader(204)
}
