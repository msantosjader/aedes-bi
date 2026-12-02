package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var uuidValido = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

var situacoesVisita = map[string]bool{"visitado": true, "fechado": true, "recusado": true, "ovt_seca": true,
	"ovt_extraviada": true, "palheta_extraviada": true, "recuperada": true}

type eventoDemo struct {
	ID         string         `json:"id"`
	PalhetaID  int64          `json:"palheta_id"`
	EdlPontoID int64          `json:"edl_ponto_id"`
	Tipo       string         `json:"tipo"`
	OcorridoEm string         `json:"ocorrido_em"`
	Dados      map[string]any `json:"dados"`
}

type resultadoEvento struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	Motivo string `json:"motivo,omitempty"`
}

// validarEvento confere o evento antes do banco. A hora vem do aparelho, com folga para relógio adiantado.
func validarEvento(e eventoDemo, agora time.Time) error {
	if !uuidValido.MatchString(e.ID) {
		return errors.New("identificador inválido")
	}
	t, err := time.Parse(time.RFC3339, e.OcorridoEm)
	if err != nil || t.After(agora.Add(24*time.Hour)) {
		return errors.New("data do evento inválida")
	}
	if e.Tipo == "edl_visita" {
		if e.EdlPontoID <= 0 {
			return errors.New("EDL inválida")
		}
		r, _ := e.Dados["resultado"].(string)
		if r != "realizada" && r != "fechado" && r != "recusado" && r != "nao_localizada" {
			return errors.New("resultado inválido")
		}
		if v, ok := e.Dados["agua"]; ok && v != "ok" && v != "baixa" && v != "seca" {
			return errors.New("nível de água inválido")
		}
		if v, ok := e.Dados["tela_trocada"]; ok {
			if _, booleano := v.(bool); !booleano {
				return errors.New("troca da tela inválida")
			}
		}
		if err := validarFichaPapel(e.Dados); err != nil {
			return err
		}
		if v, ok := e.Dados["quantidade"]; ok {
			q, numero := v.(float64)
			if !numero || r != "realizada" || q != float64(int(q)) || q < 0 || q > 999 {
				return errors.New("quantidade de EDLs inválida")
			}
		}
		return nil
	}
	if e.PalhetaID <= 0 {
		return errors.New("palheta inválida")
	}
	switch e.Tipo {
	case "visita":
		s, _ := e.Dados["situacao"].(string)
		if !situacoesVisita[s] {
			return errors.New("situação inválida")
		}
		if v, ok := e.Dados["contar"]; ok {
			if _, booleano := v.(bool); !booleano {
				return errors.New("destino da recuperada inválido")
			}
		}
		if err := validarFichaPapel(e.Dados); err != nil {
			return err
		}
	case "leitura":
		v, ok := e.Dados["ovos"].(float64)
		if !ok || v < 0 || v > 100000 || v != float64(int(v)) {
			return errors.New("contagem de ovos inválida")
		}
		if s, _ := e.Dados["tecnico"].(string); strings.TrimSpace(s) == "" {
			return errors.New("informe o técnico da contagem")
		}
	case "etapa":
		if s, _ := e.Dados["etapa"].(string); s != "apoio" && s != "laboratorio" {
			return errors.New("etapa inválida")
		}
		if err := validarFichaPapel(e.Dados); err != nil {
			return err
		}
	case "conferencia":
	case "endereco":
		if d, _ := e.Dados["decisao"].(string); d != "atualizado" && d != "descartado" {
			return errors.New("decisão sobre o endereço inválida")
		}
	case "devolucao":
		m, _ := e.Dados["motivo"].(string)
		if strings.TrimSpace(m) == "" {
			return errors.New("motivo obrigatório")
		}
	default:
		return errors.New("tipo de evento inválido")
	}
	return nil
}

// comDemo mantém a operação desligada fora da demonstração local, pois ela ainda não tem login.
func comDemo(f http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if os.Getenv("OPERACAO_DEMO") != "1" {
			http.NotFound(w, r)
			return
		}
		f(w, r)
	}
}

func (a *App) rotasDemo(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/demo/estado", comDemo(a.demoEstado))
	m.HandleFunc("GET /api/v1/demo/ocorrencias", comDemo(a.demoOcorrencias))
	m.HandleFunc("POST /api/v1/demo/ciclos", comDemo(a.demoCriar))
	m.HandleFunc("POST /api/v1/demo/ciclos/lote", comDemo(a.demoLote))
	m.HandleFunc("PUT /api/v1/demo/ciclos/{id}", comDemo(a.demoEditar))
	m.HandleFunc("DELETE /api/v1/demo/ciclos/{id}", comDemo(a.demoExcluir))
	m.HandleFunc("POST /api/v1/demo/ciclos/{id}/abrir", comDemo(a.demoAbrir))
	m.HandleFunc("POST /api/v1/demo/ciclos/{id}/cancelar", comDemo(a.demoCancelar))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/palhetas", comDemo(a.demoPalhetas))
	m.HandleFunc("POST /api/v1/demo/ciclos/{id}/fechar", comDemo(a.demoFechar))
	m.HandleFunc("POST /api/v1/demo/ciclos/{id}/reabrir", comDemo(a.demoReabrir))
	m.HandleFunc("POST /api/v1/demo/eventos", comDemo(a.demoEventos))
	m.HandleFunc("GET /api/v1/demo/recuperacoes", comDemo(a.demoRecuperacoes))
	m.HandleFunc("GET /api/v1/demo/edls", comDemo(a.demoEdls))
	m.HandleFunc("GET /api/v1/demo/palhetas/{id}/eventos", comDemo(a.demoHistorico))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/bairros", comDemo(a.demoBairros))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/rota/{bairro}", comDemo(a.demoRota))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/rota", comDemo(a.demoMinhaRota))
}

func (a *App) demoEstado(w http.ResponseWriter, r *http.Request) {
	a.jsonSQL(w, r, `WITH lim AS (SELECT round(percentile_cont(0.99) WITHIN GROUP (ORDER BY ovos_indicador))::int v FROM gold.ovt_palheta_ciclo WHERE ovos_indicador > 0)
	  SELECT json_build_object(
	  'atipico', (SELECT v FROM lim),
	  'ciclos', COALESCE((SELECT json_agg(x ORDER BY x.ano DESC, x.numero DESC) FROM (
	    SELECT c.id, c.ano, c.numero, c.instalacao, c.coleta, c.status, c.versao, c.observacao, c.aberto_em, c.fechado_em, c.vig_ciclo_id, count(p.id) palhetas,
	           count(p.id) FILTER (WHERE p.situacao IS NOT NULL) visitadas,
	           count(p.id) FILTER (WHERE p.ovos IS NOT NULL) lidas,
	           count(p.id) FILTER (WHERE p.completa) completas,
	           count(p.id) FILTER (WHERE p.conflito) conflitos,
	           count(p.id) FILTER (WHERE p.endereco_novo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM demo.evento ee WHERE ee.palheta_id = p.id AND ee.tipo = 'endereco' AND ee.ocorrido_em >= p.visita_em)) enderecos,
	           count(p.id) FILTER (WHERE p.devolucao IS NOT NULL) devolvidas,
	           count(p.id) FILTER (WHERE p.ovos >= (SELECT v FROM lim) AND p.devolucao IS NULL AND vc.palheta_id IS NULL) atipicas_sem_conferir,
	           COALESCE((SELECT row_to_json(t) FROM (SELECT * FROM demo.resultado s WHERE s.ciclo_id = c.id ORDER BY versao DESC LIMIT 1) t),
	             (SELECT row_to_json(o) FROM (SELECT g.palhetas, g.examinadas, g.positivas, g.ovos, g.ipo, g.ido, g.idv FROM gold.ovt_territorio_ciclo g
	                WHERE c.status = 'historico' AND g.nivel = 'municipio' AND g.ciclo_id = c.vig_ciclo_id) o)) resultado
	    FROM demo.ciclo c LEFT JOIN demo.v_palheta p ON p.ciclo_id = c.id LEFT JOIN demo.v_conferencia vc ON vc.palheta_id = p.id
	    WHERE c.observacao IS DISTINCT FROM 'Teste fictício'
	    GROUP BY c.id) x), '[]'))::text`)
}

type cicloPlano struct {
	Numero     int
	Instalacao time.Time
	Coleta     time.Time
}

// montarCalendario segue o papel da GEVACZ: cada data inicia um ciclo e encerra o anterior.
func montarCalendario(inicio int, linhas []string) ([]cicloPlano, error) {
	if inicio <= 0 || len(linhas) == 0 || len(linhas) > 60 {
		return nil, errors.New("informe de 1 a 60 datas e o número inicial")
	}
	datas := make([]time.Time, 0, len(linhas))
	for _, l := range linhas {
		d, err := time.Parse("02/01/2006", strings.TrimSpace(l))
		if err != nil {
			return nil, errors.New("data inválida: " + strings.TrimSpace(l) + ". Use dd/mm/aaaa")
		}
		if n := len(datas); n > 0 && !d.After(datas[n-1]) {
			return nil, errors.New("as datas devem estar em ordem crescente")
		}
		datas = append(datas, d)
	}
	saida := make([]cicloPlano, len(datas))
	for i, d := range datas {
		fim := d.AddDate(0, 0, 14)
		if i+1 < len(datas) {
			fim = datas[i+1]
		}
		saida[i] = cicloPlano{inicio + i, d, fim}
	}
	return saida, nil
}

func idCiclo(w http.ResponseWriter, r *http.Request) (int, bool) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
		return 0, false
	}
	return id, true
}

func (a *App) demoLote(w http.ResponseWriter, r *http.Request) {
	var c struct {
		Ano    int      `json:"ano"`
		Inicio int      `json:"inicio"`
		Datas  []string `json:"datas"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16384)
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil || c.Ano < 2020 || c.Ano > 2100 {
		erro(w, 400, "informe o ano e as datas")
		return
	}
	plano, err := montarCalendario(c.Inicio, c.Datas)
	if err != nil {
		erro(w, 400, err.Error())
		return
	}
	ctx, fim := ctxCurto(r)
	defer fim()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	for _, p := range plano {
		if nome, err := conflitoCiclo(ctx, tx, 0, p.Instalacao, p.Coleta); err != nil {
			erroDB(w, err)
			return
		} else if nome != "" {
			erro(w, 409, "o ciclo "+strconv.Itoa(p.Numero)+" se sobrepõe ao "+nome+". Nada foi cadastrado")
			return
		}
		t, err := tx.Exec(ctx, `INSERT INTO demo.ciclo (ano, numero, instalacao, coleta) VALUES ($1, $2, $3, $4) ON CONFLICT (ano, numero) DO NOTHING`, c.Ano, p.Numero, p.Instalacao, p.Coleta)
		if err != nil {
			erroDB(w, err)
			return
		}
		if t.RowsAffected() == 0 {
			erro(w, 409, "o ciclo "+strconv.Itoa(p.Numero)+" de "+strconv.Itoa(c.Ano)+" já existe. Nada foi cadastrado")
			return
		}
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	responderJSON(w, map[string]int{"criados": len(plano)})
}

type consultaLinha interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// conflitoCiclo aceita fim de um ciclo no mesmo dia do início do seguinte, como no calendário da GEVACZ.
func conflitoCiclo(ctx context.Context, q consultaLinha, id int, inicio, fim any) (string, error) {
	var nome string
	err := q.QueryRow(ctx, `SELECT 'ciclo ' || numero || ' de ' || ano FROM demo.ciclo
	  WHERE id <> $1 AND status <> 'descartado' AND instalacao < $3::date AND coleta > $2::date
	  ORDER BY instalacao LIMIT 1`, id, inicio, fim).Scan(&nome)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return nome, err
}

type dadosCiclo struct {
	Ano        int    `json:"ano"`
	Numero     int    `json:"numero"`
	Instalacao string `json:"instalacao"`
	Coleta     string `json:"coleta"`
}

func validarCiclo(c dadosCiclo) error {
	if c.Ano < 2020 || c.Ano > 2100 || c.Numero < 1 || c.Numero > 99 {
		return errors.New("informe um ano e um número de ciclo válidos")
	}
	if !dataValida(c.Instalacao) || !dataValida(c.Coleta) || c.Coleta <= c.Instalacao {
		return errors.New("o fim planejado deve ser depois do início")
	}
	return nil
}

func (a *App) demoCriar(w http.ResponseWriter, r *http.Request) {
	var c dadosCiclo
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
		erro(w, 400, "dados inválidos")
		return
	}
	if err := validarCiclo(c); err != nil {
		erro(w, 400, err.Error())
		return
	}
	ctx, fim := ctxCurto(r)
	defer fim()
	if nome, err := conflitoCiclo(ctx, a.db, 0, c.Instalacao, c.Coleta); err != nil {
		erroDB(w, err)
		return
	} else if nome != "" {
		erro(w, 409, "as datas se sobrepõem ao "+nome)
		return
	}
	t, err := a.db.Exec(ctx, `INSERT INTO demo.ciclo (ano, numero, instalacao, coleta) VALUES ($1, $2, $3::date, $4::date) ON CONFLICT (ano, numero) DO NOTHING`, c.Ano, c.Numero, c.Instalacao, c.Coleta)
	if err != nil {
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "já existe o ciclo "+strconv.Itoa(c.Numero)+" de "+strconv.Itoa(c.Ano))
		return
	}
	responderJSON(w, map[string]string{"status": "criado"})
}

func (a *App) demoEditar(w http.ResponseWriter, r *http.Request) {
	id, ok := idCiclo(w, r)
	if !ok {
		return
	}
	var c dadosCiclo
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
		erro(w, 400, "dados inválidos")
		return
	}
	if err := validarCiclo(c); err != nil {
		erro(w, 400, err.Error())
		return
	}
	ctx, fim := ctxCurto(r)
	defer fim()
	if nome, err := conflitoCiclo(ctx, a.db, id, c.Instalacao, c.Coleta); err != nil {
		erroDB(w, err)
		return
	} else if nome != "" {
		erro(w, 409, "as datas se sobrepõem ao "+nome)
		return
	}
	// Ciclo ligado ao calendário oficial mantém ano e número, para não perder a correspondência.
	t, err := a.db.Exec(ctx, `UPDATE demo.ciclo SET instalacao = $2::date, coleta = $3::date,
	    ano = CASE WHEN vig_ciclo_id IS NULL THEN $4 ELSE ano END, numero = CASE WHEN vig_ciclo_id IS NULL THEN $5 ELSE numero END
	  WHERE id = $1 AND status IN ('planejado', 'aberto')`, id, c.Instalacao, c.Coleta, c.Ano, c.Numero)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			erro(w, 409, "já existe o ciclo "+strconv.Itoa(c.Numero)+" de "+strconv.Itoa(c.Ano))
			return
		}
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "só ciclo planejado ou aberto pode ser editado")
		return
	}
	responderJSON(w, map[string]string{"status": "editado"})
}

func (a *App) demoExcluir(w http.ResponseWriter, r *http.Request) {
	id, ok := idCiclo(w, r)
	if !ok {
		return
	}
	ctx, fim := ctxCurto(r)
	defer fim()
	t, err := a.db.Exec(ctx, `DELETE FROM demo.ciclo c WHERE c.id = $1 AND c.status = 'planejado'
	  AND NOT EXISTS (SELECT 1 FROM demo.palheta p WHERE p.ciclo_id = c.id) AND NOT EXISTS (SELECT 1 FROM demo.resultado s WHERE s.ciclo_id = c.id)`, id)
	if err != nil {
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "só ciclo planejado e sem registros pode ser excluído")
		return
	}
	responderJSON(w, map[string]string{"status": "excluido"})
}

func (a *App) demoAbrir(w http.ResponseWriter, r *http.Request) {
	id, ok := idCiclo(w, r)
	if !ok {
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
	if _, err = tx.Exec(ctx, `SELECT demo.sincronizar_armadilhas()`); err != nil {
		erroDB(w, err)
		return
	}
	t, err := tx.Exec(ctx, `UPDATE demo.ciclo SET status = 'aberto', aberto_em = now() WHERE id = $1 AND status = 'planejado'`, id)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			erro(w, 409, "já existe um ciclo aberto. Feche ou cancele antes")
			return
		}
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "só ciclo planejado pode ser aberto")
		return
	}
	if _, err = tx.Exec(ctx, `INSERT INTO demo.palheta (ciclo_id, armadilha_id)
	  SELECT c.id, a.id FROM demo.armadilha a JOIN vig.armadilha v ON v.id = a.vig_armadilha_id
	  JOIN demo.ciclo c ON c.id = $1
	  WHERE v.ativa AND (v.ativado_em IS NULL OR v.ativado_em <= c.instalacao) ON CONFLICT DO NOTHING`, id); err != nil {
		erroDB(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	responderJSON(w, map[string]int{"id": id})
}

// demoCancelar volta ao planejado se nada foi registrado. Com registros, guarda tudo como descartado.
func (a *App) demoCancelar(w http.ResponseWriter, r *http.Request) {
	id, ok := idCiclo(w, r)
	if !ok {
		return
	}
	var corpo struct {
		Motivo string `json:"motivo"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	json.NewDecoder(r.Body).Decode(&corpo)
	ctx, c := ctxCurto(r)
	defer c()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var status string
	var eventos int
	if err = tx.QueryRow(ctx, `SELECT c.status, (SELECT count(*) FROM demo.evento e JOIN demo.palheta p ON p.id = e.palheta_id WHERE p.ciclo_id = c.id)
	  FROM demo.ciclo c WHERE c.id = $1 FOR UPDATE`, id).Scan(&status, &eventos); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			erro(w, 404, "ciclo não encontrado")
			return
		}
		erroDB(w, err)
		return
	}
	if status != "aberto" {
		erro(w, 409, "só ciclo aberto pode ser cancelado")
		return
	}
	novo := "planejado"
	if eventos > 0 {
		if strings.TrimSpace(corpo.Motivo) == "" {
			erro(w, 400, "o ciclo tem registros. Informe o motivo para cancelar")
			return
		}
		novo = "descartado"
	} else if _, err = tx.Exec(ctx, `DELETE FROM demo.palheta WHERE ciclo_id = $1`, id); err != nil {
		erroDB(w, err)
		return
	}
	if _, err = tx.Exec(ctx, `UPDATE demo.ciclo SET status = $2, observacao = NULLIF($3, ''), aberto_em = CASE WHEN $2 = 'planejado' THEN NULL ELSE aberto_em END WHERE id = $1`, id, novo, strings.TrimSpace(corpo.Motivo)); err != nil {
		erroDB(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	responderJSON(w, map[string]string{"status": novo})
}

func (a *App) demoPalhetas(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
		return
	}
	a.lista(w, r, `SELECT p.*, c.conferida_em, c.conferida_por,
	  EXISTS (SELECT 1 FROM demo.evento ee WHERE ee.palheta_id = p.id AND ee.tipo = 'endereco' AND ee.ocorrido_em >= p.visita_em) endereco_resolvido, vr.agente_id agente_rota_id, vr.agente agente_rota FROM demo.v_palheta p LEFT JOIN demo.v_conferencia c ON c.palheta_id = p.id
	  LEFT JOIN demo.armadilha ar ON ar.codigo = p.codigo LEFT JOIN demo.v_rota vr ON vr.armadilha_id = ar.id WHERE p.ciclo_id = $1 AND `+filtroDS("p.ds", 2)+` ORDER BY p.ds, p.bairro, p.ordem`, id, limiteDistritos(sessaoDe(r)))
}

func (a *App) demoEventos(w http.ResponseWriter, r *http.Request) {
	var corpo struct {
		Eventos []eventoDemo `json:"eventos"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if err := json.NewDecoder(r.Body).Decode(&corpo); err != nil || len(corpo.Eventos) == 0 || len(corpo.Eventos) > 200 {
		erro(w, 400, "envie de 1 a 200 eventos")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	saida := make([]resultadoEvento, 0, len(corpo.Eventos))
	agora := time.Now()
	sessao := sessaoDe(r)
	usuario, perfil := autorDoEvento(sessao)
	for _, e := range corpo.Eventos {
		// Cada evento é independente: um registro ruim não pode impedir o envio dos outros.
		if err := validarEvento(e, agora); err != nil {
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", err.Error()})
			continue
		}
		etapa, _ := e.Dados["etapa"].(string)
		if !permiteEvento(sessao, e.Tipo, etapa) {
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "seu perfil não pode fazer este registro"})
			continue
		}
		var noDistrito bool
		var errDistrito error
		if e.Tipo == "edl_visita" {
			noDistrito, errDistrito = a.edlNoDistrito(ctx, sessao, e.EdlPontoID)
		} else {
			noDistrito, errDistrito = a.palhetaNoDistrito(ctx, sessao, e.PalhetaID)
		}
		if errDistrito != nil {
			saida = append(saida, resultadoEvento{e.ID, "erro", "falha ao conferir o distrito"})
			continue
		}
		if !noDistrito {
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "registro fora do seu distrito"})
			continue
		}
		if e.Tipo == "edl_visita" {
			saida = append(saida, a.gravarVisitaEdl(r, e))
			continue
		}
		dados, _ := json.Marshal(e.Dados)
		var status string
		err := a.db.QueryRow(ctx, `WITH alvo AS (
		    SELECT p.id, c.status,
		           (c.status = 'aberto' AND NOT ($3::text IN ('etapa', 'leitura') AND v.fase = 'substituida')) OR (c.status = 'fechado' AND EXISTS (SELECT 1 FROM demo.ciclo a WHERE a.status = 'aberto') AND (
		             ($3::text = 'visita' AND $5::jsonb->>'situacao' = 'recuperada' AND (v.situacao IS NULL OR v.situacao IN ('fechado', 'recusado'))
		               AND c.id = (SELECT u.id FROM demo.ciclo u WHERE u.status = 'fechado' ORDER BY u.ano DESC, u.numero DESC LIMIT 1))
		             OR ($3::text IN ('etapa', 'leitura', 'devolucao', 'conferencia') AND v.recuperada_para_contagem))) pode,
		           $3::text IN ('etapa', 'leitura') AND v.fase = 'substituida' substituida
		    FROM demo.palheta p JOIN demo.ciclo c ON c.id = p.ciclo_id JOIN demo.v_palheta v ON v.id = p.id WHERE p.id = $2
		  ), novo AS (
		    INSERT INTO demo.evento (id, palheta_id, tipo, ocorrido_em, dados, usuario_id, perfil, atuando_como)
		    SELECT $1::uuid, id, $3::text, $4::timestamptz,
		      CASE WHEN status = 'fechado' AND $3::text = 'visita'
		           THEN $5::jsonb || jsonb_build_object('ciclo_recuperacao', (SELECT a.numero || '/' || a.ano FROM demo.ciclo a WHERE a.status = 'aberto'))
		           ELSE $5::jsonb END, $6::bigint, $7::text, $8::bigint
		    FROM alvo WHERE pode
		      AND NOT ($3::text = 'leitura' AND (SELECT count(*) FROM demo.evento x WHERE x.palheta_id = $2 AND x.tipo = 'leitura') >= 3)
		      AND NOT ($3::text = 'conferencia' AND NOT EXISTS (SELECT 1 FROM demo.v_palheta y WHERE y.id = $2 AND y.ovos IS NOT NULL AND y.devolucao IS NULL))
		    ON CONFLICT (id) DO NOTHING RETURNING id
		  )
		  SELECT CASE WHEN EXISTS (SELECT 1 FROM novo) THEN 'gravado'
		              WHEN EXISTS (SELECT 1 FROM demo.evento WHERE id = $1::uuid) THEN 'duplicado'
		              WHEN NOT EXISTS (SELECT 1 FROM alvo) THEN 'sem_palheta'
		              WHEN EXISTS (SELECT 1 FROM alvo WHERE substituida) THEN 'substituida'
		              WHEN $3::text = 'leitura' AND EXISTS (SELECT 1 FROM alvo WHERE pode) THEN 'limite'
		              WHEN $3::text = 'conferencia' AND EXISTS (SELECT 1 FROM alvo WHERE pode) THEN 'sem_leitura'
		              ELSE 'ciclo_fechado' END`, e.ID, e.PalhetaID, e.Tipo, e.OcorridoEm, string(dados), usuario, perfil, pessoaAtuando(sessao)).Scan(&status)
		switch {
		case err != nil:
			saida = append(saida, resultadoEvento{e.ID, "erro", "falha ao gravar"})
		case status == "sem_palheta":
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "palheta não encontrada"})
		case status == "substituida":
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "palheta substituída, sem contagem"})
		case status == "limite":
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "a palheta já tem 3 contagens"})
		case status == "sem_leitura":
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "a palheta não tem leitura para conferir"})
		case status == "ciclo_fechado":
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "ciclo fechado"})
		default:
			saida = append(saida, resultadoEvento{e.ID, status, ""})
		}
	}
	responderJSON(w, map[string]any{"resultados": saida})
}

func (a *App) demoFechar(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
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
	var status string
	if err = tx.QueryRow(ctx, `SELECT status FROM demo.ciclo WHERE id = $1 FOR UPDATE`, id).Scan(&status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			erro(w, 404, "ciclo não encontrado")
			return
		}
		erroDB(w, err)
		return
	}
	if status == "fechado" {
		responderJSON(w, map[string]string{"status": "ja_fechado"})
		return
	}
	var pendentes int
	var atipicas int
	if err = tx.QueryRow(ctx, `WITH lim AS (SELECT round(percentile_cont(0.99) WITHIN GROUP (ORDER BY ovos_indicador))::int v FROM gold.ovt_palheta_ciclo WHERE ovos_indicador > 0)
	  SELECT count(*) FILTER (WHERE NOT p.completa), count(*) FILTER (WHERE p.ovos >= (SELECT v FROM lim) AND p.devolucao IS NULL AND c.palheta_id IS NULL)
	  FROM demo.v_palheta p LEFT JOIN demo.v_conferencia c ON c.palheta_id = p.id WHERE p.ciclo_id = $1`, id).Scan(&pendentes, &atipicas); err != nil {
		erroDB(w, err)
		return
	}
	var corpo struct {
		ComPendencias bool   `json:"com_pendencias"`
		Motivo        string `json:"motivo"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	json.NewDecoder(r.Body).Decode(&corpo)
	// O gestor pode encerrar com falta de registro, desde que diga por quê. Palheta pendente fica fora dos índices.
	if pendentes > 0 && (!corpo.ComPendencias || strings.TrimSpace(corpo.Motivo) == "") {
		erro(w, 409, strconv.Itoa(pendentes)+" palhetas ainda têm pendência. Para fechar assim, informe o motivo")
		return
	}
	if atipicas > 0 && (!corpo.ComPendencias || strings.TrimSpace(corpo.Motivo) == "") {
		erro(w, 409, strconv.Itoa(atipicas)+" leituras atípicas não foram conferidas. Para fechar assim, informe o motivo")
		return
	}
	if _, err = tx.Exec(ctx, `INSERT INTO demo.resultado (ciclo_id, versao, palhetas, examinadas, positivas, ovos, ipo, ido, idv)
	  SELECT c.id, c.versao, count(*), count(*) FILTER (WHERE p.examinada), count(*) FILTER (WHERE p.examinada AND p.ovos > 0),
	         COALESCE(sum(p.ovos) FILTER (WHERE p.examinada), 0),
	         gold.ovt_ipo(count(*) FILTER (WHERE p.examinada AND p.ovos > 0), count(*) FILTER (WHERE p.examinada)),
	         gold.ovt_ido(COALESCE(sum(p.ovos) FILTER (WHERE p.examinada), 0)::bigint, count(*) FILTER (WHERE p.examinada AND p.ovos > 0)),
	         gold.ovt_idv(COALESCE(sum(p.ovos) FILTER (WHERE p.examinada), 0)::bigint, count(*) FILTER (WHERE p.examinada))
	  FROM demo.ciclo c JOIN demo.v_palheta p ON p.ciclo_id = c.id WHERE c.id = $1 GROUP BY c.id, c.versao
	  ON CONFLICT (ciclo_id, versao) DO NOTHING`, id); err != nil {
		erroDB(w, err)
		return
	}
	if _, err = tx.Exec(ctx, `UPDATE demo.ciclo SET status = 'fechado', fechado_em = now(), observacao = COALESCE(NULLIF($2, ''), observacao) WHERE id = $1`, id, strings.TrimSpace(corpo.Motivo)); err != nil {
		erroDB(w, err)
		return
	}
	// Encerrar publica: as contagens entram na base oficial e, em seguida, nos indicadores e no histórico do app.
	s := sessaoDe(r)
	resumo, err := publicarCicloApp(ctx, tx, id, s.UsuarioID, s.Email)
	if errors.Is(err, errCicloComPlanilha) {
		erro(w, 409, err.Error()+". Para usar o app neste ciclo, faça antes a nova carga com o ponto de corte")
		return
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	a.republicarOvitrampas()
	responderJSON(w, map[string]any{"status": "fechado", "publicacao": resumo})
}

func (a *App) demoReabrir(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
		return
	}
	var corpo struct {
		Motivo string `json:"motivo"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&corpo); err != nil || strings.TrimSpace(corpo.Motivo) == "" {
		erro(w, 400, "motivo obrigatório")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	t, err := a.db.Exec(ctx, `UPDATE demo.ciclo SET status = 'aberto', versao = versao + 1, fechado_em = NULL, publicado_em = NULL, publicado_por = NULL, observacao = $2 WHERE id = $1 AND status = 'fechado'`, id, strings.TrimSpace(corpo.Motivo))
	if err != nil {
		erroDB(w, err)
		return
	}
	if t.RowsAffected() == 0 {
		erro(w, 409, "só um ciclo fechado pode ser reaberto")
		return
	}
	responderJSON(w, map[string]string{"status": "aberto"})
}

// demoHistorico devolve a auditoria da palheta, na ordem em que as etapas ocorreram.
func (a *App) demoHistorico(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		erro(w, 400, "palheta inválida")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	if ok, e := a.palhetaNoDistrito(ctx, sessaoDe(r), id); e != nil {
		erroDB(w, e)
		return
	} else if !ok {
		erro(w, http.StatusForbidden, "palheta fora do seu distrito")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	a.lista(w, r, `SELECT e.id, e.tipo, e.ocorrido_em, e.recebido_em, e.dados, e.perfil, COALESCE(u.nome, split_part(u.email, '@', 1)) registrado_por, pa.nome atuando_como
	  FROM demo.evento e LEFT JOIN acesso.usuario u ON u.id = e.usuario_id LEFT JOIN acesso.usuario pa ON pa.id = e.atuando_como WHERE e.palheta_id = $1 ORDER BY e.ocorrido_em, e.recebido_em, e.id`, id)
}

// demoRecuperacoes separa o que falta resgatar do ciclo anterior e o que já foi resgatado e segue para o laboratório.
func (a *App) demoRecuperacoes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.jsonSQL(w, r, `WITH u AS (SELECT id FROM demo.ciclo WHERE status = 'fechado' ORDER BY ano DESC, numero DESC LIMIT 1),
	  b AS (SELECT p.*, c.numero ciclo_origem, c.ano ano_origem, c.id origem, vc.conferida_em, vc.conferida_por FROM demo.v_palheta p JOIN demo.ciclo c ON c.id = p.ciclo_id LEFT JOIN demo.v_conferencia vc ON vc.palheta_id = p.id WHERE c.status = 'fechado' AND `+filtroDS("p.ds", 1)+`)
	  SELECT json_build_object(
	    'pendentes', COALESCE((SELECT json_agg(x ORDER BY x.ds, x.bairro, x.ordem) FROM b x WHERE x.origem = (SELECT id FROM u) AND (x.situacao IS NULL OR x.situacao IN ('fechado', 'recusado'))), '[]'),
	    'recuperadas', COALESCE((SELECT json_agg(x ORDER BY x.ds, x.bairro, x.ordem) FROM b x WHERE x.recuperada_para_contagem AND (x.ovos IS NULL OR x.devolucao IS NOT NULL OR x.contagens < 3)), '[]'))::text`, limiteDistritos(sessaoDe(r)))
}

// demoBairros lista os bairros do ciclo, para o celular baixar só a rota necessária.
func (a *App) demoBairros(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
		return
	}
	a.lista(w, r, `SELECT x.bairro_id id, x.bairro nome, x.ds, count(*) armadilhas, count(*) FILTER (WHERE vr.agente_id = $2::bigint) na_rota FROM demo.palheta p
	  JOIN demo.armadilha x ON x.id = p.armadilha_id LEFT JOIN demo.v_rota vr ON vr.armadilha_id = x.id WHERE p.ciclo_id = $1 AND x.bairro_id IS NOT NULL AND `+filtroDS("x.ds", 3)+`
	  GROUP BY 1, 2, 3 ORDER BY (count(*) FILTER (WHERE vr.agente_id = $2::bigint) > 0) DESC, 3, 2`, id, pessoaOuZero(sessaoDe(r)), limiteDistritos(sessaoDe(r)))
}

// demoRota entrega um bairro com posição, contorno leve e as últimas contagens de cada armadilha.
func (a *App) demoRota(w http.ResponseWriter, r *http.Request) {
	id, err1 := strconv.Atoi(r.PathValue("id"))
	bairro, err2 := strconv.Atoi(r.PathValue("bairro"))
	if err1 != nil || err2 != nil || id <= 0 || bairro <= 0 {
		erro(w, 400, "rota inválida")
		return
	}
	ctxBairro, cancelar := ctxCurto(r)
	defer cancelar()
	if ok, e := a.bairroNoDistrito(ctxBairro, sessaoDe(r), bairro); e != nil {
		erroDB(w, e)
		return
	} else if !ok {
		erro(w, http.StatusForbidden, "bairro fora do seu distrito")
		return
	}
	a.responderRota(w, r, id, bairro, "p.bairro_id = $2::int", func(c string) string { return c + " = $2::int" })
}

// demoMinhaRota entrega todas as OVTs da rota da pessoa ativa, sem exigir a escolha de um bairro.
func (a *App) demoMinhaRota(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "rota inválida")
		return
	}
	const naRota = `SELECT 1 FROM demo.v_rota vr JOIN demo.armadilha ar ON ar.id = vr.armadilha_id WHERE ar.codigo = p.codigo AND vr.agente_id = $3::bigint`
	a.responderRota(w, r, id, 0, "($2::int = 0 AND EXISTS ("+naRota+"))", func(c string) string {
		return "($2::int = 0 AND " + c + " IN (SELECT ar.bairro_id FROM demo.v_rota vr JOIN demo.armadilha ar ON ar.id = vr.armadilha_id WHERE vr.agente_id = $3::bigint))"
	})
}

// responderRota monta a rota do celular para um bairro ou para a rota inteira do agente.
func (a *App) responderRota(w http.ResponseWriter, r *http.Request, id, bairro int, palhetas string, noBairro func(string) string) {
	w.Header().Set("Cache-Control", "no-store")
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'contorno', (SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Union(b.geom), 0.00012), 5)::json FROM ref.bairro b WHERE `+noBairro("b.id")+`),
	  'edls', COALESCE((SELECT json_agg(x ORDER BY x.ultima_visita NULLS FIRST, x.id) FROM demo.v_edl x WHERE `+noBairro("x.bairro_id")+`), '[]'),
	  'recuperar', COALESCE((SELECT json_agg(t ORDER BY t.ds, t.bairro, t.ordem) FROM (
	    SELECT p.id, p.codigo, p.ds, p.bairro, p.bairro_id, p.ordem, p.quarteirao, p.logradouro, p.numero, p.tipo_imovel,
	           round(p.lat::numeric, 6) lat, round(p.lon::numeric, 6) lon, p.confianca, p.situacao,
	           (SELECT vr.agente_id = $3::bigint FROM demo.v_rota vr JOIN demo.armadilha ar ON ar.id = vr.armadilha_id WHERE ar.codigo = p.codigo) na_rota, c.numero ciclo_origem, c.ano ano_origem,
	           COALESCE((SELECT json_agg(h ORDER BY h.ano DESC, h.ciclo DESC) FROM (
	             SELECT g.ano, g.ciclo, g.n_ovos ovos, g.situacao, g.recuperada, g.examinada, l.lida_em,
			               CASE WHEN g.situacao = 'sem_acesso' THEN (SELECT x.resultado FROM vig.visita x WHERE x.palheta_id = g.palheta_id AND x.resultado IN ('fechado', 'recusado', 'desocupado') ORDER BY x.sequencia DESC, x.id DESC LIMIT 1) END motivo FROM gold.ovt_palheta_ciclo g
	             LEFT JOIN vig.leitura l ON l.palheta_id = g.palheta_id AND l.vigente
	             WHERE g.armadilha_id = p.vig_armadilha_id ORDER BY g.ano DESC, g.ciclo DESC LIMIT 6) h), '[]') historico
	    FROM demo.v_palheta p JOIN demo.ciclo c ON c.id = p.ciclo_id
	    WHERE `+palhetas+` AND (p.situacao IS NULL OR p.situacao IN ('fechado', 'recusado'))
	      AND c.id = (SELECT u.id FROM demo.ciclo u WHERE u.status = 'fechado' ORDER BY u.ano DESC, u.numero DESC LIMIT 1)) t), '[]'),
	  'palhetas', COALESCE((SELECT json_agg(t ORDER BY t.ds, t.bairro, t.ordem) FROM (
	    SELECT p.id, p.codigo, p.ds, p.bairro, p.bairro_id, p.ordem, p.quarteirao, p.logradouro, p.numero, p.tipo_imovel,
	           round(p.lat::numeric, 6) lat, round(p.lon::numeric, 6) lon, p.confianca, p.situacao,
	           (SELECT vr.agente_id = $3::bigint FROM demo.v_rota vr JOIN demo.armadilha ar ON ar.id = vr.armadilha_id WHERE ar.codigo = p.codigo) na_rota,
	           COALESCE((SELECT json_agg(h ORDER BY h.ano DESC, h.ciclo DESC) FROM (
	             SELECT g.ano, g.ciclo, g.n_ovos ovos, g.situacao, g.recuperada, g.examinada, l.lida_em,
			               CASE WHEN g.situacao = 'sem_acesso' THEN (SELECT x.resultado FROM vig.visita x WHERE x.palheta_id = g.palheta_id AND x.resultado IN ('fechado', 'recusado', 'desocupado') ORDER BY x.sequencia DESC, x.id DESC LIMIT 1) END motivo FROM gold.ovt_palheta_ciclo g
	             LEFT JOIN vig.leitura l ON l.palheta_id = g.palheta_id AND l.vigente
	             WHERE g.armadilha_id = p.vig_armadilha_id ORDER BY g.ano DESC, g.ciclo DESC LIMIT 6) h), '[]') historico
	    FROM demo.v_palheta p WHERE p.ciclo_id = $1 AND `+palhetas+`) t), '[]'))::text`, id, bairro, pessoaOuZero(sessaoDe(r)))
}

// validarFichaPapel confere os campos extras de um registro digitado da ficha.
func validarFichaPapel(d map[string]any) error {
	if v, ok := d["origem"]; ok && v != "ficha_papel" {
		return errors.New("origem inválida")
	}
	for _, k := range []string{"agente_id", "supervisor_id", "responsavel_id"} {
		if v, ok := d[k]; ok {
			if n, numero := v.(float64); !numero || n <= 0 || n != float64(int64(n)) {
				return errors.New("pessoa inválida")
			}
		}
	}
	for _, k := range []string{"agente", "matricula", "supervisor", "supervisor_matricula", "responsavel", "endereco_novo", "observacao"} {
		if v, ok := d[k]; ok {
			if t, texto := v.(string); !texto || len(t) > 240 {
				return errors.New("campo da ficha inválido")
			}
		}
	}
	return nil
}

// gravarVisitaEdl aceita a visita quando ela acontecer. Não existe prazo nem vínculo com ciclo.
func (a *App) gravarVisitaEdl(r *http.Request, e eventoDemo) resultadoEvento {
	ctx, c := ctxCurto(r)
	defer c()
	texto := func(k string) any {
		if s, ok := e.Dados[k].(string); ok && strings.TrimSpace(s) != "" {
			return s
		}
		return nil
	}
	var tela any
	if v, ok := e.Dados["tela_trocada"].(bool); ok {
		tela = v
	}
	autor, perfilAutor := autorDoEvento(sessaoDe(r))
	var agenteID any
	if v, ok := e.Dados["agente_id"].(float64); ok {
		agenteID = int64(v)
	}
	var quantidade any
	if v, ok := e.Dados["quantidade"].(float64); ok {
		quantidade = int(v)
	}
	var status string
	err := a.db.QueryRow(ctx, `WITH alvo AS (SELECT id FROM vig.edl_ponto WHERE id = $2 AND ativa), novo AS (
	    INSERT INTO demo.edl_visita (id, edl_ponto_id, ocorrido_em, resultado, agua, tela_trocada, observacao, quantidade_encontrada, usuario_id, perfil, origem, agente_id, agente, atuando_como)
	    SELECT $1::uuid, id, $3::timestamptz, $4, $5, $6::boolean, $7, $8::int, $9::bigint, $10::text, $11::text, (SELECT p.id FROM acesso.usuario p WHERE p.id = $12::bigint), $13::text, $14::bigint FROM alvo
	    ON CONFLICT (id) DO NOTHING RETURNING id)
	  SELECT CASE WHEN EXISTS (SELECT 1 FROM novo) THEN 'gravado'
	              WHEN EXISTS (SELECT 1 FROM demo.edl_visita WHERE id = $1::uuid) THEN 'duplicado'
	              ELSE 'sem_edl' END`, e.ID, e.EdlPontoID, e.OcorridoEm, e.Dados["resultado"], texto("agua"), tela, texto("observacao"), quantidade, autor, perfilAutor, texto("origem"), agenteID, texto("agente"), pessoaAtuando(sessaoDe(r))).Scan(&status)
	switch {
	case err != nil:
		return resultadoEvento{e.ID, "erro", "falha ao gravar"}
	case status == "sem_edl":
		return resultadoEvento{e.ID, "rejeitado", "EDL não encontrada"}
	}
	return resultadoEvento{e.ID, status, ""}
}

// demoEdls lista os locais com a última visita, começando pelos que estão há mais tempo sem visita.
func (a *App) demoEdls(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.lista(w, r, `SELECT id, categoria, tipo_local, bairro, ds, quantidade, endereco, numero, lat, lon, ultima_visita, agua, tela_trocada, ultima_tentativa, ultimo_resultado
	  FROM demo.v_edl WHERE `+filtroDS("ds", 1)+` ORDER BY ultima_visita NULLS FIRST, ds, bairro, id`, limiteDistritos(sessaoDe(r)))
}

func pessoaOuZero(s *sessaoAtual) int64 {
	if s == nil {
		return 0
	}
	return s.PessoaID
}

func responderJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
