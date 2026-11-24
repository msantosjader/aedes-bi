package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const municipioCadastro = "2611606"

type cadastroPonto struct {
	ID          int      `json:"id"`
	Codigo      string   `json:"codigo"`
	Bairro      int      `json:"bairro_id"`
	Endereco    string   `json:"endereco"`
	Numero      string   `json:"numero"`
	TipoImovel  string   `json:"tipo_imovel"`
	Lat         *float64 `json:"lat"`
	Lon         *float64 `json:"lon"`
	Inicio      string   `json:"instalacao"`
	Precisao    string   `json:"precisao"`
	Ativacao    string   `json:"ativacao"`
	Inativacao  string   `json:"inativacao"`
	Ativa       *bool    `json:"ativa"`
	Categoria   string   `json:"categoria"`
	Nome        string   `json:"nome"`
	Quantidade  *int     `json:"quantidade"`
	Fonte       string   `json:"fonte"`
	Confianca   string   `json:"confianca"`
	Revisao     string   `json:"revisao"`
	Motivo      string   `json:"motivo"`
	Mover       bool     `json:"mover"`
}

type tabelasCadastro struct {
	ponto, instalacao, chave, tipoLocal, mover, camposEdl string
}

var cadastros = map[string]tabelasCadastro{
	"ovt": {"armadilha", "armadilha_instalacao", "armadilha_id", "ovitrampa", "mudar_local_armadilha", ""},
	"edl": {"edl_ponto", "edl_instalacao", "edl_ponto_id", "edl", "mudar_local_edl",
		", p.categoria, coalesce(p.nome_local, '') AS nome, p.quantidade_atual AS quantidade"},
}

var codigoOVT = regexp.MustCompile(`^[A-Z]{3}[0-9]{4}$`)

func (a *App) rotasCadastroPontos(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/cadastro-pontos/endereco-sugerido", a.sugerirEndereco)
	m.HandleFunc("GET /api/v1/cadastro-pontos/{tipo}", a.listarCadastroPontos)
	m.HandleFunc("POST /api/v1/cadastro-pontos/{tipo}", a.gravarCadastroPonto)
	m.HandleFunc("PUT /api/v1/cadastro-pontos/{tipo}/{id}", a.gravarCadastroPonto)
}

func (t tabelasCadastro) consulta() string {
	return fmt.Sprintf(`
	SELECT p.id, p.codigo, p.bairro_id, p.ativa, d.nome AS distrito,
	       coalesce(b.nome_exibicao, initcap(b.nome)) AS bairro,
	       coalesce(v.endereco, '') AS endereco, coalesce(v.numero, '') AS numero,
	       coalesce(v.tipo_imovel, '') AS tipo_imovel,
	       ST_Y(v.geom) AS lat, ST_X(v.geom) AS lon, v.fonte, v.confianca,
	       coalesce(i.inicio::text, '') AS instalacao, coalesce(i.precisao_data, '') AS precisao,
	       coalesce(p.ativado_em::text, '') AS ativacao, coalesce(p.inativado_em::text, '') AS inativacao,
	       p.atualizado_em::text AS revisao %s
	FROM vig.%s p
	JOIN ref.distrito_sanitario d ON d.id = p.distrito_id
	LEFT JOIN ref.bairro b ON b.id = p.bairro_id
	LEFT JOIN vig.%s i ON i.%s = p.id AND i.fim IS NULL
	LEFT JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
	WHERE p.municipio_ibge = $1`, t.camposEdl, t.ponto, t.instalacao, t.chave)
}

func (a *App) listarCadastroPontos(w http.ResponseWriter, r *http.Request) {
	t, ok := cadastros[r.PathValue("tipo")]
	if !ok {
		erro(w, 404, "cadastro desconhecido")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	a.jsonSQL(w, r, `SELECT jsonb_build_object(
	  'pontos', COALESCE((SELECT jsonb_agg(x ORDER BY x.codigo) FROM (`+t.consulta()+`) x), '[]'::jsonb),
	  'bairros', COALESCE((SELECT jsonb_agg(x ORDER BY x.nome, x.distrito) FROM (
	    SELECT b.id, COALESCE(b.nome_exibicao, initcap(b.nome)) AS nome, d.nome AS distrito
	    FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id WHERE b.municipio_ibge = $1
	  ) x), '[]'::jsonb),
	  'hoje', (now() AT TIME ZONE 'America/Recife')::date
	)::text`, municipioCadastro)
}

func validarCadastro(b *cadastroPonto, edl bool) error {
	b.Codigo = strings.ToUpper(strings.TrimSpace(b.Codigo))
	b.Motivo = strings.TrimSpace(b.Motivo)
	b.Endereco, b.Numero = strings.TrimSpace(b.Endereco), strings.TrimSpace(b.Numero)
	b.Nome, b.TipoImovel = strings.TrimSpace(b.Nome), strings.TrimSpace(b.TipoImovel)
	if b.Ativa == nil || b.Codigo == "" || len(b.Codigo) > 80 || (!edl && !codigoOVT.MatchString(b.Codigo)) {
		return errors.New("informe um código válido e a situação do ponto. O código da OVT usa 3 letras e 4 dígitos")
	}
	if len(b.Motivo) > 500 || len(b.Endereco) > 240 || len(b.Numero) > 40 || len(b.Nome) > 240 || len(b.TipoImovel) > 120 {
		return errors.New("um dos campos excede o tamanho permitido")
	}
	if (b.Lat == nil) != (b.Lon == nil) || (b.Lat != nil && (*b.Lat < -90 || *b.Lat > 90 || *b.Lon < -180 || *b.Lon > 180)) {
		return errors.New("informe latitude e longitude válidas ou deixe ambas vazias")
	}
	for _, data := range []string{b.Inicio, b.Ativacao, b.Inativacao} {
		if data != "" && (!dataValida(data) || data < "1900-01-01") {
			return errors.New("informe datas válidas")
		}
	}
	if (*b.Ativa && b.Inativacao != "") || (b.Mover && b.Inicio == "") {
		return errors.New("revise a situação e as datas do cadastro")
	}
	if b.Inativacao != "" && ((b.Ativacao != "" && b.Inativacao < b.Ativacao) || (b.Inicio != "" && b.Inativacao < b.Inicio)) {
		return errors.New("a inativação deve ser na data da instalação e da ativação ou depois")
	}
	if edl {
		switch b.Categoria {
		case "ponto_estrategico", "unidade_saude_apoio", "demais_unidades_saude", "outros_equipamentos":
		default:
			return errors.New("selecione a categoria da EDL")
		}
		if b.Quantidade != nil && (*b.Quantidade < 0 || *b.Quantidade > 1_000_000) {
			return errors.New("informe uma quantidade inteira entre 0 e 1.000.000")
		}
	}
	return nil
}

func (a *App) gravarCadastroPonto(w http.ResponseWriter, r *http.Request) {
	t, ok := cadastros[r.PathValue("tipo")]
	if !ok {
		erro(w, 404, "cadastro desconhecido")
		return
	}
	var id int
	if r.Method == http.MethodPut {
		var err error
		id, err = strconv.Atoi(r.PathValue("id"))
		if err != nil || id <= 0 {
			erro(w, 404, "ponto não encontrado")
			return
		}
	}
	var b cadastroPonto
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	d.DisallowUnknownFields()
	if err := d.Decode(&b); err != nil {
		erro(w, 400, "cadastro inválido")
		return
	}
	if err := validarCadastro(&b, t.tipoLocal == "edl"); err != nil {
		erro(w, 400, err.Error())
		return
	}
	if id != 0 && (b.Motivo == "" || b.Revisao == "") {
		erro(w, 400, "informe o motivo da alteração")
		return
	}
	ctx, cancelar := ctxCurto(r)
	defer cancelar()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	ponto, err := t.salvar(ctx, tx, id, b, sessaoDe(r).Email)
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		var conflito conflitoCadastro
		var pg *pgconn.PgError
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			erro(w, 404, "ponto não encontrado")
		case errors.As(err, &conflito):
			erro(w, 409, string(conflito))
		case errors.As(err, &pg) && pg.Code == "23505":
			erro(w, 409, "já existe um ponto com esse código")
		case errors.As(err, &pg) && pg.Code == "23P01":
			erro(w, 409, "a data coincide com outra instalação deste ponto")
		default:
			log.Printf("cadastro de pontos: %v", err)
			erro(w, 500, "não foi possível salvar o cadastro")
		}
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if id == 0 {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
	}
	responderJSON(w, ponto)
}

type conflitoCadastro string

func (e conflitoCadastro) Error() string { return string(e) }

func (t tabelasCadastro) ler(ctx context.Context, tx pgx.Tx, id int) (json.RawMessage, error) {
	var dados json.RawMessage
	err := tx.QueryRow(ctx, `SELECT to_jsonb(x) FROM (`+t.consulta()+` AND p.id = $2) x`, municipioCadastro, id).Scan(&dados)
	return dados, err
}

func (t tabelasCadastro) salvar(ctx context.Context, tx pgx.Tx, id int, b cadastroPonto, autor string) (json.RawMessage, error) {
	var hoje string
	err := tx.QueryRow(ctx, `SELECT ((now() AT TIME ZONE 'America/Recife')::date)::text`).Scan(&hoje)
	if err != nil {
		return nil, err
	}
	for _, data := range []string{b.Inicio, b.Ativacao, b.Inativacao} {
		if data > hoje {
			return nil, conflitoCadastro("use uma data até hoje")
		}
	}

	var antes json.RawMessage
	var original cadastroPonto
	var localID, instalacaoID int
	if id != 0 {
		err = tx.QueryRow(ctx, `SELECT id FROM vig.`+t.ponto+` WHERE id = $1 AND municipio_ibge = $2 FOR UPDATE`, id, municipioCadastro).Scan(&id)
		if err != nil {
			return nil, err
		}
		antes, err = t.ler(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(antes, &original); err != nil {
			return nil, err
		}
		if original.Revisao != b.Revisao {
			return nil, conflitoCadastro("o cadastro foi alterado. Recarregue a lista antes de salvar")
		}
		if original.Codigo != b.Codigo {
			return nil, conflitoCadastro("o código identifica o histórico e fica fixo após a criação")
		}
		err = tx.QueryRow(ctx, `SELECT id, local_id FROM vig.`+t.instalacao+` WHERE `+t.chave+` = $1 AND fim IS NULL FOR UPDATE`, id).Scan(&instalacaoID, &localID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}

	if b.Inicio != "" && b.Ativacao != "" && b.Ativacao < b.Inicio &&
		(id == 0 || b.Ativacao != original.Ativacao || (!b.Mover && b.Inicio != original.Inicio)) {
		return nil, conflitoCadastro("a ativação deve ser na data da instalação ou depois")
	}
	if !*b.Ativa && b.Inativacao == "" && (id == 0 || *original.Ativa) {
		return nil, conflitoCadastro("informe a data da inativação")
	}
	var distrito int
	if b.Bairro > 0 {
		err = tx.QueryRow(ctx, `SELECT distrito_id FROM ref.bairro WHERE id = $1 AND municipio_ibge = $2`, b.Bairro, municipioCadastro).Scan(&distrito)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, conflitoCadastro("selecione um bairro de Recife")
		}
		if err != nil {
			return nil, err
		}
	} else if id == 0 || original.Bairro != 0 {
		return nil, conflitoCadastro("selecione um bairro")
	} else {
		// Alguns pontos de EDL importados têm distrito e ainda aguardam atribuição de bairro.
		err = tx.QueryRow(ctx, `SELECT distrito_id FROM vig.`+t.ponto+` WHERE id = $1`, id).Scan(&distrito)
		if err != nil {
			return nil, err
		}
	}

	if id == 0 {
		b.Motivo = "Cadastro inicial"
		if t.tipoLocal == "edl" {
			err = tx.QueryRow(ctx, `INSERT INTO vig.edl_ponto
			  (municipio_ibge, codigo, distrito_id, bairro_id, categoria, nome_local, quantidade_informada, quantidade_atual, ativa, ativado_em, inativado_em)
			  VALUES ($1,$2,$3,$4,$5,NULLIF($6,''),$7,$7,$8,NULLIF($9,'')::date,NULLIF($10,'')::date) RETURNING id`,
				municipioCadastro, b.Codigo, distrito, b.Bairro, b.Categoria, b.Nome, b.Quantidade, b.Ativa, b.Ativacao, b.Inativacao).Scan(&id)
		} else {
			err = tx.QueryRow(ctx, `INSERT INTO vig.armadilha (municipio_ibge,codigo,distrito_id,bairro_id,ativa,ativado_em,inativado_em)
			  VALUES ($1,$2,$3,$4,$5,NULLIF($6,'')::date,NULLIF($7,'')::date) RETURNING id`,
				municipioCadastro, b.Codigo, distrito, b.Bairro, b.Ativa, b.Ativacao, b.Inativacao).Scan(&id)
		}
	} else {
		limparMicroarea := ""
		if t.tipoLocal == "ovitrampa" {
			limparMicroarea = ", microarea_id = CASE WHEN bairro_id <> $3 THEN NULL ELSE microarea_id END"
		}
		_, err = tx.Exec(ctx, `UPDATE vig.`+t.ponto+` SET distrito_id=$2,bairro_id=NULLIF($3,0),ativa=$4,
		  ativado_em=NULLIF($5,'')::date,inativado_em=NULLIF($6,'')::date,atualizado_em=now()`+limparMicroarea+` WHERE id=$1`,
			id, distrito, b.Bairro, b.Ativa, b.Ativacao, b.Inativacao)
		if err == nil && t.tipoLocal == "edl" {
			_, err = tx.Exec(ctx, `UPDATE vig.edl_ponto SET categoria=$2,nome_local=NULLIF($3,''),
			  quantidade_atualizada_em=CASE WHEN quantidade_atual IS DISTINCT FROM $4::int
			    THEN (now() AT TIME ZONE 'America/Recife')::date ELSE quantidade_atualizada_em END, quantidade_atual=$4
			  WHERE id=$1`, id, b.Categoria, b.Nome, b.Quantidade)
		}
	}
	if err != nil {
		return nil, err
	}

	if err = t.salvarLocal(ctx, tx, id, instalacaoID, localID, b, original, autor); err != nil {
		return nil, err
	}
	depois, err := t.ler(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(ctx, `INSERT INTO vig.cadastro_ponto_evento (`+t.chave+`, autor, motivo, antes, depois)
	  VALUES ($1,$2,$3,$4,$5)`, id, autor, b.Motivo, antes, depois)
	return depois, err
}

func igualCoord(a, b *float64) bool {
	return a == nil && b == nil || a != nil && b != nil && *a == *b
}

func (t tabelasCadastro) salvarLocal(ctx context.Context, tx pgx.Tx, id, instalacaoID, localID int, b, original cadastroPonto, autor string) error {
	dados := map[string]any{"endereco": b.Endereco, "numero": b.Numero, "lat": b.Lat, "lon": b.Lon, "tipo_imovel": b.TipoImovel}
	if b.Bairro > 0 {
		dados["bairro_id"] = b.Bairro
	}
	fonte, confianca := "app", "alta"
	if b.Lat == nil {
		fonte, confianca = "sem_posicao", "nenhuma"
	} else if !b.Mover && igualCoord(b.Lat, original.Lat) && igualCoord(b.Lon, original.Lon) && original.Fonte != "" {
		fonte, confianca = original.Fonte, original.Confianca
	}
	precisao := "desconhecida"
	if b.Inicio != "" {
		precisao = "exata"
	}

	switch {
	case instalacaoID == 0:
		if err := tx.QueryRow(ctx, `SELECT vig.criar_local($1,$2,$3,$4,$5,'{}',$6,$7)`, municipioCadastro, t.tipoLocal, dados, fonte, confianca, autor, b.Motivo).Scan(&localID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO vig.`+t.instalacao+` (`+t.chave+`, local_id,inicio,precisao_data,motivo,autor)
		  VALUES ($1,$2,NULLIF($3,'')::date,$4,$5,$6)`, id, localID, b.Inicio, precisao, b.Motivo, autor)
		return err
	case b.Mover:
		if original.Inicio != "" && b.Inicio <= original.Inicio {
			return conflitoCadastro("a nova instalação deve ser posterior à atual")
		}
		_, err := tx.Exec(ctx, `SELECT vig.`+t.mover+`($1,$2::text::date,'exata',$3,$4,$5,$6,$7)`,
			id, b.Inicio, dados, b.Motivo, autor, fonte, confianca)
		return err
	}

	if b.Inicio != original.Inicio {
		if t.tipoLocal == "ovitrampa" && b.Inicio != "" {
			var vinculoAnterior bool
			err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM vig.palheta p JOIN vig.ciclo c ON c.id=p.ciclo_id
			  WHERE p.instalacao_id=$1 AND c.instalacao_prevista < $2::text::date)`, instalacaoID, b.Inicio).Scan(&vinculoAnterior)
			if err != nil {
				return err
			}
			if vinculoAnterior {
				return conflitoCadastro("há palhetas anteriores a essa data nesta instalação. Para uma mudança de endereço, registre uma nova instalação")
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE vig.`+t.instalacao+` SET inicio=NULLIF($2,'')::date,precisao_data=$3 WHERE id=$1`, instalacaoID, b.Inicio, precisao); err != nil {
			return err
		}
	}
	if b.Endereco == original.Endereco && b.Numero == original.Numero && b.Bairro == original.Bairro &&
		b.TipoImovel == original.TipoImovel && igualCoord(b.Lat, original.Lat) && igualCoord(b.Lon, original.Lon) {
		return nil
	}
	if b.Bairro != original.Bairro {
		dados["microarea_id"] = nil
	} else {
		delete(dados, "bairro_id")
	}
	_, err := tx.Exec(ctx, `SELECT vig.corrigir_local($1,$2,$3,$4,$5,$6)`, localID, dados, b.Motivo, autor, fonte, confianca)
	return err
}
