import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { api, dataBR, dataHora, difDias, num, somaDias } from "./api";
import Epi from "./Epi";
import { eixosTempo } from "./grafico";
import Serie, { type Selecao } from "./Serie";

type Camada = "chuva" | "temperatura" | "compesa";
type RespMapa = { estacoes?: Record<string, number>; entidade: "estacao" | "celula" | "area" | "grade"; fonte: string; status: string; valores: Record<string, number>; pendentes?: Record<string, number | null>; conferencia?: Record<string, "confirma" | "contradiz"> };

const CAMADAS: Record<Camada, { nome: string; un: string; escala: [number, string][]; classes?: [string, string][] }> = {
  chuva: { nome: "Chuva", un: "mm", escala: [[0, "#e6f3ff"], [5, "#8ccbff"], [20, "#0587ff"], [50, "#054173"], [100, "#05234b"]] },
  temperatura: { nome: "Temperatura", un: "°C", escala: [[22, "#ffe9a8"], [25, "#ffc20e"], [28, "#f2762e"], [30, "#e02b2b"], [33, "#8e1620"]] },
  compesa: { nome: "Compesa", un: "h com água", escala: [[0, "#c2261f"], [0.001, "#d3eeeb"], [3.001, "#7fcac4"], [12.001, "#2b9a94"], [23.9, "#05565a"]],
    classes: [["#c2261f", "0 h (sem água)"], ["#d3eeeb", "até 3 h"], ["#7fcac4", "até 12 h"], ["#2b9a94", "mais de 12 h"], ["#05565a", "24 h"]] },
};
const STATUS: Record<string, string> = { consolidado: "Consolidado", provisorio: "Provisório", previsto: "Previsão", desconhecido: "Sem dados" };
const SRC = { estacao: "estacoes", celula: "celulas", area: "areas", grade: "grade" } as const;
const CAMADAS_MAPA = ["areas", "estacoes", "celulas", "grade"];

const COR_PENDENTE = "#8b5cf6";
const cor = (c: Camada): any => ["case", ["boolean", ["feature-state", "p"], false], COR_PENDENTE, ["==", ["feature-state", "v"], null], "#9aa6b5",
  c === "compesa" ? ["step", ["to-number", ["feature-state", "v"]], "#c2261f", 0.001, "#d3eeeb", 3.001, "#7fcac4", 12.001, "#2b9a94", 23.9, "#05565a"]
    : ["interpolate", ["linear"], ["to-number", ["feature-state", "v"]], ...CAMADAS[c].escala.flat()]];

export default function Mapa() {
  const alvo = useRef<HTMLDivElement>(null);
  const grafico = useRef<HTMLDivElement>(null);
  const mapa = useRef<MLMap | null>(null);
  const cache = useRef(new Map<string, RespMapa>());
  const aplicado = useRef<[string, string[]][]>([]);
  const [pronto, setPronto] = useState(false);
  const [meta, setMeta] = useState<any>(null);
  const [camada, setCamada] = useState<Camada>("chuva");
  const popup = useRef<maplibregl.Popup | null>(null);
  const painel = useRef<HTMLElement>(null);
  const respAtual = useRef<RespMapa | null>(null);
  const camadaAtual = useRef<Camada>("chuva");
  camadaAtual.current = camada;
  const [dia, setDia] = useState<string>("");
  const [resp, setResp] = useState<RespMapa | null>(null);
  const [resumo, setResumo] = useState<any[]>([]);
  const [janela, setJanela] = useState(90);
  const [sel, setSel] = useState<Selecao | null>(null);
  const [qualidade, setQualidade] = useState<any[]>([]);
  const [expandida, setExpandida] = useState(() => { try { return localStorage.getItem("aedes.painel") === "expandido"; } catch { return false; } });
  const [erro, setErro] = useState("");

  useEffect(() => { api("/api/v1/meta").then((m) => { setMeta(m); setDia(m.hoje); }).catch((e) => setErro(e.message)); }, []);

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
      center: [-34.92, -8.05], zoom: 10.6, minZoom: 3, attributionControl: { compact: true },
    });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      m.addSource("limite", { type: "geojson", data: "/geo/limite.json?v=3" });
      m.addSource("areas", { type: "vector", tiles: [`${location.origin}/tiles/areas/{z}/{x}/{y}.mvt`], minzoom: 8, maxzoom: 15, promoteId: { areas: "area_id" } });
      m.addSource("estacoes", { type: "geojson", data: "/geo/estacoes.json?v=3", promoteId: "id" });
      m.addSource("celulas", { type: "geojson", data: "/geo/celulas.json?v=3", promoteId: "id" });
      m.addLayer({ id: "areas", type: "fill", source: "areas", "source-layer": "areas", layout: { visibility: "none" }, paint: { "fill-opacity": 0.72, "fill-outline-color": "#ffffff" } });
      const tela = document.createElement("canvas"); tela.width = tela.height = 10;
      const ctx = tela.getContext("2d")!; ctx.strokeStyle = "#4a5f7a"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(10, 0); ctx.moveTo(-2, 2); ctx.lineTo(2, -2); ctx.moveTo(8, 12); ctx.lineTo(12, 8); ctx.stroke();
      m.addImage("hachura", ctx.getImageData(0, 0, 10, 10));
      m.addSource("sem-area", { type: "geojson", data: "/geo/sem_area.json?v=3" });
      m.addLayer({ id: "sem-area", type: "fill", source: "sem-area", layout: { visibility: "none" }, paint: { "fill-pattern": "hachura", "fill-opacity": 0.55 } });
      m.addLayer({ id: "celulas", type: "fill", source: "celulas", layout: { visibility: "none" }, paint: { "fill-opacity": 0.68, "fill-outline-color": "#ffffff" } });
      m.addSource("grade", { type: "geojson", data: "/geo/grade.json?v=1", promoteId: "id" });
      m.addLayer({ id: "grade", type: "fill", source: "grade", layout: { visibility: "none" }, paint: { "fill-opacity": 0.78, "fill-outline-color": "rgba(255,255,255,0.28)" } });
      m.addLayer({ id: "areas-sem-agua", type: "line", source: "areas", "source-layer": "areas", layout: { visibility: "none" }, paint: { "line-color": "#4a0d0a", "line-width": 1.4, "line-opacity": ["case", ["==", ["feature-state", "v"], 0], 1, 0] } });
      m.addLayer({ id: "areas-contradiz", type: "line", source: "areas", "source-layer": "areas", layout: { visibility: "none" }, paint: { "line-color": "#d946ef", "line-width": 2.5, "line-opacity": ["case", ["boolean", ["feature-state", "c"], false], 1, 0] } });
      m.addLayer({ id: "limite", type: "line", source: "limite", paint: { "line-color": "#05234b", "line-width": 2 } });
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
          setSel({ tipo: l === "estacoes" ? "estacao" : l === "celulas" ? "celula" : l === "grade" ? "grade" : "area", id: String(f.id ?? p.area_id ?? p.id), nome: p.area_nome ?? p.nome ?? p.id });
          const el = document.createElement("div");
          const t = document.createElement("strong"); t.textContent = p.area_nome ?? p.nome ?? p.id;
          const d = document.createElement("div"); d.textContent = estado.p ? `Calendário não publicado${estado.u != null ? ` · último regime ${num(estado.u)} h/dia` : ""}` : v === null || v === undefined ? "Sem dados neste dia" : camadaAtual.current === "compesa" && v === 0 ? "Sem água (0 h)" : `${num(v)} ${CAMADAS[camadaAtual.current].un}`;
          el.append(t, d);
          if (camadaAtual.current === "compesa") {
            const conf = dadosDia?.conferencia?.[idFeicao], r = document.createElement("small");
            r.textContent = conf === "confirma" ? "Relatório da Compesa confirma o mês" : conf === "contradiz" ? "Relatório da Compesa contradiz o calendário" : "Relatório do mês ainda não disponível";
            el.append(r);
          }
          if (p.bairros) { const b = document.createElement("small"); b.textContent = p.bairros; el.append(b); }
          fecharPopup();
          const novo = new maplibregl.Popup({ maxWidth: "260px", closeOnClick: false });
          novo.on("close", () => { if (popup.current === novo) voltarAoGeral(); });
          popup.current = novo;
          novo.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
          painel.current?.scrollTo({ top: 0 });
        });
      }
      m.on("click", (e) => {
        const visiveis = CAMADAS_MAPA.filter((l) => m.getLayoutProperty(l, "visibility") === "visible");
        if (!m.queryRenderedFeatures(e.point, { layers: visiveis }).length) voltarAoGeral();
      });
      setPronto(true);
    });
    const ajuste = new ResizeObserver(() => m.resize());
    ajuste.observe(alvo.current!);
    return () => { ajuste.disconnect(); m.remove(); };
  }, []);

  useEffect(() => { api<any[]>("/api/v1/qualidade").then(setQualidade).catch(() => {}); }, []);
  useEffect(() => { fecharPopup(); }, [camada, dia]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") voltarAoGeral(); };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, []);
  useEffect(() => { try { localStorage.setItem("aedes.painel", expandida ? "expandido" : "normal"); } catch { /* preferência opcional */ } }, [expandida]);

  useEffect(() => {
    if (!pronto || !dia) return;
    let vivo = true;
    const chave = `${camada}/${dia}`;
    const t = setTimeout(async () => {
      try {
        const r = cache.current.get(chave) ?? (await api<RespMapa>(`/api/v1/mapa/${chave}`));
        cache.current.set(chave, r);
        if (!vivo) return;
        aplicar(r);
        setResp(r); setErro("");
        for (const n of [-1, 1]) {
          const d = somaDias(dia, n), k = `${camada}/${d}`;
          if (!cache.current.has(k) && meta && d >= meta.min && d <= meta.max) api<RespMapa>(`/api/v1/mapa/${k}`).then((x) => cache.current.set(k, x)).catch(() => {});
        }
      } catch (e: any) { if (vivo) setErro(e.message); }
    }, cache.current.has(chave) ? 0 : 90);
    return () => { vivo = false; clearTimeout(t); };
  }, [pronto, camada, dia]);

  function aplicar(r: RespMapa) {
    const m = mapa.current!;
    respAtual.current = r;
    const fonte = SRC[r.entidade];
    const camadaFonte = (f: string) => (f === "areas" ? "areas" : undefined);
    const pendentes = r.pendentes ?? {};
    const atuais = new Map<string, Set<string>>([[fonte, new Set([...Object.keys(r.valores), ...Object.keys(pendentes)])]]);
    if (r.estacoes && fonte !== "estacoes") atuais.set("estacoes", new Set(Object.keys(r.estacoes)));
    for (const [f, ids] of aplicado.current) for (const id of ids) {
      if (!atuais.get(f)?.has(id)) m.setFeatureState({ source: f, sourceLayer: camadaFonte(f), id }, { v: null, p: false, u: null, c: false });
    }
    for (const id of Object.keys(r.valores)) m.setFeatureState({ source: fonte, sourceLayer: camadaFonte(fonte), id }, { v: r.valores[id], p: false, u: null, c: r.conferencia?.[id] === "contradiz" });
    for (const id of Object.keys(pendentes)) m.setFeatureState({ source: fonte, sourceLayer: camadaFonte(fonte), id }, { v: null, p: true, u: pendentes[id], c: r.conferencia?.[id] === "contradiz" });
    if (r.estacoes && fonte !== "estacoes") for (const id of Object.keys(r.estacoes)) m.setFeatureState({ source: "estacoes", id }, { v: r.estacoes[id], p: false, u: null, c: false });
    aplicado.current = [...atuais].map(([f, ids]) => [f, [...ids]]);
    for (const l of CAMADAS_MAPA) m.setLayoutProperty(l, "visibility", l === fonte || (l === "estacoes" && !!r.estacoes) ? "visible" : "none");
    m.setLayoutProperty("sem-area", "visibility", fonte === "areas" ? "visible" : "none");
    m.setLayoutProperty("areas-contradiz", "visibility", fonte === "areas" ? "visible" : "none");
    m.setLayoutProperty("areas-sem-agua", "visibility", fonte === "areas" ? "visible" : "none");
    m.setPaintProperty(fonte, fonte === "estacoes" ? "circle-color" : "fill-color", cor(camada));
    if (r.estacoes) m.setPaintProperty("estacoes", "circle-color", cor(camada));
  }

  useEffect(() => {
    if (!dia) return;
    const t = setTimeout(() => api(`/api/v1/cidade?de=${somaDias(dia, -89)}&ate=${somaDias(dia, 15)}`).then(setResumo).catch(() => {}), 220);
    return () => clearTimeout(t);
  }, [dia]);

  const atual = useMemo(() => resumo.find((x) => x.data === dia), [resumo, dia]);
  const antes = useMemo(() => (dia ? resumo.find((x) => x.data === somaDias(dia, -7)) : undefined), [resumo, dia]);
  const chuva7 = useMemo(() => {
    if (!dia) return null;
    const janela = resumo.filter((x) => x.data <= dia && x.data > somaDias(dia, -7) && x.chuva_mm !== null);
    return janela.length === 7 ? janela.reduce((t, x) => t + Number(x.chuva_mm), 0) : null;
  }, [resumo, dia]);
  const variacao = (campo: string, un: string) => {
    if (atual?.[campo] == null || antes?.[campo] == null) return "sem comparação";
    const d = Number(atual[campo]) - Number(antes[campo]);
    return `${d > 0 ? "▲ +" : d < 0 ? "▼ −" : "= "}${num(Math.abs(d))} ${un} em 7 dias`;
  };
  const manchete = camada === "compesa"
    ? { valor: atual?.areas_compesa ? `${num(atual.areas_sem_agua, 0)} de ${num(atual.areas_compesa, 0)}` : "—", rotulo: "áreas sem água programada", apoio: atual?.areas_compesa ? `${num(atual.pct_economias_sem_agua)}% das economias · ${variacao("areas_sem_agua", "áreas")}` : "sem calendário publicado neste dia" }
    : camada === "chuva"
      ? { valor: `${num(atual?.chuva_mm)} mm`, rotulo: "de chuva no dia", apoio: `${chuva7 == null ? "acumulado de 7 dias indisponível" : `${num(chuva7)} mm em 7 dias`} · ${atual?.chuva_fonte === "apac" ? "estações APAC" : "modelo Open-Meteo"}` }
      : { valor: `${num(atual?.tmed_c)} °C`, rotulo: "de temperatura média", apoio: `${atual?.tmin_c != null ? `${num(atual.tmin_c)} a ${num(atual.tmax_c)} °C` : "sem dados"} · ${variacao("tmed_c", "°C")}` };
  const campoGrafico = camada === "chuva" ? "chuva_mm" : camada === "temperatura" ? "tmed_c" : "horas_agua";
  const unidadeGrafico = camada === "chuva" ? "mm" : camada === "temperatura" ? "°C" : "h/dia";
  const tituloGrafico = camada === "chuva" ? (chuva7 == null ? "Chuva diária em Recife" : `Chuva: ${num(chuva7)} mm nos últimos 7 dias`)
    : camada === "temperatura" ? `Temperatura média: ${variacao("tmed_c", "°C")}` : `Água programada: ${variacao("horas_agua", "h/dia")}`;
  const linhasTabela = useMemo(() => resumo.filter((x) => x.data <= dia).slice(-14).reverse(), [resumo, dia]);
  const textoGrafico = `${tituloGrafico}. Valor em ${dataBR(dia)}: ${num(atual?.[campoGrafico])} ${unidadeGrafico}. A tabela a seguir traz os últimos 14 dias.`;

  useEffect(() => {
    if (!grafico.current || !resumo.length) return;
    const x = resumo.map((r) => Date.parse(`${r.data}T12:00:00Z`) / 1000);
    const campo = camada === "chuva" ? "chuva_mm" : camada === "temperatura" ? "tmed_c" : "horas_agua";
    const y = resumo.map((r) => (r[campo] === null ? null : Number(r[campo])));
    const css = getComputedStyle(document.documentElement);
    const linha = css.getPropertyValue("--destaque").trim();
    const tituloY = camada === "chuva" ? "Chuva (mm/dia)" : camada === "temperatura" ? "Temperatura média (°C)" : "Água programada (h/dia)";
    const u = new uPlot({
      width: grafico.current.clientWidth, height: expandida ? 320 : 200, legend: { show: false }, cursor: { y: false }, padding: [6, 24, 0, 0],
      scales: { x: { time: true }, ...(camada === "compesa" ? { y: { range: [0, 24] as [number, number] } } : {}) },
      axes: eixosTempo(x, tituloY),
      series: [{}, camada === "chuva" ? { stroke: linha, fill: linha + "55", paths: uPlot.paths.bars!({ size: [0.8, 12] }) } : { stroke: linha, width: 2, spanGaps: false }],
    }, [x, y as any], grafico.current);
    const ro = new ResizeObserver(() => u.setSize({ width: grafico.current!.clientWidth, height: expandida ? 320 : 200 }));
    ro.observe(grafico.current);
    return () => { ro.disconnect(); u.destroy(); };
  }, [resumo, camada, expandida]);

  const inicio: string = meta ? (janela && somaDias(meta.hoje, -janela) > meta.min ? somaDias(meta.hoje, -janela) : meta.min) : "";
  const total = meta ? difDias(inicio, meta.max) : 0;
  const idx = meta && dia ? Math.max(0, difDias(inicio, dia)) : 0;
  const pct = (d: string) => (total ? Math.max(0, Math.min(100, (difDias(inicio, d) / total) * 100)) : 0);
  const faixa = meta ? `linear-gradient(90deg, var(--consolidado) ${pct(meta.provisorio_desde)}%, var(--provisorio) ${pct(meta.provisorio_desde)}% ${pct(meta.hoje)}%, var(--previsto) ${pct(meta.hoje)}%)` : undefined;
  const limitar = (x: string) => (x < meta.min ? meta.min : x > meta.max ? meta.max : x);
  const mudar = (n: number) => meta && setDia((d) => { const x = limitar(somaDias(d, n)); if (x < inicio) setJanela(0); return x; });
  const trocarJanela = (j: number) => { setJanela(j); if (meta && j && dia < somaDias(meta.hoje, -j)) setDia(limitar(somaDias(meta.hoje, -j))); };
  const c = CAMADAS[camada];

  return (
    <div class={`tela-mapa${expandida ? " expandida" : ""}`}>
      <div class="mapa-area">
        <div ref={alvo} class="mapa" role="application" aria-label="Mapa de Recife" />
        <div class="camadas" role="group" aria-label="Camada do mapa">
          {(Object.keys(CAMADAS) as Camada[]).map((k) => <button key={k} class={k === camada ? "ativo" : ""} aria-pressed={k === camada} onClick={() => { setCamada(k); setSel(null); }}>{CAMADAS[k].nome}</button>)}
        </div>
        <div class="temp-geral" aria-label="Temperatura geral de Recife">
          <span>Recife</span><b>{num(atual?.tmed_c)} °C</b><small>{atual?.tmin_c != null ? `${num(atual.tmin_c)} a ${num(atual.tmax_c)} °C` : "sem dados"}</small>
        </div>
        <div class="legenda">
          <span>{c.un}</span>
          {c.classes ? <ul class="classes">{c.classes.map(([cor, nome]) => <li key={nome}><i style={{ background: cor }} />{nome}</li>)}</ul> : <>
            <div class="barra-legenda" style={{ background: `linear-gradient(90deg, ${c.escala.map((e) => e[1]).join(",")})` }} />
            <div class="rotulos"><span>{c.escala[0][0]}</span><span>{c.escala[c.escala.length - 1][0]}</span></div>
            <small class="linha-legenda">escala contínua</small></>}
          <small class="linha-legenda"><i class="sem" /> sem dados</small>
          {camada === "compesa" && <small class="linha-legenda"><i class="pendente" /> calendário não publicado</small>}
          {camada === "compesa" && <small class="linha-legenda"><i class="contorno" /> contradiz o relatório</small>}
          {camada === "compesa" && <small class="linha-legenda"><i class="hachura" /> fora das áreas da Compesa</small>}
        </div>
      </div>
      <aside class="painel" ref={painel}>
        <div class="painel-topo">
          <h1>{dataBR(dia)}</h1>
          <button class="expandir" aria-pressed={expandida} onClick={() => setExpandida((x) => !x)}>{expandida ? "Recolher ▶" : "◀ Expandir"}</button>
        </div>
        <p class={`selo ${resp?.status ?? ""}`}>{STATUS[resp?.status ?? "desconhecido"]}</p>
        {erro && <p class="alerta" role="alert">{erro}</p>}
        <section class="manchete" aria-live="polite">
          <strong>{manchete.valor}</strong><span>{manchete.rotulo}</span><small>{manchete.apoio}</small>
        </section>
        <div class="kpis">
          <div hidden={camada === "chuva"}><span>Chuva</span><b>{num(atual?.chuva_mm)} <small>mm</small></b><small>{atual?.chuva_fonte === "apac" ? `mediana de ${atual.estacoes} estações` : atual?.chuva_fonte === "modelo" ? "modelo" : "sem dados"}</small></div>
          <div hidden={camada === "temperatura"}><span>Temp. média</span><b>{num(atual?.tmed_c)} <small>°C</small></b><small>{atual?.tmin_c != null ? `${num(atual.tmin_c)} a ${num(atual.tmax_c)} °C` : "sem dados"}</small></div>
          <div hidden={camada === "compesa"}><span>Água programada</span><b>{num(atual?.horas_agua)} <small>h/dia</small></b><small>{atual?.areas_compesa ? `${atual.areas_compesa} áreas` : "sem calendário"}</small></div>
        </div>
        {sel && dia && <Serie key={`${sel.tipo}/${sel.id}`} sel={sel} dia={dia} camada={camada} expandida={expandida} onFechar={voltarAoGeral} />}
        <h2>{tituloGrafico}</h2>
        <div ref={grafico} class="grafico" role="img" aria-label={textoGrafico} />
        <details class="tabela-alt"><summary>Ver dados em tabela</summary>
          <table><caption class="sr-only">{c.nome} em Recife nos últimos 14 dias</caption>
            <thead><tr><th scope="col">Data</th><th scope="col" class="n">{unidadeGrafico}</th></tr></thead>
            <tbody>{linhasTabela.map((l) => <tr key={l.data}><td>{dataBR(l.data)}</td><td class="n">{num(l[campoGrafico])}</td></tr>)}</tbody>
          </table>
        </details>
        <p class="fonte">Fonte: {resp?.fonte ?? "—"}</p>
        {dia && <Epi dia={dia} expandida={expandida} />}
        <details class="frescor"><summary>Qualidade dos dados{qualidade.length ? `: ${qualidade.filter((q) => q.status === "ok").length} de ${qualidade.length} verificações ok` : ""}</summary>
          <ul>{qualidade.filter((q) => q.status !== "ok").map((q) => <li key={q.regra}><span>{q.status === "falha" ? "✕" : "!"} {q.detalhe}</span><time>{num(q.valor)} ({q.limite})</time></li>)}</ul>
        </details>
        <details class="frescor"><summary>Atualização das fontes</summary>
          <ul>{meta?.fontes.map((f: any) => <li key={f.fonte}><span>{f.fonte}</span><time>{dataHora(f.ultimo_sucesso)}</time></li>)}</ul>
        </details>
      </aside>
      <footer class="linha-tempo">
        <button aria-label="Dia anterior" onClick={() => mudar(-1)}>◀</button>
        <div class="slider">
          <input type="range" min={0} max={total} value={idx} disabled={!meta} style={{ background: faixa }} aria-label="Data" aria-valuetext={dataBR(dia)}
            onInput={(e) => setDia(somaDias(inicio, Number((e.target as HTMLInputElement).value)))} />
          <div class="escala"><span>{dataBR(inicio)}</span><span class="chaves"><i class="consolidado" />consolidado <i class="provisorio" />provisório <i class="previsto" />previsão</span><span>{dataBR(meta?.max)}</span></div>
        </div>
        <button aria-label="Próximo dia" onClick={() => mudar(1)}>▶</button>
        <button class="hoje" onClick={() => meta && setDia(meta.hoje)}>Hoje</button>
        <input class="ir-data" type="date" aria-label="Ir para a data" value={dia} min={meta?.min} max={meta?.max}
          onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v && meta) { if (v < inicio) setJanela(0); setDia(limitar(v)); } }} />
        <div class="janelas" role="group" aria-label="Período do slider">
          {([[90, "90d"], [365, "1a"], [0, "Tudo"]] as const).map(([j, n]) => <button key={j} class={janela === j ? "ativo" : ""} aria-pressed={janela === j} onClick={() => trocarJanela(j)}>{n}</button>)}
        </div>
      </footer>
    </div>
  );
}
