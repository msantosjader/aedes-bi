package main

import (
	"net/url"
	"testing"
)

func TestLerConsultaOcorrencias(t *testing.T) {
	c, err := lerConsultaOcorrencias(url.Values{})
	if err != nil || c.janela != 12 || c.minimo != 3 || len(c.tipos) != 7 || c.ciclo != nil {
		t.Fatalf("padrão = %+v, %v", c, err)
	}
	c, err = lerConsultaOcorrencias(url.Values{"ciclo": {"60"}, "janela": {"6"}, "minimo": {"6"}, "tipos": {"ovt_extraviada,ovt_extraviada"}})
	if err != nil || *c.ciclo != 60 || c.janela != 6 || c.minimo != 6 || len(c.tipos) != 1 {
		t.Fatalf("consulta = %+v, %v", c, err)
	}
	for _, q := range []url.Values{{"ciclo": {"x"}}, {"janela": {"7"}}, {"minimo": {"0"}}, {"janela": {"6"}, "minimo": {"7"}}, {"tipos": {"outro"}}, {"tipos": {"fechado,"}}, {"tipos": {"sem_acesso"}}} {
		if _, err := lerConsultaOcorrencias(q); err == nil {
			t.Errorf("aceitou %v", q)
		}
	}
}
