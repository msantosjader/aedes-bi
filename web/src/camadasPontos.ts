import type { Map as MLMap, GeoJSONSource, MapGeoJSONFeature } from "maplibre-gl";
import { imagemEdl, NOME_EDL, TIPOS_EDL } from "./categoriasEdl";

export type TipoPonto = "ovt" | "edl";
export const CAMADAS_PONTOS = ["ovt-raio-ponto", "ovt-grupo", "ovt-ponto", "edl-grupo", "edl-ponto"];
const GRUPOS: Record<TipoPonto, string[]> = { ovt: ["ovt-grupo", "ovt-grupo-n", "ovt-ponto"], edl: ["edl-grupo", "edl-ponto"] };
const COR_OVT = "#05234b";
const COR_EDL = "#ffc20e";
export const RAIO_ACAO_M = 200;

export const SITUACAO: Record<string, string> = {
  positiva: "Positiva", negativa: "Negativa, sem ovos", recuperada_com_contagem: "Recuperada, fora do cálculo",
  recuperada_sem_contagem: "Recuperada, sem contagem", sem_acesso: "Sem acesso", extraviada: "Extraviada", sem_informacao: "Sem informação",
};
export const CATEGORIA = NOME_EDL;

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
  for (const t of TIPOS_EDL) m.addImage(`edl-${t.chave}`, imagemEdl(t.caminho, t.cor), { pixelRatio: 2 });
  m.addSource("acao", { type: "geojson", data: vazio as any });
  m.addLayer({ id: "acao-area", type: "fill", source: "acao", paint: { "fill-color": COR_OVT, "fill-opacity": 0.1 } });
  m.addLayer({ id: "acao-linha", type: "line", source: "acao", paint: { "line-color": COR_OVT, "line-width": 2, "line-dasharray": [2, 2] } });
  m.addSource("ovt", { type: "geojson", data: vazio as any, cluster: true, clusterRadius: 38, clusterMaxZoom: 14, promoteId: "id" });
  // Como no mapa oficial, cada EDL aparece com o símbolo do seu tipo, sem agrupar.
  m.addSource("edl", { type: "geojson", data: vazio as any, promoteId: "id" });
  m.addLayer({ id: "ovt-grupo", type: "circle", source: "ovt", filter: ["has", "point_count"], layout: { visibility: "none" }, paint: {
    "circle-color": COR_OVT, "circle-opacity": 0.92, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5,
    "circle-radius": ["step", ["get", "point_count"], 12, 25, 15, 100, 19] } });
  m.addLayer({ id: "ovt-grupo-n", type: "symbol", source: "ovt", filter: ["has", "point_count"], layout: { visibility: "none",
    "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true }, paint: { "text-color": "#ffffff" } });
  m.addLayer({ id: "ovt-ponto", type: "circle", source: "ovt", filter: ["!", ["has", "point_count"]], layout: { visibility: "none" }, paint: {
    "circle-color": COR_OVT, "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 4, 16, 7], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } });
  m.addSource("ovt-raio", { type: "geojson", data: vazio as any, promoteId: "id" });
  m.addLayer({ id: "ovt-raio-ponto", type: "circle", source: "ovt-raio", layout: { visibility: "none" }, paint: {
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2.6, 13, 4, 16, 7], "circle-color": "#ffffff", "circle-stroke-color": COR_OVT, "circle-stroke-width": 1.2 } });
  m.addLayer({ id: "edl-grupo", type: "symbol", source: "edl", filter: ["has", "point_count"], layout: { visibility: "none",
    "icon-image": "edl-losango", "icon-size": ["step", ["get", "point_count"], 1.5, 10, 1.8, 30, 2.1], "icon-allow-overlap": true,
    "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true },
    // O deslocamento evita que o grupo de EDLs cubra o número do grupo de ovitrampas no mesmo lugar.
    paint: { "text-color": COR_OVT, "icon-translate": [17, 15], "text-translate": [17, 15] } });
  m.addLayer({ id: "edl-ponto", type: "symbol", source: "edl", filter: ["!", ["has", "point_count"]], layout: { visibility: "none",
    "icon-image": ["concat", "edl-", ["get", "categoria"]], "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.42, 12, 0.6, 16, 0.95], "icon-allow-overlap": true } });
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
export function desenharAcao(m: MLMap, centro: [number, number] | [number, number][] | null, raio = RAIO_ACAO_M) {
  const fonte = m.getSource("acao") as GeoJSONSource;
  const lista: [number, number][] = !centro ? [] : typeof centro[0] === "number" ? [centro as [number, number]] : (centro as [number, number][]);
  if (!lista.length) { fonte.setData(vazio as any); return; }
  const dLat = raio / 111320;
  fonte.setData({ type: "FeatureCollection", features: lista.map(([lon, lat]) => {
    const dLon = dLat / Math.cos((lat * Math.PI) / 180);
    const anel = Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * 2 * Math.PI; return [lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]; });
    return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [anel] } };
  }) } as any);
}

/** Distância de cada ovitrampa à EDL mais próxima, em metros. */
export function comDistanciaEdl(ovt: any, edl: any) {
  const e: [number, number][] = edl.features.map((f: any) => f.geometry.coordinates);
  const R = 111320, cos = Math.cos((8.05 * Math.PI) / 180);
  return { ...ovt, features: ovt.features.map((f: any) => {
    const [x, y] = f.geometry.coordinates;
    let m = Infinity;
    for (const [a, b] of e) { const d = ((x - a) * cos) ** 2 + (y - b) ** 2; if (d < m) m = d; }
    return { ...f, properties: { ...f.properties, d_edl: Math.round(Math.sqrt(m) * R) } };
  }) };
}

/** Dentro do raio: círculo cheio. Fora: círculo vazado. A diferença não depende só da cor. */
export function pintarRaio(m: MLMap, raio: number) {
  m.setPaintProperty("ovt-raio-ponto", "circle-color", ["case", ["<=", ["get", "d_edl"], raio], COR_OVT, "#ffffff"]);
}

export function mostrarModoRaio(m: MLMap, ativo: boolean) {
  m.setLayoutProperty("ovt-raio-ponto", "visibility", ativo ? "visible" : "none");
  if (ativo) for (const l of GRUPOS.ovt) m.setLayoutProperty(l, "visibility", "none");
}
