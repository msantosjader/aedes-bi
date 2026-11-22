package main

import (
	"net/url"
	"testing"
)

func TestLerConsultaVigilancia(t *testing.T) {
	c, err := lerConsultaVigilancia(url.Values{})
	if err != nil || c.ciclo != nil || c.nivel != "bairro" {
		t.Fatalf("padrão = %+v, %v", c, err)
	}
	c, err = lerConsultaVigilancia(url.Values{"ciclo": {"12"}, "nivel": {"hexagono"}})
	if err != nil || c.ciclo == nil || *c.ciclo != 12 || c.nivel != "hexagono" {
		t.Fatalf("consulta = %+v, %v", c, err)
	}
	for _, q := range []url.Values{{"ciclo": {"x"}}, {"ciclo": {"0"}}, {"nivel": {"municipio"}}} {
		if _, err := lerConsultaVigilancia(q); err == nil {
			t.Errorf("aceitou %v", q)
		}
	}
}
