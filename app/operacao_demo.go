package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var uuidValido = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

var situacoesVisita = map[string]bool{"visitado": true, "fechado": true, "recusado": true, "ovt_seca": true,
	"ovt_extraviada": true, "palheta_extraviada": true, "recuperada": true}

type eventoDemo struct {
	ID         string         `json:"id"`
	PalhetaID  int64          `json:"palheta_id"`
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
	if e.PalhetaID <= 0 {
		return errors.New("palheta inválida")
	}
	t, err := time.Parse(time.RFC3339, e.OcorridoEm)
	if err != nil || t.After(agora.Add(24*time.Hour)) {
		return errors.New("data do evento inválida")
	}
	switch e.Tipo {
	case "visita":
		s, _ := e.Dados["situacao"].(string)
		if !situacoesVisita[s] {
			return errors.New("situação inválida")
		}
	case "leitura":
		v, ok := e.Dados["ovos"].(float64)
		if !ok || v < 0 || v > 100000 || v != float64(int(v)) {
			return errors.New("contagem de ovos inválida")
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
	m.HandleFunc("POST /api/v1/demo/ciclos", comDemo(a.demoAbrir))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/palhetas", comDemo(a.demoPalhetas))
	m.HandleFunc("POST /api/v1/demo/ciclos/{id}/fechar", comDemo(a.demoFechar))
	m.HandleFunc("POST /api/v1/demo/ciclos/{id}/reabrir", comDemo(a.demoReabrir))
	m.HandleFunc("POST /api/v1/demo/eventos", comDemo(a.demoEventos))
}

func (a *App) demoEstado(w http.ResponseWriter, r *http.Request) {
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'atipico', (SELECT round(percentile_cont(0.99) WITHIN GROUP (ORDER BY ovos_indicador))::int FROM gold.ovt_palheta_ciclo WHERE ovos_indicador > 0),
	  'ciclos', COALESCE((SELECT json_agg(x ORDER BY x.ano DESC, x.numero DESC) FROM (
	    SELECT c.id, c.ano, c.numero, c.instalacao, c.coleta, c.status, c.versao, count(p.id) palhetas,
	           count(p.id) FILTER (WHERE p.situacao IS NOT NULL) visitadas,
	           count(p.id) FILTER (WHERE p.ovos IS NOT NULL) lidas,
	           count(p.id) FILTER (WHERE p.completa) completas,
	           count(p.id) FILTER (WHERE p.conflito) conflitos,
	           count(p.id) FILTER (WHERE p.devolucao IS NOT NULL) devolvidas,
	           (SELECT row_to_json(t) FROM (SELECT * FROM demo.resultado s WHERE s.ciclo_id = c.id ORDER BY versao DESC LIMIT 1) t) resultado
	    FROM demo.ciclo c LEFT JOIN demo.v_palheta p ON p.ciclo_id = c.id
	    GROUP BY c.id) x), '[]'))::text`)
}

func (a *App) demoAbrir(w http.ResponseWriter, r *http.Request) {
	ctx, c := ctxCurto(r)
	defer c()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var id int
	err = tx.QueryRow(ctx, `WITH h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date d)
	  INSERT INTO demo.ciclo (ano, numero, instalacao, coleta)
	  SELECT extract(year FROM d)::int,
	         COALESCE((SELECT max(numero) FROM demo.ciclo WHERE ano = extract(year FROM d)::int), 0) + 1, d, d + 14 FROM h
	  RETURNING id`).Scan(&id)
	if err != nil {
		erroDB(w, err)
		return
	}
	if _, err = tx.Exec(ctx, `INSERT INTO demo.palheta (ciclo_id, armadilha_id) SELECT $1, id FROM demo.armadilha`, id); err != nil {
		erroDB(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	responderJSON(w, map[string]int{"id": id})
}

func (a *App) demoPalhetas(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
		return
	}
	a.lista(w, r, `SELECT * FROM demo.v_palheta WHERE ciclo_id = $1 ORDER BY ds, bairro, ordem`, id)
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
	for _, e := range corpo.Eventos {
		// Cada evento é independente: um registro ruim não pode impedir o envio dos outros.
		if err := validarEvento(e, agora); err != nil {
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", err.Error()})
			continue
		}
		dados, _ := json.Marshal(e.Dados)
		var status string
		err := a.db.QueryRow(ctx, `WITH alvo AS (
		    SELECT p.id, c.status FROM demo.palheta p JOIN demo.ciclo c ON c.id = p.ciclo_id WHERE p.id = $2
		  ), novo AS (
		    INSERT INTO demo.evento (id, palheta_id, tipo, ocorrido_em, dados)
		    SELECT $1::uuid, id, $3, $4::timestamptz, $5::jsonb FROM alvo WHERE status = 'aberto'
		    ON CONFLICT (id) DO NOTHING RETURNING id
		  )
		  SELECT CASE WHEN EXISTS (SELECT 1 FROM novo) THEN 'gravado'
		              WHEN EXISTS (SELECT 1 FROM demo.evento WHERE id = $1::uuid) THEN 'duplicado'
		              WHEN NOT EXISTS (SELECT 1 FROM alvo) THEN 'sem_palheta'
		              ELSE 'ciclo_fechado' END`, e.ID, e.PalhetaID, e.Tipo, e.OcorridoEm, string(dados)).Scan(&status)
		switch {
		case err != nil:
			saida = append(saida, resultadoEvento{e.ID, "erro", "falha ao gravar"})
		case status == "sem_palheta":
			saida = append(saida, resultadoEvento{e.ID, "rejeitado", "palheta não encontrada"})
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
	if err = tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE NOT completa) FROM demo.v_palheta WHERE ciclo_id = $1`, id).Scan(&pendentes); err != nil {
		erroDB(w, err)
		return
	}
	if pendentes > 0 {
		erro(w, 409, strconv.Itoa(pendentes)+" palhetas ainda têm pendência")
		return
	}
	if _, err = tx.Exec(ctx, `INSERT INTO demo.resultado (ciclo_id, versao, palhetas, examinadas, positivas, ovos, ipo, ido, idv)
	  SELECT c.id, c.versao, count(*), count(*) FILTER (WHERE p.examinada), count(*) FILTER (WHERE p.examinada AND p.ovos > 0),
	         COALESCE(sum(p.ovos) FILTER (WHERE p.examinada), 0),
	         gold.ovt_ipo(count(*) FILTER (WHERE p.examinada AND p.ovos > 0), count(*) FILTER (WHERE p.examinada)),
	         gold.ovt_ido(COALESCE(sum(p.ovos) FILTER (WHERE p.examinada), 0)::bigint, count(*) FILTER (WHERE p.examinada AND p.ovos > 0)),
	         gold.ovt_idv(COALESCE(sum(p.ovos) FILTER (WHERE p.examinada), 0)::bigint, count(*) FILTER (WHERE p.examinada))
	  FROM demo.ciclo c JOIN demo.v_palheta p ON p.ciclo_id = c.id WHERE c.id = $1 GROUP BY c.id, c.versao`, id); err != nil {
		erroDB(w, err)
		return
	}
	if _, err = tx.Exec(ctx, `UPDATE demo.ciclo SET status = 'fechado', fechado_em = now() WHERE id = $1`, id); err != nil {
		erroDB(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		erroDB(w, err)
		return
	}
	responderJSON(w, map[string]string{"status": "fechado"})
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
	t, err := a.db.Exec(ctx, `UPDATE demo.ciclo SET status = 'aberto', versao = versao + 1, fechado_em = NULL WHERE id = $1 AND status = 'fechado'`, id)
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

func responderJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
