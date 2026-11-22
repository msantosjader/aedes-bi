package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestValidarEvento(t *testing.T) {
	agora := time.Date(2026, 11, 22, 12, 0, 0, 0, time.UTC)
	base := eventoDemo{ID: "6f1c2f8e-1111-4222-8333-444455556666", PalhetaID: 1, Tipo: "visita", OcorridoEm: "2026-11-20T10:00:00-03:00", Dados: map[string]any{"situacao": "visitado"}}
	if err := validarEvento(base, agora); err != nil {
		t.Fatal(err)
	}
	casos := map[string]func(*eventoDemo){
		"id":       func(e *eventoDemo) { e.ID = "x" },
		"palheta":  func(e *eventoDemo) { e.PalhetaID = 0 },
		"data":     func(e *eventoDemo) { e.OcorridoEm = "2026-12-20T10:00:00-03:00" },
		"situacao": func(e *eventoDemo) { e.Dados = map[string]any{"situacao": "outra"} },
		"ovos":     func(e *eventoDemo) { e.Tipo = "leitura"; e.Dados = map[string]any{"ovos": 1.5} },
		"motivo":   func(e *eventoDemo) { e.Tipo = "devolucao"; e.Dados = map[string]any{"motivo": " "} },
		"tipo":     func(e *eventoDemo) { e.Tipo = "outro" },
	}
	for nome, muda := range casos {
		e := base
		muda(&e)
		if validarEvento(e, agora) == nil {
			t.Errorf("aceitou %s", nome)
		}
	}
}

func TestValidarVisitaEdl(t *testing.T) {
	agora := time.Date(2026, 11, 22, 12, 0, 0, 0, time.UTC)
	base := eventoDemo{ID: "6f1c2f8e-1111-4222-8333-444455556666", EdlPontoID: 3, Tipo: "edl_visita", OcorridoEm: "2026-11-20T10:00:00-03:00", Dados: map[string]any{"resultado": "realizada", "agua": "baixa", "tela_trocada": true}}
	if err := validarEvento(base, agora); err != nil {
		t.Fatal(err)
	}
	for _, d := range []map[string]any{{"resultado": "x"}, {"resultado": "realizada", "agua": "muita"}, {"resultado": "realizada", "tela_trocada": "sim"}, {"resultado": "realizada", "quantidade": 1.5}, {"resultado": "realizada", "quantidade": -1.0}, {"resultado": "realizada", "quantidade": 1000.0}, {"resultado": "realizada", "quantidade": "6"}, {"resultado": "fechado", "quantidade": 6.0}} {
		e := base
		e.Dados = d
		if validarEvento(e, agora) == nil {
			t.Errorf("aceitou %v", d)
		}
	}
}

func TestValidarEtapasELeitura(t *testing.T) {
	agora := time.Date(2026, 11, 22, 12, 0, 0, 0, time.UTC)
	e := eventoDemo{ID: "6f1c2f8e-1111-4222-8333-444455556666", PalhetaID: 1, Tipo: "etapa", OcorridoEm: "2026-11-20T10:00:00-03:00", Dados: map[string]any{"etapa": "apoio"}}
	if err := validarEvento(e, agora); err != nil {
		t.Fatal(err)
	}
	e.Dados = map[string]any{"etapa": "outra"}
	if validarEvento(e, agora) == nil {
		t.Error("aceitou etapa inválida")
	}
	e.Tipo, e.Dados = "leitura", map[string]any{"ovos": 10.0}
	if validarEvento(e, agora) == nil {
		t.Error("aceitou leitura sem técnico")
	}
	e.Dados["tecnico"] = "Técnico"
	if err := validarEvento(e, agora); err != nil {
		t.Fatal(err)
	}
}

func TestMontarCalendario(t *testing.T) {
	c, err := montarCalendario(13, []string{"13/07/2026", "27/07/2026", " 10/08/2026 "})
	if err != nil || len(c) != 3 || c[0].Numero != 13 || c[0].Coleta.Format("02/01/2006") != "27/07/2026" || c[2].Coleta.Format("02/01/2006") != "24/08/2026" {
		t.Fatalf("calendário errado: %v %v", c, err)
	}
	for _, l := range [][]string{{"2026-07-13"}, {"31/02/2026"}, {"27/07/2026", "13/07/2026"}, {}} {
		if _, err := montarCalendario(1, l); err == nil {
			t.Errorf("aceitou %v", l)
		}
	}
}

func TestValidarCiclo(t *testing.T) {
	ok := dadosCiclo{Ano: 2027, Numero: 1, Instalacao: "2027-01-14", Coleta: "2027-01-28"}
	if err := validarCiclo(ok); err != nil {
		t.Fatal(err)
	}
	for _, c := range []dadosCiclo{{2027, 0, "2027-01-14", "2027-01-28"}, {1999, 1, "2027-01-14", "2027-01-28"}, {2027, 1, "2027-01-28", "2027-01-28"}, {2027, 1, "x", "2027-01-28"}} {
		if validarCiclo(c) == nil {
			t.Errorf("aceitou %+v", c)
		}
	}
}

func TestDemoDesligadaPorPadrao(t *testing.T) {
	t.Setenv("OPERACAO_DEMO", "")
	chamou := false
	h := comDemo(func(_ http.ResponseWriter, _ *http.Request) { chamou = true })
	w := httptest.NewRecorder()
	h(w, httptest.NewRequest("GET", "/api/v1/demo/estado", nil))
	if chamou || w.Code != 404 {
		t.Fatalf("demo respondeu com %d", w.Code)
	}
}
