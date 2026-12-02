package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
)

var errCicloComPlanilha = errors.New("este ciclo já tem dados das planilhas da GEVACZ na base oficial")

// resumoPublicacao conta o que o encerramento levou para a base oficial.
type resumoPublicacao struct {
	Palhetas      int64 `json:"palhetas"`
	Leituras      int64 `json:"leituras"`
	Correcoes     int64 `json:"correcoes"`
	SemInstalacao int   `json:"sem_instalacao"`
}

// publicarCicloApp leva o ciclo encerrado no app para a base oficial (vig), na mesma transação do
// encerramento. Encerrar de novo depois de reabrir atualiza o que mudou; leitura alterada vira correção
// versionada, nunca sobrescrita. Um ciclo que já veio das planilhas não é tocado: o corte é por ciclo.
func publicarCicloApp(ctx context.Context, tx pgx.Tx, cicloApp int, usuarioID int64, autor string) (resumoPublicacao, error) {
	var res resumoPublicacao
	var vigCiclo int
	err := tx.QueryRow(ctx, `SELECT v.id FROM demo.ciclo d JOIN vig.ciclo v ON v.id = d.vig_ciclo_id
	    OR (d.vig_ciclo_id IS NULL AND v.ano = d.ano AND v.numero = d.numero AND v.municipio_ibge = '2611606')
	  WHERE d.id = $1 ORDER BY v.id = d.vig_ciclo_id DESC LIMIT 1 FOR UPDATE OF v`, cicloApp).Scan(&vigCiclo)
	if errors.Is(err, pgx.ErrNoRows) {
		return res, errors.New("o ciclo não existe no calendário oficial")
	}
	if err != nil {
		return res, err
	}
	var daPlanilha bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM vig.palheta WHERE ciclo_id = $1 AND procedencia->>'origem' IS DISTINCT FROM 'app')`, vigCiclo).Scan(&daPlanilha); err != nil {
		return res, err
	}
	if daPlanilha {
		return res, errCicloComPlanilha
	}
	if _, err = tx.Exec(ctx, `CREATE TEMP TABLE pub ON COMMIT DROP AS
	  SELECT p.id palheta_app, p.vig_armadilha_id armadilha_id, $2::int ciclo_id, p.fase,
	         CASE WHEN p.fase = 'lida' THEN 'lida' WHEN p.fase = 'laboratorio' THEN 'em_laboratorio'
	              WHEN p.fase IN ('apoio', 'visitada') THEN 'recolhida' WHEN p.fase = 'a_visitar' THEN 'planejada'
	              WHEN p.fase IN ('substituida', 'recuperada') THEN 'recuperada'
	              WHEN p.fase IN ('fechado', 'recusado', 'desocupado') THEN 'sem_acesso' ELSE p.fase END situacao,
	         p.fase IN ('substituida', 'recuperada') recuperada,
	         CASE WHEN p.fase IN ('fechado', 'recusado', 'desocupado', 'ovt_seca', 'ovt_extraviada', 'palheta_extraviada') THEN p.fase
	              WHEN p.fase = 'a_visitar' THEN 'sem_informacao' ELSE 'realizada' END resultado,
	         (p.visita_em AT TIME ZONE 'America/Recife')::date visita, (p.apoio_em AT TIME ZONE 'America/Recife')::date apoio,
	         (p.laboratorio_em AT TIME ZONE 'America/Recife')::date lab, (p.leitura_em AT TIME ZONE 'America/Recife')::date lida,
	         (COALESCE(d.fechado_em, now()) AT TIME ZONE 'America/Recife')::date envio,
	         CASE WHEN p.devolucao IS NULL THEN p.ovos END ovos, p.tecnico, vi.agente, vi.observacao,
	         jsonb_build_object('origem', 'app', 'ciclo_app', p.ciclo_id, 'palheta_app', p.id, 'agente', vi.agente, 'tecnico', p.tecnico) procedencia
	  FROM demo.v_palheta p JOIN demo.ciclo d ON d.id = p.ciclo_id
	  LEFT JOIN LATERAL (
	    SELECT COALESCE(e.dados->>'agente', pa.nome, u.nome) || COALESCE('/' || COALESCE(e.dados->>'matricula', pa.matricula, u.matricula), '') agente,
	           NULLIF(btrim(e.dados->>'observacao'), '') observacao
	    FROM demo.evento e LEFT JOIN acesso.usuario pa ON pa.id = e.atuando_como LEFT JOIN acesso.usuario u ON u.id = e.usuario_id
	    WHERE e.palheta_id = p.id AND e.tipo = 'visita' ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT 1) vi ON true
	  WHERE p.ciclo_id = $1 AND p.vig_armadilha_id IS NOT NULL`, cicloApp, vigCiclo); err != nil {
		return res, err
	}
	// A palheta pertence à instalação vigente na data de coleta prevista do ciclo oficial, como na carga das planilhas.
	t, err := tx.Exec(ctx, `INSERT INTO vig.palheta (armadilha_id, ciclo_id, instalacao_id, situacao, recuperada, entrega_apoio_em, entrega_laboratorio_em, envio_ds_em, procedencia)
	  SELECT t.armadilha_id, t.ciclo_id, i.id, t.situacao, t.recuperada, t.apoio, t.lab, t.envio, t.procedencia
	  FROM pub t JOIN vig.ciclo c ON c.id = t.ciclo_id
	  JOIN vig.armadilha_instalacao i ON i.armadilha_id = t.armadilha_id AND daterange(i.inicio, i.fim, '[)') @> c.coleta_prevista
	  ON CONFLICT (armadilha_id, ciclo_id) DO UPDATE SET situacao = EXCLUDED.situacao, recuperada = EXCLUDED.recuperada,
	    entrega_apoio_em = EXCLUDED.entrega_apoio_em, entrega_laboratorio_em = EXCLUDED.entrega_laboratorio_em,
	    envio_ds_em = EXCLUDED.envio_ds_em, procedencia = EXCLUDED.procedencia, atualizado_em = now()`)
	if err != nil {
		return res, err
	}
	res.Palhetas = t.RowsAffected()
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM pub t WHERE NOT EXISTS (SELECT 1 FROM vig.palheta p WHERE p.armadilha_id = t.armadilha_id AND p.ciclo_id = t.ciclo_id)`).Scan(&res.SemInstalacao); err != nil {
		return res, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO vig.visita (palheta_id, tipo, sequencia, data, confianca_data, resultado, observacao, procedencia)
	  SELECT p.id, CASE WHEN t.recuperada THEN 'recuperacao' ELSE 'coleta' END, 1, t.visita,
	         CASE WHEN t.visita IS NULL THEN 'nenhuma' ELSE 'alta' END, t.resultado, t.observacao, t.procedencia
	  FROM pub t JOIN vig.palheta p ON p.armadilha_id = t.armadilha_id AND p.ciclo_id = t.ciclo_id
	  ON CONFLICT (palheta_id, tipo, sequencia) DO UPDATE SET data = EXCLUDED.data, confianca_data = EXCLUDED.confianca_data,
	    resultado = EXCLUDED.resultado, observacao = EXCLUDED.observacao, procedencia = EXCLUDED.procedencia, registrado_em = now()
	  WHERE (vig.visita.data, vig.visita.resultado, vig.visita.observacao) IS DISTINCT FROM (EXCLUDED.data, EXCLUDED.resultado, EXCLUDED.observacao)`); err != nil {
		return res, err
	}
	if t, err = tx.Exec(ctx, `INSERT INTO vig.leitura (palheta_id, versao, n_ovos, lida_em, digitada_em, tipo_alteracao, procedencia)
	  SELECT p.id, 1, t.ovos, t.lida, t.lida, 'inicial', t.procedencia
	  FROM pub t JOIN vig.palheta p ON p.armadilha_id = t.armadilha_id AND p.ciclo_id = t.ciclo_id
	  WHERE t.ovos IS NOT NULL AND NOT EXISTS (SELECT 1 FROM vig.leitura l WHERE l.palheta_id = p.id)`); err != nil {
		return res, err
	}
	res.Leituras = t.RowsAffected()
	// Contagem mudada depois de reabrir: a leitura anterior fica guardada e a nova entra como correção.
	if _, err = tx.Exec(ctx, `CREATE TEMP TABLE pub_corr ON COMMIT DROP AS
	  SELECT p.id palheta_id, t.ovos, t.lida, t.procedencia, l.versao FROM pub t
	  JOIN vig.palheta p ON p.armadilha_id = t.armadilha_id AND p.ciclo_id = t.ciclo_id
	  JOIN vig.leitura l ON l.palheta_id = p.id AND l.vigente
	  WHERE t.ovos IS NOT NULL AND l.n_ovos <> t.ovos`); err != nil {
		return res, err
	}
	if _, err = tx.Exec(ctx, `UPDATE vig.leitura l SET vigente = false, substituida_em = now() FROM pub_corr c WHERE l.palheta_id = c.palheta_id AND l.vigente`); err != nil {
		return res, err
	}
	if t, err = tx.Exec(ctx, `INSERT INTO vig.leitura (palheta_id, versao, n_ovos, lida_em, digitada_em, tipo_alteracao, motivo, autor, procedencia)
	  SELECT palheta_id, versao + 1, ovos, lida, lida, 'correcao', 'Contagem alterada no app depois de reabrir o ciclo', $1, procedencia FROM pub_corr`, autor); err != nil {
		return res, err
	}
	res.Correcoes = t.RowsAffected()
	if _, err = tx.Exec(ctx, `UPDATE vig.ciclo SET status = 'fechado', atualizado_em = now() WHERE id = $1`, vigCiclo); err != nil {
		return res, err
	}
	_, err = tx.Exec(ctx, `UPDATE demo.ciclo SET publicado_em = now(), publicado_por = NULLIF($2, 0) WHERE id = $1`, cicloApp, usuarioID)
	return res, err
}

// republicarOvitrampas atualiza indicadores e histórico logo após o encerramento. Se o Prefect falhar,
// a rodada de hora em hora detecta a mudança nas leituras e publica do mesmo jeito.
func (a *App) republicarOvitrampas() {
	if a.prefect == "" {
		return
	}
	go func() {
		ctx, c := context.WithTimeout(context.Background(), 30*time.Second)
		defer c()
		if _, err := a.criarFlowRun(ctx, "ovitrampas-gold/horaria-ovitrampas", map[string]any{"forcar": true}); err != nil {
			log.Println(fmt.Sprintf("republicação das ovitrampas fica para a rodada de hora em hora: %v", err))
		}
	}()
}
