import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { pode } from "./acesso";
import { api, num, enviar } from "./api";
import BotaoExpandir from "./BotaoExpandir";
import { useExpandida, useVisual, type Visual } from "./estado";
import SeletorVisual from "./SeletorVisual";
import { AMOSTRA_MINIMA } from "./visual";
import Dica from "./Dica";

type Tipo = "fechado" | "recusado" | "desocupado" | "ovt_extraviada" | "palheta_extraviada" | "ovt_seca" | "recuperada";
type Historico = { ciclo_id: number; ano: number; ciclo: number; tipo: Tipo };
export type TerritorioOc = { id: number; nome: string; distrito_id?: number; distrito?: string; armadilhas: number; reincidentes: number; ocorrencias: number; palhetas: number; taxa: number | null; pct: number };
export type PontoDemais = { id: number; codigo: string; bairro_id: number | null; lat: number | null; lon: number | null; total: number };
export type PontoOcorrencia = { id: number; codigo: string; distrito_id: number | null; ds: string | null; bairro_id: number | null; bairro: string | null; endereco: string | null; numero: string | null; quarteirao: string | null; lat: number | null; lon: number | null; total: number; historico: Historico[] };
export type RespostaOcorrencias = { ciclos: { id: number; ano: number; numero: number }[]; armadilhas: number; ocorrencias: number; por_tipo: Partial<Record<Tipo, number>>; distritos: TerritorioOc[]; bairros: TerritorioOc[]; pontos: PontoOcorrencia[]; demais: PontoDemais[] };

const TIPOS: [Tipo, string, string][] = [["desocupado", "Desocupado", "#7d8794"], ["fechado", "Fechado", "#f0a468"], ["ovt_extraviada", "OVT extraviada", "#b13f0c"], ["ovt_seca", "OVT seca", "#b9a13a"], ["palheta_extraviada", "Palheta extraviada", "#7a2b08"], ["recuperada", "Recuperada", "#6d4bb0"], ["recusado", "Recusado", "#d9701f"]];
const TODOS_TIPOS = TIPOS.map((t) => t[0]);
const contar = (p: PontoOcorrencia, t: Tipo) => p.historico.filter((h) => h.tipo === t).length;
const minusculo = (n: string) => (n.startsWith("OVT") ? n : n.toLowerCase());
const detalhe = (p: PontoOcorrencia) => TIPOS.map(([k, n]) => [contar(p, k), n] as const).filter(([v]) => v > 0).map(([v, n]) => `${v} ${minusculo(n)}`).join(" · ");
const NOME = Object.fromEntries(TIPOS.map((t) => [t[0], t[1]])) as Record<Tipo, string>;
const COR = Object.fromEntries(TIPOS.map((t) => [t[0], t[2]])) as Record<Tipo, string>;
const PASSO_LISTA = 100;
const endereco = (p: PontoOcorrencia) => `${p.endereco ?? "Sem endereço"}${p.numero ? `, ${p.numero}` : ""}`;
const ordemDs = (s: string) => ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"].indexOf(s.replace("DS ", ""));

/** Evita que um texto da planilha vire fórmula ao abrir o CSV. */
const celula = (v: unknown) => { const s = String(v ?? ""), t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return `"${t.replace(/"/g, '""')}"`; };

function exportar(pontos: PontoOcorrencia[], janela: number) {
  enviar("/api/v1/auditoria/exportacao", "POST", { tipo: "ocorrencias", linhas: pontos.length }).catch(() => {});
  const cab = ["Código", "Distrito Sanitário", "Bairro", "Endereço", "Número", "Quarteirão", `Ocorrências em ${janela} ciclos`, ...TIPOS.map((t) => t[1]), "Última ocorrência"];
  const linhas = pontos.map((p) => [p.codigo, p.ds, p.bairro, p.endereco, p.numero, p.quarteirao, p.total, ...TODOS_TIPOS.map((t) => contar(p, t)), p.historico[0] ? `${p.historico[0].ciclo}/${p.historico[0].ano} (${NOME[p.historico[0].tipo]})` : ""].map(celula).join(";"));
  const url = URL.createObjectURL(new Blob([`﻿${[cab.map(celula).join(";"), ...linhas].join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = `ovitrampas-ocorrencias-${janela}-ciclos.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const LIMITES: [[number, number], [number, number]] = [[-35.0167, -8.1551], [-34.859, -7.9292]];
const VERDE = "#2e9e6b";
// A cor mede as coletas perdidas, e não depende do mínimo escolhido para listar as OVTs.
const CLASSES: [number, string, string][] = [[0, "#fde8d3", "até 2%"], [2, "#f6c08f", "2 a 5%"], [5, "#e0803a", "5 a 10%"], [10, "#8a3508", "10% ou mais"]];
const COR_PCT: any = ["case", ["==", ["feature-state", "v"], null], "#9aa6b5", ["==", ["to-number", ["feature-state", "v"]], 0], VERDE, ["step", ["to-number", ["feature-state", "v"]], CLASSES[0][1], ...CLASSES.slice(1).flatMap((c) => [c[0], c[1]])]];
const OPACIDADE: any = ["case", ["boolean", ["feature-state", "s"], false], 0.16, ["boolean", ["feature-state", "b"], false], 0.32, 0.88];
const taxaDe = (t: TerritorioOc) => Number(t.taxa ?? 0);
const textoTaxa = (t: TerritorioOc) => (taxaDe(t) === 0 ? "Sem ocorrência" : `${num(taxaDe(t), 1)}%`);
const AMOSTRA = AMOSTRA_MINIMA;

function limitesDe(fs: any[]): [[number, number], [number, number]] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const ver = (x: any) => { if (typeof x[0] === "number") { a = Math.min(a, x[0]); b = Math.min(b, x[1]); c = Math.max(c, x[0]); d = Math.max(d, x[1]); } else x.forEach(ver); };
  fs.forEach((f) => ver(f.geometry.coordinates));
  return Number.isFinite(a) ? [[a, b], [c, d]] : null;
}

type PropsMapa = { pontos: PontoOcorrencia[]; demais: PontoDemais[]; minimo: number; distritos: TerritorioOc[]; bairros: TerritorioOc[]; janela: number; sel: number | null; visual: Visual; dsId: number | null; bairroId: number | null; rotuloVoltar: string | null; onVoltar: () => void; onPonto: (id: number) => void; onDistrito: (id: number) => void; onBairro: (id: number) => void; onFora: () => void };

function MapaOcorrencias(props: PropsMapa) {
  const { pontos, demais, minimo, distritos, bairros, janela, sel, visual, dsId, bairroId, rotuloVoltar, onVoltar } = props;
  const alvo = useRef<HTMLDivElement>(null), mapa = useRef<any>(null), geo = useRef<{ d: any[]; b: any[] }>({ d: [], b: [] }), atual = useRef(props), marcado = useRef<number | null>(null);
  const [pronto, setPronto] = useState(false);
  atual.current = props;
  const dados = () => ({ type: "FeatureCollection", features: atual.current.pontos.filter((p) => p.lat !== null).map((p) => ({ type: "Feature", id: p.id, properties: { id: p.id, codigo: p.codigo, total: p.total, peso: p.total / atual.current.janela }, geometry: { type: "Point", coordinates: [Number(p.lon), Number(p.lat)] } })) });
  const dadosOk = () => ({ type: "FeatureCollection", features: atual.current.demais.filter((p) => p.lat !== null).map((p) => ({ type: "Feature", id: p.id, properties: { codigo: p.codigo, bairro_id: p.bairro_id, total: p.total }, geometry: { type: "Point", coordinates: [Number(p.lon), Number(p.lat)] } })) });
  useEffect(() => {
    let vivo = true, ajuste: ResizeObserver | undefined;
    Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([g]) => {
      if (!vivo || !alvo.current) return;
      const ml = (g as any).default ?? g;
      const m = new ml.Map({ container: alvo.current, style: "https://tiles.openfreemap.org/styles/positron", bounds: LIMITES, fitBoundsOptions: { padding: 24 }, attributionControl: { compact: true } });
      mapa.current = m;
      ajuste = new ResizeObserver(() => m.resize()); ajuste.observe(alvo.current);
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.on("load", async () => {
        const [d, b] = await Promise.all([api<any>("/geo/distritos.json"), api<any>("/geo/bairros.json")]);
        if (!vivo) return;
        geo.current = { d: d.features, b: b.features };
        m.addSource("oc-d", { type: "geojson", data: d, promoteId: "id" });
        m.addSource("oc-b", { type: "geojson", data: b, promoteId: "id" });
        m.addSource("o", { type: "geojson", data: dados() });
        m.addSource("o-ok", { type: "geojson", data: dadosOk() });
        m.addLayer({ id: "oc-distritos", type: "fill", source: "oc-d", layout: { visibility: "none" }, paint: { "fill-color": COR_PCT, "fill-opacity": OPACIDADE } });
        m.addLayer({ id: "oc-bairros", type: "fill", source: "oc-b", layout: { visibility: "none" }, paint: { "fill-color": COR_PCT, "fill-opacity": OPACIDADE } });
        m.addLayer({ id: "oc-bairros-l", type: "line", source: "oc-b", layout: { visibility: "none" }, paint: { "line-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#ffffff"], "line-width": ["case", ["boolean", ["feature-state", "s"], false], 3, 0.8] } });
        m.addLayer({ id: "oc-distritos-l", type: "line", source: "oc-d", paint: { "line-color": "#05234b", "line-width": 1.2 } });
        m.addLayer({ id: "o-ok", type: "circle", source: "o-ok", layout: { visibility: "none" }, paint: { "circle-radius": 4.5, "circle-color": ["case", ["==", ["get", "total"], 0], VERDE, "#fde8d3"], "circle-stroke-color": ["case", ["==", ["get", "total"], 0], "#ffffff", "#b8763f"], "circle-stroke-width": 1 } });
        m.addLayer({ id: "o", type: "circle", source: "o", paint: {
          "circle-radius": ["interpolate", ["linear"], ["get", "peso"], 0.08, 4.5, 0.25, 6.5, 0.5, 9.5, 1, 14],
          "circle-color": ["interpolate", ["linear"], ["get", "peso"], 0.08, "#f6c08f", 0.25, "#e0803a", 0.5, "#b4500f", 0.75, "#6b2607"],
          "circle-opacity": 0.86, "circle-stroke-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#ffffff"], "circle-stroke-width": ["case", ["boolean", ["feature-state", "s"], false], 3, 0.8] } });
        m.addSource("oc-bn", { type: "geojson", data: "/geo/bairros_rotulos.json?v=1" });
        m.addLayer({ id: "oc-bairros-n", type: "symbol", source: "oc-bn", layout: { visibility: "none", "text-field": ["get", "nome"], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 14, 13, 16, 15], "text-max-width": 7, "text-padding": 2 }, paint: { "text-color": "#05234b", "text-halo-color": "#ffffff", "text-halo-width": 1.8 } });
        m.addSource("oc-rotulos", { type: "geojson", data: "/geo/distritos_rotulos.json?v=1" });
        m.addLayer({ id: "oc-rotulos", type: "symbol", source: "oc-rotulos", layout: { "text-field": ["get", "nome"], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#05234b", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
        for (const l of ["o", "oc-distritos", "oc-bairros"]) { m.on("mouseenter", l, () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", l, () => { m.getCanvas().style.cursor = ""; }); }
        const dica = new ml.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "oc-dica", maxWidth: "260px" });
        m.on("mousemove", (e: any) => {
          const ativas = ["o", "o-ok", "oc-distritos", "oc-bairros"].filter((l) => m.getLayoutProperty(l, "visibility") !== "none");
          const f = m.queryRenderedFeatures(e.point, { layers: ativas })[0];
          if (!f) { dica.remove(); return; }
          const a = atual.current, id = Number(f.id), t = f.layer.id === "oc-distritos" ? a.distritos.find((x) => x.id === id) : f.layer.id === "oc-bairros" ? a.bairros.find((x) => x.id === id) : null;
          const texto = f.layer.id === "o" || f.layer.id === "o-ok" ? `${f.properties.codigo}: ${Number(f.properties.total) === 0 ? "sem ocorrência" : `${f.properties.total} ${Number(f.properties.total) === 1 ? "ocorrência" : "ocorrências"} em ${a.janela} ciclos`}`
            : t ? `${t.nome}: ${taxaDe(t) === 0 ? "sem ocorrência" : `${num(taxaDe(t), 1)}% das coletas`} · ${num(t.reincidentes, 0)} de ${num(t.armadilhas, 0)} OVTs reincidentes` : `${f.properties.nome}: sem OVT`;
          dica.setLngLat(e.lngLat).setText(texto).addTo(m);
        });
        m.getCanvas().addEventListener("mouseleave", () => dica.remove());
        m.on("click", (e: any) => {
          const ativa = (l: string) => m.getLayoutProperty(l, "visibility") !== "none", em = (l: string) => (ativa(l) ? m.queryRenderedFeatures(e.point, { layers: [l] })[0] : null);
          const p = em("o"); if (p) { atual.current.onPonto(Number(p.properties.id)); return; }
          const f = em("oc-distritos"); if (f) { atual.current.onDistrito(Number(f.id)); return; }
          const x = em("oc-bairros"); if (x) { atual.current.onBairro(Number(x.id)); return; }
          atual.current.onFora();
        });
        setPronto(true);
      });
    });
    return () => { vivo = false; ajuste?.disconnect(); mapa.current?.remove(); mapa.current = null; };
  }, []);
  useEffect(() => { if (pronto) { mapa.current.getSource("o").setData(dados()); mapa.current.getSource("o-ok").setData(dadosOk()); } }, [pronto, pontos, demais, janela]);
  useEffect(() => {
    const m = mapa.current;
    if (!pronto) return;
    const aplicar = (fonte: string, fs: any[], l: TerritorioOc[]) => { const v = new Map(l.map((t) => [t.id, t])); for (const f of fs) { const t = v.get(Number(f.id)); m.setFeatureState({ source: fonte, id: f.id }, { v: t ? taxaDe(t) : null, b: !!t && t.armadilhas < AMOSTRA }); } };
    aplicar("oc-d", geo.current.d, distritos); aplicar("oc-b", geo.current.b, bairros);
  }, [pronto, distritos, bairros]);
  useEffect(() => {
    const m = mapa.current;
    if (!pronto) return;
    const ver = (l: string, v: boolean) => m.setLayoutProperty(l, "visibility", v ? "visible" : "none");
    const nivel = visual === "hexagonos" ? null : visual === "distritos" && dsId === null ? "distrito" : "bairro";
    ver("oc-distritos", nivel === "distrito"); ver("oc-bairros", nivel === "bairro"); ver("o", visual === "hexagonos" || bairroId !== null);
    ver("oc-bairros-l", nivel === "bairro" || bairroId !== null); ver("oc-bairros-n", nivel === "bairro" || bairroId !== null); ver("o-ok", bairroId !== null);
    const so: any = ["==", ["to-number", ["get", "id"]], bairroId ?? -1], doDs: any = ["==", ["get", "distrito_id"], dsId ?? -1];
    const filtro = visual === "distritos" && dsId !== null ? doDs : visual === "bairros" ? null : so;
    m.setFilter("oc-bairros", filtro); m.setFilter("oc-bairros-l", filtro); m.setFilter("oc-bairros-n", filtro); m.setFilter("o-ok", ["==", ["get", "bairro_id"], bairroId ?? -1]);
    const rotulo = String(dsId ?? "");
    m.setLayoutProperty("oc-rotulos", "text-size", dsId === null ? 14 : ["case", ["==", ["to-string", ["get", "id"]], rotulo], 17, 12]);
    m.setPaintProperty("oc-rotulos", "text-color", dsId === null ? "#05234b" : ["case", ["==", ["to-string", ["get", "id"]], rotulo], "#05234b", "#4a5f7a"]);
    for (const f of geo.current.b) m.setFeatureState({ source: "oc-b", id: f.id }, { s: Number(f.id) === bairroId });
    const fs = bairroId !== null ? geo.current.b.filter((f) => Number(f.id) === bairroId) : dsId !== null ? geo.current.b.filter((f) => f.properties.distrito_id === dsId) : [];
    m.fitBounds(limitesDe(fs) ?? LIMITES, { padding: 36, maxZoom: 15, duration: 350 });
  }, [pronto, visual, dsId, bairroId]);
  useEffect(() => {
    const m = mapa.current;
    if (!pronto) return;
    if (marcado.current !== null) m.setFeatureState({ source: "o", id: marcado.current }, { s: false });
    marcado.current = sel;
    if (sel !== null) m.setFeatureState({ source: "o", id: sel }, { s: true });
  }, [pronto, sel, pontos]);
  const comClasses = visual !== "hexagonos" && bairroId === null;
  return <div class="vig-mapa-corpo oc-mapa"><div ref={alvo} class="mapa" role="application" aria-label="Mapa das ovitrampas com ocorrências repetidas. Os dados estão na lista ao lado." />
    {rotuloVoltar && <button type="button" class="mapa-voltar" onClick={onVoltar}><span aria-hidden="true">‹</span> {rotuloVoltar}</button>}
    <BotaoExpandir />
    <div class="vig-legenda">{comClasses ? <><b>Coletas com ocorrência</b><ul class="legenda-classes">{[...CLASSES].reverse().map((c) => <li key={c[2]}><i style={{ background: c[1] }} />{c[2]}</li>)}<li><i style={{ background: VERDE }} />sem ocorrência</li><li><i style={{ background: "#9aa6b5" }} />sem OVT</li><li><i style={{ background: "#e0803a", opacity: 0.32 }} />menos de {AMOSTRA} OVTs</li></ul></> : <><b>Ciclos com ocorrência</b><div class="oc-escala" aria-hidden="true" /><small class="oc-escala-n"><span>25%</span><span>50%</span><span>75%+</span></small>{bairroId !== null && <ul class="legenda-classes"><li><i class="ponto" style={{ background: "#fde8d3" }} />abaixo de {minimo} ocorrências</li><li><i class="ponto" style={{ background: VERDE }} />sem ocorrência</li></ul>}</>}</div></div>;
}

/** Levanta as ovitrampas em que a coleta falha com mais frequência. */
export default function Ocorrencias({ cicloId }: { cicloId: number }) {
  const { visual } = useVisual();
  const [expandida] = useExpandida();
  const [janela, setJanela] = useState<6 | 12 | 24>(12), [minimo, setMinimo] = useState(3), [tipos, setTipos] = useState<Tipo[]>(TODOS_TIPOS), [ordem, setOrdem] = useState<"total" | Tipo>("total");
  const [ds, setDs] = useState(""), [bairro, setBairro] = useState(""), [sel, setSel] = useState<number | null>(null), [limite, setLimite] = useState(PASSO_LISTA);
  const [d, setD] = useState<RespostaOcorrencias | null>(null), [erro, setErro] = useState("");
  const geral = () => { setDs(""); setBairro(""); setSel(null); };
  useEffect(() => { geral(); }, [visual]);
  useEffect(() => {
    let vivo = true;
    api<RespostaOcorrencias>(`/api/v1/demo/ocorrencias?ciclo=${cicloId}&janela=${janela}&minimo=${minimo}&tipos=${tipos.join(",")}`).then((x) => { if (vivo) { setD(x); setErro(""); setSel(null); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [cicloId, janela, minimo, tipos.join(",")]);
  useEffect(() => { setLimite(PASSO_LISTA); }, [d, ds, bairro, visual]);
  const ordemAtiva = ordem !== "total" && tipos.includes(ordem) ? ordem : "total";
  const pontos = useMemo(() => { const l = (d?.pontos ?? []).filter((p) => (!ds || p.ds === ds) && (!bairro || p.bairro === bairro)); return ordemAtiva === "total" ? l : [...l].sort((a, b) => contar(b, ordemAtiva) - contar(a, ordemAtiva) || b.total - a.total); }, [d, ds, bairro, ordemAtiva]);
  useEffect(() => { if (sel !== null) document.getElementById(`oc-${sel}`)?.scrollIntoView({ block: "nearest" }); }, [sel]);
  if (erro && !d) return <p class="alerta" role="alert">{erro}</p>;
  if (!d) return <p class="vazio" role="status">Levantando as ocorrências…</p>;
  const dsLista = [...d.distritos].map((x) => x.nome).sort((a, b) => ordemDs(a) - ordemDs(b));
  const bairros = d.bairros.filter((x) => !ds || x.distrito === ds).map((x) => x.nome).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const soma = d.pontos.reduce((t, p) => t + p.total, 0), parcela = d.ocorrencias ? (soma * 100) / d.ocorrencias : 0;
  const semPosicao = pontos.filter((p) => p.lat === null).length;
  const dsId = d.distritos.find((x) => x.nome === ds)?.id ?? null, bairroId = d.bairros.find((x) => x.nome === bairro)?.id ?? null;
  const focarPonto = (id: number) => { const p = d.pontos.find((x) => x.id === id); if (!p) return; setDs(p.ds ?? ""); setBairro(p.bairro ?? ""); setSel(id); };
  const abrirDistrito = (id: number) => { const t = d.distritos.find((x) => x.id === id); if (t) { setDs(t.nome); setBairro(""); setSel(null); } };
  const abrirBairro = (id: number) => { const t = d.bairros.find((x) => x.id === id); if (t) { setDs(t.distrito ?? ""); setBairro(t.nome); setSel(null); } };
  const voltar = () => { if (visual === "distritos" && bairro) { setBairro(""); setSel(null); } else geral(); };
  const rotuloVoltar = !ds && !bairro ? null : visual === "distritos" && bairro ? `Voltar para ${ds}` : "Todo o Recife";
  const alternar = (t: Tipo) => setTipos((l) => (l.includes(t) ? (l.length > 1 ? l.filter((x) => x !== t) : l) : TIPOS.map((x) => x[0]).filter((x) => x === t || l.includes(x))));
  const nivelLista = bairro || visual === "hexagonos" ? "ovt" : visual === "distritos" && !ds ? "distritos" : "bairros";
  const territorios = (nivelLista === "distritos" ? d.distritos : d.bairros.filter((x) => !ds || x.distrito === ds)).slice().sort((a, b) => Number(a.armadilhas < AMOSTRA) - Number(b.armadilhas < AMOSTRA) || taxaDe(b) - taxaDe(a) || b.reincidentes - a.reincidentes || a.nome.localeCompare(b.nome, "pt-BR"));
  const lider = territorios.find((x) => x.armadilhas >= AMOSTRA && x.ocorrencias > 0);
  const maxPct = Math.max(1, ...territorios.map(taxaDe));
  const contexto = rotuloVoltar ? <div class="oc-contexto"><button type="button" onClick={voltar}><span aria-hidden="true">‹</span> {rotuloVoltar}</button><div><strong>{bairro || ds}</strong>{bairro && <small>{ds}</small>}</div></div> : null;
  return <>
    <section class="cartao oc-filtros" aria-label="Filtros de ocorrências">
      <div><h2 aria-live="polite">{num(pontos.length, 0)} OVTs com {minimo} ou mais ocorrências nos últimos {janela} ciclos{bairro ? ` em ${bairro}` : ds ? ` no ${ds}` : ""}</h2>
        <small>{ds || bairro ? "" : `${num(d.pontos.length, 0)} de ${num(d.armadilhas, 0)} OVTs concentram ${num(parcela, 0)}% das ${num(d.ocorrencias, 0)} ocorrências. `}Escolha abaixo quais ocorrências entram na análise.</small></div>
      <div class="oc-controles">
        <div class="op-chips oc-tipos" role="group" aria-label="Ocorrências incluídas"><button type="button" class={tipos.length === TODOS_TIPOS.length ? "ativo" : ""} aria-pressed={tipos.length === TODOS_TIPOS.length} onClick={() => setTipos(TODOS_TIPOS)}>Todas</button>{TIPOS.map(([k, n, c]) => { const v = d.por_tipo[k] ?? 0; return <button type="button" key={k} class={tipos.includes(k) ? "ativo" : ""} aria-pressed={tipos.includes(k)} disabled={!v} title={v ? undefined : "Sem registros neste período"} onClick={() => alternar(k)}><i style={{ background: c }} />{n} ({num(v, 0)})</button>; })}</div>
        <div class="janelas pequena" role="group" aria-label="Período">{([6, 12, 24] as const).map((n) => <button type="button" key={n} class={janela === n ? "ativo" : ""} aria-pressed={janela === n} onClick={() => { setJanela(n); if (minimo > n) setMinimo(n); }}>{n} ciclos</button>)}</div>
        <label class="op-filtro">Mínimo<select value={minimo} onChange={(e) => setMinimo(Number((e.target as HTMLSelectElement).value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 1 ? "1 ocorrência" : `${n} ocorrências`}</option>)}</select></label>
        <label class="op-filtro">Distrito Sanitário<select value={ds} onChange={(e) => { setDs((e.target as HTMLSelectElement).value); setBairro(""); setSel(null); }}><option value="">Todos</option>{dsLista.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label class="op-filtro">Bairro<select value={bairro} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; setBairro(v); if (v) setDs(d.bairros.find((x) => x.nome === v)?.distrito ?? ds); setSel(null); }}><option value="">Todos</option>{bairros.map((x) => <option key={x}>{x}</option>)}</select></label>
        {pode("exportar") && <button type="button" class="oc-exportar" disabled={!pontos.length} onClick={() => exportar(pontos, janela)}>Exportar CSV</button>}
      </div>
    </section>
    <div class={`vig-corpo ovt-corpo${expandida ? " expandida" : ""}`}>
      <section class="cartao vig-mapa" aria-label="Mapa de ocorrências"><div class="cab"><div><h2>Onde a coleta falha com mais frequência<Dica termo="reincidente" /></h2><small>{visual === "hexagonos" || bairro ? `Pontos maiores e mais escuros repetem mais${bairro ? ". Verde: nenhuma ocorrência" : ""}${semPosicao ? `. ${semPosicao} sem posição ficam só na lista` : ""}` : "Parcela das coletas com ocorrência. Verde: nenhuma ocorrência. Clique para abrir"}</small></div><SeletorVisual /></div>
        <MapaOcorrencias pontos={pontos} demais={d.demais} minimo={minimo} distritos={d.distritos} bairros={d.bairros} janela={janela} sel={sel} visual={visual} dsId={dsId} bairroId={bairroId} rotuloVoltar={rotuloVoltar} onVoltar={voltar} onPonto={focarPonto} onDistrito={abrirDistrito} onBairro={abrirBairro} onFora={geral} /></section>
      {nivelLista === "ovt" ? <section class="cartao oc-lista" aria-label="Lista de ovitrampas com ocorrências">
        {contexto}
        <div class="oc-lista-cab"><h2>{ordemAtiva === "total" ? "Mais reincidentes primeiro" : `Mais casos de ${minusculo(NOME[ordemAtiva])} primeiro`}</h2><label class="op-filtro">Ordenar por<select value={ordemAtiva} onChange={(e) => setOrdem((e.target as HTMLSelectElement).value as "total" | Tipo)}><option value="total">Total de ocorrências</option>{TIPOS.filter((t) => tipos.includes(t[0]) && d.por_tipo[t[0]]).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label></div>
        {d.ciclos.length > 0 && <p class="oc-eixo" aria-label={`Cada quadrado é um ciclo. Da esquerda para a direita, do ciclo ${d.ciclos[0].numero} de ${d.ciclos[0].ano} ao ciclo ${d.ciclos[d.ciclos.length - 1].numero} de ${d.ciclos[d.ciclos.length - 1].ano}, o mais recente.`}><span>Ciclo {d.ciclos[0].numero}/{String(d.ciclos[0].ano).slice(2)}<small>mais antigo</small></span><i aria-hidden="true" /><span class="fim">Ciclo {d.ciclos[d.ciclos.length - 1].numero}/{String(d.ciclos[d.ciclos.length - 1].ano).slice(2)}<small>mais recente</small></span></p>}
        <p class="oc-legenda">{TIPOS.filter((t) => tipos.includes(t[0]) && d.por_tipo[t[0]]).map(([k, n, c]) => <span key={k}><i style={{ background: c }} />{n}</span>)}</p>
        {!pontos.length ? <p class="vazio oc-sem">{bairro ? `${bairro} não tem OVT com ${minimo} ou mais ocorrências.` : "Nenhuma OVT com esses filtros."}</p> : <ol>{pontos.slice(0, Math.max(limite, sel === null ? 0 : pontos.findIndex((p) => p.id === sel) + 1)).map((p) => { const h = new Map(p.historico.map((x) => [x.ciclo_id, x.tipo])); return <li key={p.id} id={`oc-${p.id}`} class={sel === p.id ? "selecionado" : ""}><button type="button" aria-pressed={sel === p.id} onClick={() => focarPonto(p.id)}>
          <span class="oc-nome"><b>{p.codigo}</b><small>{endereco(p)}</small><small>{p.bairro ?? "Sem bairro"} · {p.ds ?? "—"}{p.quarteirao ? ` · QT ${p.quarteirao}` : ""}</small><small class="oc-detalhe">{detalhe(p)}</small></span>
          <strong aria-label={`${p.total} ocorrências: ${detalhe(p).replace(/ · /g, ", ")}`}>{p.total}</strong>
          <span class="oc-ciclos" aria-hidden="true">{d.ciclos.map((c) => { const t = h.get(c.id); return <i key={c.id} title={`Ciclo ${c.numero}/${c.ano}: ${t ? NOME[t] : "sem ocorrência"}`} style={t ? { background: COR[t] } : undefined} />; })}</span>
        </button></li>; })}</ol>}
        {pontos.length > limite && <button type="button" class="oc-mais" onClick={() => setLimite((n) => n + PASSO_LISTA)}>Mostrar mais ({num(pontos.length - limite, 0)})</button>}
      </section> : <section class="cartao oc-lista" aria-label={`Ranking de ${nivelLista}`}>
        {contexto}
        <h2>{lider ? `${lider.nome} tem a maior parcela de coletas com ocorrência: ${num(taxaDe(lider), 1)}%` : "Nenhum território com ocorrência"}</h2>
        <small>{ds ? `Bairros do ${ds}` : nivelLista === "distritos" ? "Distritos Sanitários" : "Bairros de Recife"}. Parcela das coletas com ocorrência nos últimos {janela} ciclos</small>
        <ol class="oc-territorios">{territorios.map((t) => <li key={t.id} class={t.armadilhas < AMOSTRA ? "pequena" : ""}><button type="button" onClick={() => (nivelLista === "distritos" ? abrirDistrito(t.id) : abrirBairro(t.id))}>
          <span class="oc-nome"><b>{t.nome}</b><small>{num(t.ocorrencias, 0)} em {num(t.palhetas, 0)} coletas · {num(t.reincidentes, 0)} de {num(t.armadilhas, 0)} OVTs reincidentes{t.armadilhas < AMOSTRA ? " · poucas OVTs" : ""}</small></span>
          <strong class={taxaDe(t) === 0 ? "oc-ok" : ""}>{textoTaxa(t)}</strong>
          <span class={`oc-barra${taxaDe(t) === 0 ? " ok" : ""}`} aria-hidden="true"><i style={{ width: taxaDe(t) === 0 ? "100%" : `${(taxaDe(t) * 100) / maxPct}%` }} /></span>
        </button></li>)}</ol>
      </section>}
    </div>
    <p class="fonte">Fonte: planilhas da GEVACZ. Ocorrência é a palheta sem leitura válida no ciclo pelos motivos marcados. Repetição indica dificuldade de coleta, não maior infestação. {pode("exportar") ? "Uso interno: contém endereços." : "Número do imóvel oculto e posição aproximada."}</p>
  </>;
}
