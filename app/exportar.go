package main

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/xuri/excelize/v2"
)

// Mesmas colunas da planilha de digitação de 2026 da GEVACZ: uma linha por palheta e ciclo.
var colunasPlanilha = []string{"Ano", "CICLOS", "DS", "BAIRRO", "BAIRRO_AREA", "AGENTE / MATRICULA", "QT", "ID_OVT",
	"DT_COLETA", "DT_ENTREGA_APOIO", "DT_ENTREGA_LAB", "DT_LEITURA", "NM_TEC_LAB", "DT_DIG", "DT_ENVIO_DS", "N_OVOS",
	"OBS\nF (Fechado); E (Extraviado); R (Recusado); D (Desocupado); Rec (Recuperada)"}

// Ciclo aberto ou encerrado no app e ainda não publicado vem do app; os demais, da base oficial.
// Com o app, DT_ENVIO_DS é a data de encerramento do ciclo: é quando o resultado passa a valer para o distrito.
const sqlCiclosApp = `SELECT c.id, c.ano, c.numero, c.fechado_em FROM demo.ciclo c
  WHERE c.status IN ('aberto', 'fechado') AND c.publicado_em IS NULL`

const sqlPlanilha = `WITH app AS (` + sqlCiclosApp + ` AND c.ano = $1 AND ($2 = 0 OR c.numero = $2)),
oficial AS (
  SELECT c.ano, c.numero ciclo, regexp_replace(ds.nome, '^DS\s*', '') ds, b.nome bairro, m.nome area,
         COALESCE(ag.nome || COALESCE('/' || ag.matricula, ''), v.procedencia->>'agente') agente, lv.quarteirao qt, a.codigo, v.data coleta,
         p.entrega_apoio_em apoio, p.entrega_laboratorio_em lab, l.lida_em leitura, COALESCE(tec.nome, l.procedencia->>'tecnico') tecnico, l.digitada_em digitada,
         p.envio_ds_em envio, l.n_ovos ovos,
         concat_ws(' - ', CASE WHEN p.recuperada THEN 'Rec' WHEN p.situacao IN ('ovt_extraviada', 'palheta_extraviada') THEN 'E'
           WHEN p.situacao = 'ovt_seca' THEN 'OVT seca'
           WHEN p.situacao = 'sem_acesso' THEN CASE v.resultado WHEN 'fechado' THEN 'F' WHEN 'recusado' THEN 'R' WHEN 'desocupado' THEN 'D' END END,
           NULLIF(v.observacao, '')) obs
  FROM vig.palheta p
  JOIN vig.ciclo c ON c.id = p.ciclo_id
  JOIN vig.armadilha a ON a.id = p.armadilha_id
  JOIN ref.distrito_sanitario ds ON ds.id = a.distrito_id
  JOIN ref.bairro b ON b.id = a.bairro_id
  LEFT JOIN ref.microarea m ON m.id = a.microarea_id
  LEFT JOIN vig.armadilha_instalacao i ON i.id = p.instalacao_id
  LEFT JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
  LEFT JOIN LATERAL (SELECT x.data, x.resultado, x.agente_id, x.observacao, x.procedencia FROM vig.visita x
                     WHERE x.palheta_id = p.id AND x.tipo IN ('coleta', 'recuperacao') ORDER BY x.sequencia DESC, x.id DESC LIMIT 1) v ON true
  LEFT JOIN org.pessoa ag ON ag.id = v.agente_id
  LEFT JOIN vig.leitura l ON l.palheta_id = p.id AND l.vigente
  LEFT JOIN org.pessoa tec ON tec.id = l.tecnico_id
  WHERE c.ano = $1 AND ($2 = 0 OR c.numero = $2)
    AND NOT EXISTS (SELECT 1 FROM app WHERE app.ano = c.ano AND app.numero = c.numero)
),
do_app AS (
  SELECT c.ano, c.numero ciclo, regexp_replace(p.ds, '^DS\s*', '') ds, b.nome bairro, m.nome area,
         vi.agente, p.quarteirao qt, p.codigo, (p.visita_em AT TIME ZONE 'America/Recife')::date coleta,
         (p.apoio_em AT TIME ZONE 'America/Recife')::date apoio, (p.laboratorio_em AT TIME ZONE 'America/Recife')::date lab,
         (p.leitura_em AT TIME ZONE 'America/Recife')::date leitura, p.tecnico, (p.leitura_em AT TIME ZONE 'America/Recife')::date digitada,
         (c.fechado_em AT TIME ZONE 'America/Recife')::date envio, CASE WHEN p.devolucao IS NULL THEN p.ovos END ovos,
         concat_ws(' - ', CASE WHEN p.situacao = 'recuperada' THEN 'Rec' WHEN p.situacao IN ('ovt_extraviada', 'palheta_extraviada') THEN 'E'
           WHEN p.situacao = 'ovt_seca' THEN 'OVT seca' WHEN p.situacao = 'fechado' THEN 'F' WHEN p.situacao = 'recusado' THEN 'R'
           WHEN p.situacao = 'desocupado' THEN 'D' END, vi.observacao) obs
  FROM demo.v_palheta p
  JOIN app c ON c.id = p.ciclo_id
  LEFT JOIN vig.armadilha a ON a.id = p.vig_armadilha_id
  LEFT JOIN ref.bairro b ON b.id = COALESCE(a.bairro_id, p.bairro_id)
  LEFT JOIN ref.microarea m ON m.id = a.microarea_id
  LEFT JOIN LATERAL (
    SELECT COALESCE(e.dados->>'agente', pa.nome, u.nome) || COALESCE('/' || COALESCE(e.dados->>'matricula', pa.matricula, u.matricula), '') agente,
           NULLIF(btrim(e.dados->>'observacao'), '') observacao
    FROM demo.evento e LEFT JOIN acesso.usuario pa ON pa.id = e.atuando_como LEFT JOIN acesso.usuario u ON u.id = e.usuario_id
    WHERE e.palheta_id = p.id AND e.tipo = 'visita' ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT 1) vi ON true
)
SELECT * FROM oficial UNION ALL SELECT * FROM do_app
ORDER BY ciclo, ds, bairro, area, qt NULLS LAST, codigo`

// exportarPlanilha devolve o Excel no modelo da GEVACZ, para o ano ou para um ciclo.
func (a *App) exportarPlanilha(w http.ResponseWriter, r *http.Request) {
	ano, err := strconv.Atoi(r.URL.Query().Get("ano"))
	if err != nil || ano < 2000 || ano > 2100 {
		erro(w, 400, "informe o ano")
		return
	}
	ciclo := 0
	if v := r.URL.Query().Get("ciclo"); v != "" {
		if ciclo, err = strconv.Atoi(v); err != nil || ciclo < 1 || ciclo > 60 {
			erro(w, 400, "ciclo inválido")
			return
		}
	}
	rows, err := a.db.Query(r.Context(), sqlPlanilha, ano, ciclo)
	if err != nil {
		erroDB(w, err)
		return
	}
	f, linhas, err := montarPlanilha(rows, ano, ciclo)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer f.Close()
	if linhas == 0 {
		erro(w, 404, "não há palhetas neste período")
		return
	}
	nome := fmt.Sprintf("ovitrampas-%d.xlsx", ano)
	if ciclo > 0 {
		nome = fmt.Sprintf("ovitrampas-%d-ciclo-%02d.xlsx", ano, ciclo)
	}
	s := sessaoDe(r)
	a.registrarSeguranca(autorAuditoria(s), s.Perfil, "exportacao", map[string]any{"tipo": "planilha_ovitrampas", "ano": ano, "ciclo": ciclo, "linhas": linhas}, false)
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="`+nome+`"`)
	w.Header().Set("Cache-Control", "no-store")
	if err := f.Write(w); err != nil {
		return
	}
}

func montarPlanilha(rows pgx.Rows, ano, ciclo int) (*excelize.File, int, error) {
	defer rows.Close()
	f := excelize.NewFile()
	aba := fmt.Sprintf("OVITRAMPAS %d", ano)
	if ciclo > 0 {
		aba = fmt.Sprintf("CICLO %d", ciclo)
	}
	if err := f.SetSheetName("Sheet1", aba); err != nil {
		return f, 0, err
	}
	sw, err := f.NewStreamWriter(aba)
	if err != nil {
		return f, 0, err
	}
	negrito, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}, Alignment: &excelize.Alignment{WrapText: true, Vertical: "top"}})
	data, _ := f.NewStyle(&excelize.Style{NumFmt: 14, CustomNumFmt: ptr("dd/mm/yyyy")})
	larguras := []float64{6, 8, 5, 22, 22, 28, 6, 10, 12, 12, 12, 12, 20, 12, 12, 8, 30}
	for i, l := range larguras {
		if err := sw.SetColWidth(i+1, i+1, l); err != nil {
			return f, 0, err
		}
	}
	cab := make([]any, len(colunasPlanilha))
	for i, c := range colunasPlanilha {
		cab[i] = excelize.Cell{StyleID: negrito, Value: c}
	}
	if err := sw.SetPanes(&excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"}); err != nil {
		return f, 0, err
	}
	if err := sw.SetRow("A1", cab, excelize.RowOpts{Height: 30}); err != nil {
		return f, 0, err
	}
	n := 0
	for rows.Next() {
		var anoL, cicloL int
		var ds, bairro, area, agente, qt, codigo, tecnico, obs *string
		var coleta, apoio, lab, leitura, digitada, envio *time.Time
		var ovos *int
		if err := rows.Scan(&anoL, &cicloL, &ds, &bairro, &area, &agente, &qt, &codigo, &coleta, &apoio, &lab, &leitura, &tecnico, &digitada, &envio, &ovos, &obs); err != nil {
			return f, n, err
		}
		dt := func(t *time.Time) any {
			if t == nil {
				return nil
			}
			return excelize.Cell{StyleID: data, Value: *t}
		}
		txt := func(s *string) any {
			if s == nil || *s == "" {
				return nil
			}
			return *s
		}
		var nOvos any
		if ovos != nil {
			nOvos = *ovos
		}
		linha := []any{anoL, cicloL, txt(ds), txt(bairro), txt(area), txt(agente), qtNumero(qt), txt(codigo), dt(coleta), dt(apoio), dt(lab), dt(leitura), txt(tecnico), dt(digitada), dt(envio), nOvos, txt(obs)}
		n++
		cel, _ := excelize.CoordinatesToCellName(1, n+1)
		if err := sw.SetRow(cel, linha); err != nil {
			return f, n, err
		}
	}
	if err := rows.Err(); err != nil {
		return f, n, err
	}
	if err := sw.Flush(); err != nil {
		return f, n, err
	}
	if n > 0 {
		fim, _ := excelize.CoordinatesToCellName(len(colunasPlanilha), n+1)
		if err := f.AutoFilter(aba, "A1:"+fim, nil); err != nil {
			return f, n, err
		}
	}
	return f, n, nil
}

// O quarteirão é número na planilha original; mantém texto quando não for.
func qtNumero(s *string) any {
	if s == nil || *s == "" {
		return nil
	}
	if n, err := strconv.Atoi(*s); err == nil {
		return n
	}
	return *s
}

func ptr[T any](v T) *T { return &v }

// ciclosExportaveis lista, por ano, os ciclos com palhetas e de onde vêm os dados.
func (a *App) ciclosExportaveis(w http.ResponseWriter, r *http.Request) {
	a.jsonSQL(w, r, `WITH app AS (`+sqlCiclosApp+`),
	  t AS (
	    SELECT c.ano, c.numero, 'oficial' fonte FROM vig.ciclo c
	    WHERE EXISTS (SELECT 1 FROM vig.palheta p WHERE p.ciclo_id = c.id) AND NOT EXISTS (SELECT 1 FROM app WHERE app.ano = c.ano AND app.numero = c.numero)
	    UNION ALL SELECT ano, numero, 'app' FROM app)
	  SELECT COALESCE(json_agg(json_build_object('ano', ano, 'ciclo', numero, 'fonte', fonte) ORDER BY ano DESC, numero DESC), '[]')::text FROM t`)
}

func (a *App) rotasExportar(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/exportar/ovitrampas.xlsx", a.exportarPlanilha)
	m.HandleFunc("GET /api/v1/exportar/ciclos", a.ciclosExportaveis)
}
