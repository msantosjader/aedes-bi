package main

import "testing"

func TestLerRaioEdl(t *testing.T) {
	if v, err := lerRaioEdl(""); err != nil || v != 200 {
		t.Fatalf("padrão = %d, %v", v, err)
	}
	if v, err := lerRaioEdl("350"); err != nil || v != 350 {
		t.Fatalf("raio = %d, %v", v, err)
	}
	for _, s := range []string{"x", "49", "1001"} {
		if _, err := lerRaioEdl(s); err == nil {
			t.Errorf("aceitou %s", s)
		}
	}
}
