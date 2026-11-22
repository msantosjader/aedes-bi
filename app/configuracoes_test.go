package main

import (
	"strings"
	"testing"
)

func TestLerPrazoEdl(t *testing.T) {
	if v, err := lerPrazoEdl(strings.NewReader(`{"prazo_dias":null}`)); err != nil || v != nil {
		t.Fatalf("desligar = %v, %v", v, err)
	}
	for _, dias := range []string{"1", "30", "365"} {
		v, err := lerPrazoEdl(strings.NewReader(`{"prazo_dias":` + dias + `}`))
		if err != nil || v == nil {
			t.Fatalf("prazo %s = %v, %v", dias, v, err)
		}
	}
	for _, corpo := range []string{`{}`, `x`, `{"prazo_dias":0}`, `{"prazo_dias":366}`, `{"prazo_dias":1.5}`, `{"prazo_dias":"30"}`} {
		if _, err := lerPrazoEdl(strings.NewReader(corpo)); err == nil {
			t.Errorf("aceitou %s", corpo)
		}
	}
}
