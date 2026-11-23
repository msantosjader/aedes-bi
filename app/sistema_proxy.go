package main

import (
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
)

const (
	prefixoPrefect = "/sistema/prefect"
	prefixoSpark   = "/sistema/spark"
)

// caminhoPrefect mantém a interface na base configurada e leva a API ao caminho interno.
func caminhoPrefect(p string) string {
	if resto, ok := strings.CutPrefix(p, prefixoPrefect+"/api"); ok && (resto == "" || resto[0] == '/') {
		return "/api" + resto
	}
	return p
}

func caminhoSpark(p string) string {
	resto := strings.TrimPrefix(p, prefixoSpark)
	if resto == "" {
		return "/"
	}
	return resto
}

// localDentroDoPrefixo evita que um redirecionamento leve o navegador para fora da área protegida.
func localDentroDoPrefixo(local, prefixo, hostInterno string) string {
	u, err := url.Parse(local)
	if err != nil {
		return local
	}
	if u.Host == hostInterno {
		u.Scheme, u.Host = "", ""
	}
	if u.Host == "" && strings.HasPrefix(u.Path, "/") && u.Path != prefixo && !strings.HasPrefix(u.Path, prefixo+"/") {
		u.Path = prefixo + u.Path
	}
	return u.String()
}

// proxyFerramenta abre a interface interna pelo app. A permissão é conferida em protegido.
func proxyFerramenta(alvo *url.URL, prefixo string, caminho func(string) string) http.Handler {
	return &httputil.ReverseProxy{
		FlushInterval: -1,
		Rewrite: func(p *httputil.ProxyRequest) {
			p.SetURL(alvo)
			p.Out.URL.Path, p.Out.URL.RawPath = caminho(p.In.URL.Path), ""
			p.Out.Host = alvo.Host
			p.Out.Header.Del("Cookie") // A sessão do Aedes BI não sai do app.
			p.Out.Header.Del("Origin")
		},
		ModifyResponse: func(res *http.Response) error {
			res.Header.Del("X-Frame-Options")
			res.Header.Del("X-Content-Type-Options")
			if l := res.Header.Get("Location"); l != "" {
				res.Header.Set("Location", localDentroDoPrefixo(l, prefixo, alvo.Host))
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			log.Println("ferramenta interna indisponível:", prefixo)
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusBadGateway)
			w.Write([]byte("Esta ferramenta está indisponível no momento."))
		},
	}
}

func (a *App) rotasSistema(m *http.ServeMux) {
	base := strings.TrimSuffix(a.prefect, "/api")
	if u, err := url.Parse(base); err == nil && u.Host != "" {
		m.Handle(prefixoPrefect+"/", proxyFerramenta(u, prefixoPrefect, caminhoPrefect))
	}
	spark := os.Getenv("SPARK_HISTORY_URL")
	if spark == "" {
		spark = "http://spark-history:18080"
	}
	if u, err := url.Parse(spark); err == nil && u.Host != "" {
		m.Handle(prefixoSpark+"/", proxyFerramenta(u, prefixoSpark, caminhoSpark))
	}
}
