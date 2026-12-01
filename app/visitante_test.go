package main

import (
	"net/http"
	"strconv"
	"testing"
	"time"
)

func TestCookieVisitante(t *testing.T) {
	a := &App{auth: configAuth{ativo: true, chave: []byte("chave-de-teste-com-32-caracteres")}}
	agora := time.Now()
	novo := func(d time.Duration) string {
		e := strconv.FormatInt(agora.Add(d).Unix(), 10)
		return e + "." + a.assinaturaVisitante(e)
	}
	if !a.cookieVisitanteValido(novo(time.Hour), agora) {
		t.Error("recusou cookie válido")
	}
	e := strconv.FormatInt(agora.Add(48*time.Hour).Unix(), 10)
	outra := &App{auth: configAuth{chave: []byte("outra-chave-de-teste-32-caracter")}}
	for _, v := range []string{"", ".", "abc", novo(-time.Minute), e + "." + outra.assinaturaVisitante(e), e + ".", e + novo(time.Hour)[10:]} {
		if a.cookieVisitanteValido(v, agora) {
			t.Errorf("aceitou %q", v)
		}
	}
}

func TestPrazoVisitante(t *testing.T) {
	agora := time.Now()
	f := func(d time.Duration) string { return agora.Add(d).UTC().Format(time.RFC3339) }
	if prazoVisitante(f(time.Hour), agora).IsZero() {
		t.Error("prazo válido ficou desligado")
	}
	for _, v := range []string{"desligado", "", "1", f(-time.Second), f(72 * time.Hour)} {
		if !prazoVisitante(v, agora).IsZero() {
			t.Errorf("%q ficou ligado", v)
		}
	}
}

func TestVisitanteSoVePaineis(t *testing.T) {
	s := sessaoVisitante()
	if s.AdminReal || s.AdminConta || s.UsuarioID != 0 {
		t.Fatal("visitante com conta")
	}
	if c := capacidades(s); len(c) != 1 || c[0] != "paineis" {
		t.Errorf("capacidades: %v", c)
	}
	for _, c := range [][2]string{{"GET", "/geo/ovitrampas.json"}, {"GET", "/geo/edls.json"}, {"GET", "/api/v1/ovitrampas/ponto/MGR5012"}, {"GET", "/api/v1/demo/ciclos/1/palhetas"}, {"GET", "/api/v1/demo/ciclos/1/rota"},
		{"GET", "/api/v1/demo/ocorrencias"}, {"GET", "/api/v1/demo/recuperacoes"}, {"GET", "/api/v1/demo/edls"}, {"GET", "/api/v1/demo/pessoas"}, {"GET", "/api/v1/pessoas"}, {"GET", "/api/v1/dados/tabelas"}, {"GET", "/api/v1/objetos"},
		{"GET", "/api/v1/acessos"}, {"GET", "/api/v1/auditoria"}, {"GET", "/sistema/prefect/"}, {"GET", "/api/v1/processamento"}, {"PUT", "/api/v1/configuracoes/edl-prazo"}, {"PUT", "/api/v1/configuracoes/ovt-recuperadas"}, {"POST", "/api/v1/importacoes"}, {"POST", "/api/v1/demo/ciclos"}} {
		if permitido(s, regraRota(c[0], c[1])) {
			t.Errorf("visitante acessa %s %s", c[0], c[1])
		}
	}
	for _, tipo := range []string{"visita", "edl_visita", "etapa", "leitura", "devolucao", "conferencia", "endereco"} {
		if permiteEvento(s, tipo, "apoio") {
			t.Errorf("visitante registra %s", tipo)
		}
	}
	if !permitido(s, regraRota(http.MethodGet, "/api/v1/vigilancia/resumo")) {
		t.Error("visitante sem painéis")
	}
}
