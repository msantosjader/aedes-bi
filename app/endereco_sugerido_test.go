package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSugerirEndereco(t *testing.T) {
	var consultas int
	falso := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		consultas++
		if r.URL.Query().Get("lat") != "-8.068700" || r.Header.Get("User-Agent") == "" {
			t.Errorf("consulta inesperada: %s %q", r.URL.RawQuery, r.Header.Get("User-Agent"))
		}
		w.Write([]byte(`{"address":{"road":"Rua Tinhorão","suburb":"Afogados","postcode":"50770-000"}}`))
	}))
	defer falso.Close()
	antes := urlNominatim
	urlNominatim = falso.URL
	defer func() { urlNominatim = antes }()
	a := &App{}

	rec := httptest.NewRecorder()
	a.sugerirEndereco(rec, httptest.NewRequest("GET", "/api/v1/cadastro-pontos/endereco-sugerido?lat=-8.0687&lon=-34.90703", nil))
	var s enderecoSugerido
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &s) != nil || s.Logradouro != "RUA TINHORÃO" || s.Bairro != "Afogados" {
		t.Fatalf("resposta %d %s", rec.Code, rec.Body.String())
	}

	for _, q := range []string{"lat=-23.5&lon=-46.6", "lat=x&lon=-34.9", "lon=-34.9"} {
		rec = httptest.NewRecorder()
		a.sugerirEndereco(rec, httptest.NewRequest("GET", "/api/v1/cadastro-pontos/endereco-sugerido?"+q, nil))
		if rec.Code != 400 {
			t.Errorf("%s: esperado 400, veio %d", q, rec.Code)
		}
	}
	if consultas != 1 {
		t.Errorf("posições inválidas não devem chegar ao serviço: %d consultas", consultas)
	}
}

func TestRegraSugestaoEndereco(t *testing.T) {
	if got := regraRota("GET", "/api/v1/cadastro-pontos/endereco-sugerido"); len(got) != 1 || got[0] != "sistema_real" {
		t.Errorf("a sugestão deve exigir o mesmo acesso do cadastro: %v", got)
	}
}
