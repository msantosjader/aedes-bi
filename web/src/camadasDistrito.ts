import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";

const COR_FORTE = "#05234b";
export const COR_DISTRITO_APAGADO = "#d5dbe2";

/** Nome dos distritos e contorno do selecionado, acima das camadas de dados. */
export function adicionarDestaqueDistrito(m: MLMap, fonte: string) {
  if (!m.getSource("distritos-rotulos")) m.addSource("distritos-rotulos", { type: "geojson", data: "/geo/distritos_rotulos.json?v=1" });
  m.addLayer({ id: "bairros-contorno", type: "line", source: "bairros", layout: { visibility: "none", "line-join": "round" }, paint: { "line-color": COR_FORTE, "line-opacity": 0.3, "line-width": 0.7 } });
  m.addLayer({ id: "distrito-sel-casa", type: "line", source: fonte, filter: ["==", ["get", "id"], ""], layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 7 } });
  m.addLayer({ id: "distrito-sel", type: "line", source: fonte, filter: ["==", ["get", "id"], ""], layout: { "line-join": "round" }, paint: { "line-color": COR_FORTE, "line-width": 3.5 } });
  m.addLayer({ id: "distritos-rotulo", type: "symbol", source: "distritos-rotulos", layout: { visibility: "none", "text-field": ["get", "nome"], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-allow-overlap": true, "text-ignore-placement": false },
    paint: { "text-color": COR_FORTE, "text-halo-color": "#ffffff", "text-halo-width": 2 } });
}

/** Com um distrito aberto, os outros ficam apagados e continuam clicáveis. */
export function atualizarDestaqueDistrito(m: MLMap, camadaFill: string, visivel: boolean, aberto: number | null) {
  const id = aberto === null ? "" : String(aberto);
  for (const l of ["distrito-sel-casa", "distrito-sel"]) {
    m.setFilter(l, ["==", ["get", "id"], id]);
    m.setLayoutProperty(l, "visibility", visivel && aberto !== null ? "visible" : "none");
  }
  m.setLayoutProperty("bairros-contorno", "visibility", visivel && aberto === null ? "visible" : "none");
  m.setLayoutProperty("distritos-rotulo", "visibility", visivel ? "visible" : "none");
  m.setLayoutProperty("distritos-rotulo", "text-size", aberto === null ? 14 : ["case", ["==", ["get", "id"], id], 17, 12]);
  m.setPaintProperty("distritos-rotulo", "text-color", aberto === null ? COR_FORTE : ["case", ["==", ["get", "id"], id], COR_FORTE, "#4a5f7a"]);
  m.setFilter(camadaFill, aberto === null ? null : ["!=", ["get", "id"], id]);
  if (aberto !== null) {
    m.setPaintProperty(camadaFill, "fill-color", COR_DISTRITO_APAGADO);
    m.setPaintProperty(camadaFill, "fill-opacity", 0.55);
  } else m.setPaintProperty(camadaFill, "fill-opacity", 0.86);
}

export const recarregarRotulos = (m: MLMap) => (m.getSource("distritos-rotulos") as GeoJSONSource | undefined)?.setData("/geo/distritos_rotulos.json?v=1");
