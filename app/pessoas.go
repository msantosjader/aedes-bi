package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type entradaPessoa struct {
	Nome      string `json:"nome"`
	Matricula string `json:"matricula"`
	Email     string `json:"email"`
	Perfil    string `json:"perfil"`
	Distritos []int  `json:"distritos"`
	Ativo     *bool  `json:"ativo"`
}

var formatoMatricula = regexp.MustCompile(`^[0-9]{4,10}$`)

// validarPessoa normaliza o cadastro. Só o Supervisor guarda distritos. O do Agente vem da rota.
func validarPessoa(b entradaPessoa, dominio string) (entradaPessoa, error) {
	b.Nome, b.Matricula, b.Email = strings.Join(strings.Fields(b.Nome), " "), strings.TrimSpace(b.Matricula), normalizarEmail(b.Email)
	if b.Nome == "" || len(b.Nome) > 120 {
		return b, errors.New("informe o nome")
	}
	if b.Matricula != "" && !formatoMatricula.MatchString(b.Matricula) {
		return b, errors.New("a matrícula deve ter de 4 a 10 números")
	}
	if b.Email != "" && !emailPermitido(b.Email, dominio) {
		return b, errors.New("Use um email do Cesar School.")
	}
	if capacidadesPerfil[b.Perfil] == nil {
		return b, errors.New("perfil inválido")
	}
	if b.Perfil != "supervisor" {
		b.Distritos = []int{}
	}
	if b.Distritos == nil {
		b.Distritos = []int{}
	}
	slices.Sort(b.Distritos)
	b.Distritos = slices.Compact(b.Distritos)
	if len(b.Distritos) > 8 || slices.ContainsFunc(b.Distritos, func(d int) bool { return d <= 0 }) {
		return b, errors.New("distrito inválido")
	}
	if b.Perfil == "supervisor" && len(b.Distritos) == 0 {
		return b, errors.New("selecione ao menos um distrito para o supervisor")
	}
	return b, nil
}

// autorizarPessoa aplica as regras de quem pode mudar quem. O sistema tem um único Administrador.
func autorizarPessoa(s *sessaoAtual, adminEmail string, alvoID int64, alvoEmail, alvoPerfil string, novo entradaPessoa, ativo bool) error {
	alvoAdmin := alvoPerfil == "administrador" || (alvoEmail != "" && alvoEmail == adminEmail)
	if alvoAdmin && !s.AdminReal {
		return errors.New("só o Administrador altera este cadastro")
	}
	if alvoAdmin && (novo.Perfil != "administrador" || !ativo || (adminEmail != "" && novo.Email != alvoEmail)) {
		return errors.New("o perfil, o email e a situação do Administrador não podem mudar")
	}
	if !alvoAdmin && novo.Perfil == "administrador" {
		return errors.New("o sistema tem um único Administrador")
	}
	if alvoID != 0 && alvoID == s.UsuarioID && (novo.Perfil != alvoPerfil || !ativo) {
		return errors.New("você não pode mudar o próprio perfil nem se desativar")
	}
	return nil
}

func (a *App) garantirAdmin(ctx context.Context) {
	if !a.auth.ativo {
		return
	}
	if _, err := a.db.Exec(ctx, `INSERT INTO acesso.usuario (email, nome, perfil) VALUES ($1, 'Administrador', 'administrador')
	  ON CONFLICT (email) DO UPDATE SET perfil = 'administrador', ativo = true, nome = COALESCE(acesso.usuario.nome, 'Administrador')`, a.auth.admin); err != nil {
		log.Println("não foi possível preparar o cadastro do administrador")
	}
}

func (a *App) rotasPessoas(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/pessoas", a.listarPessoas)
	m.HandleFunc("POST /api/v1/pessoas", a.criarPessoa)
	m.HandleFunc("PUT /api/v1/pessoas/{id}", a.editarPessoa)
	m.HandleFunc("GET /api/v1/demo/pessoas", comDemo(a.pessoasOperacao))
}

func (a *App) listarPessoas(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	s := sessaoDe(r)
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'pessoas', COALESCE((SELECT json_agg(x ORDER BY array_position(ARRAY['administrador','gestor','analista','supervisor','apoio','laboratorio','agente','consulta'], x.perfil), x.nome NULLS LAST, x.email) FROM (
	    SELECT u.id, u.nome, u.matricula, u.email, u.perfil, CASE WHEN u.perfil = 'agente' THEN COALESCE((SELECT array_agg(DISTINCT dx.id) FROM demo.rota r JOIN demo.armadilha ax ON ax.id = r.armadilha_id
	        JOIN ref.distrito_sanitario dx ON dx.nome = ax.ds AND dx.municipio_ibge = '2611606' WHERE r.agente_id = u.id), '{}') ELSE u.distritos END distritos,
	      u.ativo, u.ficticio, u.ultimo_acesso FROM acesso.usuario u) x), '[]'),
	  'distritos', (SELECT json_agg(json_build_object('id', id, 'nome', nome) ORDER BY array_position(ARRAY['DS I','DS II','DS III','DS IV','DS V','DS VI','DS VII','DS VIII'], nome)) FROM ref.distrito_sanitario WHERE municipio_ibge = '2611606'),
	  'eu', $1::bigint, 'admin_real', $2::boolean)::text`, s.UsuarioID, s.AdminReal)
}

// pessoasOperacao alimenta os seletores de agente, técnico e responsável.
func (a *App) pessoasOperacao(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.lista(w, r, `SELECT id, nome, matricula, perfil, distritos FROM acesso.usuario
	  WHERE ativo AND nome IS NOT NULL AND perfil IN ('gestor', 'analista', 'supervisor', 'apoio', 'laboratorio', 'agente') AND (ficticio OR NOT $1::boolean) ORDER BY perfil, nome`, visitaDe(r))
}

func nulo(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func responderErroPessoa(w http.ResponseWriter, err error) {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" {
		erro(w, http.StatusConflict, "matrícula ou email já cadastrado")
		return
	}
	erroDB(w, err)
}

func (a *App) distritosValidos(ctx context.Context, d []int) (bool, error) {
	var n int
	err := a.db.QueryRow(ctx, `SELECT count(*) FROM ref.distrito_sanitario WHERE municipio_ibge = '2611606' AND id = ANY($1::int[])`, d).Scan(&n)
	return n == len(d), err
}

func (a *App) criarPessoa(w http.ResponseWriter, r *http.Request) {
	s := sessaoDe(r)
	var b entradaPessoa
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&b); err != nil {
		erro(w, 400, "dados inválidos")
		return
	}
	b, err := validarPessoa(b, a.auth.dominio)
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	ativo := b.Ativo == nil || *b.Ativo
	if err = autorizarPessoa(s, a.auth.admin, 0, "", "", b, ativo); err != nil {
		erro(w, http.StatusForbidden, err.Error())
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	if ok, e := a.distritosValidos(ctx, b.Distritos); e != nil || !ok {
		erro(w, 400, "distrito inválido")
		return
	}
	var id int64
	if err = a.db.QueryRow(ctx, `INSERT INTO acesso.usuario (nome, matricula, email, perfil, distritos, ativo) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
		b.Nome, nulo(b.Matricula), nulo(b.Email), b.Perfil, b.Distritos, ativo).Scan(&id); err != nil {
		responderErroPessoa(w, err)
		return
	}
	a.auditar(ctx, autorAuditoria(s), s.Perfil, "pessoa_criada", map[string]any{"pessoa": id, "perfil": b.Perfil, "ativo": ativo, "distritos": b.Distritos})
	w.WriteHeader(http.StatusCreated)
	responderJSON(w, map[string]int64{"id": id})
}

func autorAuditoria(s *sessaoAtual) any {
	if s == nil || s.UsuarioID == 0 {
		return nil
	}
	return s.UsuarioID
}

func (a *App) editarPessoa(w http.ResponseWriter, r *http.Request) {
	s := sessaoDe(r)
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		erro(w, 400, "pessoa inválida")
		return
	}
	var b entradaPessoa
	if err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&b); err != nil {
		erro(w, 400, "dados inválidos")
		return
	}
	if b, err = validarPessoa(b, a.auth.dominio); err != nil {
		erro(w, 400, err.Error())
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	if ok, e := a.distritosValidos(ctx, b.Distritos); e != nil || !ok {
		erro(w, 400, "distrito inválido")
		return
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var perfil, email string
	var ativoAntes bool
	if err = tx.QueryRow(ctx, `SELECT perfil, COALESCE(email, ''), ativo FROM acesso.usuario WHERE id = $1 FOR UPDATE`, id).Scan(&perfil, &email, &ativoAntes); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			erro(w, 404, "pessoa não encontrada")
			return
		}
		erroDB(w, err)
		return
	}
	ativo := ativoAntes
	if b.Ativo != nil {
		ativo = *b.Ativo
	}
	if err = autorizarPessoa(s, a.auth.admin, id, email, perfil, b, ativo); err != nil {
		erro(w, http.StatusForbidden, err.Error())
		return
	}
	if _, err = tx.Exec(ctx, `UPDATE acesso.usuario SET nome = $2, matricula = $3, email = $4, perfil = $5, distritos = $6, ativo = $7, atualizado_em = now() WHERE id = $1`,
		id, b.Nome, nulo(b.Matricula), nulo(b.Email), b.Perfil, b.Distritos, ativo); err != nil {
		responderErroPessoa(w, err)
		return
	}
	if !ativo {
		if _, err = tx.Exec(ctx, `UPDATE acesso.sessao SET revogada_em = now() WHERE usuario_id = $1 AND revogada_em IS NULL`, id); err != nil {
			erroDB(w, err)
			return
		}
	}
	if err = tx.Commit(ctx); err != nil {
		responderErroPessoa(w, err)
		return
	}
	a.auditar(ctx, autorAuditoria(s), s.Perfil, "pessoa_alterada", map[string]any{"pessoa": id, "perfil_antes": perfil, "perfil": b.Perfil, "ativo_antes": ativoAntes, "ativo": ativo, "distritos": b.Distritos})
	w.WriteHeader(204)
}
