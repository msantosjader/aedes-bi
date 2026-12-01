package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"
)

const maxOvtsPorAtribuicao = 3000

type entradaRota struct {
	Armadilhas   []int  `json:"armadilhas"`
	AgenteID     *int64 `json:"agente_id"`
	Substituicao bool   `json:"substituicao"`
}

func validarRota(b entradaRota) error {
	if len(b.Armadilhas) == 0 || len(b.Armadilhas) > maxOvtsPorAtribuicao {
		return errors.New("selecione ao menos uma OVT")
	}
	for _, id := range b.Armadilhas {
		if id <= 0 {
			return errors.New("OVT inválida")
		}
	}
	if b.AgenteID != nil && *b.AgenteID <= 0 {
		return errors.New("agente inválido")
	}
	return nil
}

// distritosLimitados devolve os distritos do supervisor. Os outros perfis com permissão veem a cidade toda.
func distritosLimitados(s *sessaoAtual) ([]int, bool) {
	if s == nil || s.Perfil != "supervisor" {
		return nil, false
	}
	if s.PessoaDistritos == nil {
		return []int{}, true
	}
	return s.PessoaDistritos, true
}

func limiteDistritos(s *sessaoAtual) any {
	if d, ok := distritosLimitados(s); ok {
		return d
	}
	return nil
}

// filtroDS monta o filtro por nome do distrito. Sem limite, o parâmetro é nulo e nada é filtrado.
func filtroDS(coluna string, n int) string {
	return fmt.Sprintf("($%d::int[] IS NULL OR EXISTS (SELECT 1 FROM ref.distrito_sanitario dx WHERE dx.municipio_ibge = '2611606' AND dx.nome = %s AND dx.id = ANY($%d::int[])))", n, coluna, n)
}

func (a *App) palhetaNoDistrito(ctx context.Context, s *sessaoAtual, palheta int64) (bool, error) {
	d, ok := distritosLimitados(s)
	if !ok {
		return true, nil
	}
	var dentro bool
	err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM demo.palheta p JOIN demo.armadilha x ON x.id = p.armadilha_id
	  JOIN ref.distrito_sanitario dx ON dx.nome = x.ds AND dx.municipio_ibge = '2611606' WHERE p.id = $1 AND dx.id = ANY($2::int[]))`, palheta, d).Scan(&dentro)
	return dentro, err
}

func (a *App) edlNoDistrito(ctx context.Context, s *sessaoAtual, edl int64) (bool, error) {
	d, ok := distritosLimitados(s)
	if !ok {
		return true, nil
	}
	var dentro bool
	err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM vig.edl_ponto WHERE id = $1 AND distrito_id = ANY($2::int[]))`, edl, d).Scan(&dentro)
	return dentro, err
}

func (a *App) bairroNoDistrito(ctx context.Context, s *sessaoAtual, bairro int) (bool, error) {
	d, ok := distritosLimitados(s)
	if !ok {
		return true, nil
	}
	var dentro bool
	err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM ref.bairro WHERE id = $1 AND distrito_id = ANY($2::int[]))`, bairro, d).Scan(&dentro)
	return dentro, err
}

func (a *App) rotasAgentes(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/demo/rotas", comDemo(a.listarRotas))
	m.HandleFunc("PUT /api/v1/demo/rotas", comDemo(a.atribuirRota))
}

func (a *App) listarRotas(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var limite any
	if d, ok := distritosLimitados(sessaoDe(r)); ok {
		limite = d
	}
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'ciclo', (SELECT json_build_object('id', c.id, 'numero', c.numero, 'ano', c.ano) FROM demo.ciclo c WHERE c.status = 'aberto' ORDER BY c.ano DESC, c.numero DESC LIMIT 1),
	  'agentes', COALESCE((SELECT json_agg(json_build_object('id', u.id, 'nome', u.nome, 'matricula', u.matricula) ORDER BY u.nome) FROM acesso.usuario u WHERE u.perfil = 'agente' AND u.ativo AND u.nome IS NOT NULL AND (u.ficticio OR NOT $2::boolean)), '[]'),
	  'distritos_editaveis', (SELECT COALESCE(json_agg(d.nome), '[]') FROM ref.distrito_sanitario d WHERE $1::int[] IS NOT NULL AND d.id = ANY($1::int[])),
	  'limitado', $1::int[] IS NOT NULL,
	  'ovts', COALESCE((SELECT json_agg(x ORDER BY x.ds_ordem, x.bairro, x.ordem) FROM (
	    SELECT a.id, a.codigo, a.ds, array_position(ARRAY['DS I','DS II','DS III','DS IV','DS V','DS VI','DS VII','DS VIII'], a.ds) ds_ordem, a.bairro, a.ordem, a.quarteirao, a.logradouro, a.numero,
	           v.agente_id, v.agente_fixo, v.substituto_id
	    FROM demo.armadilha a JOIN demo.v_rota v ON v.armadilha_id = a.id WHERE a.vig_armadilha_id IS NOT NULL) x), '[]'))::text`, limite, visitaDe(r))
}

func (a *App) atribuirRota(w http.ResponseWriter, r *http.Request) {
	s := sessaoDe(r)
	var b entradaRota
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<18)).Decode(&b); err != nil {
		erro(w, 400, "dados inválidos")
		return
	}
	if err := validarRota(b); err != nil {
		erro(w, 400, err.Error())
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var existem, foraDoDistrito int
	var limite any
	if d, ok := distritosLimitados(s); ok {
		limite = d
	}
	if err = tx.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE $2::int[] IS NOT NULL AND NOT COALESCE(d.id = ANY($2::int[]), false))
	  FROM demo.armadilha x LEFT JOIN ref.distrito_sanitario d ON d.nome = x.ds AND d.municipio_ibge = '2611606' WHERE x.id = ANY($1::int[]) AND x.vig_armadilha_id IS NOT NULL`, b.Armadilhas, limite).Scan(&existem, &foraDoDistrito); err != nil {
		erroDB(w, err)
		return
	}
	if existem != len(uniq(b.Armadilhas)) {
		erro(w, 400, "OVT não encontrada")
		return
	}
	if foraDoDistrito > 0 {
		erro(w, http.StatusForbidden, "o supervisor só atribui OVTs do próprio distrito")
		return
	}
	if b.AgenteID != nil {
		var ok bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM acesso.usuario WHERE id = $1 AND perfil = 'agente' AND ativo)`, *b.AgenteID).Scan(&ok); err != nil {
			erroDB(w, err)
			return
		}
		if !ok {
			erro(w, 400, "agente não encontrado")
			return
		}
	}
	var ciclo *int
	if b.Substituicao {
		err = tx.QueryRow(ctx, `SELECT id FROM demo.ciclo WHERE status = 'aberto' ORDER BY ano DESC, numero DESC LIMIT 1`).Scan(&ciclo)
		if errors.Is(err, pgx.ErrNoRows) {
			erro(w, http.StatusConflict, "substituição exige um ciclo aberto")
			return
		}
		if err != nil {
			erroDB(w, err)
			return
		}
	}
	var usuario any
	if s != nil && s.UsuarioID != 0 {
		usuario = s.UsuarioID
	}
	perfil, pessoa := any(nil), pessoaAtuando(s)
	if s != nil {
		perfil = s.Perfil
	}
	if b.Substituicao {
		_, err = tx.Exec(ctx, `INSERT INTO demo.rota_historico (armadilha_id, ciclo_id, antes, depois, usuario_id, perfil, atuando_como)
		  SELECT x.id, $2::int, t.agente_id, $3::bigint, $4::bigint, $5::text, $6::bigint FROM demo.armadilha x
		  LEFT JOIN demo.rota_substituicao t ON t.armadilha_id = x.id AND t.ciclo_id = $2 WHERE x.id = ANY($1::int[]) AND t.agente_id IS DISTINCT FROM $3::bigint`, b.Armadilhas, *ciclo, b.AgenteID, usuario, perfil, pessoa)
		if err == nil && b.AgenteID == nil {
			_, err = tx.Exec(ctx, `DELETE FROM demo.rota_substituicao WHERE ciclo_id = $1 AND armadilha_id = ANY($2::int[])`, *ciclo, b.Armadilhas)
		} else if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO demo.rota_substituicao (ciclo_id, armadilha_id, agente_id) SELECT $1, x, $3 FROM unnest($2::int[]) x
			  ON CONFLICT (ciclo_id, armadilha_id) DO UPDATE SET agente_id = EXCLUDED.agente_id, criado_em = now()`, *ciclo, b.Armadilhas, *b.AgenteID)
		}
	} else {
		_, err = tx.Exec(ctx, `INSERT INTO demo.rota_historico (armadilha_id, antes, depois, usuario_id, perfil, atuando_como)
		  SELECT x.id, t.agente_id, $2::bigint, $3::bigint, $4::text, $5::bigint FROM demo.armadilha x
		  LEFT JOIN demo.rota t ON t.armadilha_id = x.id WHERE x.id = ANY($1::int[]) AND t.agente_id IS DISTINCT FROM $2::bigint`, b.Armadilhas, b.AgenteID, usuario, perfil, pessoa)
		if err == nil && b.AgenteID == nil {
			_, err = tx.Exec(ctx, `DELETE FROM demo.rota WHERE armadilha_id = ANY($1::int[])`, b.Armadilhas)
		} else if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO demo.rota (armadilha_id, agente_id) SELECT x, $2 FROM unnest($1::int[]) x
			  ON CONFLICT (armadilha_id) DO UPDATE SET agente_id = EXCLUDED.agente_id, atualizado_em = now()`, b.Armadilhas, *b.AgenteID)
		}
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	w.WriteHeader(204)
}

func uniq(l []int) []int {
	vistos := make(map[int]bool, len(l))
	saida := make([]int, 0, len(l))
	for _, v := range l {
		if !vistos[v] {
			vistos[v] = true
			saida = append(saida, v)
		}
	}
	return saida
}
