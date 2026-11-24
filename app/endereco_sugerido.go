package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Sugestão de logradouro para a posição marcada na ficha de cadastro (D36).
// Consulta o Nominatim do OpenStreetMap só quando a ficha pede, no máximo uma vez
// por segundo, como exige a política do serviço. Nada é gravado: o usuário decide.
var (
	urlNominatim     = "https://nominatim.openstreetmap.org/reverse"
	clienteNominatim = &http.Client{Timeout: 8 * time.Second}
	ritmoNominatim   struct {
		sync.Mutex
		ultima time.Time
	}
)

const intervaloNominatim = 1100 * time.Millisecond

type enderecoSugerido struct {
	Logradouro string `json:"logradouro"`
	Bairro     string `json:"bairro"`
}

// Retângulo folgado em volta de Recife. Fora dele não há o que sugerir.
func dentroRecife(lat, lon float64) bool {
	return lat >= -8.20 && lat <= -7.90 && lon >= -35.10 && lon <= -34.80
}

func (a *App) sugerirEndereco(w http.ResponseWriter, r *http.Request) {
	lat, e1 := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	lon, e2 := strconv.ParseFloat(r.URL.Query().Get("lon"), 64)
	if e1 != nil || e2 != nil || !dentroRecife(lat, lon) {
		erro(w, 400, "posição fora de Recife")
		return
	}
	ctx, cancelar := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancelar()
	s, err := consultarNominatim(ctx, lat, lon)
	if err != nil {
		log.Printf("endereço sugerido: %v", err)
		erro(w, 502, "não foi possível consultar o OpenStreetMap")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	responderJSON(w, s)
}

func consultarNominatim(ctx context.Context, lat, lon float64) (enderecoSugerido, error) {
	var s enderecoSugerido
	ritmoNominatim.Lock()
	espera := intervaloNominatim - time.Since(ritmoNominatim.ultima)
	if espera > 0 {
		select {
		case <-time.After(espera):
		case <-ctx.Done():
			ritmoNominatim.Unlock()
			return s, ctx.Err()
		}
	}
	ritmoNominatim.ultima = time.Now()
	ritmoNominatim.Unlock()

	q := url.Values{"lat": {strconv.FormatFloat(lat, 'f', 6, 64)}, "lon": {strconv.FormatFloat(lon, 'f', 6, 64)},
		"format": {"jsonv2"}, "zoom": {"18"}, "addressdetails": {"1"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, urlNominatim+"?"+q.Encode(), nil)
	if err != nil {
		return s, err
	}
	req.Header.Set("User-Agent", "cadastro-pontos/1.0 (consulta sob demanda, 1 req/s)")
	req.Header.Set("Accept-Language", "pt-BR")
	resp, err := clienteNominatim.Do(req)
	if err != nil {
		return s, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return s, fmt.Errorf("nominatim respondeu %d", resp.StatusCode)
	}
	var d struct {
		Address map[string]string `json:"address"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, resp.Body, 256<<10)).Decode(&d); err != nil {
		return s, err
	}
	for _, k := range []string{"road", "pedestrian", "footway", "residential", "path"} {
		if v := d.Address[k]; v != "" {
			// O cadastro da GEVACZ usa maiúsculas; a sugestão segue o mesmo padrão.
			s.Logradouro = strings.ToUpper(v)
			break
		}
	}
	for _, k := range []string{"suburb", "neighbourhood", "city_district"} {
		if v := d.Address[k]; v != "" {
			s.Bairro = v
			break
		}
	}
	return s, nil
}
