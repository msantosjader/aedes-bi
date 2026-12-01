import { pode } from "./acesso";
import LegendaEdl from "./LegendaEdl";
import { PALETAS } from "./paletas";
import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { COR_PENDENTE, expressaoCor, NIVEIS } from "./abastecimento";
import { api, dataBR, num, somaDias, type MetaAnalise } from "./api";
import { adicionarDestaqueDistrito, atualizarDestaqueDistrito } from "./camadasDistrito";
import { adicionarRotulosBairros, mostrarRotulosBairros } from "./rotulosBairros";
import { carregarNomesHexagono, nomeHexagono } from "./hexagonos";
import { useDia, useExpandida, usePeriodo, useVisual, type Periodo } from "./estado";
import { enquadrarTerritorio, sincronizarVista, vistaInicial } from "./mapaBase";
import { consultaTerritorio, idsTerritorio, limitesTerritorio, rotuloTerritorio, useMunicipios, useTerritorio } from "./territorio";
import { useTema } from "./tema";
import BotaoExpandir from "./BotaoExpandir";
import { CURSOR, eixosTempo } from "./grafico";
import SeletorPeriodo from "./SeletorPeriodo";
import Serie, { type Selecao } from "./Serie";
import SeletorVisual from "./SeletorVisual";
import SeletorPontos, { type EstadoPontos } from "./SeletorPontos";
import { abrirGrupo, adicionarPontos, CAMADAS_PONTOS, CATEGORIA, desenharAcao, mostrarPontos, pontoEm, SITUACAO, type TipoPonto } from "./camadasPontos";
import PainelUnidades, { type RespUnidades, type Unidade } from "./PainelUnidades";
import { AjudaLink } from "./Dica";

type Camada = "chuva" | "temperatura" | "abastecimento";
type RespMapa = { estacoes?: Record<string, number>; origens?: Record<string, "apac" | "modelo" | "mista">; entidade: "estacao" | "celula" | "area" | "grade" | "municipio"; com_dados?: string[]; fonte: string; status: string; valores: Record<string, number>; pendentes?: Record<string, number | null>; detalhe?: Record<string, any>; resumo?: any[]; areas?: number; dias?: number };

const CAMADAS: Record<Camada, { nome: string; un: string; escala: [number, string][]; classes?: [string, string][] }> = {
  chuva: { nome: "Chuva", un: "mm", escala: [[0, "#e6f3ff"], [5, "#8ccbff"], [20, "#0587ff"], [50, "#054173"], [100, "#05234b"]] },
  temperatura: { nome: "Temperatura", un: "°C", escala: [[22, "#ffe9a8"], [25, "#ffc20e"], [28, "#f2762e"], [30, "#e02b2b"], [33, "#8e1620"]] },
  abastecimento: { nome: "Abastecimento", un: "h com água", escala: [[0, "#a61e1e"], [24, "#0b5ea8"]] },
};
const STATUS: Record<string, string> = { consolidado: "Histórico", previsto: "Previsão", publicado: "Calendário publicado", nao_publicado: "Calendário não publicado", desconhecido: "Sem dados" };
const SRC = { estacao: "estacoes", celula: "celulas", area: "areas", grade: "grade", municipio: "municipios" } as const;
const CAMADAS_MAPA = ["areas", "estacoes", "celulas", "grade", "municipios"];
const intervalo = (dia: string, periodo: Periodo) => `De ${dataBR(somaDias(dia, 1 - periodo))} a ${dataBR(dia)}`;

// O acumulado cresce com o período, então a escala de chuva acompanha cada janela.
const LIMITES_CHUVA: Record<Periodo, number[]> = { 7: [0, 10, 40, 80, 150], 15: [0, 20, 60, 120, 250], 30: [0, 40, 100, 200, 400] };
const escalaDe = (c: Camada, p: Periodo): [number, string][] => c === "chuva" ? CAMADAS.chuva.escala.map((e, i) => [LIMITES_CHUVA[p][i], e[1]]) : CAMADAS[c].escala;
const cor = (c: Camada, p: Periodo): any => ["case", ["boolean", ["feature-state", "p"], false], COR_PENDENTE, ["==", ["feature-state", "v"], null], "#9aa6b5",
  c === "abastecimento" ? expressaoCor()
    : ["interpolate", ["linear"], ["to-number", ["feature-state", "v"]], ...escalaDe(c, p).flat()]];

const CAMADAS_UNIDADE = ["uni-bairros", "uni-distritos"];
const LINHAS_UNIDADE = ["uni-bairros-linha", "uni-distritos-linha"];
// Unidades têm média de horas, e não os níveis por área. Azul continua significando mais água.
const H = PALETAS.abastecimento.cores;
const CLASSES_HORAS: [number, string, string][] = [[0, H[0], "até 12 h"], [12, H[1], "12 a 18 h"], [18, H[2], "18 a 23,9 h"], [23.9, H[3], "24 h"]];
const corUnidade = (c: Camada, p: Periodo): any => c !== "abastecimento" ? cor(c, p) : ["case", ["==", ["feature-state", "v"], null], "#9aa6b5",
  ["step", ["to-number", ["feature-state", "v"]], CLASSES_HORAS[0][1], ...CLASSES_HORAS.slice(1).flatMap(([q, c]) => [q, c])]];

function limitesGeo(features: any[]): [[number, number], [number, number]] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const visitar = (x: any) => {
    if (typeof x[0] === "number") { a = Math.min(a, x[0]); b = Math.min(b, x[1]); c = Math.max(c, x[0]); d = Math.max(d, x[1]); } else x.forEach(visitar);
  };
  features.forEach((f) => visitar(f.geometry.coordinates));
  return Number.isFinite(a) ? [[a, b], [c, d]] : null;
}

carregarNomesHexagono();

export default function Mapa({ camada, meta }: { camada: Camada; meta: MetaAnalise | null }) {
  const alvo = useRef<HTMLDivElement>(null);
  const grafico = useRef<HTMLDivElement>(null);
  const mapa = useRef<MLMap | null>(null);
  const cache = useRef(new Map<string, RespMapa>());
  const aplicado = useRef<[string, string[]][]>([]);
  const [pronto, setPronto] = useState(false);
  const [viewBounds, setViewBounds] = useState("");
  const popup = useRef<maplibregl.Popup | null>(null);
  const painel = useRef<HTMLElement>(null);
  const respAtual = useRef<RespMapa | null>(null);
  const camadaAtual = useRef<Camada>("chuva");
  camadaAtual.current = camada;
  const [dia] = useDia();
  const diaAtual = useRef(dia);
  diaAtual.current = dia;
  const [resp, setResp] = useState<RespMapa | null>(null);
  const [resumo, setResumo] = useState<any[]>([]);
  const [sel, setSel] = useState<Selecao | null>(null);
  const [qualidade, setQualidade] = useState<any[]>([]);
  const [expandida] = useExpandida();
  const tema = useTema();
  const [erro, setErro] = useState("");
  const [periodo] = usePeriodo();
  const periodoAtual = useRef(periodo);
  periodoAtual.current = periodo;
  const cacheJanela = useRef(new Map<string, any>());
  const [territorio] = useTerritorio();
  const municipios = useMunicipios();
  const consulta = consultaTerritorio(territorio);
  const consultaAtual = useRef(consulta);
  consultaAtual.current = consulta;
  const nomeTerritorio = rotuloTerritorio(territorio, municipios);
  const { visual, distrito, setDistrito } = useVisual();
  const soRecife = territorio.modo === "recife";
  const modoUnidades = visual !== "hexagonos" && soRecife;
  const soBairros = modoUnidades && visual === "bairros";
  const modoAtual = useRef(modoUnidades);
  modoAtual.current = modoUnidades;
  const distritoAtual = useRef(distrito);
  distritoAtual.current = distrito;
  const [respUni, setRespUni] = useState<RespUnidades | null>(null);
  const respUniAtual = useRef<RespUnidades | null>(null);
  const [carregandoUni, setCarregandoUni] = useState(false);
  const [destaque, setDestaque] = useState<number | null>(null);
  const geoUnidades = useRef<{ distritos: any[]; bairros: any[] }>({ distritos: [], bairros: [] });
  const [geoPronto, setGeoPronto] = useState(false);
  const [pontos, setPontos] = useState<EstadoPontos>({ ovt: false, edl: false, acao: false });
  const pontosAtual = useRef(pontos);
  pontosAtual.current = pontos;
  const [totalPontos, setTotalPontos] = useState<{ ovt: number | null; edl: number | null }>({ ovt: null, edl: null });
  const carregados = useRef<Record<TipoPonto, boolean>>({ ovt: false, edl: false });
  const centroPonto = useRef<[number, number] | null>(null);


  function fecharPopup() {
    const atual = popup.current;
    popup.current = null;
    atual?.remove();
    centroPonto.current = null;
    if (mapa.current?.getSource("acao")) desenharAcao(mapa.current, null);
  }

  function abrirPonto(m: MLMap, f: any) {
    const p = f.properties;
    const centro = f.geometry.coordinates as [number, number];
    const el = document.createElement("div");
    const linha = (tag: string, texto: string) => { const x = document.createElement(tag); x.textContent = texto; el.append(x); };
    if (f.source === "ovt") {
      linha("strong", `Ovitrampa ${p.id}`);
      linha("div", p.situacao ? SITUACAO[p.situacao] ?? p.situacao : "Sem contagem");
      linha("small", `${p.bairro} · ${p.distrito}`);
      if (p.ciclo) linha("small", `Último ciclo: ${p.ciclo} de ${p.ano}`);
    } else {
      linha("strong", "Estação disseminadora");
      linha("div", CATEGORIA[p.categoria] ?? p.categoria);
      linha("small", `${p.bairro ?? "Bairro não identificado"} · ${p.distrito}`);
      if (p.quantidade !== null && p.quantidade !== undefined) linha("small", `${num(p.quantidade, 0)} EDLs de referência`);
    }
    fecharPopup();
    centroPonto.current = centro;
    if (pontosAtual.current.acao) { desenharAcao(m, centro); linha("small", "Área de ação: raio de 200 m"); }
    const novo = new maplibregl.Popup({ maxWidth: "240px", closeOnClick: false, offset: 10 });
    novo.on("close", () => { if (popup.current === novo) { popup.current = null; centroPonto.current = null; desenharAcao(m, null); } });
    popup.current = novo;
    novo.setLngLat(centro).setDOMContent(el).addTo(m);
  }

  function voltarAoGeral() {
    fecharPopup();
    setSel(null);
    painel.current?.scrollTo({ top: 0 });
  }

  useEffect(() => {
    const m = new maplibregl.Map({
      container: alvo.current!, style: "https://tiles.openfreemap.org/styles/positron",
      ...vistaInicial(alvo.current!), attributionControl: { compact: true },
    });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    sincronizarVista(m);
    m.on("load", () => {
      m.addSource("limite", { type: "geojson", data: `/geo/limite.json?v=4&${consultaAtual.current}`, promoteId: "id" });
      m.addSource("areas", { type: "vector", tiles: [`${location.origin}/tiles/areas/{z}/{x}/{y}.mvt?${consultaAtual.current}`], minzoom: 8, maxzoom: 15, promoteId: { areas: "area_id" } });
      m.addSource("estacoes", { type: "geojson", data: `/geo/estacoes.json?v=4&${consultaAtual.current}`, promoteId: "id" });
      m.addSource("celulas", { type: "geojson", data: `/geo/celulas.json?v=4&${consultaAtual.current}`, promoteId: "id" });
      m.addLayer({ id: "limite-sem-dados", type: "fill", source: "limite", paint: { "fill-color": "#7b8794", "fill-opacity": ["case", ["boolean", ["feature-state", "sem"], false], 0.28, 0] } });
      m.addSource("municipios", { type: "geojson", data: "/geo/municipios.json?v=2", promoteId: "id" });
      m.addLayer({ id: "municipios", type: "fill", source: "municipios", layout: { visibility: "none" }, paint: { "fill-opacity": 0.78, "fill-outline-color": "#ffffff" } });
      m.addLayer({ id: "areas", type: "fill", source: "areas", "source-layer": "areas", layout: { visibility: "none" }, paint: { "fill-opacity": 0.72, "fill-outline-color": "#ffffff" } });
      const tela = document.createElement("canvas"); tela.width = tela.height = 10;
      const ctx = tela.getContext("2d")!; ctx.strokeStyle = "#4a5f7a"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(10, 0); ctx.moveTo(-2, 2); ctx.lineTo(2, -2); ctx.moveTo(8, 12); ctx.lineTo(12, 8); ctx.stroke();
      m.addImage("hachura", ctx.getImageData(0, 0, 10, 10));
      m.addSource("sem-area", { type: "geojson", data: `/geo/sem_area.json?v=4&${consultaAtual.current}` });
      m.addLayer({ id: "sem-area", type: "fill", source: "sem-area", layout: { visibility: "none" }, paint: { "fill-pattern": "hachura", "fill-opacity": 0.55 } });
      m.addLayer({ id: "celulas", type: "fill", source: "celulas", layout: { visibility: "none" }, paint: { "fill-opacity": 0.68, "fill-outline-color": "#ffffff" } });
      m.addSource("grade", { type: "vector", tiles: [`${location.origin}/tiles/grade/{z}/{x}/{y}.mvt?${consultaAtual.current}`], minzoom: 7, maxzoom: 15, promoteId: { grade: "id" } });
      m.addLayer({ id: "grade", type: "fill", source: "grade", "source-layer": "grade", layout: { visibility: "none" }, paint: { "fill-opacity": 0.78, "fill-outline-color": "rgba(255,255,255,0.28)" } });
      m.addSource("distritos", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" });
      m.addSource("bairros", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" });
      for (const [fonte, id] of [["bairros", "uni-bairros"], ["distritos", "uni-distritos"]]) {
        m.addLayer({ id, type: "fill", source: fonte, layout: { visibility: "none" }, paint: { "fill-opacity": 0.82 } });
        m.addLayer({ id: `${id}-linha`, type: "line", source: fonte, layout: { visibility: "none" }, paint: {
          "line-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#ffffff"],
          "line-width": ["case", ["boolean", ["feature-state", "s"], false], 3, 1] } });
        m.on("mouseenter", id, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", id, () => (m.getCanvas().style.cursor = ""));
        m.on("click", id, (e) => {
          if (pontoEm(m, e.point)) return;
          const f = e.features?.[0];
          if (!f) return;
          const u = respUniAtual.current?.unidades.find((x) => String(x.id) === String(f.id));
          if (id === "uni-distritos") { fecharPopup(); setDistrito({ id: Number(f.id), nome: String((f.properties as any).nome) }); return; }
          setDestaque(Number(f.id));
          const el = document.createElement("div");
          const titulo = document.createElement("strong"); titulo.textContent = String((f.properties as any).nome);
          const valor = document.createElement("div"); valor.textContent = u?.valor == null ? "Sem dado" : `${num(u.valor)} ${respUniAtual.current?.unidade ?? ""}`;
          const dist = document.createElement("small"); dist.textContent = String((f.properties as any).distrito);
          el.append(titulo, valor, dist);
          fecharPopup();
          const novo = new maplibregl.Popup({ maxWidth: "240px", closeOnClick: false });
          novo.on("close", () => { if (popup.current === novo) { popup.current = null; setDestaque(null); } });
          popup.current = novo;
          novo.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
        });
      }
      adicionarDestaqueDistrito(m, "distritos");
      adicionarRotulosBairros(m, "distritos-rotulo");
      m.addLayer({ id: "areas-sem-agua", type: "line", source: "areas", "source-layer": "areas", layout: { visibility: "none" }, paint: { "line-color": "#4a0d0a", "line-width": 1.4, "line-opacity": ["case", ["boolean", ["feature-state", "z"], false], 1, 0] } });
      m.addLayer({ id: "limite", type: "line", source: "limite", paint: { "line-color": ["case", ["boolean", ["get", "recife"], false], "#05234b", "#6b7b8f"], "line-width": ["case", ["boolean", ["get", "recife"], false], 3, 0.8] } });
      m.addLayer({ id: "estacoes", type: "circle", source: "estacoes", layout: { visibility: "none" }, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 5, 13, 13], "circle-stroke-color": "#05234b", "circle-stroke-width": 1 } });
      for (const l of CAMADAS_MAPA) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
        m.on("click", l, (e) => {
          if (pontoEm(m, e.point)) return;
          const f = e.features?.[0];
          if (!f) return;
          if (l === "grade" && m.queryRenderedFeatures(e.point, { layers: ["estacoes"] }).length) return;
          const idFeicao = String(f.id ?? (f.properties as any).area_id ?? (f.properties as any).id);
          const dadosDia = respAtual.current;
          const v = l === "estacoes" && dadosDia?.estacoes ? dadosDia.estacoes[idFeicao] : dadosDia?.valores[idFeicao];
          const estado = { p: !!dadosDia?.pendentes && idFeicao in dadosDia.pendentes, u: dadosDia?.pendentes?.[idFeicao] };
          const p: any = f.properties;
          const nomeItem = l === "grade" ? nomeHexagono(f.id ?? p.id) : p.area_nome ?? p.nome ?? p.id;
          if (l === "municipios") setSel(null);
          else setSel({ tipo: l === "estacoes" ? "estacao" : l === "celulas" ? "celula" : l === "grade" ? "grade" : "area", id: String(f.id ?? p.area_id ?? p.id), nome: nomeItem });
          const el = document.createElement("div");
          const t = document.createElement("strong"); t.textContent = nomeItem;
          const det = camadaAtual.current === "abastecimento" ? dadosDia?.detalhe?.[idFeicao] : null;
          const d = document.createElement("div"); d.textContent = det ? `${NIVEIS[det.nivel].nome} · ${num(det.h)} h/dia` : estado.p ? `Calendário não publicado${estado.u != null ? ` · último regime ${num(estado.u)} h/dia` : ""}` : v === null || v === undefined ? "Sem dados no período" : camadaAtual.current === "abastecimento" && v === 0 ? "Sem água (0 h)" : `${num(v)} ${CAMADAS[camadaAtual.current].un} ${camadaAtual.current === "chuva" ? "em" : "de média em"} ${periodoAtual.current} dias`;
          el.append(t, d);
          const origem = camadaAtual.current === "chuva" && l !== "estacoes" ? dadosDia?.origens?.[idFeicao] : null;
          if (origem) { const x = document.createElement("small"); x.textContent = origem === "apac" ? "Origem: estações APAC" : origem === "modelo" ? "Origem: Open-Meteo" : "Origem: estações APAC e Open-Meteo"; el.append(x); }
          if (camadaAtual.current !== "abastecimento" && diaAtual.current) {
            const datas = document.createElement("small");
            datas.textContent = intervalo(diaAtual.current, periodoAtual.current);
            el.append(datas);
          }
          if (det) { const x = document.createElement("small"); x.textContent = `${num(det.dias_sem, 0)} de ${num(det.dias, 0)} dias sem água · até ${num(det.seq_sem, 0)} seguidos`; el.append(x); }
          if (p.bairros) { const b = document.createElement("small"); b.textContent = p.bairros; el.append(b); }
          fecharPopup();
          const novo = new maplibregl.Popup({ maxWidth: "260px", closeOnClick: false });
          novo.on("close", () => { if (popup.current === novo) voltarAoGeral(); });
          popup.current = novo;
          novo.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
        });
      }
      adicionarPontos(m);
      for (const l of CAMADAS_PONTOS) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
      }
      m.on("click", (e) => {
        const alvoPonto = pontoEm(m, e.point);
        if (alvoPonto) {
          if ((alvoPonto.properties as any).cluster) abrirGrupo(m, alvoPonto).catch(() => {});
          else abrirPonto(m, alvoPonto);
          return;
        }
        const visiveis = [...CAMADAS_MAPA, ...CAMADAS_UNIDADE].filter((l) => m.getLayoutProperty(l, "visibility") === "visible");
        if (!m.queryRenderedFeatures(e.point, { layers: visiveis }).length) {
          voltarAoGeral();
          if (modoAtual.current && distritoAtual.current) setDistrito(null);
        }
      });
      m.on("moveend", () => {
        if (m.getZoom() < 11) { setViewBounds(""); return; }
        const b = m.getBounds();
        setViewBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((v) => v.toFixed(4)).join(","));
      });
      setPronto(true);
    });
    const ajuste = new ResizeObserver(() => m.resize());
    ajuste.observe(alvo.current!);
    return () => { ajuste.disconnect(); m.remove(); };
  }, []);

  useEffect(() => {
    if (!pronto || !modoUnidades || geoPronto) return;
    const m = mapa.current!;
    Promise.all([api<any>("/geo/distritos.json"), api<any>("/geo/bairros.json")]).then(([d, b]) => {
      if (!m.style) return;
      (m.getSource("distritos") as maplibregl.GeoJSONSource).setData(d);
      (m.getSource("bairros") as maplibregl.GeoJSONSource).setData(b);
      geoUnidades.current = { distritos: d.features, bairros: b.features };
      setGeoPronto(true);
    }).catch((e) => setErro(e.message));
  }, [pronto, modoUnidades, geoPronto]);

  useEffect(() => {
    if (!pronto || !modoUnidades || !dia || !geoPronto) { setRespUni(null); respUniAtual.current = null; return; }
    let vivo = true;
    setCarregandoUni(true);
    const nivel = distrito ? `nivel=bairro&distrito=${distrito.id}` : soBairros ? "nivel=bairro" : "nivel=distrito";
    const t = setTimeout(async () => {
      try {
        const r = await api<RespUnidades>(`/api/v1/unidades/${camada}/${dia}?dias=${periodo}&${nivel}`);
        if (!vivo) return;
        if (distrito && !r.unidades.length) { setDistrito(null); return; }
        respUniAtual.current = r;
        pintarUnidades(r);
        setRespUni(r); setErro("");
      } catch (e: any) { if (vivo) setErro(e.message); } finally { if (vivo) setCarregandoUni(false); }
    }, 90);
    return () => { vivo = false; clearTimeout(t); };
  }, [pronto, modoUnidades, soBairros, geoPronto, camada, dia, periodo, distrito?.id]);

  function pintarUnidades(r: RespUnidades) {
    const m = mapa.current!;
    const fonte = r.nivel === "bairro" ? "bairros" : "distritos";
    const valores = new Map(r.unidades.map((u) => [String(u.id), u.valor === null ? null : Number(u.valor)]));
    for (const f of geoUnidades.current[fonte]) m.setFeatureState({ source: fonte, id: f.id }, { v: valores.get(String(f.id)) ?? null });
    m.setPaintProperty(r.nivel === "bairro" ? "uni-bairros" : "uni-distritos", "fill-color", corUnidade(camada, periodo));
  }

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    const aberto = modoUnidades && !!distrito;
    const filtro: any = distrito ? ["==", ["get", "distrito_id"], distrito.id] : null;
    m.setLayoutProperty("uni-distritos", "visibility", modoUnidades && !soBairros ? "visible" : "none");
    m.setLayoutProperty("uni-distritos-linha", "visibility", modoUnidades ? "visible" : "none");
    atualizarDestaqueDistrito(m, "uni-distritos", modoUnidades, aberto ? distrito!.id : null);
    m.setLayoutProperty("uni-bairros", "visibility", aberto || soBairros ? "visible" : "none");
    m.setLayoutProperty("uni-bairros-linha", "visibility", aberto || soBairros ? "visible" : "none");
    m.setFilter("uni-bairros", filtro);
    m.setFilter("uni-bairros-linha", filtro);
    mostrarRotulosBairros(m, aberto || soBairros ? "todos" : modoUnidades ? "nenhum" : "zoom", filtro);
    m.setPaintProperty("uni-distritos-linha", "line-color", aberto || soBairros ? "#05234b" : "#ffffff");
    m.setPaintProperty("uni-distritos-linha", "line-width", aberto ? 1 : soBairros ? 1.6 : 1.5);
    if (respAtual.current) aplicar(respAtual.current);
    fecharPopup();
    setDestaque(null);
    if (!modoUnidades || !geoPronto) return;
    const limites = distrito ? limitesGeo(geoUnidades.current.bairros.filter((f) => f.properties.distrito_id === distrito.id)) : limitesTerritorio(territorio, municipios);
    if (limites) m.fitBounds(limites, { padding: m.getContainer().clientWidth < 640 ? 16 : { top: 72, bottom: 28, left: 230, right: 70 }, duration: 450, maxZoom: 14 });
  }, [pronto, modoUnidades, soBairros, distrito?.id, geoPronto]);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || !geoPronto) return;
    for (const f of geoUnidades.current.bairros) m.setFeatureState({ source: "bairros", id: f.id }, { s: String(f.id) === String(destaque) });
  }, [pronto, geoPronto, destaque]);

  function destacarUnidade(u: Unidade) {
    const m = mapa.current;
    setDestaque(u.id);
    const f = geoUnidades.current.bairros.find((x) => String(x.id) === String(u.id));
    const limites = f ? limitesGeo([f]) : null;
    if (m && limites) m.fitBounds(limites, { padding: 90, duration: 400, maxZoom: 15 });
  }

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    const ligados = { ovt: pontos.ovt && soRecife, edl: pontos.edl && soRecife };
    for (const tipo of ["ovt", "edl"] as TipoPonto[]) {
      mostrarPontos(m, tipo, ligados[tipo]);
      if (ligados[tipo] && !carregados.current[tipo]) {
        carregados.current[tipo] = true;
        api<any>(`/geo/${tipo === "ovt" ? "ovitrampas" : "edls"}.json`).then((g) => {
          if (!m.style) return;
          (m.getSource(tipo) as maplibregl.GeoJSONSource).setData(g);
          setTotalPontos((t) => ({ ...t, [tipo]: g.features.length }));
        }).catch((e) => { carregados.current[tipo] = false; setErro(e.message); });
      }
    }
    if (popup.current && centroPonto.current && !ligados.ovt && !ligados.edl) fecharPopup();
    desenharAcao(m, pontos.acao ? centroPonto.current : null);
  }, [pronto, pontos, soRecife]);

  useEffect(() => { if (!pode("sistema_ver")) return; api<any[]>("/api/v1/qualidade").then(setQualidade).catch(() => {}); }, []);
  useEffect(() => { fecharPopup(); }, [camada, dia, periodo, consulta]);
  useEffect(() => { setSel(null); }, [camada, consulta]);
  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    const fonteGeo = (id: string, url: string) => (m.getSource(id) as maplibregl.GeoJSONSource).setData(`${url}&${consulta}`);
    fonteGeo("limite", "/geo/limite.json?v=4");
    fonteGeo("estacoes", "/geo/estacoes.json?v=4");
    fonteGeo("celulas", "/geo/celulas.json?v=4");
    fonteGeo("sem-area", "/geo/sem_area.json?v=4");
    (m.getSource("areas") as maplibregl.VectorTileSource).setTiles([`${location.origin}/tiles/areas/{z}/{x}/{y}.mvt?${consulta}`]);
    (m.getSource("grade") as maplibregl.VectorTileSource).setTiles([`${location.origin}/tiles/grade/{z}/{x}/{y}.mvt?${consulta}`]);
  }, [pronto, consulta]);
  useEffect(() => {
    if (pronto && mapa.current && municipios.length) enquadrarTerritorio(mapa.current, consulta, limitesTerritorio(territorio, municipios));
  }, [pronto, consulta, municipios]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { voltarAoGeral(); if (modoAtual.current && distritoAtual.current) setDistrito(null); } };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, []);

  useEffect(() => {
    if (!pronto || !dia) return;
    let vivo = true;
    if (camada === "abastecimento") {
      const k = `${dia}/${periodo}/${consulta}`;
      const t = setTimeout(async () => {
        try {
          const j = cacheJanela.current.get(k) ?? await api<any>(`/api/v1/abastecimento/janela?ate=${dia}&dias=${periodo}&${consulta}`);
          cacheJanela.current.set(k, j);
          if (!vivo) return;
          const r: RespMapa = { ...j, valores: Object.fromEntries(Object.entries<any>(j.detalhe).map(([id, x]) => [id, Number(x.nivel)])) };
          aplicar(r);
          setResp(r); setErro("");
        } catch (e: any) { if (vivo) setErro(e.message); }
      }, cacheJanela.current.has(k) ? 0 : 90);
      return () => { vivo = false; clearTimeout(t); };
    }
    const bbox = viewBounds ? `&bbox=${encodeURIComponent(viewBounds)}` : "";
    const sufixo = `?dias=${periodo}&${consulta}${bbox}`;
    const chave = `${camada}/${dia}${sufixo}`;
    const t = setTimeout(async () => {
      try {
        const bruto = (viewBounds ? undefined : cache.current.get(chave)) ?? (await api<RespMapa>(`/api/v1/mapa/${chave}`));
        if (!viewBounds) cache.current.set(chave, bruto);
        // Com o mapa aproximado, a API não calcula a cobertura. Isso não significa falta de dados.
        const r: RespMapa = viewBounds ? { ...bruto, com_dados: undefined } : bruto;
        if (!vivo) return;
        aplicar(r);
        setResp(r); setErro("");
        if (!viewBounds) for (const n of [-1, 1]) {
          const d = somaDias(dia, n), k = `${camada}/${d}${sufixo}`;
          if (!cache.current.has(k) && meta && d >= meta.min && d <= meta.max) api<RespMapa>(`/api/v1/mapa/${k}`).then((x) => cache.current.set(k, x)).catch(() => {});
        }
      } catch (e: any) { if (vivo) setErro(e.message); }
    }, cache.current.has(chave) ? 0 : 90);
    return () => { vivo = false; clearTimeout(t); };
  }, [pronto, camada, dia, periodo, consulta, viewBounds]);

  function aplicar(r: RespMapa) {
    const m = mapa.current!;
    respAtual.current = r;
    const fonte = SRC[r.entidade];
    const camadaFonte = (f: string) => (f === "areas" || f === "grade" ? f : undefined);
    const pendentes = r.pendentes ?? {};
    const atuais = new Map<string, Set<string>>([[fonte, new Set([...Object.keys(r.valores), ...Object.keys(pendentes)])]]);
    if (r.estacoes && fonte !== "estacoes") atuais.set("estacoes", new Set(Object.keys(r.estacoes)));
    for (const [f, ids] of aplicado.current) for (const id of ids) {
      if (!atuais.get(f)?.has(id)) m.setFeatureState({ source: f, sourceLayer: camadaFonte(f), id }, { v: null, p: false, u: null, z: false });
    }
    for (const id of Object.keys(r.valores)) m.setFeatureState({ source: fonte, sourceLayer: camadaFonte(fonte), id }, { v: r.valores[id], p: false, u: null, z: r.detalhe?.[id]?.nivel === 4 });
    for (const id of Object.keys(pendentes)) m.setFeatureState({ source: fonte, sourceLayer: camadaFonte(fonte), id }, { v: null, p: true, u: pendentes[id], z: false });
    if (r.estacoes && fonte !== "estacoes") for (const id of Object.keys(r.estacoes)) m.setFeatureState({ source: "estacoes", id }, { v: r.estacoes[id], p: false, u: null });
    aplicado.current = [...atuais].map(([f, ids]) => [f, [...ids]]);
    const hex = !modoAtual.current;
    for (const l of CAMADAS_MAPA) m.setLayoutProperty(l, "visibility", hex && (l === fonte || (l === "estacoes" && !!r.estacoes)) ? "visible" : "none");
    m.setLayoutProperty("sem-area", "visibility", hex && fonte === "areas" ? "visible" : "none");
    const comDados = new Set(r.com_dados ?? []);
    for (const id of idsTerritorio(territorio, municipios)) m.setFeatureState({ source: "limite", id }, { sem: !!r.com_dados && !comDados.has(id) });
    m.setLayoutProperty("areas-sem-agua", "visibility", hex && fonte === "areas" ? "visible" : "none");
    m.setPaintProperty(fonte, fonte === "estacoes" ? "circle-color" : "fill-color", cor(camada, periodo));
    if (r.estacoes) m.setPaintProperty("estacoes", "circle-color", cor(camada, periodo));
  }

  useEffect(() => {
    if (!dia) return;
    const t = setTimeout(() => api(`/api/v1/cidade?de=${somaDias(dia, -89)}&ate=${somaDias(dia, 15)}&${consulta}`).then(setResumo).catch(() => {}), 220);
    return () => clearTimeout(t);
  }, [dia, consulta]);

  const atual = useMemo(() => resumo.find((x) => x.data === dia), [resumo, dia]);
  const antes = useMemo(() => (dia ? resumo.find((x) => x.data === somaDias(dia, -7)) : undefined), [resumo, dia]);
  const chuvaPeriodo = useMemo(() => {
    if (!dia) return null;
    const janela = resumo.filter((x) => x.data <= dia && x.data > somaDias(dia, -periodo) && x.chuva_mm !== null);
    return janela.length === periodo ? janela.reduce((t, x) => t + Number(x.chuva_mm), 0) : null;
  }, [resumo, dia, periodo]);
  const tempPeriodo = useMemo(() => {
    if (!dia) return null;
    const janela = resumo.filter((x) => x.data <= dia && x.data > somaDias(dia, -periodo) && x.tmed_c !== null);
    return janela.length >= Math.ceil(periodo * 0.7) ? janela.reduce((t, x) => t + Number(x.tmed_c), 0) / janela.length : null;
  }, [resumo, dia, periodo]);
  const variacao = (campo: string, un: string) => {
    if (atual?.[campo] == null || antes?.[campo] == null) return "sem comparação";
    const d = Number(atual[campo]) - Number(antes[campo]);
    return `${d > 0 ? "▲ +" : d < 0 ? "▼ −" : "= "}${num(Math.abs(d))} ${un} em 7 dias`;
  };
  const niveis = camada === "abastecimento" ? resp?.resumo ?? [] : [];
  // Tendência a estocar: dias sem água (Intermitente e Crítico). Pouca água ainda recebe água todo dia.
  const emRisco = niveis.filter((n) => n.nivel >= 3);
  const criticas = niveis.find((n) => n.nivel === 4)?.areas ?? 0;
  const periodoAbast = `nos últimos ${periodo} dias`;
  const manchete = camada === "abastecimento"
    ? { valor: resp?.areas ? `${num(emRisco.reduce((t, n) => t + Number(n.pct), 0))}%` : "—", rotulo: "dos imóveis com dias sem água programada", apoio: resp?.areas ? `${num(emRisco.reduce((t, n) => t + n.areas, 0), 0)} de ${num(resp.areas, 0)} áreas · ${num(criticas, 0)} com 3+ dias seguidos sem água · ${periodoAbast}` : "sem calendário publicado neste período" }
    : camada === "chuva"
      ? { valor: chuvaPeriodo == null ? "—" : `${num(chuvaPeriodo)} mm`, rotulo: `de chuva acumulada em ${periodo} dias`, apoio: dia ? intervalo(dia, periodo) : "" }
      : { valor: tempPeriodo == null ? "—" : `${num(tempPeriodo)} °C`, rotulo: `de média em ${periodo} dias`, apoio: dia ? intervalo(dia, periodo) : "" };
  const campoGrafico = camada === "chuva" ? "chuva_mm" : camada === "temperatura" ? "tmed_c" : "horas_agua";
  const unidadeGrafico = camada === "chuva" ? "mm" : camada === "temperatura" ? "°C" : "h/dia";
  const semDados = municipios.filter((x) => idsTerritorio(territorio, municipios).includes(x.ibge) && resp?.com_dados && !resp.com_dados.includes(x.ibge));
  const tituloGrafico = camada === "chuva" ? `Chuva diária em ${nomeTerritorio}`
    : camada === "temperatura" ? `Temperatura média diária em ${nomeTerritorio}` : `Água programada: ${variacao("horas_agua", "h/dia")}`;
  const linhasTabela = useMemo(() => resumo.filter((x) => x.data <= dia).slice(-14).reverse(), [resumo, dia]);
  const textoGrafico = `${tituloGrafico}. Valor em ${dataBR(dia)}: ${num(atual?.[campoGrafico])} ${unidadeGrafico}. A tabela a seguir traz os últimos 14 dias.`;

  useEffect(() => {
    if (!grafico.current || !resumo.length) return;
    const x = resumo.map((r) => Date.parse(`${r.data}T12:00:00Z`) / 1000);
    const campo = camada === "chuva" ? "chuva_mm" : camada === "temperatura" ? "tmed_c" : "horas_agua";
    const y = resumo.map((r) => (r[campo] === null ? null : Number(r[campo])));
    const css = getComputedStyle(document.documentElement);
    const linha = css.getPropertyValue("--destaque").trim();
    const alturaGrafico = camada === "abastecimento" ? (expandida ? 260 : 150) : expandida ? 320 : 200;
    const tituloY = camada === "chuva" ? "Chuva (mm/dia)" : camada === "temperatura" ? "Temperatura média (°C)" : "Horas/dia";
    const u = new uPlot({
      width: grafico.current.clientWidth, height: alturaGrafico, legend: { show: false }, cursor: CURSOR, padding: [6, 24, 0, 0],
      scales: { x: { time: true }, ...(camada === "abastecimento" ? { y: { range: [0, 24] as [number, number] } } : {}) },
      axes: eixosTempo(x, tituloY, "Data", camada === "abastecimento" ? [0, 12, 24] : undefined),
      series: [{}, camada === "chuva" ? { stroke: linha, fill: linha + "55", paths: uPlot.paths.bars!({ size: [0.8, 12] }) } : { stroke: linha, width: 2, spanGaps: false }],
    }, [x, y as any], grafico.current);
    const ro = new ResizeObserver(() => u.setSize({ width: grafico.current!.clientWidth, height: alturaGrafico }));
    ro.observe(grafico.current);
    return () => { ro.disconnect(); u.destroy(); };
  }, [resumo, camada, expandida, tema]);

  const c = CAMADAS[camada];

  return (
    <div class={`tela-mapa${expandida ? " expandida" : ""}`}>
      <div class="mapa-area">
        <div ref={alvo} class="mapa" role="application" aria-label={`Mapa de ${nomeTerritorio}`} />
        <BotaoExpandir />
        <div class="mapa-controles"><span>Período</span><SeletorPeriodo />{soRecife && <><div class="grupo-controle"><span>Visual</span><SeletorVisual /></div><SeletorPontos valor={pontos} total={totalPontos} onChange={(v) => setPontos(!v.ovt && !v.edl ? { ...v, acao: false } : v)} /></>}</div>
        {modoUnidades && distrito && <button type="button" class="mapa-voltar" aria-label="Voltar para todos os distritos" onClick={() => { setDistrito(null); }}><span aria-hidden="true">‹</span> Todos os distritos <b>· {distrito.nome}</b></button>}
        <div class="legenda">
          <span>{camada === "abastecimento" ? (modoUnidades ? `Horas de água por dia, ${periodo} dias` : "Tendência a estocar água") : camada === "chuva" ? `mm em ${periodo} dias` : `°C, média de ${periodo} dias`}</span>
          {camada === "abastecimento" && modoUnidades ? <ul class="classes">{[...CLASSES_HORAS].reverse().map(([, cor, nome]) => <li key={nome}><i style={{ background: cor }} />{nome}</li>)}</ul> : camada === "abastecimento" ? <ul class="classes">{[...NIVEIS].reverse().map((n) => <li key={n.nome}><i style={{ background: n.cor }} />{n.nome}</li>)}</ul> : <>
            <div class="barra-legenda" style={{ background: `linear-gradient(90deg, ${c.escala.map((e) => e[1]).join(",")})` }} />
            <div class="rotulos"><span>{escalaDe(camada, periodo)[0][0]}</span><span>{escalaDe(camada, periodo)[c.escala.length - 1][0]}</span></div>
            <small class="linha-legenda">escala contínua</small></>}
          <small class="linha-legenda"><i class="sem" /> sem dados</small>
          {resp?.entidade === "municipio" && <small class="linha-legenda">média por município</small>}
          {soRecife && pontos.ovt && <small class="linha-legenda"><i class="forma-ovt" /> ovitrampa, número = agrupadas</small>}
          {soRecife && pontos.edl && <LegendaEdl />}
          {camada === "abastecimento" && !modoUnidades && <small class="linha-legenda"><i class="pendente" /> calendário não publicado</small>}
          {camada === "abastecimento" && !modoUnidades && <small class="linha-legenda"><i class="hachura" /> fora das áreas da Compesa</small>}
        </div>
      </div>
      <aside class="painel" ref={painel} tabIndex={0} aria-label="Detalhes do mapa">
        <div class="painel-topo">
          <h1>{dataBR(dia)}<AjudaLink /></h1>
        </div>
        <p class={`selo ${resp?.status ?? ""}`}>{STATUS[resp?.status ?? "desconhecido"]}</p>
        {erro && <p class="alerta" role="alert">{erro}</p>}
        <section class="manchete" aria-live="polite">
          <strong>{manchete.valor}</strong><span>{manchete.rotulo}</span><small>{manchete.apoio}</small>
        </section>
        {semDados.length > 0 && <p class="aviso-cobertura">{semDados.length === 1 ? `${semDados[0].nome} ainda não tem` : `${semDados.length} municípios ainda não têm`} dados de {c.nome.toLowerCase()} neste período. Importe em Administração.</p>}
        {camada === "abastecimento" && niveis.length > 0 && <section class="dist" aria-label="Áreas por regularidade da água">
          <ul>{[...NIVEIS.keys()].reverse().map((i) => {
            const n = niveis.find((x) => x.nivel === i);
            return <li key={i}><i style={{ background: NIVEIS[i].cor }} /><span title={NIVEIS[i].regra}><b>{NIVEIS[i].nome}</b><small>{NIVEIS[i].regra}</small></span><em><u style={{ width: `${Number(n?.pct ?? 0)}%`, background: NIVEIS[i].cor }} /></em><strong>{num(n?.pct ?? 0)}%</strong><small>{num(n?.areas ?? 0, 0)} áreas</small></li>;
          })}</ul>
          <p class="sub">% das unidades atendidas (economias cadastradas pela Compesa, como casas, apartamentos e estabelecimentos). A relação com criadouros é uma hipótese e ainda precisa ser validada com as ovitrampas.</p>
        </section>}
        {modoUnidades && <PainelUnidades r={respUni} distrito={distrito} destaque={destaque} carregando={carregandoUni}
          onAbrir={(u) => setDistrito({ id: u.id, nome: u.nome })} onVoltar={() => setDistrito(null)} onDestacar={destacarUnidade} />}
        {sel && dia && <Serie key={sel.tipo} sel={sel} dia={dia} camada={camada} expandida={expandida} metricas={camada === "abastecimento" && sel.tipo === "area" ? resp?.detalhe?.[sel.id] : undefined} diasMetricas={periodo} onFechar={voltarAoGeral} />}
        <h2>{tituloGrafico}</h2>
        <div ref={grafico} class="grafico" role="img" aria-label={textoGrafico} />
        <details class="tabela-alt"><summary>Ver dados em tabela</summary>
          <table><caption class="sr-only">{c.nome} em {nomeTerritorio} nos últimos 14 dias</caption>
            <thead><tr><th scope="col">Data</th><th scope="col" class="n">{unidadeGrafico}</th></tr></thead>
            <tbody>{linhasTabela.map((l) => <tr key={l.data}><td>{dataBR(l.data)}</td><td class="n">{num(l[campoGrafico])}</td></tr>)}</tbody>
          </table>
        </details>
        <p class="fonte">Fonte: {resp?.fonte ?? "—"}</p>
        {qualidade.some((q) => q.status !== "ok") && <a class="aviso-qualidade" href="#qualidade">! {qualidade.filter((q) => q.status !== "ok").length} verificações de qualidade precisam de atenção</a>}
      </aside>
    </div>
  );
}
