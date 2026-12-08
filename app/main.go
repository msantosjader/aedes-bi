package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

//go:embed all:static
var estaticos embed.FS

// apresentacoes são as páginas internas de Engenharia de Dados e de Análise e Visualização:
// abrem sem login, não têm link público e só a Administração lista os endereços (D41).
var apresentacoes = map[string]string{
	"/apresentacoes/engenharia-5f20606c":   "apresentacoes/engenharia.html",
	"/apresentacoes/visualizacao-f1a5653f": "apresentacoes/visualizacao.html",
}

type App struct {
	db      *pgxpool.Pool
	s3      *minio.Client
	bucket  string
	prefect string
	auth    configAuth
}

func main() {
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	// As consultas do painel são curtas. Compilar com JIT custava mais de 1 s em cada uma.
	cfg.ConnConfig.RuntimeParams["jit"] = "off"
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		log.Fatal(err)
	}
	s3, err := minio.New(os.Getenv("S3_HOST"), &minio.Options{
		Creds: credentials.NewStaticV4(os.Getenv("S3_ACCESS_KEY"), os.Getenv("S3_SECRET_KEY"), ""), Region: "us-east-1",
		BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		log.Fatal(err)
	}
	a := &App{db: db, s3: s3, bucket: os.Getenv("S3_BUCKET"), prefect: strings.TrimRight(os.Getenv("PREFECT_API_URL"), "/"), auth: carregarAuth()}
	m := http.NewServeMux()
	a.garantirAdmin(ctx)
	a.rotasAcesso(m)
	a.rotasSistema(m)
	a.rotasAuditoria(m)
	a.rotasPessoas(m)
	a.rotasCadastroPontos(m)
	a.rotasAgentes(m)
	a.rotasDemo(m)
	a.rotasExportar(m)
	m.HandleFunc("GET /api/v1/meta", a.meta)
	m.HandleFunc("GET /api/v1/mapa/{camada}/{data}", a.mapa)
	m.HandleFunc("GET /api/v1/unidades/{camada}/{data}", a.unidades)
	m.HandleFunc("GET /api/v1/vigilancia/resumo", a.vigilanciaResumo)
	m.HandleFunc("GET /api/v1/vigilancia/territorios", a.vigilanciaTerritorios)
	m.HandleFunc("GET /api/v1/ovitrampas/serie", a.ovitrampasSerie)
	m.HandleFunc("GET /api/v1/ovitrampas/calor", a.ovitrampasCalor)
	m.HandleFunc("GET /api/v1/ovitrampas/ponto/{codigo}", a.ovitrampaPonto)
	m.HandleFunc("GET /api/v1/operacao/resumo", a.operacaoResumo)
	m.HandleFunc("GET /api/v1/operacao/leituras", a.operacaoLeituras)
	m.HandleFunc("GET /api/v1/edl/proximidade", a.edlProximidade)
	m.HandleFunc("GET /api/v1/preparo", a.preparo)
	m.HandleFunc("GET /api/v1/edl/resumo", a.edlResumo)
	m.HandleFunc("GET /api/v1/edl/territorios", a.edlTerritorios)
	m.HandleFunc("GET /api/v1/hexagonos/nomes", a.hexagonosNomes)
	m.HandleFunc("GET /api/v1/cidade", a.cidade)
	m.HandleFunc("GET /api/v1/epi", a.epi)
	m.HandleFunc("GET /api/v1/arboviroses/mapa", a.arbovirosesMapa)
	m.HandleFunc("GET /api/v1/abastecimento/janela", a.abastecimentoJanela)
	m.HandleFunc("GET /api/v1/qualidade", a.qualidade)
	m.HandleFunc("GET /api/v1/serie/{tipo}/{id}", a.serie)
	m.HandleFunc("GET /geo/{nome}", a.geo)
	m.HandleFunc("GET /tiles/areas/{z}/{x}/{y}", a.tile)
	m.HandleFunc("GET /tiles/grade/{z}/{x}/{y}", a.tileGrade)
	m.HandleFunc("GET /api/v1/municipios", a.municipios)
	m.HandleFunc("GET /api/v1/importacoes", a.listarImportacoes)
	m.HandleFunc("POST /api/v1/importacoes", a.criarImportacao)
	m.HandleFunc("GET /api/v1/fila-clima", a.filaClima)
	m.HandleFunc("POST /api/v1/fila-clima/cancelar", a.cancelarFilaClima)
	m.HandleFunc("GET /api/v1/filas", a.filasCarga)
	m.HandleFunc("GET /api/v1/filas/{fonte}/blocos", a.blocosFila)
	m.HandleFunc("POST /api/v1/filas/{fonte}/{acao}", a.acaoFilaCarga)
	m.HandleFunc("GET /api/v1/importacoes/{id}", a.verImportacao)
	m.HandleFunc("POST /api/v1/importacoes/{id}/cancelar", a.cancelarImportacao)
	m.HandleFunc("POST /api/v1/importacoes/{id}/retomar", a.retomarImportacao)
	m.HandleFunc("GET /api/v1/dados/tabelas", a.tabelas)
	m.HandleFunc("GET /api/v1/dados/{schema}/{tabela}", a.linhas)
	m.HandleFunc("POST /api/v1/dados/{schema}/{tabela}", a.inserir)
	m.HandleFunc("PATCH /api/v1/dados/{schema}/{tabela}", a.atualizar)
	m.HandleFunc("DELETE /api/v1/dados/{schema}/{tabela}", a.excluir)
	m.HandleFunc("GET /api/v1/configuracoes", a.configuracoes)
	m.HandleFunc("PUT /api/v1/configuracoes/edl-prazo", comDemo(a.definirPrazoEdl))
	m.HandleFunc("PUT /api/v1/configuracoes/ovt-recuperadas", comDemo(a.definirRecuperadas))
	m.HandleFunc("GET /api/v1/processamento", a.processamento)
	m.HandleFunc("PUT /api/v1/processamento/motor", a.definirMotor)
	m.HandleFunc("POST /api/v1/processamento/executar", a.processarAgora)
	m.HandleFunc("GET /api/v1/objetos", a.objetos)
	m.HandleFunc("GET /api/v1/objetos/previa", a.previa)
	m.HandleFunc("GET /api/v1/objetos/baixar", a.baixar)
	sub, _ := fs.Sub(estaticos, "static")
	arquivos := http.FileServer(http.FS(sub))
	m.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			erro(w, 404, "rota não encontrada")
			return
		}
		if r.URL.Path == "/campo" || r.URL.Path == "/campo.html" || r.URL.Path == "/campo-sw.js" || r.URL.Path == "/campo.webmanifest" {
			// O app de campo precisa enxergar versões novas, então estes arquivos não ficam em cache longo.
			w.Header().Set("Cache-Control", "no-cache")
			if r.URL.Path == "/campo" || r.URL.Path == "/campo.html" {
				conteudo, err := fs.ReadFile(sub, "campo.html")
				if err != nil {
					http.NotFound(w, r)
					return
				}
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				w.Write(conteudo)
				return
			}
			if strings.HasSuffix(r.URL.Path, ".js") {
				w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			}
			arquivos.ServeHTTP(w, r)
			return
		}
		if arq, ok := apresentacoes[strings.TrimSuffix(r.URL.Path, "/")]; ok {
			conteudo, err := fs.ReadFile(sub, arq)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(conteudo)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/apresentacoes/") {
			// Os arquivos não abrem pelo nome, só pelos endereços acima.
			r.URL.Path = "/"
		}
		if _, err := fs.Stat(sub, strings.TrimPrefix(r.URL.Path, "/")); err != nil || r.URL.Path == "/" {
			r.URL.Path = "/"
		} else {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		arquivos.ServeHTTP(w, r)
	})
	log.Println("ouvindo em :8080")
	log.Fatal((&http.Server{Addr: ":8080", Handler: a.protegido(m), ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
}

func erro(w http.ResponseWriter, cod int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(cod)
	json.NewEncoder(w).Encode(map[string]string{"erro": msg})
}

func erroDB(w http.ResponseWriter, err error) {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code[:2] {
		case "23", "22":
			erro(w, 409, pg.Message)
			return
		}
	}
	log.Println("erro:", err)
	erro(w, 500, "falha interna ao consultar os dados")
}

func ctxCurto(r *http.Request) (context.Context, context.CancelFunc) {
	return context.WithTimeout(r.Context(), 15*time.Second)
}

// jsonSQL devolve direto o JSON montado pelo Postgres.
func (a *App) jsonSQL(w http.ResponseWriter, r *http.Request, sql string, args ...any) {
	ctx, c := ctxCurto(r)
	defer c()
	var s string
	if err := a.db.QueryRow(ctx, sql, args...).Scan(&s); err != nil {
		erroDB(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(s))
}

func (a *App) lista(w http.ResponseWriter, r *http.Request, sql string, args ...any) {
	a.jsonSQL(w, r, "SELECT COALESCE(json_agg(t), '[]')::text FROM ("+sql+") t", args...)
}

func dataValida(s string) bool {
	_, err := time.Parse("2006-01-02", s)
	return err == nil
}

func (a *App) meta(w http.ResponseWriter, r *http.Request) {
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	a.jsonSQL(w, r, `
	WITH h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date AS hoje),
	  -- Com ovitrampas, começa 30 dias antes do 1º ciclo, para cobrir as janelas de contexto. Sem elas, no 1º dado da cidade.
	  inicio AS (SELECT COALESCE(
	    (SELECT min(c.instalacao_prevista) - 30 FROM vig.ciclo c WHERE c.municipio_ibge = ANY($1::text[])
	      AND c.id IN (SELECT ciclo_id FROM gold.ovt_territorio_ciclo WHERE nivel = 'municipio')),
	    (SELECT min(d) FROM (
	      SELECT min(data) d FROM gold.v_clima_dia WHERE municipio_ibge = ANY($1::text[])
	      UNION ALL SELECT min(x.data) FROM gold.chuva_celula_dia x JOIN ref.grade_chuva g ON g.id = x.celula_id WHERE g.municipio_ibge = ANY($1::text[])
	      UNION ALL SELECT min(data) FROM gold.abastecimento_area_dia WHERE status <> 'desconhecido'
	        AND area_id IN (SELECT area_id FROM ref.area_municipio WHERE municipio_ibge = ANY($1::text[]))) y)) AS ini),
	  lim AS (
	  SELECT (SELECT ini FROM inicio) AS ini, max(d) AS fim FROM (
	    SELECT min(data) d FROM silver.chuva_estacao_dia_versao UNION ALL SELECT max(data) FROM silver.chuva_estacao_dia_versao
	    UNION ALL SELECT min(data) FROM gold.v_clima_dia UNION ALL SELECT max(data) FROM gold.v_clima_dia
	    UNION ALL SELECT min(data) FROM gold.abastecimento_area_dia WHERE status <> 'desconhecido'
	    UNION ALL SELECT max(data) FROM gold.abastecimento_area_dia WHERE status <> 'desconhecido'
	  ) x), compesa AS (
	  SELECT data, bool_or(situacao = 'nao_publicado') pendente
	  FROM gold.abastecimento_area_dia
	  WHERE situacao <> 'sem_dados' AND area_id IN (SELECT area_id FROM ref.area_municipio WHERE municipio_ibge = ANY($1::text[]))
	  GROUP BY data
	), intervalos_compesa AS (
	  SELECT min(data) de, max(data) ate
	  FROM (SELECT data, data - row_number() OVER (ORDER BY data)::int AS grupo FROM compesa WHERE pendente) d
	  GROUP BY grupo
	), semanas_infodengue AS (
	  SELECT DISTINCT se, data_inicio FROM gold.arbovirose_semana CROSS JOIN h
	  WHERE doenca = 'todas' AND data_inicio <= h.hoje
	    AND data_inicio > COALESCE((SELECT ini FROM inicio), '-infinity'::date) - 7
	)
	SELECT json_build_object('hoje', h.hoje, 'min', COALESCE(lim.ini, h.hoje), 'max', GREATEST(COALESCE(lim.fim, h.hoje), h.hoje),
	  'previsao_desde', (SELECT min(data) FROM gold.clima_dia WHERE previsto AND data >= h.hoje),
	  'infodengue_inicio', (SELECT min(data_inicio) FROM semanas_infodengue),
	  'infodengue_ultima_semana', (SELECT max(data_inicio) FROM semanas_infodengue),
	  'infodengue_consolidacao_desde', (SELECT min(data_inicio) FROM (
	    SELECT data_inicio FROM semanas_infodengue ORDER BY se DESC LIMIT 8
	  ) semanas),
	  'compesa_pendencias', (SELECT COALESCE(json_agg(i ORDER BY de), '[]') FROM intervalos_compesa i),
	  'fontes', (SELECT COALESCE(json_agg(f ORDER BY fonte), '[]') FROM (SELECT fonte, ultimo_sucesso, ultima_falha, ultimo_dado FROM ops.fonte_status) f))::text
	FROM h, lim`, ids)
}

func (a *App) mapa(w http.ResponseWriter, r *http.Request) {
	camada, d := r.PathValue("camada"), r.PathValue("data")
	if !dataValida(d) {
		erro(w, 400, "data inválida")
		return
	}
	dias := 7
	if s := r.URL.Query().Get("dias"); s != "" {
		var err error
		dias, err = strconv.Atoi(s)
		if err != nil || (dias != 7 && dias != 15 && dias != 30) {
			erro(w, 400, "período inválido")
			return
		}
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	bbox, err := mapaBBox(r.URL.Query().Get("bbox"))
	if err != nil {
		erro(w, 400, "área do mapa inválida")
		return
	}
	a.mapaJanela(w, r, camada, d, dias, ids, bbox)
}

func mapaBBox(s string) (string, error) {
	if s == "" {
		return "", nil
	}
	partes := strings.Split(s, ",")
	if len(partes) != 4 {
		return "", errors.New("bbox inválido")
	}
	var v [4]float64
	for i, p := range partes {
		x, err := strconv.ParseFloat(p, 64)
		if err != nil || math.IsNaN(x) || math.IsInf(x, 0) {
			return "", errors.New("bbox inválido")
		}
		v[i] = x
	}
	if v[0] < -180 || v[2] > 180 || v[1] < -90 || v[3] > 90 || v[0] >= v[2] || v[1] >= v[3] {
		return "", errors.New("bbox inválido")
	}
	return fmt.Sprintf("POLYGON((%f %f,%f %f,%f %f,%f %f,%f %f))", v[0], v[1], v[2], v[1], v[2], v[3], v[0], v[3], v[0], v[1]), nil
}

func (a *App) cidade(w http.ResponseWriter, r *http.Request) {
	de, ate := r.URL.Query().Get("de"), r.URL.Query().Get("ate")
	if !dataValida(de) || !dataValida(ate) {
		erro(w, 400, "período inválido")
		return
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	a.lista(w, r, `
	WITH d AS (SELECT g::date AS data FROM generate_series($1::date::timestamp, $2::date::timestamp, interval '1 day') g),
	ar AS (SELECT area_id, sum(frac) frac FROM ref.area_municipio WHERE municipio_ibge = ANY($3::text[]) GROUP BY 1),
	mu AS (SELECT m.ibge, ST_Area(m.geom) km FROM ref.municipio m
	       WHERE m.ibge = ANY($3::text[]) AND EXISTS (SELECT 1 FROM ref.ponto_clima p WHERE p.municipio_ibge = m.ibge)),
	ch AS (SELECT q.data, percentile_cont(0.5) WITHIN GROUP (ORDER BY q.chuva_aprovada_mm) v, count(*) n
	       FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
	       WHERE q.data BETWEEN $1::date AND $2::date AND q.flag_qc = 'OK' AND NOT e.alerta_vies AND t.tipo <> 'convencional'
	         AND t.municipio_ibge = ANY($3::text[]) GROUP BY 1),
	cl AS (SELECT data,
	         sum(chuva_mm * p.peso * mu.km) / NULLIF(sum(p.peso * mu.km) FILTER (WHERE chuva_mm IS NOT NULL), 0) chuva,
	         sum(tmed_c * p.peso * mu.km) / NULLIF(sum(p.peso * mu.km) FILTER (WHERE tmed_c IS NOT NULL), 0) tmed,
	         sum(tmax_c * p.peso * mu.km) / NULLIF(sum(p.peso * mu.km) FILTER (WHERE tmax_c IS NOT NULL), 0) tmax,
	         sum(tmin_c * p.peso * mu.km) / NULLIF(sum(p.peso * mu.km) FILTER (WHERE tmin_c IS NOT NULL), 0) tmin, min(status) status
	       FROM gold.v_clima_dia c JOIN ref.ponto_clima p ON p.id = c.ponto JOIN mu ON mu.ibge = p.municipio_ibge
	       WHERE data BETWEEN $1::date AND $2::date AND p.peso > 0 GROUP BY 1),
	co AS (SELECT g.data, sum(g.horas_agua * COALESCE(a.economias,0) * ar.frac) / NULLIF(sum(COALESCE(a.economias,0) * ar.frac),0) horas,
	         count(*) areas, count(*) FILTER (WHERE g.horas_agua = 0) areas_sem_agua,
	         100 * sum(COALESCE(a.economias,0) * ar.frac) FILTER (WHERE g.horas_agua = 0) / NULLIF(sum(COALESCE(a.economias,0) * ar.frac),0) pct_sem_agua
	       FROM gold.abastecimento_area_dia g JOIN ref.area_abastecimento a USING (area_id) JOIN ar USING (area_id)
	       WHERE g.data BETWEEN $1::date AND $2::date AND g.horas_agua IS NOT NULL GROUP BY 1
	       HAVING count(*) >= 0.8 * (SELECT count(*) FROM ar))
	SELECT d.data, round(COALESCE(ch.v, cl.chuva)::numeric,1) chuva_mm, CASE WHEN ch.v IS NOT NULL THEN 'apac' WHEN cl.chuva IS NOT NULL THEN 'modelo' END chuva_fonte,
	  ch.n estacoes, round(cl.tmed::numeric,1) tmed_c, round(cl.tmax::numeric,1) tmax_c, round(cl.tmin::numeric,1) tmin_c, cl.status clima_status,
	  round(co.horas::numeric,1) horas_agua, co.areas areas_compesa, co.areas_sem_agua, round(COALESCE(co.pct_sem_agua,0)::numeric,1) pct_economias_sem_agua
	FROM d LEFT JOIN ch USING (data) LEFT JOIN cl USING (data) LEFT JOIN co USING (data) ORDER BY d.data`, de, ate, ids)
}

func (a *App) qualidade(w http.ResponseWriter, r *http.Request) {
	a.lista(w, r, `SELECT regra, dimensao, status, valor, limite, detalhe, executado_em FROM ops.v_qualidade_atual
	  ORDER BY CASE status WHEN 'falha' THEN 0 WHEN 'alerta' THEN 1 ELSE 2 END, regra`)
}

func (a *App) arbovirosesMapa(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	doenca, ate := q.Get("doenca"), q.Get("ate")
	semanas, err := strconv.Atoi(q.Get("semanas"))
	if !dataValida(ate) || err != nil || semanas < 1 || semanas > 104 {
		erro(w, 400, "parâmetros inválidos")
		return
	}
	if doenca != "todas" && doenca != "dengue" && doenca != "chikungunya" && doenca != "zika" {
		erro(w, 400, "doença inválida")
		return
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	a.jsonSQL(w, r, `WITH s AS (
	    SELECT se, data_inicio FROM (SELECT DISTINCT se, data_inicio FROM gold.arbovirose_semana WHERE doenca='todas' AND data_inicio <= $2::date) x
	    ORDER BY se DESC LIMIT $3
	  ), v AS (
	    SELECT g.municipio_ibge id, sum(g.casos_est) est, sum(g.casos) casos, max(g.populacao) pop
	    FROM gold.arbovirose_semana g JOIN s USING (se)
	    WHERE g.doenca = $1 AND g.casos_est IS NOT NULL GROUP BY 1
	  ), t AS (
	    SELECT v.*, m.nome, round(v.est / NULLIF(v.pop, 0) * 100000, 1) inc FROM v JOIN ref.municipio m ON m.ibge = v.id
	  ), f AS (SELECT * FROM t WHERE id = ANY($4::text[]))
	  SELECT json_build_object(
	    'doenca', $1::text, 'semanas', (SELECT count(*) FROM s), 'se_ini', (SELECT min(se) FROM s), 'se_fim', (SELECT max(se) FROM s), 'data_ini', (SELECT min(data_inicio) FROM s), 'data_fim', (SELECT max(data_inicio) FROM s),
	    'data_ultima', (SELECT max(data_inicio) FROM gold.arbovirose_semana WHERE doenca='todas'),
	    'consolidacao_desde', (SELECT min(data_inicio) FROM (SELECT DISTINCT se, data_inicio FROM gold.arbovirose_semana WHERE doenca='todas' ORDER BY se DESC LIMIT 8) u),
	    'em_consolidacao', EXISTS (SELECT 1 FROM s WHERE se IN (SELECT se FROM (SELECT DISTINCT se FROM gold.arbovirose_semana WHERE doenca='todas' ORDER BY se DESC LIMIT 8) u)),
	    'municipios', (SELECT count(*) FROM f), 'selecionados', cardinality($4::text[]), 'com_dados', COALESCE((SELECT json_agg(id) FROM f), '[]'),
	    'total_est', (SELECT round(sum(est)) FROM f), 'total_casos', (SELECT sum(casos) FROM f),
	    'inc_estado', (SELECT round(sum(est) / NULLIF(sum(pop), 0) * 100000, 1) FROM f),
	    'valores', COALESCE((SELECT json_object_agg(id, json_build_object('inc', inc, 'est', round(est), 'casos', casos, 'pop', pop)) FROM t), '{}'),
	    'ranking', COALESCE((SELECT json_agg(x) FROM (SELECT id, nome, inc, round(est) est FROM f WHERE pop >= 20000 ORDER BY inc DESC NULLS LAST, est DESC LIMIT 10) x), '[]'))::text`, doenca, ate, semanas, ids)
}

func (a *App) epi(w http.ResponseWriter, r *http.Request) {
	doenca := r.URL.Query().Get("doenca")
	if doenca == "" {
		doenca = "dengue"
	}
	ate := r.URL.Query().Get("ate")
	if !dataValida(ate) {
		ate = time.Now().Format("2006-01-02")
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	// Em vários municípios, somam-se casos e estimativas. Rt e intervalos não são somáveis.
	a.lista(w, r, `WITH v AS (
	    SELECT doenca, se, min(data_inicio) AS data, sum(casos) casos, sum(casos_est) casos_est,
	      CASE WHEN cardinality($3::text[]) = 1 THEN min(casos_est_min) END casos_est_min,
	      CASE WHEN cardinality($3::text[]) = 1 THEN max(casos_est_max) END casos_est_max,
	      CASE WHEN cardinality($3::text[]) = 1 THEN min(rt) END rt, max(nivel) nivel,
	      (array_agg(doenca_nivel ORDER BY nivel DESC NULLS LAST, casos_est DESC NULLS LAST))[1] doenca_nivel
	    FROM gold.arbovirose_semana WHERE municipio_ibge = ANY($3::text[]) GROUP BY 1, 2
	  ), r AS (
	    SELECT se, row_number() OVER (ORDER BY se DESC) rn FROM (SELECT DISTINCT se FROM v) y
	  ), s AS (
	    SELECT se, min(data) AS data FROM v WHERE data <= $2::date GROUP BY 1 ORDER BY 1 DESC LIMIT 104
	  )
	  SELECT s.se, s.data, d.casos, round(d.casos_est, 1) casos_est, round(d.rt, 2) rt, d.nivel, d.doenca_nivel,
	    round(d.casos_est_min, 1) casos_est_min, round(d.casos_est_max, 1) casos_est_max, r.rn <= 8 AS em_consolidacao
	  FROM s JOIN r ON r.se = s.se LEFT JOIN v d ON d.se = s.se AND d.doenca = $1
	  ORDER BY s.se`, doenca, ate, ids)
}

func (a *App) geo(w http.ResponseWriter, r *http.Request) {
	consultas := map[string]string{
		"limite.json": `SELECT m.ibge id, m.nome, m.ibge = '2611606' recife,
		  ST_SimplifyPreserveTopology(COALESCE(l.geom, m.geom), 0.0005) g
		  FROM ref.municipio m LEFT JOIN ref.limite l ON l.id = m.ibge
		  WHERE (m.ibge = ANY($1::text[]) OR m.ibge = '2611606') AND COALESCE(l.geom, m.geom) IS NOT NULL`,
		"estacoes.json": `SELECT codigo id, nome, tipo, bacia, geom g FROM ref.estacao WHERE lat IS NOT NULL AND municipio_ibge = ANY($1::text[])`,
		"celulas.json": `SELECT id, CASE tipo WHEN 'costeira' THEN 'Região do ponto costeiro do modelo' ELSE 'Região do ponto do modelo' END nome, tipo,
		  round((peso * 100)::numeric, 1) peso_pct, area g FROM ref.ponto_clima WHERE area IS NOT NULL AND municipio_ibge = ANY($1::text[])`,
		"municipios.json": `SELECT ibge id, nome, ST_SimplifyPreserveTopology(geom, 0.002) g FROM ref.municipio
		  WHERE uf='PE' AND geom IS NOT NULL AND cardinality($1::text[]) >= 0`,
		"distritos.json": `SELECT d.id::text id, d.nome, ST_SimplifyPreserveTopology(d.geom, 0.0001) g
		  FROM ref.distrito_sanitario d WHERE d.municipio_ibge = ANY($1::text[])`,
		"distritos_rotulos.json": `SELECT d.id::text id, d.nome, ST_PointOnSurface(d.geom) g
		  FROM ref.distrito_sanitario d WHERE d.municipio_ibge = ANY($1::text[])`,
		"bairros.json": `SELECT b.id::text id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, b.distrito_id, d.nome distrito, ST_SimplifyPreserveTopology(b.geom, 0.00005) g
		  FROM ref.bairro b JOIN ref.distrito_sanitario d ON d.id = b.distrito_id WHERE b.municipio_ibge = ANY($1::text[])`,
		"bairros_rotulos.json": `SELECT b.id::text id, COALESCE(b.nome_exibicao, initcap(b.nome)) nome, b.distrito_id, ST_PointOnSurface(b.geom) g
		  FROM ref.bairro b WHERE b.municipio_ibge = ANY($1::text[])`,
		// Pontos não trazem endereço, nome do local, morador nem agente.
		"ovitrampas.json": `SELECT x.codigo id, COALESCE(b.nome_exibicao, initcap(b.nome)) bairro, d.nome distrito, u.ano, u.ciclo,
		    CASE WHEN u.positiva THEN 'positiva' WHEN u.examinada THEN 'negativa' ELSE u.motivo_fora END situacao, x.geom g
		  FROM vig.armadilha_atual x
		  LEFT JOIN LATERAL (SELECT * FROM gold.ovt_palheta_ciclo p WHERE p.armadilha_id = x.armadilha_id ORDER BY p.ano DESC, p.ciclo DESC LIMIT 1) u ON true
		  JOIN ref.bairro b ON b.id = COALESCE(u.bairro_id, x.bairro_id)
		  JOIN ref.distrito_sanitario d ON d.id = b.distrito_id
		  WHERE x.ativa AND x.geom IS NOT NULL AND x.municipio_ibge = ANY($1::text[])`,
		"edls.json": `SELECT p.codigo id, p.categoria, COALESCE(b.nome_exibicao, initcap(b.nome)) bairro, d.nome distrito, p.quantidade_atual quantidade, v.geom g
		  FROM vig.edl_ponto p
		  JOIN vig.edl_instalacao i ON i.edl_ponto_id = p.id AND i.fim IS NULL
		  JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
		  LEFT JOIN ref.bairro b ON b.id = p.bairro_id
		  JOIN ref.distrito_sanitario d ON d.id = p.distrito_id
		  WHERE p.ativa AND v.geom IS NOT NULL AND p.municipio_ibge = ANY($1::text[])`,
		"sem_area.json": `WITH m AS (SELECT l.id, ST_MakeValid(l.geom) g FROM ref.limite l WHERE l.id = ANY($1::text[])),
		  u AS (SELECT p.municipio_ibge id, ST_UnaryUnion(ST_Collect(ST_MakeValid(p.geom))) g
		        FROM ref.area_municipio p WHERE p.municipio_ibge = ANY($1::text[]) GROUP BY 1),
		  x AS (SELECT (ST_Dump(ST_Difference(m.g, u.g))).geom g FROM m JOIN u USING (id))
		  SELECT row_number() OVER ()::text id, 'Fora das áreas da Compesa' nome, ST_SimplifyPreserveTopology(g, 0.00005) g
		  FROM x WHERE ST_GeometryType(g) = 'ST_Polygon' AND ST_Area(g) > 0.000002`,
	}
	q, ok := consultas[r.PathValue("nome")]
	if !ok {
		erro(w, 404, "camada desconhecida")
		return
	}
	ids, valido := a.territorioOuErro(w, r)
	if !valido {
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	a.jsonSQL(w, r, `SELECT json_build_object('type','FeatureCollection','features',COALESCE(json_agg(json_build_object(
	  'type','Feature','id',t.id,'geometry',ST_AsGeoJSON(t.g,5)::json,'properties',to_jsonb(t)-'g')),'[]'))::text FROM (`+q+`) t`, ids)
}

func (a *App) tile(w http.ResponseWriter, r *http.Request) {
	z, e1 := strconv.Atoi(r.PathValue("z"))
	x, e2 := strconv.Atoi(r.PathValue("x"))
	y, e3 := strconv.Atoi(strings.TrimSuffix(r.PathValue("y"), ".mvt"))
	if e1 != nil || e2 != nil || e3 != nil || z < 0 || z > 22 {
		erro(w, 400, "tile inválido")
		return
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var b []byte
	err := a.db.QueryRow(ctx, `
	WITH b AS (SELECT ST_TileEnvelope($1,$2,$3) e), m AS (
	  SELECT a.area_id, a.area_nome, left(a.bairros,120) bairros, a.economias,
	    ST_AsMVTGeom(ST_Transform(p.geom,3857), b.e, 4096, 64, true) g
	  FROM ref.area_municipio p JOIN ref.area_abastecimento a USING (area_id), b
	  WHERE p.municipio_ibge = ANY($4::text[]) AND p.geom && ST_Transform(b.e,4326))
	SELECT COALESCE(ST_AsMVT(m,'areas',4096,'g'), ''::bytea) FROM m`, z, x, y, ids).Scan(&b)
	if err != nil {
		erroDB(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.mapbox-vector-tile")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(b)
}

func (a *App) tileGrade(w http.ResponseWriter, r *http.Request) {
	z, e1 := strconv.Atoi(r.PathValue("z"))
	x, e2 := strconv.Atoi(r.PathValue("x"))
	y, e3 := strconv.Atoi(strings.TrimSuffix(r.PathValue("y"), ".mvt"))
	if e1 != nil || e2 != nil || e3 != nil || z < 0 || z > 22 {
		erro(w, 400, "tile inválido")
		return
	}
	ids, ok := a.territorioOuErro(w, r)
	if !ok {
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var b []byte
	err := a.db.QueryRow(ctx, `
	WITH b AS (SELECT ST_TileEnvelope($1,$2,$3) e), m AS (
	  SELECT g.id::text id, 'Célula de 500 m' nome,
	    ST_AsMVTGeom(ST_Transform(g.geom,3857), b.e, 4096, 64, true) geom
	  FROM ref.grade_chuva g, b
	  WHERE g.municipio_ibge = ANY($4::text[]) AND g.geom && ST_Transform(b.e,4326)
	)
	SELECT COALESCE(ST_AsMVT(m,'grade',4096,'geom'), ''::bytea) FROM m`, z, x, y, ids).Scan(&b)
	if err != nil {
		erroDB(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.mapbox-vector-tile")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(b)
}
