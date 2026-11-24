import type { Map as MLMap } from "maplibre-gl";

export const CAMADA_BAIRROS = "bairros-nome";
const ZOOM_NOMES = 12.6;

/** Nome dos bairros em todos os mapas. Em colisão, o MapLibre esconde os nomes até aproximar. */
export function adicionarRotulosBairros(m: MLMap, antesDe?: string) {
  if (!m.getSource("bairros-rotulos")) m.addSource("bairros-rotulos", { type: "geojson", data: "/geo/bairros_rotulos.json?v=1" });
  m.addLayer({ id: CAMADA_BAIRROS, type: "symbol", source: "bairros-rotulos", layout: {
    "text-field": ["get", "nome"], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 14, 13, 16, 15], "text-max-width": 7, "text-padding": 2,
  }, paint: { "text-color": "#05234b", "text-halo-color": "#ffffff", "text-halo-width": 1.8 } }, antesDe);
}

/** "todos" mostra em qualquer zoom, "zoom" só ao aproximar, para não cobrir hexágonos e pontos. */
export function mostrarRotulosBairros(m: MLMap, modo: "todos" | "zoom" | "nenhum", filtro: any = null) {
  m.setLayoutProperty(CAMADA_BAIRROS, "visibility", modo === "nenhum" ? "none" : "visible");
  m.setLayerZoomRange(CAMADA_BAIRROS, modo === "zoom" ? ZOOM_NOMES : 0, 24);
  m.setFilter(CAMADA_BAIRROS, filtro);
}
