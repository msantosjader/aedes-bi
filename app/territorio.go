package main

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
)

const (
	recife = "2611606"
	// Acima deste número de municípios, chuva e temperatura são mostradas por município.
	limiteHexagonos = 25
)

var codigoIBGE = regexp.MustCompile(`^\d{7}$`)

// territorio lê a seleção da consulta. Sem parâmetros, o padrão é Recife.
func (a *App) territorio(ctx context.Context, r *http.Request) ([]string, error) {
	q := r.URL.Query()
	if uf := q.Get("uf"); uf != "" {
		if uf != "PE" {
			return nil, errors.New("UF indisponível")
		}
		linhas, err := a.db.Query(ctx, `SELECT ibge FROM ref.municipio WHERE uf='PE' ORDER BY 1`)
		if err != nil {
			return nil, err
		}
		defer linhas.Close()
		var ids []string
		for linhas.Next() {
			var id string
			if err := linhas.Scan(&id); err != nil {
				return nil, err
			}
			ids = append(ids, id)
		}
		return ids, linhas.Err()
	}
	texto := q.Get("municipios")
	if texto == "" {
		texto = q.Get("municipio")
	}
	if texto == "" {
		return []string{recife}, nil
	}
	return validarMunicipios(strings.Split(texto, ","))
}

func validarMunicipios(lista []string) ([]string, error) {
	vistos := map[string]bool{}
	var ids []string
	for _, id := range lista {
		id = strings.TrimSpace(id)
		if !codigoIBGE.MatchString(id) {
			return nil, errors.New("município inválido")
		}
		if !vistos[id] {
			vistos[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 || len(ids) > 200 {
		return nil, errors.New("seleção de municípios inválida")
	}
	return ids, nil
}

// territorioOuErro responde 400 quando a seleção é inválida.
func (a *App) territorioOuErro(w http.ResponseWriter, r *http.Request) ([]string, bool) {
	ctx, c := ctxCurto(r)
	defer c()
	ids, err := a.territorio(ctx, r)
	if err != nil {
		erro(w, 400, err.Error())
		return nil, false
	}
	return ids, true
}
