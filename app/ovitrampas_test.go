package main

import (
	"net/url"
	"testing"
)

func TestLerUnidadeOvt(t *testing.T) {
	if n, id, err := lerUnidadeOvt(url.Values{}); err != nil || n != "municipio" || id != 2611606 {
		t.Fatalf("padrão = %s %d %v", n, id, err)
	}
	if n, id, err := lerUnidadeOvt(url.Values{"nivel": {"bairro"}, "id": {"7"}}); err != nil || n != "bairro" || id != 7 {
		t.Fatalf("bairro = %s %d %v", n, id, err)
	}
	for _, q := range []url.Values{{"nivel": {"x"}, "id": {"1"}}, {"nivel": {"bairro"}}, {"nivel": {"bairro"}, "id": {"0"}}} {
		if _, _, err := lerUnidadeOvt(q); err == nil {
			t.Errorf("aceitou %v", q)
		}
	}
}

func TestLerCalorOvt(t *testing.T) {
	c, d, err := lerCalorOvt(url.Values{"ciclo": {"3"}, "distrito": {"2"}})
	if err != nil || *c != 3 || *d != 2 {
		t.Fatalf("calor = %v %v %v", c, d, err)
	}
	if _, _, err := lerCalorOvt(url.Values{"distrito": {"x"}}); err == nil {
		t.Error("aceitou distrito inválido")
	}
}
