package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Só cadastros são editáveis. Dados capturados e operação são a trilha de auditoria.
var permissoes = map[string]string{
	"ref.estacao":      "criar,editar,excluir",
	"ref.municipio":    "criar,editar,excluir",
	"ref.ponto_clima":  "criar,editar,excluir",
	"ref.area_abastecimento": "editar",
}

type coluna struct {
	Nome     string `json:"nome"`
	Tipo     string `json:"tipo"`
	PK       bool   `json:"pk"`
	Editavel bool   `json:"editavel"`
	Nulo     bool   `json:"nulo"`
	geom     bool
}

func pode(schema, tabela, acao string) bool {
	return slices.Contains(strings.Split(permissoes[schema+"."+tabela], ","), acao)
}

func (a *App) tabelas(w http.ResponseWriter, r *http.Request) {
	ctx, c := ctxCurto(r)
	defer c()
	linhas, err := a.db.Query(ctx, `SELECT n.nspname, c.relname, c.relkind::text, CASE WHEN c.reltuples < 0 THEN NULL ELSE c.reltuples::bigint END
	  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
	  WHERE n.nspname IN ('ref','ops','silver','gold') AND c.relkind IN ('r','v') ORDER BY 1,2`)
	if err != nil {
		erroDB(w, err)
		return
	}
	defer linhas.Close()
	out := []map[string]any{}
	for linhas.Next() {
		var s, t, k string
		var n *int64
		if err := linhas.Scan(&s, &t, &k, &n); err != nil {
			erroDB(w, err)
			return
		}
		out = append(out, map[string]any{"schema": s, "tabela": t, "visao": k == "v", "estimativa": n, "permissoes": permissoes[s+"."+t]})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(out)
}

// colunas lê o catálogo. Nomes vindos da URL só chegam ao SQL depois de confirmados aqui.
func (a *App) colunas(ctx context.Context, schema, tabela string) ([]coluna, error) {
	linhas, err := a.db.Query(ctx, `SELECT a.attname, t.typname, a.attnotnull, a.attgenerated<>'' OR a.attidentity<>'' OR pg_get_expr(d.adbin,d.adrelid) LIKE 'nextval%',
	    COALESCE(a.attnum = ANY(i.indkey), false)
	  FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
	  JOIN pg_type t ON t.oid=a.atttypid
	  LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
	  LEFT JOIN pg_index i ON i.indrelid=c.oid AND i.indisprimary
	  WHERE n.nspname=$1 AND c.relname=$2 AND c.relkind IN ('r','v') AND n.nspname IN ('ref','ops','silver','gold')
	    AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`, schema, tabela)
	if err != nil {
		return nil, err
	}
	defer linhas.Close()
	out := []coluna{}
	for linhas.Next() {
		var c coluna
		var notNull bool
		var gerada *bool
		if err := linhas.Scan(&c.Nome, &c.Tipo, &notNull, &gerada, &c.PK); err != nil {
			return nil, err
		}
		c.geom = c.Tipo == "geometry"
		c.Nulo = !notNull
		c.Editavel = !c.geom && (gerada == nil || !*gerada) && c.Nome != "atualizado_em"
		out = append(out, c)
	}
	return out, linhas.Err()
}

func id(n ...string) string { return pgx.Identifier(n).Sanitize() }

func (a *App) linhas(w http.ResponseWriter, r *http.Request) {
	s, t := r.PathValue("schema"), r.PathValue("tabela")
	ctx, c := ctxCurto(r)
	defer c()
	cols, err := a.colunas(ctx, s, t)
	if err != nil {
		erroDB(w, err)
		return
	}
	if len(cols) == 0 {
		erro(w, 404, "tabela não encontrada")
		return
	}
	q := r.URL.Query()
	pag, _ := strconv.Atoi(q.Get("pagina"))
	tam, _ := strconv.Atoi(q.Get("tamanho"))
	if pag < 1 {
		pag = 1
	}
	if tam < 1 || tam > 200 {
		tam = 50
	}
	proj := "to_jsonb(t)"
	ordem := ""
	for _, col := range cols {
		if col.geom {
			proj += " - " + "'" + strings.ReplaceAll(col.Nome, "'", "''") + "'"
		}
		if col.Nome == q.Get("ordem") && !col.geom && col.Tipo != "jsonb" {
			ordem = id(col.Nome)
		}
	}
	if ordem == "" {
		pks := []string{}
		for _, col := range cols {
			if col.PK {
				pks = append(pks, id(col.Nome))
			}
		}
		ordem = strings.Join(pks, ",")
	} else if q.Get("dir") == "desc" {
		ordem += " DESC NULLS LAST"
	}
	where, args := "", []any{}
	if b := strings.TrimSpace(q.Get("busca")); b != "" {
		where = " WHERE (" + proj + ")::text ILIKE $1"
		args = append(args, "%"+strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(b)+"%")
	}
	if ordem != "" {
		ordem = " ORDER BY " + ordem
	}
	tab := id(s, t)
	var total *int64
	ctxN, cN := context.WithTimeout(ctx, 2500_000_000)
	defer cN()
	var n int64
	if a.db.QueryRow(ctxN, "SELECT count(*) FROM "+tab+" t"+where, args...).Scan(&n) == nil {
		total = &n
	}
	sql := fmt.Sprintf(`SELECT COALESCE(json_agg(l),'[]')::text FROM (SELECT %s AS l FROM %s t%s%s LIMIT %d OFFSET %d) x`, proj, tab, where, ordem, tam, (pag-1)*tam)
	var dados string
	if err := a.db.QueryRow(ctx, sql, args...).Scan(&dados); err != nil {
		erroDB(w, err)
		return
	}
	visiveis := []coluna{}
	for _, col := range cols {
		if !col.geom {
			visiveis = append(visiveis, col)
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"colunas": visiveis, "linhas": json.RawMessage(dados), "total": total, "pagina": pag, "tamanho": tam, "permissoes": permissoes[s+"."+t]})
}

func texto(v any) *string {
	switch x := v.(type) {
	case nil:
		return nil
	case string:
		return &x
	case json.Number:
		s := x.String()
		return &s
	case bool:
		s := strconv.FormatBool(x)
		return &s
	default:
		b, _ := json.Marshal(x)
		s := string(b)
		return &s
	}
}

type corpoLinha struct {
	PK      map[string]any `json:"pk"`
	Valores map[string]any `json:"valores"`
}

func lerCorpo(w http.ResponseWriter, r *http.Request) (corpoLinha, bool) {
	var b corpoLinha
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024))
	d.UseNumber()
	if err := d.Decode(&b); err != nil {
		erro(w, 400, "JSON inválido")
		return b, false
	}
	return b, true
}

func wherePK(cols []coluna, pk map[string]any, args *[]any) (string, bool) {
	p := []string{}
	for _, c := range cols {
		if !c.PK {
			continue
		}
		v, ok := pk[c.Nome]
		if !ok || v == nil {
			return "", false
		}
		*args = append(*args, texto(v))
		p = append(p, fmt.Sprintf("%s = $%d::text::%s", id(c.Nome), len(*args), id(c.Tipo)))
	}
	return strings.Join(p, " AND "), len(p) > 0
}

func (a *App) preparar(w http.ResponseWriter, r *http.Request, acao string) (context.Context, context.CancelFunc, []coluna, corpoLinha, bool) {
	s, t := r.PathValue("schema"), r.PathValue("tabela")
	var b corpoLinha
	if !pode(s, t, acao) {
		erro(w, 403, "esta tabela é somente leitura para esta ação")
		return nil, nil, nil, b, false
	}
	ctx, c := ctxCurto(r)
	cols, err := a.colunas(ctx, s, t)
	if err != nil {
		c()
		erroDB(w, err)
		return nil, nil, nil, b, false
	}
	b, ok := lerCorpo(w, r)
	if !ok {
		c()
		return nil, nil, nil, b, false
	}
	return ctx, c, cols, b, true
}

func (a *App) inserir(w http.ResponseWriter, r *http.Request) {
	ctx, c, cols, b, ok := a.preparar(w, r, "criar")
	if !ok {
		return
	}
	defer c()
	nomes, ph, args := []string{}, []string{}, []any{}
	for _, col := range cols {
		if v, tem := b.Valores[col.Nome]; tem && col.Editavel {
			args = append(args, texto(v))
			nomes = append(nomes, id(col.Nome))
			ph = append(ph, fmt.Sprintf("$%d::text::%s", len(args), id(col.Tipo)))
		}
	}
	if len(nomes) == 0 {
		erro(w, 400, "nenhum valor informado")
		return
	}
	sql := "INSERT INTO " + id(r.PathValue("schema"), r.PathValue("tabela")) + " (" + strings.Join(nomes, ",") + ") VALUES (" + strings.Join(ph, ",") + ")"
	if _, err := a.db.Exec(ctx, sql, args...); err != nil {
		erroDB(w, err)
		return
	}
	w.WriteHeader(201)
}

func (a *App) atualizar(w http.ResponseWriter, r *http.Request) {
	ctx, c, cols, b, ok := a.preparar(w, r, "editar")
	if !ok {
		return
	}
	defer c()
	sets, args := []string{}, []any{}
	for _, col := range cols {
		if v, tem := b.Valores[col.Nome]; tem && col.Editavel && !col.PK {
			args = append(args, texto(v))
			sets = append(sets, fmt.Sprintf("%s = $%d::text::%s", id(col.Nome), len(args), id(col.Tipo)))
		}
	}
	if len(sets) == 0 {
		erro(w, 400, "nenhum campo editável informado")
		return
	}
	cond, pkOK := wherePK(cols, b.PK, &args)
	if !pkOK {
		erro(w, 400, "chave da linha incompleta")
		return
	}
	t, err := a.db.Exec(ctx, "UPDATE "+id(r.PathValue("schema"), r.PathValue("tabela"))+" SET "+strings.Join(sets, ",")+" WHERE "+cond, args...)
	if err != nil {
		erroDB(w, err)
		return
	}
	if t.RowsAffected() != 1 {
		erro(w, 404, "linha não encontrada")
		return
	}
	w.WriteHeader(204)
}

func (a *App) excluir(w http.ResponseWriter, r *http.Request) {
	ctx, c, cols, b, ok := a.preparar(w, r, "excluir")
	if !ok {
		return
	}
	defer c()
	args := []any{}
	cond, pkOK := wherePK(cols, b.PK, &args)
	if !pkOK {
		erro(w, 400, "chave da linha incompleta")
		return
	}
	t, err := a.db.Exec(ctx, "DELETE FROM "+id(r.PathValue("schema"), r.PathValue("tabela"))+" WHERE "+cond, args...)
	if err != nil {
		erroDB(w, err)
		return
	}
	if t.RowsAffected() != 1 {
		erro(w, 404, "linha não encontrada")
		return
	}
	w.WriteHeader(204)
}
