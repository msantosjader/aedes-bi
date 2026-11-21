package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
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

type App struct {
	db      *pgxpool.Pool
	s3      *minio.Client
	bucket  string
	prefect string
}

func main() {
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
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
	a := &App{db: db, s3: s3, bucket: os.Getenv("S3_BUCKET"), prefect: strings.TrimRight(os.Getenv("PREFECT_API_URL"), "/")}
	m := http.NewServeMux()
	m.HandleFunc("GET /api/v1/meta", a.meta)
	m.HandleFunc("GET /api/v1/mapa/{camada}/{data}", a.mapa)
	m.HandleFunc("GET /api/v1/cidade", a.cidade)
	m.HandleFunc("GET /api/v1/epi", a.epi)
	m.HandleFunc("GET /api/v1/arboviroses/mapa", a.arbovirosesMapa)
	m.HandleFunc("GET /api/v1/abastecimento/janela", a.abastecimentoJanela)
	m.HandleFunc("GET /api/v1/qualidade", a.qualidade)
	m.HandleFunc("GET /api/v1/serie/{tipo}/{id}", a.serie)
	m.HandleFunc("GET /geo/{nome}", a.geo)
	m.HandleFunc("GET /tiles/areas/{z}/{x}/{y}", a.tile)
	m.HandleFunc("GET /api/v1/municipios", a.municipios)
	m.HandleFunc("GET /api/v1/importacoes", a.listarImportacoes)
	m.HandleFunc("POST /api/v1/importacoes", a.criarImportacao)
	m.HandleFunc("GET /api/v1/importacoes/{id}", a.verImportacao)
	m.HandleFunc("POST /api/v1/importacoes/{id}/cancelar", a.cancelarImportacao)
	m.HandleFunc("POST /api/v1/importacoes/{id}/retomar", a.retomarImportacao)
	m.HandleFunc("GET /api/v1/dados/tabelas", a.tabelas)
	m.HandleFunc("GET /api/v1/dados/{schema}/{tabela}", a.linhas)
	m.HandleFunc("POST /api/v1/dados/{schema}/{tabela}", a.inserir)
	m.HandleFunc("PATCH /api/v1/dados/{schema}/{tabela}", a.atualizar)
	m.HandleFunc("DELETE /api/v1/dados/{schema}/{tabela}", a.excluir)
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
		if _, err := fs.Stat(sub, strings.TrimPrefix(r.URL.Path, "/")); err != nil || r.URL.Path == "/" {
			r.URL.Path = "/"
		} else {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		arquivos.ServeHTTP(w, r)
	})
	log.Println("ouvindo em :8080")
	log.Fatal((&http.Server{Addr: ":8080", Handler: m, ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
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
	a.jsonSQL(w, r, `
	WITH h AS (SELECT (now() AT TIME ZONE 'America/Recife')::date AS hoje), lim AS (
	  SELECT min(d) AS ini, max(d) AS fim FROM (
	    SELECT min(data) d FROM silver.chuva_estacao_dia_versao UNION ALL SELECT max(data) FROM silver.chuva_estacao_dia_versao
	    UNION ALL SELECT min(data) FROM gold.v_clima_dia UNION ALL SELECT max(data) FROM gold.v_clima_dia
	    UNION ALL SELECT min(data) FROM gold.abastecimento_area_dia WHERE status <> 'desconhecido'
	    UNION ALL SELECT max(data) FROM gold.abastecimento_area_dia WHERE status <> 'desconhecido'
	  ) x), compesa AS (
	  SELECT data, bool_or(situacao = 'nao_publicado') pendente
	  FROM gold.abastecimento_area_dia WHERE situacao <> 'sem_dados' GROUP BY data
	), intervalos_compesa AS (
	  SELECT min(data) de, max(data) ate
	  FROM (SELECT data, data - row_number() OVER (ORDER BY data)::int AS grupo FROM compesa WHERE pendente) d
	  GROUP BY grupo
	), semanas_infodengue AS (
	  SELECT DISTINCT se, data_inicio FROM gold.arbovirose_semana CROSS JOIN h
	  WHERE doenca = 'todas' AND data_inicio <= h.hoje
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
	FROM h, lim`)
}

func (a *App) mapa(w http.ResponseWriter, r *http.Request) {
	camada, d := r.PathValue("camada"), r.PathValue("data")
	if !dataValida(d) {
		erro(w, 400, "data inválida")
		return
	}
	if s := r.URL.Query().Get("dias"); s != "" {
		dias, err := strconv.Atoi(s)
		if err != nil || (dias != 7 && dias != 15 && dias != 30) {
			erro(w, 400, "período inválido")
			return
		}
		a.mapaJanela(w, r, camada, d, dias)
		return
	}
	var sql string
	switch camada {
	case "chuva":
		sql = `WITH v AS (
		    SELECT q.codigo, q.chuva_aprovada_mm m, t.tipo FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
		    WHERE q.data=$1::date AND q.flag_qc='OK' AND NOT e.alerta_vies),
		  a AS (SELECT * FROM v WHERE tipo <> 'convencional'),
		  i AS (SELECT celula_id::text id, round(chuva_mm::numeric, 1) x FROM gold.chuva_celula_dia WHERE data=$1::date),
		  c AS (SELECT celula_id::text id, chuva_mm x, status FROM gold.v_clima_hexagono_dia WHERE data=$1::date AND chuva_mm IS NOT NULL)
		  SELECT CASE WHEN EXISTS (SELECT 1 FROM i) THEN
		    json_build_object('entidade','grade','fonte',format('APAC automáticas interpoladas (%s estações aprovadas)', (SELECT count(*) FROM a)),'status', 'consolidado',
		      'valores',COALESCE((SELECT json_object_agg(id,x) FROM i),'{}'),'estacoes',COALESCE((SELECT json_object_agg(codigo,m) FROM v),'{}'))
		  ELSE json_build_object('entidade','grade','fonte',format('Open-Meteo (modelo; só %s estações automáticas aprovadas no dia)', (SELECT count(*) FROM a)),
		      'status',COALESCE((SELECT min(status) FROM c),'desconhecido'),
		      'valores',COALESCE((SELECT json_object_agg(id,x) FROM c),'{}'),'estacoes',COALESCE((SELECT json_object_agg(codigo,m) FROM v),'{}')) END::text`
	case "temperatura":
		sql = `SELECT json_build_object('entidade','grade','fonte','Open-Meteo (valores do modelo associados aos hexágonos)',
		  'status',COALESCE(min(status),'desconhecido'),'valores',COALESCE(json_object_agg(celula_id::text,tmed_c) FILTER (WHERE tmed_c IS NOT NULL),'{}'))::text
		  FROM gold.v_clima_hexagono_dia WHERE data=$1::date`
	case "abastecimento":
		sql = `SELECT json_build_object('entidade','area','fonte','Compesa (calendário programado)',
		  'status',CASE WHEN count(horas_agua) > 0 THEN 'publicado'
		               WHEN count(*) FILTER (WHERE situacao='nao_publicado') > 0 THEN 'nao_publicado'
		               ELSE 'desconhecido' END,
		  'valores',COALESCE(json_object_agg(area_id,horas_agua) FILTER (WHERE horas_agua IS NOT NULL),'{}'),
		  'pendentes',COALESCE(json_object_agg(area_id,ultimo_horas) FILTER (WHERE situacao='nao_publicado'),'{}'),
		  'conferencia',COALESCE((SELECT json_object_agg(k.area_id,k.resultado) FROM gold.abastecimento_conferencia_mes k
		    WHERE k.ano=extract(year FROM $1::date)::int AND k.mes=extract(month FROM $1::date)::int),'{}'))::text
		  FROM gold.abastecimento_area_dia WHERE data=$1::date`
	default:
		erro(w, 404, "camada desconhecida")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=60")
	a.jsonSQL(w, r, sql, d)
}

func (a *App) cidade(w http.ResponseWriter, r *http.Request) {
	de, ate := r.URL.Query().Get("de"), r.URL.Query().Get("ate")
	if !dataValida(de) || !dataValida(ate) {
		erro(w, 400, "período inválido")
		return
	}
	a.lista(w, r, `
	WITH d AS (SELECT g::date AS data FROM generate_series($1::date::timestamp, $2::date::timestamp, interval '1 day') g),
	ch AS (SELECT q.data, percentile_cont(0.5) WITHIN GROUP (ORDER BY q.chuva_aprovada_mm) v, count(*) n
	       FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
	       WHERE q.data BETWEEN $1::date AND $2::date AND q.flag_qc = 'OK' AND NOT e.alerta_vies AND t.tipo <> 'convencional' GROUP BY 1),
	cl AS (SELECT data,
	         sum(chuva_mm * p.peso) / NULLIF(sum(p.peso) FILTER (WHERE chuva_mm IS NOT NULL), 0) chuva,
	         sum(tmed_c * p.peso) / NULLIF(sum(p.peso) FILTER (WHERE tmed_c IS NOT NULL), 0) tmed,
	         sum(tmax_c * p.peso) / NULLIF(sum(p.peso) FILTER (WHERE tmax_c IS NOT NULL), 0) tmax,
	         sum(tmin_c * p.peso) / NULLIF(sum(p.peso) FILTER (WHERE tmin_c IS NOT NULL), 0) tmin, min(status) status
	       FROM gold.v_clima_dia c JOIN ref.ponto_clima p ON p.id = c.ponto
	       WHERE data BETWEEN $1::date AND $2::date AND p.peso > 0 GROUP BY 1),
	co AS (SELECT g.data, sum(g.horas_agua * COALESCE(a.economias,0) * a.frac_municipio) / NULLIF(sum(COALESCE(a.economias,0) * a.frac_municipio),0) horas,
	         count(*) areas, count(*) FILTER (WHERE g.horas_agua = 0) areas_sem_agua,
	         100 * sum(COALESCE(a.economias,0) * a.frac_municipio) FILTER (WHERE g.horas_agua = 0) / NULLIF(sum(COALESCE(a.economias,0) * a.frac_municipio),0) pct_sem_agua
	       FROM gold.abastecimento_area_dia g JOIN ref.area_abastecimento a USING (area_id)
	       WHERE g.data BETWEEN $1::date AND $2::date AND g.horas_agua IS NOT NULL GROUP BY 1
	       HAVING count(*) >= 0.8 * (SELECT count(*) FROM ref.area_abastecimento))
	SELECT d.data, round(COALESCE(ch.v, cl.chuva)::numeric,1) chuva_mm, CASE WHEN ch.v IS NOT NULL THEN 'apac' WHEN cl.chuva IS NOT NULL THEN 'modelo' END chuva_fonte,
	  ch.n estacoes, round(cl.tmed::numeric,1) tmed_c, round(cl.tmax::numeric,1) tmax_c, round(cl.tmin::numeric,1) tmin_c, cl.status clima_status,
	  round(co.horas::numeric,1) horas_agua, co.areas areas_compesa, co.areas_sem_agua, round(COALESCE(co.pct_sem_agua,0)::numeric,1) pct_economias_sem_agua
	FROM d LEFT JOIN ch USING (data) LEFT JOIN cl USING (data) LEFT JOIN co USING (data) ORDER BY d.data`, de, ate)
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
	a.jsonSQL(w, r, `WITH s AS (
	    SELECT se, data_inicio FROM (SELECT DISTINCT se, data_inicio FROM gold.arbovirose_semana WHERE doenca='todas' AND data_inicio <= $2::date) x
	    ORDER BY se DESC LIMIT $3
	  ), v AS (
	    SELECT g.municipio_ibge id, sum(g.casos_est) est, sum(g.casos) casos, max(g.populacao) pop
	    FROM gold.arbovirose_semana g JOIN s USING (se)
	    WHERE g.doenca = $1 AND g.casos_est IS NOT NULL GROUP BY 1
	  ), t AS (
	    SELECT v.*, m.nome, round(v.est / NULLIF(v.pop, 0) * 100000, 1) inc FROM v JOIN ref.municipio m ON m.ibge = v.id
	  )
	  SELECT json_build_object(
	    'doenca', $1::text, 'semanas', (SELECT count(*) FROM s), 'se_ini', (SELECT min(se) FROM s), 'se_fim', (SELECT max(se) FROM s), 'data_ini', (SELECT min(data_inicio) FROM s), 'data_fim', (SELECT max(data_inicio) FROM s),
	    'data_ultima', (SELECT max(data_inicio) FROM gold.arbovirose_semana WHERE doenca='todas'),
	    'consolidacao_desde', (SELECT min(data_inicio) FROM (SELECT DISTINCT se, data_inicio FROM gold.arbovirose_semana WHERE doenca='todas' ORDER BY se DESC LIMIT 8) u),
	    'em_consolidacao', EXISTS (SELECT 1 FROM s WHERE se IN (SELECT se FROM (SELECT DISTINCT se FROM gold.arbovirose_semana WHERE doenca='todas' ORDER BY se DESC LIMIT 8) u)),
	    'municipios', (SELECT count(*) FROM t), 'total_est', (SELECT round(sum(est)) FROM t), 'total_casos', (SELECT sum(casos) FROM t),
	    'inc_estado', (SELECT round(sum(est) / NULLIF(sum(pop), 0) * 100000, 1) FROM t),
	    'valores', COALESCE((SELECT json_object_agg(id, json_build_object('inc', inc, 'est', round(est), 'casos', casos, 'pop', pop)) FROM t), '{}'),
	    'ranking', COALESCE((SELECT json_agg(x) FROM (SELECT id, nome, inc, round(est) est FROM t WHERE pop >= 20000 ORDER BY inc DESC NULLS LAST, est DESC LIMIT 10) x), '[]'))::text`, doenca, ate, semanas)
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
	municipio := r.URL.Query().Get("municipio")
	if municipio == "" {
		municipio = "2611606"
	}
	a.lista(w, r, `WITH v AS (
	    SELECT doenca, se, data_inicio AS data, casos, casos_est, casos_est_min, casos_est_max, rt, nivel, doenca_nivel
	    FROM gold.arbovirose_semana WHERE municipio_ibge = $3
	  ), r AS (
	    SELECT se, row_number() OVER (ORDER BY se DESC) rn FROM (SELECT DISTINCT se FROM v) y
	  ), s AS (
	    SELECT se, min(data) AS data FROM v WHERE data <= $2::date GROUP BY 1 ORDER BY 1 DESC LIMIT 104
	  )
	  SELECT s.se, s.data, d.casos, round(d.casos_est, 1) casos_est, round(d.rt, 2) rt, d.nivel, d.doenca_nivel,
	    round(d.casos_est_min, 1) casos_est_min, round(d.casos_est_max, 1) casos_est_max, r.rn <= 8 AS em_consolidacao
	  FROM s JOIN r ON r.se = s.se LEFT JOIN v d ON d.se = s.se AND d.doenca = $1
	  ORDER BY s.se`, doenca, ate, municipio)
}

func (a *App) geo(w http.ResponseWriter, r *http.Request) {
	consultas := map[string]string{
		"limite.json":   `SELECT id, nome, ST_SimplifyPreserveTopology(geom, 0.0005) g FROM ref.limite`,
		"estacoes.json": `SELECT codigo id, nome, tipo, bacia, geom g FROM ref.estacao WHERE lat IS NOT NULL`,
		"celulas.json": `SELECT id, CASE tipo WHEN 'costeira' THEN 'Região do ponto costeiro do modelo' ELSE 'Região do ponto do modelo' END nome, tipo,
		  round((peso * 100)::numeric, 1) peso_pct, area g FROM ref.ponto_clima WHERE area IS NOT NULL`,
		"grade.json": `SELECT id::text id, 'Célula de 500 m' nome, geom g FROM ref.grade_chuva`,
		"municipios.json": `SELECT ibge id, nome, ST_SimplifyPreserveTopology(geom, 0.002) g FROM ref.municipio WHERE uf='PE' AND geom IS NOT NULL`,
		"sem_area.json": `WITH u AS (SELECT ST_UnaryUnion(ST_Collect(ST_MakeValid(geom))) g FROM ref.area_abastecimento),
		  x AS (SELECT (ST_Dump(ST_Difference(ST_MakeValid(l.geom), u.g))).geom g FROM ref.limite l, u)
		  SELECT row_number() OVER ()::text id, 'Fora das áreas da Compesa' nome, ST_SimplifyPreserveTopology(g, 0.00005) g
		  FROM x WHERE ST_GeometryType(g) = 'ST_Polygon' AND ST_Area(g) > 0.000002`,
	}
	q, ok := consultas[r.PathValue("nome")]
	if !ok {
		erro(w, 404, "camada desconhecida")
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	a.jsonSQL(w, r, `SELECT json_build_object('type','FeatureCollection','features',COALESCE(json_agg(json_build_object(
	  'type','Feature','id',t.id,'geometry',ST_AsGeoJSON(t.g,5)::json,'properties',to_jsonb(t)-'g')),'[]'))::text FROM (`+q+`) t`)
}

func (a *App) tile(w http.ResponseWriter, r *http.Request) {
	z, e1 := strconv.Atoi(r.PathValue("z"))
	x, e2 := strconv.Atoi(r.PathValue("x"))
	y, e3 := strconv.Atoi(strings.TrimSuffix(r.PathValue("y"), ".mvt"))
	if e1 != nil || e2 != nil || e3 != nil || z < 0 || z > 22 {
		erro(w, 400, "tile inválido")
		return
	}
	ctx, c := ctxCurto(r)
	defer c()
	var b []byte
	err := a.db.QueryRow(ctx, `
	WITH b AS (SELECT ST_TileEnvelope($1,$2,$3) e), m AS (
	  SELECT a.area_id, a.area_nome, left(a.bairros,120) bairros, a.economias,
	    ST_AsMVTGeom(ST_Transform(a.geom,3857), b.e, 4096, 64, true) g
	  FROM ref.area_abastecimento a, b WHERE a.geom && ST_Transform(b.e,4326))
	SELECT COALESCE(ST_AsMVT(m,'areas',4096,'g'), ''::bytea) FROM m`, z, x, y).Scan(&b)
	if err != nil {
		erroDB(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.mapbox-vector-tile")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(b)
}
