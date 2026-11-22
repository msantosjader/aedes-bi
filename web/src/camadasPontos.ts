import type { Map as MLMap, GeoJSONSource, MapGeoJSONFeature } from "maplibre-gl";

export type TipoPonto = "ovt" | "edl";
export const CAMADAS_PONTOS = ["ovt-grupo", "ovt-ponto", "edl-grupo", "edl-ponto"];
const GRUPOS: Record<TipoPonto, string[]> = { ovt: ["ovt-grupo", "ovt-grupo-n", "ovt-ponto"], edl: ["edl-grupo", "edl-ponto"] };
const COR_OVT = "#05234b";
const COR_EDL = "#ffc20e";
export const RAIO_ACAO_M = 200;

export const SITUACAO: Record<string, string> = {
  positiva: "Positiva", negativa: "Negativa, sem ovos", recuperada_com_contagem: "Recuperada, fora do cálculo",
  recuperada_sem_contagem: "Recuperada, sem contagem", sem_acesso: "Sem acesso", extraviada: "Extraviada", sem_informacao: "Sem informação",
};
export const CATEGORIA: Record<string, string> = {
  ponto_estrategico: "Ponto estratégico", outros_equipamentos: "Outros equipamentos",
  unidade_saude_apoio: "Unidade de saúde ou apoio", demais_unidades_saude: "Demais unidades de saúde",
};

function losango(tamanho: number) {
  const tela = document.createElement("canvas");
  tela.width = tela.height = tamanho;
  const c = tela.getContext("2d")!, m = tamanho / 2, b = 2;
  c.beginPath(); c.moveTo(m, b); c.lineTo(tamanho - b, m); c.lineTo(m, tamanho - b); c.lineTo(b, m); c.closePath();
  c.fillStyle = COR_EDL; c.fill(); c.lineWidth = 2; c.strokeStyle = COR_OVT; c.stroke();
  return c.getImageData(0, 0, tamanho, tamanho);
}

const vazio = { type: "FeatureCollection", features: [] } as const;

export function adicionarPontos(m: MLMap) {
  m.addImage("edl-losango", losango(40), { pixelRatio: 2 });
  m.addSource("acao", { type: "geojson", data: vazio as any });
  m.addLayer({ id: "acao-area", type: "fill", source: "acao", paint: { "fill-color": COR_OVT, "fill-opacity": 0.1 } });
  m.addLayer({ id: "acao-linha", type: "line", source: "acao", paint: { "line-color": COR_OVT, "line-width": 2, "line-dasharray": [2, 2] } });
  m.addSource("ovt", { type: "geojson", data: vazio as any, cluster: true, clusterRadius: 38, clusterMaxZoom: 14, promoteId: "id" });
  m.addSource("edl", { type: "geojson", data: vazio as any, cluster: true, clusterRadius: 38, clusterMaxZoom: 14, promoteId: "id" });
  m.addLayer({ id: "ovt-grupo", type: "circle", source: "ovt", filter: ["has", "point_count"], layout: { visibility: "none" }, paint: {
    "circle-color": COR_OVT, "circle-opacity": 0.92, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5,
    "circle-radius": ["step", ["get", "point_count"], 12, 25, 15, 100, 19] } });
  m.addLayer({ id: "ovt-grupo-n", type: "symbol", source: "ovt", filter: ["has", "point_count"], layout: { visibility: "none",
    "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true }, paint: { "text-color": "#ffffff" } });
  m.addLayer({ id: "ovt-ponto", type: "circle", source: "ovt", filter: ["!", ["has", "point_count"]], layout: { visibility: "none" }, paint: {
    "circle-color": COR_OVT, "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 4, 16, 7], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } });
  m.addLayer({ id: "edl-grupo", type: "symbol", source: "edl", filter: ["has", "point_count"], layout: { visibility: "none",
    "icon-image": "edl-losango", "icon-size": ["step", ["get", "point_count"], 1.5, 10, 1.8, 30, 2.1], "icon-allow-overlap": true,
    "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true },
    // O deslocamento evita que o grupo de EDLs cubra o número do grupo de ovitrampas no mesmo lugar.
    paint: { "text-color": COR_OVT, "icon-translate": [17, 15], "text-translate": [17, 15] } });
  m.addLayer({ id: "edl-ponto", type: "symbol", source: "edl", filter: ["!", ["has", "point_count"]], layout: { visibility: "none",
    "icon-image": "edl-losango", "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.8, 16, 1.2], "icon-allow-overlap": true } });
}

export function mostrarPontos(m: MLMap, tipo: TipoPonto, visivel: boolean) {
  for (const l of GRUPOS[tipo]) m.setLayoutProperty(l, "visibility", visivel ? "visible" : "none");
}

const visiveis = (m: MLMap) => CAMADAS_PONTOS.filter((l) => m.getLayoutProperty(l, "visibility") === "visible");

export function pontoEm(m: MLMap, ponto: { x: number; y: number }): MapGeoJSONFeature | null {
  const camadas = visiveis(m);
  return camadas.length ? m.queryRenderedFeatures([ponto.x, ponto.y] as any, { layers: camadas })[0] ?? null : null;
}

export async function abrirGrupo(m: MLMap, f: MapGeoJSONFeature) {
  const fonte = m.getSource(f.source) as GeoJSONSource;
  const zoom = await fonte.getClusterExpansionZoom((f.properties as any).cluster_id);
  m.easeTo({ center: (f.geometry as any).coordinates, zoom: Math.min(zoom, 17), duration: 350 });
}

/** Círculo geodésico aproximado. É uma referência de ação, e não uma área de eficácia. */
export function desenharAcao(m: MLMap, centro: [number, number] | null) {
  const fonte = m.getSource("acao") as GeoJSONSource;
  if (!centro) { fonte.setData(vazio as any); return; }
  const [lon, lat] = centro, dLat = RAIO_ACAO_M / 111320, dLon = dLat / Math.cos((lat * Math.PI) / 180);
  const anel = Array.from({ length: 65 }, (_, i) => { const a = (i / 64) * 2 * Math.PI; return [lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]; });
  fonte.setData({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [anel] } });
}
