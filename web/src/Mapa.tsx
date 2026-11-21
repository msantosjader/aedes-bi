import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { COR_PENDENTE, expressaoCor, NIVEIS } from "./abastecimento";
import { api, dataBR, num, somaDias, type MetaAnalise } from "./api";
import { useDia, useExpandida, usePeriodo, type Periodo } from "./estado";
import { enquadrarTerritorio, sincronizarVista, vistaInicial } from "./mapaBase";
import { consultaTerritorio, idsTerritorio, limitesTerritorio, rotuloTerritorio, useMunicipios, useTerritorio } from "./territorio";
import { useTema } from "./tema";
import BotaoExpandir from "./BotaoExpandir";
import { CURSOR, eixosTempo } from "./grafico";
import SeletorPeriodo from "./SeletorPeriodo";
import Serie, { type Selecao } from "./Serie";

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


  function fecharPopup() {
    const atual = popup.current;
    popup.current = null;
    atual?.remove();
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
      m.addLayer({ id: "areas-sem-agua", type: "line", source: "areas", "source-layer": "areas", layout: { visibility: "none" }, paint: { "line-color": "#4a0d0a", "line-width": 1.4, "line-opacity": ["case", ["boolean", ["feature-state", "z"], false], 1, 0] } });
      m.addLayer({ id: "limite", type: "line", source: "limite", paint: { "line-color": ["case", ["boolean", ["get", "recife"], false], "#05234b", "#6b7b8f"], "line-width": ["case", ["boolean", ["get", "recife"], false], 3, 0.8] } });
      m.addLayer({ id: "estacoes", type: "circle", source: "estacoes", layout: { visibility: "none" }, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 5, 13, 13], "circle-stroke-color": "#05234b", "circle-stroke-width": 1 } });
      for (const l of CAMADAS_MAPA) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
        m.on("click", l, (e) => {
          const f = e.features?.[0];
          if (!f) return;
          if (l === "grade" && m.queryRenderedFeatures(e.point, { layers: ["estacoes"] }).length) return;
          const idFeicao = String(f.id ?? (f.properties as any).area_id ?? (f.properties as any).id);
          const dadosDia = respAtual.current;
          const v = l === "estacoes" && dadosDia?.estacoes ? dadosDia.estacoes[idFeicao] : dadosDia?.valores[idFeicao];
          const estado = { p: !!dadosDia?.pendentes && idFeicao in dadosDia.pendentes, u: dadosDia?.pendentes?.[idFeicao] };
          const p: any = f.properties;
          if (l === "municipios") setSel(null);
          else setSel({ tipo: l === "estacoes" ? "estacao" : l === "celulas" ? "celula" : l === "grade" ? "grade" : "area", id: String(f.id ?? p.area_id ?? p.id), nome: p.area_nome ?? p.nome ?? p.id });
          const el = document.createElement("div");
          const t = document.createElement("strong"); t.textContent = p.area_nome ?? p.nome ?? p.id;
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
      m.on("click", (e) => {
        const visiveis = CAMADAS_MAPA.filter((l) => m.getLayoutProperty(l, "visibility") === "visible");
        if (!m.queryRenderedFeatures(e.point, { layers: visiveis }).length) voltarAoGeral();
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

  useEffect(() => { api<any[]>("/api/v1/qualidade").then(setQualidade).catch(() => {}); }, []);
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
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") voltarAoGeral(); };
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
        const r = (viewBounds ? undefined : cache.current.get(chave)) ?? (await api<RespMapa>(`/api/v1/mapa/${chave}`));
        if (!viewBounds) cache.current.set(chave, r);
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
    for (const l of CAMADAS_MAPA) m.setLayoutProperty(l, "visibility", l === fonte || (l === "estacoes" && !!r.estacoes) ? "visible" : "none");
    m.setLayoutProperty("sem-area", "visibility", fonte === "areas" ? "visible" : "none");
    const comDados = new Set(r.com_dados ?? []);
    for (const id of idsTerritorio(territorio, municipios)) m.setFeatureState({ source: "limite", id }, { sem: !comDados.has(id) });
    m.setLayoutProperty("areas-sem-agua", "visibility", fonte === "areas" ? "visible" : "none");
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
  const emRisco = niveis.filter((n) => n.nivel >= 2);
  const criticas = niveis.find((n) => n.nivel === 4)?.areas ?? 0;
  const periodoAbast = `nos últimos ${periodo} dias`;
  const manchete = camada === "abastecimento"
    ? { valor: resp?.areas ? `${num(emRisco.reduce((t, n) => t + n.areas, 0), 0)} de ${num(resp.areas, 0)}` : "—", rotulo: "áreas com tendência a estocar água", apoio: resp?.areas ? `${num(emRisco.reduce((t, n) => t + Number(n.pct), 0))}% das economias · ${num(criticas, 0)} com 3+ dias seguidos sem água · ${periodoAbast}` : "sem calendário publicado neste período" }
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
        <div class="mapa-controles"><span>Período</span><SeletorPeriodo /></div>
        <div class="legenda">
          <span>{camada === "abastecimento" ? "Tendência a estocar água" : camada === "chuva" ? `mm em ${periodo} dias` : `°C, média de ${periodo} dias`}</span>
          {camada === "abastecimento" ? <ul class="classes">{[...NIVEIS].reverse().map((n) => <li key={n.nome}><i style={{ background: n.cor }} />{n.nome}</li>)}</ul> : <>
            <div class="barra-legenda" style={{ background: `linear-gradient(90deg, ${c.escala.map((e) => e[1]).join(",")})` }} />
            <div class="rotulos"><span>{escalaDe(camada, periodo)[0][0]}</span><span>{escalaDe(camada, periodo)[c.escala.length - 1][0]}</span></div>
            <small class="linha-legenda">escala contínua</small></>}
          <small class="linha-legenda"><i class="sem" /> sem dados</small>
          {resp?.entidade === "municipio" && <small class="linha-legenda">média por município</small>}
          {camada === "abastecimento" && <small class="linha-legenda"><i class="pendente" /> calendário não publicado</small>}
          {camada === "abastecimento" && <small class="linha-legenda"><i class="hachura" /> fora das áreas da Compesa</small>}
        </div>
      </div>
      <aside class="painel" ref={painel}>
        <div class="painel-topo">
          <h1>{dataBR(dia)}</h1>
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
          <p class="sub">% das economias. A relação com criadouros é uma hipótese e ainda precisa ser validada com as ovitrampas.</p>
        </section>}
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
