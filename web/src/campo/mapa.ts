// Mapa real do app de campo. É carregado só ao abrir a aba, para não pesar a primeira carga.
import type { Map as MLMap } from "maplibre-gl";
import { imagemEdl, TIPOS_EDL } from "../categoriasEdl";
import { adicionarRotulosBairros, mostrarRotulosBairros } from "../rotulosBairros";

export type PontoMapa = { tipo: "ovt" | "edl"; id: number; lat: number; lon: number; rotulo: string; categoria?: string; estado: "" | "salvo" | "env" };
export type DadosMapa = { contorno: any; pontos: PontoMapa[]; eu: [number, number] | null };
const COR: Record<string, string> = { "": "#ffffff", salvo: "#c96a00", env: "#0d8a65" };

const geo = (d: DadosMapa, ver: { ovt: boolean; edl: boolean }) => ({ type: "FeatureCollection", features: d.pontos.filter((p) => ver[p.tipo]).map((p) => ({ type: "Feature", properties: { tipo: p.tipo, id: p.id, rotulo: p.rotulo, estado: p.estado, categoria: p.categoria ?? "" }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })) });
function limites(d: DadosMapa): [[number, number], [number, number]] | null {
  // Enquadra o bairro. Um ponto com coordenada distante continua no mapa, mas não afasta a visão.
  const c: number[][] = d.contorno ? [] : d.pontos.map((p) => [p.lon, p.lat]);
  const andar = (x: any) => { if (typeof x?.[0] === "number") c.push(x); else x?.forEach(andar); };
  andar(d.contorno?.coordinates);
  if (!c.length) return null;
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}

export async function criarMapa(el: HTMLElement, inicial: DadosMapa, onPonto: (tipo: "ovt" | "edl", id: number) => void) {
  const [g] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]);
  const ml: any = (g as any).default ?? g;
  let dados = inicial, ver = { ovt: true, edl: true };
  const b = limites(inicial);
  const m: MLMap = new ml.Map({ container: el, style: "https://tiles.openfreemap.org/styles/positron", bounds: b ?? undefined, fitBoundsOptions: { padding: 34, maxZoom: 17 }, attributionControl: { compact: true } });
  m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
  await new Promise<void>((ok, falha) => {
    const t = setTimeout(() => falha(new Error("mapa indisponível")), 9000);
    m.once("load", () => { clearTimeout(t); ok(); });
  }).catch((e) => { m.remove(); throw e; });
  // O painel pode terminar de medir depois da criação do mapa, o que deslocaria o bairro.
  m.resize();
  if (b) m.fitBounds(b, { padding: 34, maxZoom: 17, duration: 0 });
  // A forma e a cor dizem o tipo. O contorno diz a situação da visita.
  for (const t of TIPOS_EDL) for (const [e, c, l] of [["", "#05234b", 1.6], ["salvo", COR.salvo, 3.2], ["env", COR.env, 3.2]] as const) m.addImage(`edl-${t.chave}-${e}`, imagemEdl(t.caminho, t.cor, c, l));
  m.addSource("limite", { type: "geojson", data: dados.contorno ? { type: "Feature", properties: {}, geometry: dados.contorno } : { type: "FeatureCollection", features: [] } });
  m.addSource("pontos", { type: "geojson", data: geo(dados, ver) as any });
  m.addSource("eu", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  m.addLayer({ id: "limite-f", type: "fill", source: "limite", paint: { "fill-color": "#0558b8", "fill-opacity": 0.06 } });
  m.addLayer({ id: "limite-l", type: "line", source: "limite", paint: { "line-color": "#05234b", "line-width": 2.2 } });
  m.addLayer({ id: "ovt", type: "circle", source: "pontos", filter: ["==", ["get", "tipo"], "ovt"], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 5, 16, 9], "circle-color": ["match", ["get", "estado"], "salvo", COR.salvo, "env", COR.env, COR[""]], "circle-stroke-color": "#05234b", "circle-stroke-width": 2.2 } });
  m.addLayer({ id: "edl", type: "symbol", source: "pontos", filter: ["==", ["get", "tipo"], "edl"], layout: { "icon-image": ["concat", "edl-", ["get", "categoria"], "-", ["get", "estado"]], "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 16, 0.62], "icon-allow-overlap": true } });
  m.addLayer({ id: "rotulos", type: "symbol", source: "pontos", minzoom: 15.2, layout: { "text-field": ["get", "rotulo"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.35], "text-anchor": "top" }, paint: { "text-color": "#05234b", "text-halo-color": "#fff", "text-halo-width": 1.6 } });
  adicionarRotulosBairros(m, "ovt"); mostrarRotulosBairros(m, "zoom");
  m.addLayer({ id: "eu-h", type: "circle", source: "eu", paint: { "circle-radius": 17, "circle-color": "#0558b8", "circle-opacity": 0.18 } });
  m.addLayer({ id: "eu", type: "circle", source: "eu", paint: { "circle-radius": 7, "circle-color": "#0558b8", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
  const pintarEu = () => (m.getSource("eu") as any).setData({ type: "FeatureCollection", features: dados.eu ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [dados.eu[1], dados.eu[0]] } }] : [] });
  pintarEu();
  m.on("click", (e) => {
    const f = m.queryRenderedFeatures([[e.point.x - 14, e.point.y - 14], [e.point.x + 14, e.point.y + 14]], { layers: ["edl", "ovt"] })[0];
    if (f) onPonto(f.properties.tipo, Number(f.properties.id));
  });
  for (const l of ["ovt", "edl"]) { m.on("mouseenter", l, () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", l, () => { m.getCanvas().style.cursor = ""; }); }
  return {
    atualizar(d: DadosMapa, enquadrar = false) {
      dados = d;
      (m.getSource("pontos") as any).setData(geo(d, ver));
      (m.getSource("limite") as any).setData(d.contorno ? { type: "Feature", properties: {}, geometry: d.contorno } : { type: "FeatureCollection", features: [] });
      pintarEu();
      const l = limites(d);
      if (enquadrar && l) m.fitBounds(l, { padding: 34, maxZoom: 17, duration: 300 });
    },
    filtrar(v: { ovt: boolean; edl: boolean }) { ver = v; (m.getSource("pontos") as any).setData(geo(dados, ver)); },
    irPara(p: [number, number]) { m.easeTo({ center: [p[1], p[0]], zoom: Math.max(m.getZoom(), 16) }); },
    destruir() { m.remove(); },
  };
}
