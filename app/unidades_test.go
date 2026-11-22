package main

import (
	"net/url"
	"testing"
)

func TestLerConsultaUnidadePadrao(t *testing.T) {
	c, err := lerConsultaUnidade(url.Values{})
	if err != nil || c.dias != 7 || c.nivel != "distrito" || c.distrito != nil {
		t.Fatalf("padrão = %+v, %v", c, err)
	}
}

func TestLerConsultaUnidadeBairrosDoDistrito(t *testing.T) {
	c, err := lerConsultaUnidade(url.Values{"nivel": {"bairro"}, "distrito": {"3"}, "dias": {"30"}})
	if err != nil || c.dias != 30 || c.nivel != "bairro" || c.distrito == nil || *c.distrito != 3 {
		t.Fatalf("bairros = %+v, %v", c, err)
	}
}

func TestLerConsultaUnidadeRejeitaInvalidos(t *testing.T) {
	for _, q := range []url.Values{
		{"dias": {"10"}}, {"nivel": {"hexagono"}}, {"nivel": {"bairro"}, "distrito": {"x"}},
		{"nivel": {"bairro"}, "distrito": {"0"}}, {"distrito": {"3"}},
	} {
		if _, err := lerConsultaUnidade(q); err == nil {
			t.Errorf("aceitou %v", q)
		}
	}
}
