package main

import (
	"bufio"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"path"
	"strings"
	"unicode/utf8"

	"github.com/minio/minio-go/v7"
)

const limitePrevia = 64 * 1024

// objetos lista uma "pasta" do bucket. O RustFS é somente leitura pela interface.
func (a *App) objetos(w http.ResponseWriter, r *http.Request) {
	prefixo := r.URL.Query().Get("prefixo")
	ctx, c := ctxCurto(r)
	defer c()
	pastas, itens := []string{}, []map[string]any{}
	total := int64(0)
	for o := range a.s3.ListObjects(ctx, a.bucket, minio.ListObjectsOptions{Prefix: prefixo, Recursive: false}) {
		if o.Err != nil {
			if minio.ToErrorResponse(o.Err).Code == "NoSuchBucket" {
				break
			}
			erro(w, 502, "não foi possível listar o RustFS")
			return
		}
		if strings.HasSuffix(o.Key, "/") {
			pastas = append(pastas, o.Key)
			continue
		}
		total += o.Size
		itens = append(itens, map[string]any{"chave": o.Key, "nome": path.Base(o.Key), "bytes": o.Size, "modificado": o.LastModified})
		if len(itens) >= 1000 {
			break
		}
	}
	for i, j := 0, len(itens)-1; i < j; i, j = i+1, j-1 {
		itens[i], itens[j] = itens[j], itens[i]
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"prefixo": prefixo, "pastas": pastas, "objetos": itens, "bytes": total, "truncado": len(itens) >= 1000})
}

func (a *App) abrir(w http.ResponseWriter, r *http.Request) (*minio.Object, minio.ObjectInfo, bool) {
	chave := r.URL.Query().Get("chave")
	if chave == "" || !strings.HasPrefix(chave, "bronze/") || strings.Contains(chave, "..") {
		erro(w, 400, "chave inválida")
		return nil, minio.ObjectInfo{}, false
	}
	o, err := a.s3.GetObject(r.Context(), a.bucket, chave, minio.GetObjectOptions{})
	if err != nil {
		erro(w, 502, "não foi possível abrir o objeto")
		return nil, minio.ObjectInfo{}, false
	}
	info, err := o.Stat()
	if err != nil {
		o.Close()
		erro(w, 404, "objeto não encontrado")
		return nil, minio.ObjectInfo{}, false
	}
	return o, info, true
}

func (a *App) previa(w http.ResponseWriter, r *http.Request) {
	o, info, ok := a.abrir(w, r)
	if !ok {
		return
	}
	defer o.Close()
	br := bufio.NewReader(o)
	var fonte io.Reader = br
	if m, _ := br.Peek(2); len(m) == 2 && m[0] == 0x1f && m[1] == 0x8b {
		z, err := gzip.NewReader(br)
		if err != nil {
			erro(w, 422, "arquivo comprimido inválido")
			return
		}
		defer z.Close()
		fonte = z
	}
	b, err := io.ReadAll(io.LimitReader(fonte, limitePrevia+1))
	if err != nil {
		erro(w, 502, "falha ao ler o objeto")
		return
	}
	cortado := len(b) > limitePrevia
	if cortado {
		b = b[:limitePrevia]
	}
	for len(b) > 0 && !utf8.Valid(b) && cortado {
		b = b[:len(b)-1]
	}
	resp := map[string]any{"chave": info.Key, "bytes": info.Size, "cortado": cortado, "binario": !utf8.Valid(b)}
	if utf8.Valid(b) {
		resp["texto"] = string(b)
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

func (a *App) baixar(w http.ResponseWriter, r *http.Request) {
	o, info, ok := a.abrir(w, r)
	if !ok {
		return
	}
	defer o.Close()
	nome := strings.NewReplacer(`"`, "", "\r", "", "\n", "").Replace(path.Base(info.Key))
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="`+nome+`"`)
	io.Copy(w, o)
}
