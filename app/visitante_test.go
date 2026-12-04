package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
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
	for _, v := range []string{"desligado", "", "1", f(-time.Second), f(validadeVisitante + time.Hour)} {
		if !prazoVisitante(v, agora).IsZero() {
			t.Errorf("%q ficou ligado", v)
		}
	}
}

func TestVisitanteSoLe(t *testing.T) {
	s := sessaoVisitante()
	if s.AdminReal || s.AdminConta || s.UsuarioID != 0 {
		t.Fatal("visitante com conta")
	}
	for _, c := range []string{"sistema_real", "pessoas", "exportar", "config", "campo", "edl", "rotas", "conferencia", "pendencias"} {
		if permitido(s, []string{c}) {
			t.Errorf("visitante com %s", c)
		}
	}
	for _, c := range [][2]string{{"GET", "/api/v1/demo/ciclos/1/rota"}, {"GET", "/api/v1/pessoas"}, {"GET", "/api/v1/dados/tabelas"}, {"GET", "/api/v1/objetos"}, {"GET", "/api/v1/cadastro-pontos/ovt"},
		{"GET", "/api/v1/acessos"}, {"GET", "/api/v1/auditoria"}, {"GET", "/sistema/prefect/"}, {"GET", "/sistema/spark/"}} {
		if permitido(s, regraRota(c[0], c[1])) {
			t.Errorf("visitante acessa %s", c[1])
		}
	}
	for _, c := range []string{"/api/v1/vigilancia/resumo", "/api/v1/demo/ciclos/1/palhetas", "/api/v1/demo/rotas", "/api/v1/processamento", "/geo/ovitrampas.json"} {
		if !permitido(s, regraRota(http.MethodGet, c)) {
			t.Errorf("visitante sem leitura de %s", c)
		}
	}
	for _, tipo := range []string{"visita", "edl_visita", "etapa", "leitura", "devolucao", "conferencia", "endereco"} {
		for _, etapa := range []string{"apoio", "laboratorio", ""} {
			if permiteEvento(s, tipo, etapa) {
				t.Errorf("visitante registra %s", tipo)
			}
		}
	}
	// No app de campo o visitante é um agente fictício: registra visitas e baixa a rota, nada além.
	c := sessaoVisitante()
	c.Perfil = "agente"
	if !permiteEvento(c, "visita", "") || !permiteEvento(c, "edl_visita", "") || !permitido(c, regraRota("GET", "/api/v1/demo/ciclos/1/rota")) {
		t.Error("visitante no app de campo não registra visita")
	}
	for _, tipo := range []string{"etapa", "leitura", "devolucao", "conferencia"} {
		for _, etapa := range []string{"apoio", "laboratorio", ""} {
			if permiteEvento(c, tipo, etapa) {
				t.Errorf("visitante no app de campo registra %s %s", tipo, etapa)
			}
		}
	}
	if permitido(c, regraRota("POST", "/api/v1/demo/ciclos/1/fechar")) || permitido(c, regraRota("GET", "/api/v1/pessoas")) {
		t.Error("visitante no app de campo com função de gestão")
	}
	if visitaDe(httptest.NewRequest("GET", "/", nil)) {
		t.Error("requisição sem sessão virou visita")
	}
}

func TestVisitanteNaoRecebePessoas(t *testing.T) {
	var v any
	if err := json.Unmarshal([]byte(`[{"codigo":"ABC0001","registrado_por":"Fulana","dados":{"matricula":"123","tecnico":"Beltrana","endereco_informado":"Rua X, 10","lista":[{"conferida_por":"Fulana"}]}}]`), &v); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(semPessoas(mascarar(v, false, []byte("chave"))))
	for _, x := range []string{"Fulana", "Beltrana", "123", "Rua X"} {
		if strings.Contains(string(b), x) {
			t.Errorf("vazou %s em %s", x, b)
		}
	}
	if !strings.Contains(string(b), "ABC0001") {
		t.Error("removeu o que não é pessoal")
	}
}
