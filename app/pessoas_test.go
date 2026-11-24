package main

import "testing"

func TestValidarPessoa(t *testing.T) {
	v, err := validarPessoa(entradaPessoa{Nome: "  Ana   Lima ", Matricula: "12345", Email: " ANA@cesar.school ", Perfil: "supervisor", Distritos: []int{2, 1, 2}}, "cesar.school")
	if err != nil || v.Nome != "Ana Lima" || v.Email != "ana@cesar.school" || len(v.Distritos) != 2 || v.Distritos[0] != 1 {
		t.Fatalf("%+v, %v", v, err)
	}
	for _, perfil := range []string{"analista", "agente"} {
		if v, err = validarPessoa(entradaPessoa{Nome: "Ana", Perfil: perfil, Distritos: []int{1}}, "cesar.school"); err != nil || len(v.Distritos) != 0 {
			t.Fatalf("%s com distrito: %+v, %v", perfil, v, err)
		}
	}
	if v, err = validarPessoa(entradaPessoa{Nome: "Ana", Perfil: "consulta"}, "cesar.school"); err != nil || len(v.Distritos) != 0 {
		t.Fatalf("analista com distrito: %+v, %v", v, err)
	}
	for _, b := range []entradaPessoa{{Perfil: "agente"}, {Nome: "A", Perfil: "x"}, {Nome: "A", Perfil: "agente", Matricula: "12"}, {Nome: "A", Perfil: "agente", Email: "a@gmail.com"}, {Nome: "A", Perfil: "supervisor", Distritos: []int{-1}}, {Nome: "A", Perfil: "supervisor"}} {
		if _, err := validarPessoa(b, "cesar.school"); err == nil {
			t.Errorf("aceitou %+v", b)
		}
	}
}

func TestAutorizarPessoa(t *testing.T) {
	const adminEmail = "admin@cesar.school"
	admin := &sessaoAtual{UsuarioID: 1, Email: adminEmail, AdminReal: true}
	gestor := &sessaoAtual{UsuarioID: 2, Email: "g@cesar.school", PerfilCadastrado: "gestor"}
	casos := []struct {
		nome   string
		s      *sessaoAtual
		id     int64
		email  string
		perfil string
		novo   string
		ativo  bool
		pode   bool
	}{
		{"gestor cria agente", gestor, 0, "", "", "agente", true, true},
		{"gestor altera analista", gestor, 3, "", "analista", "supervisor", true, true},
		{"gestor não cria admin", gestor, 0, "", "", "administrador", true, false},
		{"gestor não promove", gestor, 3, "", "analista", "administrador", true, false},
		{"gestor não altera admin", gestor, 1, adminEmail, "administrador", "administrador", true, false},
		{"gestor não muda o próprio perfil", gestor, 2, "g@cesar.school", "gestor", "analista", true, false},
		{"gestor não se desativa", gestor, 2, "g@cesar.school", "gestor", "gestor", false, false},
		{"admin altera gestor", admin, 2, "g@cesar.school", "gestor", "analista", true, true},
		{"admin não cria outro admin", admin, 0, "", "", "administrador", true, false},
		{"admin não deixa de ser admin", admin, 1, adminEmail, "administrador", "gestor", true, false},
		{"admin não se desativa", admin, 1, adminEmail, "administrador", "administrador", false, false},
		{"admin edita o próprio nome", admin, 1, adminEmail, "administrador", "administrador", true, true},
	}
	for _, c := range casos {
		err := autorizarPessoa(c.s, adminEmail, c.id, c.email, c.perfil, entradaPessoa{Perfil: c.novo, Email: c.email}, c.ativo)
		if (err == nil) != c.pode {
			t.Errorf("%s: %v", c.nome, err)
		}
	}
}

func TestCapacidadePessoas(t *testing.T) {
	if permitido(&sessaoAtual{Perfil: "gestor", PerfilCadastrado: "consulta"}, regraRota("PUT", "/api/v1/pessoas/1")) {
		t.Error("perfil escolhido na demonstração gerenciou pessoas")
	}
	if !permitido(&sessaoAtual{Perfil: "gestor", PerfilCadastrado: "gestor"}, regraRota("POST", "/api/v1/pessoas")) {
		t.Error("gestor cadastrado perdeu acesso")
	}
	if !permitido(&sessaoAtual{Perfil: "administrador", AdminReal: true}, regraRota("GET", "/api/v1/pessoas")) {
		t.Error("administrador perdeu acesso")
	}
	if permitido(&sessaoAtual{Perfil: "consulta", PerfilCadastrado: "gestor"}, regraRota("POST", "/api/v1/pessoas")) {
		t.Error("gestor atuando como consulta gerenciou pessoas")
	}
	if permitido(&sessaoAtual{Perfil: "agente", AdminReal: true}, regraRota("GET", "/api/v1/pessoas")) {
		t.Error("administrador atuando como agente viu pessoas")
	}
	if permitido(&sessaoAtual{Perfil: "consulta"}, regraRota("GET", "/api/v1/demo/pessoas")) {
		t.Error("consulta viu a lista da operação")
	}
	if !permitido(&sessaoAtual{Perfil: "laboratorio"}, regraRota("GET", "/api/v1/demo/pessoas")) {
		t.Error("laboratório sem lista")
	}
}
