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
	m.HandleFunc("GET /api/v1/demo/edls", comDemo(a.demoEdls))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/bairros", comDemo(a.demoBairros))
	m.HandleFunc("GET /api/v1/demo/ciclos/{id}/rota/{bairro}", comDemo(a.demoRota))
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
	if _, err = tx.Exec(ctx, `SELECT demo.sincronizar_armadilhas()`); err != nil {
		erroDB(w, err)
		return
	}
	// Abre o próximo ciclo oficial ainda sem dados, com as datas do calendário.
	err = tx.QueryRow(ctx, `INSERT INTO demo.ciclo (ano, numero, instalacao, coleta, vig_ciclo_id)
	  SELECT c.ano, c.numero, c.instalacao_prevista, c.coleta_prevista, c.id FROM vig.ciclo c
	  WHERE c.municipio_ibge = '2611606' AND c.status = 'aguardando_dados'
	    AND NOT EXISTS (SELECT 1 FROM demo.ciclo d WHERE d.vig_ciclo_id = c.id)
	  ORDER BY c.ano, c.numero LIMIT 1 RETURNING id`).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		erro(w, 409, "não há próximo ciclo no calendário")
		return
	}
	if err != nil {
		erroDB(w, err)
		return
	}
	if _, err = tx.Exec(ctx, `INSERT INTO demo.palheta (ciclo_id, armadilha_id) SELECT $1, id FROM demo.armadilha WHERE vig_armadilha_id IS NOT NULL`, id); err != nil {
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
		if e.Tipo == "edl_visita" {
			saida = append(saida, a.gravarVisitaEdl(r, e))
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

// demoBairros lista os bairros do ciclo, para o celular baixar só a rota necessária.
func (a *App) demoBairros(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		erro(w, 400, "ciclo inválido")
		return
	}
	a.lista(w, r, `SELECT x.bairro_id id, x.bairro nome, x.ds, count(*) armadilhas FROM demo.palheta p
	  JOIN demo.armadilha x ON x.id = p.armadilha_id WHERE p.ciclo_id = $1 AND x.bairro_id IS NOT NULL
	  GROUP BY 1, 2, 3 ORDER BY 3, 2`, id)
}

// demoRota entrega um bairro com posição, contorno leve e as últimas contagens de cada armadilha.
func (a *App) demoRota(w http.ResponseWriter, r *http.Request) {
	id, err1 := strconv.Atoi(r.PathValue("id"))
	bairro, err2 := strconv.Atoi(r.PathValue("bairro"))
	if err1 != nil || err2 != nil || id <= 0 || bairro <= 0 {
		erro(w, 400, "rota inválida")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	a.jsonSQL(w, r, `SELECT json_build_object(
	  'contorno', (SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(b.geom, 0.00012), 5)::json FROM ref.bairro b WHERE b.id = $2),
	  'edls', COALESCE((SELECT json_agg(x ORDER BY x.ultima_visita NULLS FIRST, x.id) FROM demo.v_edl x WHERE x.bairro_id = $2), '[]'),
	  'palhetas', COALESCE((SELECT json_agg(t ORDER BY t.ordem) FROM (
	    SELECT p.id, p.codigo, p.ds, p.bairro, p.bairro_id, p.ordem, p.quarteirao, p.logradouro, p.numero, p.tipo_imovel,
	           round(p.lat::numeric, 6) lat, round(p.lon::numeric, 6) lon, p.confianca, p.situacao,
	           COALESCE((SELECT json_agg(h ORDER BY h.ano DESC, h.ciclo DESC) FROM (
	             SELECT g.ano, g.ciclo, g.n_ovos ovos, g.situacao, g.recuperada, g.examinada FROM gold.ovt_palheta_ciclo g
	             WHERE g.armadilha_id = p.vig_armadilha_id ORDER BY g.ano DESC, g.ciclo DESC LIMIT 6) h), '[]') historico
	    FROM demo.v_palheta p WHERE p.ciclo_id = $1 AND p.bairro_id = $2) t), '[]'))::text`, id, bairro)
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
	var status string
	err := a.db.QueryRow(ctx, `WITH alvo AS (SELECT id FROM vig.edl_ponto WHERE id = $2 AND ativa), novo AS (
	    INSERT INTO demo.edl_visita (id, edl_ponto_id, ocorrido_em, resultado, agua, tela_trocada, observacao)
	    SELECT $1::uuid, id, $3::timestamptz, $4, $5, $6::boolean, $7 FROM alvo
	    ON CONFLICT (id) DO NOTHING RETURNING id)
	  SELECT CASE WHEN EXISTS (SELECT 1 FROM novo) THEN 'gravado'
	              WHEN EXISTS (SELECT 1 FROM demo.edl_visita WHERE id = $1::uuid) THEN 'duplicado'
	              ELSE 'sem_edl' END`, e.ID, e.EdlPontoID, e.OcorridoEm, e.Dados["resultado"], texto("agua"), tela, texto("observacao")).Scan(&status)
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
	a.lista(w, r, `SELECT id, categoria, tipo_local, bairro, ds, quantidade, endereco, numero, ultima_visita, agua, tela_trocada, ultima_tentativa, ultimo_resultado
	  FROM demo.v_edl ORDER BY ultima_visita NULLS FIRST, ds, bairro, id`)
}

func responderJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
