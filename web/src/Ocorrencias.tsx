import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, num } from "./api";

type Tipo = "sem_acesso" | "extraviada" | "recuperada";
type Historico = { ciclo_id: number; ano: number; ciclo: number; tipo: Tipo };
export type PontoOcorrencia = { id: number; codigo: string; ds: string | null; bairro: string | null; endereco: string | null; numero: string | null; quarteirao: string | null; lat: number | null; lon: number | null; total: number; sem_acesso: number; extraviada: number; recuperada: number; historico: Historico[] };
export type RespostaOcorrencias = { ciclos: { id: number; ano: number; numero: number }[]; armadilhas: number; ocorrencias: number; pontos: PontoOcorrencia[] };

const TIPOS: [Tipo, string, string][] = [["sem_acesso", "Sem acesso", "#d9701f"], ["extraviada", "Extraviada", "#7a2b08"], ["recuperada", "Recuperada", "#6d4bb0"]];
const NOME = Object.fromEntries(TIPOS.map((t) => [t[0], t[1]])) as Record<Tipo, string>;
const COR = Object.fromEntries(TIPOS.map((t) => [t[0], t[2]])) as Record<Tipo, string>;
const PASSO_LISTA = 100;
const endereco = (p: PontoOcorrencia) => `${p.endereco ?? "Sem endereço"}${p.numero ? `, ${p.numero}` : ""}`;
const ordemDs = (s: string) => ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"].indexOf(s.replace("DS ", ""));

/** Evita que um texto da planilha vire fórmula ao abrir o CSV. */
const celula = (v: unknown) => { const s = String(v ?? ""), t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return `"${t.replace(/"/g, '""')}"`; };

function exportar(pontos: PontoOcorrencia[], janela: number) {
  const cab = ["Código", "Distrito Sanitário", "Bairro", "Endereço", "Número", "Quarteirão", `Ocorrências em ${janela} ciclos`, "Sem acesso", "Extraviada", "Recuperada", "Última ocorrência"];
  const linhas = pontos.map((p) => [p.codigo, p.ds, p.bairro, p.endereco, p.numero, p.quarteirao, p.total, p.sem_acesso, p.extraviada, p.recuperada, p.historico[0] ? `${p.historico[0].ciclo}/${p.historico[0].ano} (${NOME[p.historico[0].tipo]})` : ""].map(celula).join(";"));
  const url = URL.createObjectURL(new Blob([`﻿${[cab.map(celula).join(";"), ...linhas].join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = `ovitrampas-ocorrencias-${janela}-ciclos.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function MapaOcorrencias({ pontos, janela, sel, enquadramento, onSel }: { pontos: PontoOcorrencia[]; janela: number; sel: number | null; enquadramento: string; onSel: (id: number) => void }) {
  const alvo = useRef<HTMLDivElement>(null), mapa = useRef<any>(null), pronto = useRef(false), atual = useRef(pontos), clique = useRef(onSel), maximo = useRef(janela);
  atual.current = pontos; clique.current = onSel; maximo.current = janela;
  const dados = () => ({ type: "FeatureCollection", features: atual.current.filter((p) => p.lat !== null).map((p) => ({ type: "Feature", id: p.id, properties: { id: p.id, codigo: p.codigo, total: p.total, peso: p.total / maximo.current }, geometry: { type: "Point", coordinates: [Number(p.lon), Number(p.lat)] } })) });
  const enquadrar = () => { const f = dados().features; if (!f.length || !mapa.current) return; const x = f.map((p) => p.geometry.coordinates[0]), y = f.map((p) => p.geometry.coordinates[1]); mapa.current.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: 40, maxZoom: 16, duration: 250 }); };
  useEffect(() => {
    let vivo = true, ajuste: ResizeObserver | undefined;
    Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([g]) => {
      if (!vivo || !alvo.current) return;
      const ml = (g as any).default ?? g;
      const m = new ml.Map({ container: alvo.current, style: "https://tiles.openfreemap.org/styles/positron", bounds: [[-35.0167, -8.1551], [-34.859, -7.9292]], fitBoundsOptions: { padding: 20 }, attributionControl: { compact: true } });
      mapa.current = m;
      ajuste = new ResizeObserver(() => m.resize()); ajuste.observe(alvo.current);
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.on("load", () => {
        m.addSource("o", { type: "geojson", data: dados() });
        m.addLayer({ id: "o", type: "circle", source: "o", paint: {
          "circle-radius": ["interpolate", ["linear"], ["get", "peso"], 0, 3.5, 0.5, 8, 1, 13],
          "circle-color": ["interpolate", ["linear"], ["get", "peso"], 0, "#f6c08f", 0.4, "#d9701f", 1, "#6b2607"],
          "circle-opacity": 0.86, "circle-stroke-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#ffffff"], "circle-stroke-width": ["case", ["boolean", ["feature-state", "s"], false], 3, 0.8] } });
        m.on("click", "o", (e: any) => clique.current(Number(e.features[0].properties.id)));
        m.on("mouseenter", "o", () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", "o", () => { m.getCanvas().style.cursor = ""; });
        pronto.current = true; enquadrar();
      });
    });
    return () => { vivo = false; ajuste?.disconnect(); mapa.current?.remove(); mapa.current = null; pronto.current = false; };
  }, []);
  useEffect(() => { if (pronto.current) mapa.current.getSource("o").setData(dados()); }, [pontos, janela]);
  useEffect(() => { if (pronto.current) enquadrar(); }, [enquadramento]);
  const marcado = useRef<number | null>(null);
  useEffect(() => {
    const m = mapa.current;
    if (!pronto.current || !m) return;
    if (marcado.current !== null) m.setFeatureState({ source: "o", id: marcado.current }, { s: false });
    marcado.current = sel;
    if (sel === null) return;
    m.setFeatureState({ source: "o", id: sel }, { s: true });
    const p = atual.current.find((x) => x.id === sel);
    if (p?.lat != null) m.easeTo({ center: [Number(p.lon), Number(p.lat)], zoom: Math.max(m.getZoom(), 15), duration: 350 });
  }, [sel]);
  return <div class="vig-mapa-corpo oc-mapa"><div ref={alvo} class="mapa" role="application" aria-label="Mapa das ovitrampas com ocorrências repetidas. Os dados estão na lista ao lado." />
    <div class="vig-legenda"><b>Ocorrências</b><div class="oc-escala" aria-hidden="true" /><small>menos · mais repetição</small></div></div>;
}

/** Levanta as ovitrampas em que a coleta falha com mais frequência. */
export default function Ocorrencias({ cicloId }: { cicloId: number }) {
  const [janela, setJanela] = useState<6 | 12 | 24>(12), [minimo, setMinimo] = useState(3), [tipos, setTipos] = useState<Tipo[]>(["sem_acesso", "extraviada", "recuperada"]);
  const [ds, setDs] = useState(""), [bairro, setBairro] = useState(""), [sel, setSel] = useState<number | null>(null), [limite, setLimite] = useState(PASSO_LISTA);
  const [d, setD] = useState<RespostaOcorrencias | null>(null), [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    api<RespostaOcorrencias>(`/api/v1/demo/ocorrencias?ciclo=${cicloId}&janela=${janela}&minimo=${minimo}&tipos=${tipos.join(",")}`).then((x) => { if (vivo) { setD(x); setErro(""); setSel(null); setLimite(PASSO_LISTA); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [cicloId, janela, minimo, tipos.join(",")]);
  const pontos = useMemo(() => (d?.pontos ?? []).filter((p) => (!ds || p.ds === ds) && (!bairro || p.bairro === bairro)), [d, ds, bairro]);
  useEffect(() => { if (sel !== null) document.getElementById(`oc-${sel}`)?.scrollIntoView({ block: "nearest" }); }, [sel]);
  if (erro && !d) return <p class="alerta" role="alert">{erro}</p>;
  if (!d) return <p class="vazio" role="status">Levantando as ocorrências…</p>;
  const dsLista = [...new Set(d.pontos.map((p) => p.ds).filter(Boolean) as string[])].sort((a, b) => ordemDs(a) - ordemDs(b));
  const bairros = [...new Set(d.pontos.filter((p) => !ds || p.ds === ds).map((p) => p.bairro).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const soma = d.pontos.reduce((t, p) => t + p.total, 0), parcela = d.ocorrencias ? (soma * 100) / d.ocorrencias : 0;
  const semPosicao = pontos.filter((p) => p.lat === null).length;
  const escolher = (id: number) => { const i = pontos.findIndex((p) => p.id === id); if (i >= limite) setLimite(i + PASSO_LISTA); setSel(id); };
  const alternar = (t: Tipo) => setTipos((l) => (l.includes(t) ? (l.length > 1 ? l.filter((x) => x !== t) : l) : TIPOS.map((x) => x[0]).filter((x) => x === t || l.includes(x))));
  return <>
    <section class="cartao oc-filtros" aria-label="Filtros de ocorrências">
      <div><h2 aria-live="polite">{num(pontos.length, 0)} OVTs com {minimo} ou mais ocorrências nos últimos {janela} ciclos</h2>
        <small>{ds || bairro ? `${bairro || ds}. ` : `${num(d.pontos.length, 0)} de ${num(d.armadilhas, 0)} OVTs concentram ${num(parcela, 0)}% das ${num(d.ocorrencias, 0)} ocorrências. `}Fechado e recusado aparecem juntos como sem acesso no histórico.</small></div>
      <div class="oc-controles">
        <div class="op-chips" role="group" aria-label="Tipos de ocorrência">{TIPOS.map(([k, n, c]) => <button type="button" key={k} class={tipos.includes(k) ? "ativo" : ""} aria-pressed={tipos.includes(k)} onClick={() => alternar(k)}><i style={{ background: c }} />{n}</button>)}</div>
        <div class="janelas pequena" role="group" aria-label="Período">{([6, 12, 24] as const).map((n) => <button type="button" key={n} class={janela === n ? "ativo" : ""} aria-pressed={janela === n} onClick={() => { setJanela(n); if (minimo > n) setMinimo(n); }}>{n} ciclos</button>)}</div>
        <label class="op-filtro">Mínimo<select value={minimo} onChange={(e) => setMinimo(Number((e.target as HTMLSelectElement).value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n === 1 ? "1 ocorrência" : `${n} ocorrências`}</option>)}</select></label>
        <label class="op-filtro">Distrito Sanitário<select value={ds} onChange={(e) => { setDs((e.target as HTMLSelectElement).value); setBairro(""); setSel(null); setLimite(PASSO_LISTA); }}><option value="">Todos</option>{dsLista.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label class="op-filtro">Bairro<select value={bairro} onChange={(e) => { setBairro((e.target as HTMLSelectElement).value); setSel(null); setLimite(PASSO_LISTA); }}><option value="">Todos</option>{bairros.map((x) => <option key={x}>{x}</option>)}</select></label>
        <button type="button" class="oc-exportar" disabled={!pontos.length} onClick={() => exportar(pontos, janela)}>Exportar CSV</button>
      </div>
    </section>
    <div class="vig-corpo">
      <section class="cartao vig-mapa" aria-label="Mapa de ocorrências"><div class="cab"><div><h2>Onde a coleta falha com mais frequência</h2><small>Pontos maiores e mais escuros repetem mais{semPosicao ? `. ${semPosicao} sem posição ficam só na lista` : ""}</small></div></div>
        <MapaOcorrencias pontos={pontos} janela={janela} sel={sel} enquadramento={`${ds}|${bairro}|${janela}|${minimo}|${tipos.join(",")}`} onSel={escolher} /></section>
      <section class="cartao oc-lista" aria-label="Lista de ovitrampas com ocorrências">
        <h2>Mais reincidentes primeiro</h2>
        <small>Cada quadrado é um ciclo, do mais antigo ao mais recente</small>
        <p class="oc-legenda">{TIPOS.filter((t) => tipos.includes(t[0])).map(([k, n, c]) => <span key={k}><i style={{ background: c }} />{n}</span>)}</p>
        {!pontos.length ? <p class="vazio">Nenhuma OVT com esses filtros.</p> : <ol>{pontos.slice(0, limite).map((p) => { const h = new Map(p.historico.map((x) => [x.ciclo_id, x.tipo])); return <li key={p.id} id={`oc-${p.id}`} class={sel === p.id ? "selecionado" : ""}><button type="button" aria-pressed={sel === p.id} onClick={() => setSel(p.id)}>
          <span class="oc-nome"><b>{p.codigo}</b><small>{endereco(p)}</small><small>{p.bairro ?? "Sem bairro"} · {p.ds ?? "—"}{p.quarteirao ? ` · QT ${p.quarteirao}` : ""}</small></span>
          <strong aria-label={`${p.total} ocorrências: ${TIPOS.filter((t) => p[t[0]]).map((t) => `${p[t[0]]} ${t[1].toLowerCase()}`).join(", ")}`}>{p.total}</strong>
          <span class="oc-ciclos" aria-hidden="true">{d.ciclos.map((c) => { const t = h.get(c.id); return <i key={c.id} title={`Ciclo ${c.numero}/${c.ano}: ${t ? NOME[t] : "sem ocorrência"}`} style={t ? { background: COR[t] } : undefined} />; })}</span>
        </button></li>; })}</ol>}
        {pontos.length > limite && <button type="button" class="oc-mais" onClick={() => setLimite((n) => n + PASSO_LISTA)}>Mostrar mais ({num(pontos.length - limite, 0)})</button>}
      </section>
    </div>
    <p class="fonte">Fonte: planilhas da GEVACZ. Ocorrência é a palheta sem leitura válida no ciclo por falta de acesso, extravio ou recuperação. Repetição indica dificuldade de coleta, não maior infestação. Uso interno: contém endereços.</p>
  </>;
}
