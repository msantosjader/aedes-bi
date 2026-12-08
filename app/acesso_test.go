package main

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestEmailPermitido(t *testing.T) {
	for _, e := range []string{"a@cesar.school", "nome.sobrenome@cesar.school"} {
		if !emailPermitido(e, "cesar.school") {
			t.Errorf("recusou %s", e)
		}
	}
	for _, e := range []string{"", "a@gmail.com", "a@cesar.school.evil.com", "a@x.cesar.school", "a@evilcesar.school", "a b@cesar.school", "a@cesar.school\r\nBcc: x@y.z"} {
		if emailPermitido(e, "cesar.school") {
			t.Errorf("aceitou %q", e)
		}
	}
}

func TestRotaAcessosExigeAdministradorReal(t *testing.T) {
	real := &sessaoAtual{Perfil: "administrador", AdminReal: true}
	demo := &sessaoAtual{Perfil: "administrador"}
	for _, c := range [][2]string{{"GET", "/api/v1/acessos"}, {"PUT", "/api/v1/acessos/1"}, {"POST", "/api/v1/acessos/1/aviso"}} {
		regra := regraRota(c[0], c[1])
		if !permitido(real, regra) || permitido(demo, regra) {
			t.Errorf("%s %s com regra errada: %v", c[0], c[1], regra)
		}
	}
}

func TestFerramentasExigemAdministradorReal(t *testing.T) {
	real := &sessaoAtual{Perfil: "administrador", AdminReal: true}
	demo := &sessaoAtual{Perfil: "administrador"}
	for _, c := range [][2]string{{"GET", "/sistema/prefect/"}, {"POST", "/sistema/prefect/api/flow_runs/filter"}, {"GET", "/sistema/spark/"}} {
		regra := regraRota(c[0], c[1])
		if !permitido(real, regra) || permitido(demo, regra) {
			t.Errorf("%s %s com regra errada: %v", c[0], c[1], regra)
		}
	}
}

func TestCaminhosDasFerramentas(t *testing.T) {
	for e, s := range map[string]string{"/sistema/prefect/": "/sistema/prefect/", "/sistema/prefect/api/health": "/api/health", "/sistema/prefect/apiario": "/sistema/prefect/apiario"} {
		if g := caminhoPrefect(e); g != s {
			t.Errorf("prefect %s: %s", e, g)
		}
	}
	for e, s := range map[string]string{"/sistema/spark": "/", "/sistema/spark/": "/", "/sistema/spark/history/a/jobs/": "/history/a/jobs/"} {
		if g := caminhoSpark(e); g != s {
			t.Errorf("spark %s: %s", e, g)
		}
	}
	for e, s := range map[string]string{"/history/a/": "/sistema/spark/history/a/", "/sistema/spark/x": "/sistema/spark/x", "http://spark-history:18080/y?z=1": "/sistema/spark/y?z=1", "https://exemplo.com/a": "https://exemplo.com/a"} {
		if g := localDentroDoPrefixo(e, prefixoSpark, "spark-history:18080"); g != s {
			t.Errorf("local %s: %s", e, g)
		}
	}
}

func TestEventoSensivel(t *testing.T) {
	casos := []struct {
		metodo, url, acao string
		admin, unico      bool
	}{
		{"GET", "/api/v1/dados/vig/palheta?limite=50", "dados_consulta", true, true},
		{"PATCH", "/api/v1/dados/vig/palheta", "dados_alterado", true, false},
		{"DELETE", "/api/v1/dados/vig/palheta", "dados_excluido", true, false},
		{"GET", "/api/v1/dados/tabelas", "", true, false},
		{"GET", "/api/v1/objetos/baixar?chave=a.csv", "arquivo_baixado", true, false},
		{"POST", "/sistema/prefect/api/flow_runs/filter", "ferramenta_aberta", true, true},
		{"POST", "/sistema/prefect/api/deployments/1/create_flow_run", "prefect_acao", true, false},
		{"GET", "/geo/ovitrampas.json", "enderecos_reais", true, true},
		{"GET", "/geo/ovitrampas.json", "", false, false},
		{"GET", "/api/v1/meta", "", true, false},
	}
	for _, c := range casos {
		acao, _, unico := eventoSensivel(httptest.NewRequest(c.metodo, c.url, nil), c.admin)
		if acao != c.acao || unico != c.unico {
			t.Errorf("%s %s: %s %v", c.metodo, c.url, acao, unico)
		}
	}
	if g := rotaNormalizada("/api/v1/demo/ciclos/12/palhetas/345/eventos"); g != "/api/v1/demo/ciclos/:id/palhetas/:id/eventos" {
		t.Error(g)
	}
}

func TestAuditoriaExigeAdministradorReal(t *testing.T) {
	real := &sessaoAtual{Perfil: "administrador", AdminReal: true}
	demo := &sessaoAtual{Perfil: "administrador"}
	if r := regraRota("GET", "/api/v1/auditoria"); !permitido(real, r) || permitido(demo, r) {
		t.Errorf("regra errada: %v", r)
	}
	if r := regraRota("POST", "/api/v1/auditoria/exportacao"); !permitido(real, r) || permitido(demo, r) {
		t.Errorf("regra errada: %v", r)
	}
}

func TestFichaOvtExigePontosEMascara(t *testing.T) {
	regra := regraRota("GET", "/api/v1/ovitrampas/ponto/MGR5012")
	if !permitido(&sessaoAtual{Perfil: "analista"}, regra) || permitido(&sessaoAtual{Perfil: "consulta"}, regra) || permitido(&sessaoAtual{Perfil: "laboratorio"}, regra) {
		t.Errorf("regra errada: %v", regra)
	}
	if !rotaComEnderecos("/api/v1/ovitrampas/ponto/MGR5012") {
		t.Error("a ficha precisa passar pela máscara")
	}
	for c, ok := range map[string]bool{"MGR5012": true, "mgr5012": false, "MGR501": false, "MGR5012;": false} {
		if codigoOvt.MatchString(c) != ok {
			t.Errorf("código %q", c)
		}
	}
}

func TestPessoasSegueOPerfilEmUso(t *testing.T) {
	regra := regraRota("GET", "/api/v1/pessoas")
	casos := []struct {
		s  sessaoAtual
		ok bool
	}{
		{sessaoAtual{Perfil: "administrador", AdminReal: true}, true},
		{sessaoAtual{Perfil: "gestor", AdminReal: true}, true},
		{sessaoAtual{Perfil: "gestor", PerfilCadastrado: "gestor"}, true},
		{sessaoAtual{Perfil: "consulta", AdminReal: true}, false},
		{sessaoAtual{Perfil: "agente", AdminReal: true}, false},
		{sessaoAtual{Perfil: "consulta", PerfilCadastrado: "gestor"}, false},
		{sessaoAtual{Perfil: "gestor", PerfilCadastrado: "consulta"}, false},
	}
	for _, c := range casos {
		if permitido(&c.s, regra) != c.ok {
			t.Errorf("%+v: esperado %v", c.s, c.ok)
		}
	}
}

func TestNomesDeBairroParaQualquerPerfil(t *testing.T) {
	if !permitido(&sessaoAtual{Perfil: "agente"}, regraRota("GET", "/geo/bairros_rotulos.json")) {
		t.Error("agente sem nomes de bairro")
	}
	if permitido(nil, regraRota("GET", "/geo/bairros_rotulos.json")) {
		t.Error("sem sessão não pode ler")
	}
	if permitido(&sessaoAtual{Perfil: "agente"}, regraRota("GET", "/geo/bairros.json")) {
		t.Error("a exceção não pode abrir as outras camadas")
	}
}

func TestRequisicaoLocal(t *testing.T) {
	r := httptest.NewRequest("GET", "http://localhost:8080/", nil)
	if !requisicaoLocal(r) {
		t.Fatal("recusou localhost")
	}
	r.Header.Set("X-Forwarded-For", "1.2.3.4")
	if requisicaoLocal(r) {
		t.Fatal("aceitou proxy")
	}
	if requisicaoLocal(httptest.NewRequest("GET", "http://exemplo.com/", nil)) {
		t.Fatal("aceitou host público")
	}
}

func TestMatrizDeAcesso(t *testing.T) {
	casos := []struct {
		perfil, metodo, caminho string
		real, esperado          bool
	}{
		{"consulta", "GET", "/api/v1/vigilancia/resumo", false, true},
		{"consulta", "GET", "/geo/ovitrampas.json", false, false},
		{"consulta", "GET", "/api/v1/demo/ocorrencias", false, false},
		{"consulta", "GET", "/api/v1/demo/ciclos/1/palhetas", false, false},
		{"agente", "GET", "/api/v1/vigilancia/resumo", false, false},
		{"agente", "GET", "/api/v1/demo/ciclos/1/rota/2", false, true},
		{"agente", "GET", "/api/v1/demo/ciclos/1/palhetas", false, true},
		{"consulta", "GET", "/api/v1/demo/recuperacoes", false, false},
		{"laboratorio", "GET", "/api/v1/demo/ciclos/1/palhetas", false, true},
		{"laboratorio", "POST", "/api/v1/demo/ciclos/1/fechar", false, false},
		{"analista", "GET", "/api/v1/demo/ocorrencias", false, true},
		{"analista", "POST", "/api/v1/demo/ciclos/1/abrir", false, false},
		{"analista", "PUT", "/api/v1/configuracoes/edl-prazo", false, false},
		{"gestor", "POST", "/api/v1/demo/ciclos/1/abrir", false, true},
		{"gestor", "PUT", "/api/v1/configuracoes/edl-prazo", false, true},
		{"gestor", "GET", "/api/v1/dados/vig/palheta", false, false},
		{"administrador", "GET", "/api/v1/qualidade", false, true},
		{"administrador", "GET", "/api/v1/dados/vig/palheta", false, false},
		{"administrador", "DELETE", "/api/v1/dados/vig/palheta", false, false},
		{"administrador", "POST", "/api/v1/importacoes", false, false},
		{"administrador", "GET", "/api/v1/objetos/baixar", false, false},
		{"administrador", "POST", "/api/v1/processamento/executar", false, false},
		{"administrador", "DELETE", "/api/v1/dados/vig/palheta", true, true},
		{"agente", "DELETE", "/api/v1/dados/vig/palheta", true, false},
		{"administrador", "GET", "/api/v1/rota-nova", false, false},
	}
	for _, c := range casos {
		s := &sessaoAtual{Perfil: c.perfil, AdminReal: c.real}
		if v := permitido(s, regraRota(c.metodo, c.caminho)); v != c.esperado {
			t.Errorf("%s %s %s = %v", c.perfil, c.metodo, c.caminho, v)
		}
	}
	if permitido(&sessaoAtual{}, []string{"autenticado"}) {
		t.Error("sessão sem perfil foi aceita")
	}
}

func TestPermiteEvento(t *testing.T) {
	if permiteEvento(&sessaoAtual{Perfil: "agente"}, "leitura", "") || !permiteEvento(&sessaoAtual{Perfil: "agente"}, "visita", "") {
		t.Error("agente")
	}
	if permiteEvento(&sessaoAtual{Perfil: "laboratorio"}, "visita", "") || !permiteEvento(&sessaoAtual{Perfil: "laboratorio"}, "leitura", "") {
		t.Error("laboratório")
	}
	if permiteEvento(&sessaoAtual{Perfil: "supervisor"}, "leitura", "") || !permiteEvento(&sessaoAtual{Perfil: "gestor"}, "etapa", "apoio") || permiteEvento(&sessaoAtual{Perfil: "agente"}, "etapa", "apoio") || !permiteEvento(&sessaoAtual{Perfil: "gestor"}, "conferencia", "") || permiteEvento(&sessaoAtual{Perfil: "laboratorio"}, "conferencia", "") || !permiteEvento(&sessaoAtual{Perfil: "supervisor"}, "endereco", "") || permiteEvento(&sessaoAtual{Perfil: "agente"}, "endereco", "") {
		t.Error("digitação de contagem")
	}
	if !permiteEvento(&sessaoAtual{Perfil: "analista"}, "visita", "") || permiteEvento(&sessaoAtual{Perfil: "analista"}, "leitura", "") || !permiteEvento(&sessaoAtual{Perfil: "analista"}, "edl_visita", "") {
		t.Error("digitação do analista")
	}
	if permiteEvento(&sessaoAtual{Perfil: "analista"}, "devolucao", "") || permiteEvento(&sessaoAtual{Perfil: "consulta"}, "visita", "") {
		t.Error("somente leitura")
	}
}

func TestPermiteEtapa(t *testing.T) {
	for _, c := range []struct {
		perfil, etapa string
		pode          bool
	}{{"apoio", "apoio", true}, {"apoio", "laboratorio", false}, {"laboratorio", "laboratorio", true}, {"laboratorio", "apoio", false}, {"gestor", "apoio", true}, {"gestor", "laboratorio", true}, {"agente", "apoio", false}, {"gestor", "outra", false}} {
		if permiteEvento(&sessaoAtual{Perfil: c.perfil}, "etapa", c.etapa) != c.pode {
			t.Errorf("%s em %s", c.perfil, c.etapa)
		}
	}
	if !permiteEvento(&sessaoAtual{Perfil: "apoio"}, "visita", "") || !permiteEvento(&sessaoAtual{Perfil: "apoio"}, "edl_visita", "") || permiteEvento(&sessaoAtual{Perfil: "apoio"}, "leitura", "") {
		t.Error("perfil apoio")
	}
}

func TestSemNumero(t *testing.T) {
	for e, s := range map[string]string{"RUA ESCRITOR J. NOBERTO, 72": "RUA ESCRITOR J. NOBERTO", "AV BEBERIBE, 1722": "AV BEBERIBE", "RUA DO SOL 45-A": "RUA DO SOL", "RUA X Nº 10": "RUA X", "AV. RECIFE, S/N": "AV. RECIFE"} {
		if v := semNumero(e); v != s {
			t.Errorf("%q = %q", e, v)
		}
	}
}

func TestMascarar(t *testing.T) {
	chave := []byte("chave-de-teste")
	decodificar := func(s string) any {
		d := json.NewDecoder(strings.NewReader(s))
		d.UseNumber()
		var v any
		if err := d.Decode(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	v := mascarar(decodificar(`{"numero":12,"contorno":{"type":"Polygon","coordinates":[[[-34.9,-8.0],[-34.8,-8.0]]]},"palhetas":[{"logradouro":"RUA A, 10","numero":"10","lat":-8.05,"lon":-34.9,"endereco_novo":"RUA B, 2","historico":[{"ciclo":3}]}]}`), false, chave).(map[string]any)
	if v["numero"] == nil {
		t.Error("apagou número do ciclo")
	}
	if !strings.Contains(mustJSON(t, v["contorno"]), "-34.9") {
		t.Error("deslocou o contorno")
	}
	p := v["palhetas"].([]any)[0].(map[string]any)
	if p["logradouro"] != "RUA A" || p["numero"] != nil || p["endereco_novo"] != nil {
		t.Errorf("endereço exposto: %v", p)
	}
	dLat, dLon := (p["lat"].(float64)+8.05)*111320, (p["lon"].(float64)+34.9)*111320*math.Cos(-8.05*math.Pi/180)
	if d := math.Hypot(dLat, dLon); d < 115 || d > 255 {
		t.Errorf("deslocamento de %.0f m", d)
	}
	a1, a2 := deslocar(-8.05, -34.9, chave)
	b1, b2 := deslocar(-8.05, -34.9, chave)
	if a1 != b1 || a2 != b2 {
		t.Error("deslocamento instável")
	}
	g := mascarar(decodificar(`{"type":"Feature","geometry":{"type":"Point","coordinates":[-34.9,-8.05]}}`), false, chave)
	if strings.Contains(mustJSON(t, g), "-8.05,") || strings.Contains(mustJSON(t, g), "[-34.9,") {
		t.Errorf("ponto exato exposto: %s", mustJSON(t, g))
	}
	s := mascarar(decodificar(`{"logradouro":"RUA A, 10","numero":"10","lat":-8.05,"lon":-34.9}`), true, chave).(map[string]any)
	if s["logradouro"] != nil || s["lat"] != nil || s["lon"] != nil {
		t.Errorf("sem endereço falhou: %v", s)
	}
}

func mustJSON(t *testing.T, v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestLimitadorIP(t *testing.T) {
	l := limitadorIP{marcas: map[string][]time.Time{}}
	agora := time.Now()
	for i := 0; i < maxPedidosIP; i++ {
		if !l.permite("1.1.1.1", agora) {
			t.Fatal("bloqueou cedo")
		}
	}
	if l.permite("1.1.1.1", agora) {
		t.Fatal("não bloqueou")
	}
	if !l.permite("1.1.1.1", agora.Add(validadeToken+time.Second)) {
		t.Fatal("não liberou depois da janela")
	}
}

func TestPerfilEfetivo(t *testing.T) {
	for _, c := range []struct {
		conta     bool
		visao     string
		campo     bool
		perfil    string
		adminReal bool
	}{
		{false, "", false, "gestor", false},
		{false, "administrador", false, "gestor", false}, // Sessão antiga não mantém o perfil escolhido.
		{false, "consulta", false, "gestor", false},
		{false, "administrador", true, "agente", false},
		{true, "", false, "administrador", true},
		{true, "agente", false, "administrador", true},
		{true, "gestor", false, "gestor", false},
		{true, "gestor", true, "agente", false},
		{true, "", true, "agente", true},
	} {
		if p, r := perfilEfetivo(c.conta, c.visao, c.campo); p != c.perfil || r != c.adminReal {
			t.Errorf("%+v: %s %v", c, p, r)
		}
	}
	// O cabeçalho do campo é enviado pelo cliente, então só pode reduzir o acesso.
	for _, cap := range capacidadesPerfil["agente"] {
		for _, p := range []string{"gestor", "administrador"} {
			if !permitido(&sessaoAtual{Perfil: p}, []string{cap}) {
				t.Errorf("%s não tem %s", p, cap)
			}
		}
	}
}

func TestGestorVeMudancaDeEndereco(t *testing.T) {
	texto := `[{"logradouro":"RUA A, 10","numero":"10","endereco_novo":"RUA B, 20","registrado_por":"Fulana","dados":{"endereco_informado":"RUA B, 20"}}]`
	ler := func() (v any) {
		if err := json.Unmarshal([]byte(texto), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	gestor := mascararCom(ler(), false, true, []byte("chave")).([]any)[0].(map[string]any)
	if gestor["endereco_novo"] != "RUA B, 20" || gestor["dados"].(map[string]any)["endereco_informado"] != "RUA B, 20" || gestor["registrado_por"] != "Fulana" {
		t.Errorf("gestor sem a mudança de endereço: %v", gestor)
	}
	if gestor["numero"] != nil || gestor["logradouro"] != "RUA A" {
		t.Errorf("número do cadastro deve seguir oculto: %v", gestor)
	}
	outro := mascararCom(ler(), false, false, []byte("chave")).([]any)[0].(map[string]any)
	if outro["endereco_novo"] != nil || outro["dados"].(map[string]any)["endereco_informado"] != nil {
		t.Errorf("outros perfis não recebem a mudança: %v", outro)
	}
}

func TestPainelSoLeitura(t *testing.T) {
	t.Setenv("OPERACAO_DEMO", "1")
	req := func(metodo, caminho, app string) *http.Request {
		r := httptest.NewRequest(metodo, caminho, nil)
		if app != "" {
			r.Header.Set(cabecalhoApp, app)
		}
		return r
	}
	gestor := &sessaoAtual{Perfil: "gestor"}
	casos := []struct {
		nome string
		s    *sessaoAtual
		r    *http.Request
		quer bool
	}{
		{"gestor lê", gestor, req("GET", "/api/v1/demo/estado", ""), false},
		{"gestor grava pelo painel", gestor, req("POST", "/api/v1/demo/eventos", ""), true},
		{"gestor encerra ciclo", gestor, req("POST", "/api/v1/demo/ciclos/2/fechar", ""), true},
		{"app de campo grava", &sessaoAtual{Perfil: "agente"}, req("POST", "/api/v1/demo/eventos", "campo"), false},
		{"registro de exportação", gestor, req("POST", "/api/v1/auditoria/exportacao", ""), false},
		{"conta administradora na visão de gestor", &sessaoAtual{Perfil: "gestor", AdminConta: true}, req("POST", "/api/v1/demo/eventos", ""), false},
		{"uso local", &sessaoAtual{Perfil: "administrador", Local: true}, req("POST", "/api/v1/demo/eventos", ""), false},
	}
	for _, c := range casos {
		if got := painelSoLeitura(c.s, c.r); got != c.quer {
			t.Errorf("%s: %v, esperado %v", c.nome, got, c.quer)
		}
	}
	t.Setenv("OPERACAO_DEMO", "")
	if painelSoLeitura(gestor, req("POST", "/api/v1/demo/eventos", "")) {
		t.Error("fora da demonstração o painel deve gravar")
	}
}

func TestUrlsExtras(t *testing.T) {
	urls, ok := lerUrlsExtras(" https://b.exemplo.com.br/ , ,https://c.exemplo.com.br")
	if !ok || len(urls) != 2 || urls[0] != "https://b.exemplo.com.br" || urls[1] != "https://c.exemplo.com.br" {
		t.Fatalf("lista lida errado: %v %v", urls, ok)
	}
	for _, s := range []string{"http://b.exemplo.com.br", "https://b.exemplo.com.br/caminho", "b.exemplo.com.br", "https://b.exemplo.com.br?x=1"} {
		if _, ok := lerUrlsExtras(s); ok {
			t.Errorf("aceitou %q", s)
		}
	}
	c := configAuth{urlBase: "https://a.exemplo.com.br", urlsExtras: urls}
	for _, o := range []string{"https://a.exemplo.com.br", "https://b.exemplo.com.br"} {
		if !c.origemPermitida(o) {
			t.Errorf("recusou %s", o)
		}
	}
	for _, o := range []string{"", "null", "https://evil.com", "https://b.exemplo.com.br.evil.com", "http://b.exemplo.com.br"} {
		if c.origemPermitida(o) {
			t.Errorf("aceitou %s", o)
		}
	}
	r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/pedir", nil)
	r.Header.Set("Origin", "https://b.exemplo.com.br")
	if c.baseDe(r) != "https://b.exemplo.com.br" {
		t.Error("link não usou o endereço de origem")
	}
	r.Header.Set("Origin", "https://evil.com")
	if c.baseDe(r) != "https://a.exemplo.com.br" {
		t.Error("origem desconhecida não caiu no endereço principal")
	}
}
