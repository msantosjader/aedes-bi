package main

import "testing"

func TestValidarRota(t *testing.T) {
	id := int64(3)
	if err := validarRota(entradaRota{Armadilhas: []int{1, 2}, AgenteID: &id}); err != nil {
		t.Fatal(err)
	}
	if err := validarRota(entradaRota{Armadilhas: []int{1}}); err != nil {
		t.Fatal("limpar rota deve ser aceito")
	}
	zero := int64(0)
	for _, b := range []entradaRota{{}, {Armadilhas: []int{0}}, {Armadilhas: []int{1}, AgenteID: &zero}, {Armadilhas: make([]int, maxOvtsPorAtribuicao+1)}} {
		if validarRota(b) == nil {
			t.Errorf("aceitou %d OVTs", len(b.Armadilhas))
		}
	}
}

func TestPermissaoRotas(t *testing.T) {
	for _, c := range []struct {
		perfil, metodo string
		pode           bool
	}{{"gestor", "PUT", true}, {"supervisor", "PUT", true}, {"administrador", "PUT", true}, {"analista", "GET", true}, {"analista", "PUT", false}, {"agente", "GET", false}, {"apoio", "PUT", false}, {"laboratorio", "GET", false}, {"consulta", "GET", false}} {
		if permitido(&sessaoAtual{Perfil: c.perfil}, regraRota(c.metodo, "/api/v1/demo/rotas")) != c.pode {
			t.Errorf("%s %s", c.perfil, c.metodo)
		}
	}
}

func TestDistritosLimitados(t *testing.T) {
	if d, ok := distritosLimitados(&sessaoAtual{Perfil: "supervisor", PessoaDistritos: []int{2}}); !ok || len(d) != 1 {
		t.Fatal("supervisor deve ficar limitado")
	}
	if d, ok := distritosLimitados(&sessaoAtual{Perfil: "supervisor"}); !ok || len(d) != 0 {
		t.Fatal("supervisor sem pessoa não pode atribuir")
	}
	if _, ok := distritosLimitados(&sessaoAtual{Perfil: "gestor"}); ok {
		t.Fatal("gestor não tem limite")
	}
}
