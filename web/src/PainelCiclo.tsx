import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { pode } from "./acesso";
import { dataBR, num } from "./api";
import BotaoExpandir from "./BotaoExpandir";
import { adicionarRotulosBairros, mostrarRotulosBairros } from "./rotulosBairros";
import { useExpandida } from "./estado";
import { chamar, dataHoraBR } from "./operacaoApi";
import Dica from "./Dica";

export type PalhetaFase = { agente_rota?: string | null; id: number; codigo: string; ds: string; bairro: string; logradouro: string | null; numero: string | null; lat: number | null; lon: number | null; situacao: string | null; ovos: number | null; contagens: number; tecnico: string | null; visita_em: string | null; apoio_em: string | null; laboratorio_em: string | null; leitura_em: string | null; devolucao: string | null; conflito: boolean; fase: string };
type EdlPainel = { id: number; bairro: string | null; ds: string; quantidade: number | null; endereco: string | null; numero: string | null; lat: number | null; lon: number | null; ultima_visita: string | null };
type Evento = { id: string; tipo: string; ocorrido_em: string; recebido_em: string; dados: Record<string, any>; perfil?: string | null; registrado_por?: string | null; atuando_como?: string | null };
const NOME_PERFIL: Record<string, string> = { administrador: "Administrador", gestor: "Gestor", analista: "Analista", supervisor: "Supervisor", apoio: "Apoio", laboratorio: "Laboratório", agente: "Agente", consulta: "Consulta" };

export const FASES: [string, string, string][] = [["a_visitar", "A visitar", "#c4ccd6"], ["visitada", "Visitada", "#8fc1ee"], ["apoio", "No ponto de apoio", "#3f8fd6"], ["laboratorio", "No laboratório", "#125a9e"], ["lida", "Contada", "#0d8a65"], ["fechado", "Fechado", "#f0a468"], ["recusado", "Recusado", "#d9701f"], ["ovt_seca", "OVT seca", "#b9a13a"], ["ovt_extraviada", "OVT extraviada", "#b13f0c"], ["palheta_extraviada", "Palheta extraviada", "#7a2b08"], ["recuperada", "Recuperada, para contagem", "#6d4bb0"], ["substituida", "Substituída, sem contagem", "#a99bd0"]];
const NOME = Object.fromEntries(FASES.map((f) => [f[0], f[1]])), COR = Object.fromEntries(FASES.map((f) => [f[0], f[2]]));
const PERDAS = ["fechado", "recusado", "ovt_seca", "ovt_extraviada", "palheta_extraviada", "recuperada", "substituida"];
const dsNum = (s: string) => ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"].indexOf(s.replace("DS ", ""));
const textoEvento = (e: Evento, n: number) => e.tipo === "visita" ? `Visita: ${e.dados.situacao === "recuperada" ? (e.dados.contar ? "recuperada, enviada para contagem" : "recuperada e substituída, sem contagem") : NOME[e.dados.situacao] ?? e.dados.situacao}${e.dados.ciclo_recuperacao ? ` no ciclo ${e.dados.ciclo_recuperacao}` : ""}${e.dados.resolucao ? " (decisão de conflito)" : ""}${e.dados.endereco_novo ? `. Novo endereço: ${e.dados.endereco_novo}` : ""}`
  : e.tipo === "etapa" ? `Chegou ${e.dados.etapa === "apoio" ? "ao ponto de apoio" : "ao laboratório"}${e.dados.responsavel ?? e.registrado_por ? `. Recebido por: ${e.dados.responsavel ?? e.registrado_por}` : ""}`
  : e.tipo === "conferencia" ? "Contagem conferida"
  : e.tipo === "leitura" ? `${n}ª contagem: ${num(e.dados.ovos, 0)} ovos${e.dados.tecnico ? `. Técnico: ${e.dados.tecnico}` : ""}` : `Devolvida ao laboratório: ${e.dados.motivo}`;

function Auditoria({ p, onFechar }: { p: PalhetaFase; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [ev, setEv] = useState<Evento[] | null>(null);
  useEffect(() => { caixa.current?.showModal(); chamar<Evento[]>(`/palhetas/${p.id}/eventos`).then(setEv).catch(() => setEv([])); }, []);
  let n = 0;
  return <dialog ref={caixa} class="op-dialogo op-auditoria" aria-label={`Histórico de ${p.codigo}`} onClose={onFechar}>
    <header><div><h2>{p.codigo}</h2><small>{p.logradouro}{p.numero ? `, ${p.numero}` : ""} · {p.bairro} · {p.ds}</small></div><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <p><span class="op-fase" style={{ "--c": COR[p.fase] } as any}>{NOME[p.fase]}</span>{p.ovos !== null && <b> {num(p.ovos, 0)} ovos</b>}</p>
    {!ev ? <p class="vazio">Carregando…</p> : !ev.length ? <p class="vazio">Nenhum registro neste ciclo.</p> : <ol class="op-linha-tempo">{ev.map((e) => { if (e.tipo === "leitura") n++; return <li key={e.id}><b>{textoEvento(e, n)}</b>{e.tipo === "visita" && e.dados.agente && <small>Preenchida por {e.dados.agente}{e.dados.matricula ? ` (${e.dados.matricula})` : ""}{e.dados.supervisor ? ` · Supervisor: ${e.dados.supervisor}` : ""}</small>}<small>Ocorreu em {dataHoraBR(e.ocorrido_em)} · {e.dados.origem === "ficha_papel" ? "digitado" : "registrado"} em {dataHoraBR(e.recebido_em)}{e.registrado_por ? ` por ${e.registrado_por}${e.atuando_como ? `, como ${e.atuando_como}` : e.perfil ? `, como ${NOME_PERFIL[e.perfil] ?? e.perfil}` : ""}` : ""}</small></li>; })}</ol>}
  </dialog>;
}

const imagemEdl = (preenchido: boolean) => {
  const t = 22, c = document.createElement("canvas"); c.width = c.height = t;
  const x = c.getContext("2d")!; x.beginPath(); x.moveTo(t / 2, 2); x.lineTo(t - 2, t / 2); x.lineTo(t / 2, t - 2); x.lineTo(2, t / 2); x.closePath();
  x.fillStyle = preenchido ? "#05234b" : "#ffffff"; x.fill(); x.lineWidth = 2.5; x.strokeStyle = "#05234b"; x.stroke();
  return x.getImageData(0, 0, t, t);
};

function MapaFases({ lista, edls, enquadramento, onPonto }: { lista: PalhetaFase[]; edls: EdlPainel[]; enquadramento: string; onPonto: (id: number) => void }) {
  const alvo = useRef<HTMLDivElement>(null), mapa = useRef<any>(null), pronto = useRef(false), atual = useRef(lista), clique = useRef(onPonto), atualEdl = useRef(edls);
  atual.current = lista; clique.current = onPonto; atualEdl.current = edls;
  const dadosEdl = () => ({ type: "FeatureCollection", features: atualEdl.current.filter((x) => x.lat !== null).map((x) => ({ type: "Feature", properties: { local: `${x.endereco ?? "Sem endereço"}${x.numero ? `, ${x.numero}` : ""}`, detalhe: `${x.bairro ?? "Sem bairro"} · ${x.ds} · ${num(x.quantidade ?? 0, 0)} EDLs`, visita: x.ultima_visita ? `Última visita: ${dataBR(x.ultima_visita)}` : "Sem visita registrada", icone: x.ultima_visita ? "edl-com" : "edl-sem" }, geometry: { type: "Point", coordinates: [Number(x.lon), Number(x.lat)] } })) });
  const dados = () => ({ type: "FeatureCollection", features: atual.current.filter((p) => p.lat !== null).map((p) => ({ type: "Feature", properties: { id: p.id, fase: p.fase, codigo: p.codigo }, geometry: { type: "Point", coordinates: [Number(p.lon), Number(p.lat)] } })) });
  const enquadrar = () => { const f = dados().features; if (!f.length || !mapa.current) return; const x = f.map((p) => p.geometry.coordinates[0]), y = f.map((p) => p.geometry.coordinates[1]); mapa.current.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: 34, maxZoom: 16, duration: 250 }); };
  useEffect(() => {
    let vivo = true, ajuste: ResizeObserver | undefined;
    Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([g]) => {
      if (!vivo || !alvo.current) return;
      const ml = (g as any).default ?? g;
      const m = new ml.Map({ container: alvo.current, style: "https://tiles.openfreemap.org/styles/positron", bounds: [[-35.0167, -8.1551], [-34.859, -7.9292]], fitBoundsOptions: { padding: 20 }, attributionControl: { compact: true } });
      mapa.current = m;
      ajuste = new ResizeObserver(() => m.resize());
      ajuste.observe(alvo.current);
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.on("load", () => {
        m.addSource("p", { type: "geojson", data: dados() });
        m.addLayer({ id: "p", type: "circle", source: "p", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2.6, 13, 4.5, 16, 8], "circle-color": ["match", ["get", "fase"], ...FASES.flatMap((f) => [f[0], f[2]]), "#999"], "circle-stroke-color": "#05234b", "circle-stroke-width": 0.7 } });
        adicionarRotulosBairros(m, "p"); mostrarRotulosBairros(m, "zoom");
        m.addImage("edl-com", imagemEdl(true)); m.addImage("edl-sem", imagemEdl(false));
        m.addSource("edl", { type: "geojson", data: dadosEdl() });
        m.addLayer({ id: "edl", type: "symbol", source: "edl", layout: { "icon-image": ["get", "icone"], "icon-allow-overlap": true, "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.3, 13, 0.5, 16, 0.95] } });
        m.on("click", "edl", (e: any) => {
          const p = e.features[0].properties, caixa = document.createElement("div"), titulo = document.createElement("b"); caixa.className = "op-edl-popup"; titulo.textContent = p.local; caixa.append(titulo);
          for (const t of [p.detalhe, p.visita]) { const l = document.createElement("small"); l.textContent = t; caixa.append(l); }
          new ml.Popup({ offset: 10 }).setLngLat(e.features[0].geometry.coordinates).setDOMContent(caixa).addTo(m);
        });
        m.on("mouseenter", "edl", () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", "edl", () => { m.getCanvas().style.cursor = ""; });
        m.on("click", "p", (e: any) => { if (!m.queryRenderedFeatures(e.point, { layers: ["edl"] }).length) clique.current(Number(e.features[0].properties.id)); });
        m.on("mouseenter", "p", () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", "p", () => { m.getCanvas().style.cursor = ""; });
        pronto.current = true; enquadrar();
      });
    });
    return () => { vivo = false; ajuste?.disconnect(); mapa.current?.remove(); mapa.current = null; pronto.current = false; };
  }, []);
  useEffect(() => { if (pronto.current) mapa.current.getSource("p").setData(dados()); }, [lista]);
  useEffect(() => { if (pronto.current) enquadrar(); }, [enquadramento]); // A atualização automática não mexe no zoom.
  useEffect(() => { if (pronto.current) mapa.current.getSource("edl").setData(dadosEdl()); }, [edls]);
  return <div ref={alvo} class="op-mapa-fases" role="application" aria-label="Mapa das palhetas por fase" />;
}

type ColunaPalheta = "armadilha" | "bairro" | "ds" | "fase" | "visita" | "apoio" | "laboratorio" | "ovos" | "contagens" | "tecnico";
const COLUNAS: [ColunaPalheta, string, string?][] = [["armadilha", "Armadilha"], ["bairro", "Bairro"], ["ds", "Distrito Sanitário"], ["fase", "Fase"], ["visita", "Visita"], ["apoio", "Apoio"], ["laboratorio", "Laboratório"], ["ovos", "Ovos", "n"], ["contagens", "Contagens", "n"], ["tecnico", "Técnico"]];
const DESC_PRIMEIRO: ColunaPalheta[] = ["visita", "apoio", "laboratorio", "ovos", "contagens"];
const valorColuna = (p: PalhetaFase, c: ColunaPalheta): string | number | null => c === "armadilha" ? p.codigo : c === "bairro" ? p.bairro : c === "ds" ? dsNum(p.ds) : c === "fase" ? FASES.findIndex((f) => f[0] === p.fase) : c === "visita" ? p.visita_em : c === "apoio" ? p.apoio_em : c === "laboratorio" ? p.laboratorio_em : c === "ovos" ? p.ovos : c === "contagens" ? (p.contagens || null) : p.tecnico;
/** Sem valor fica sempre no fim, nos dois sentidos. */
function compararPalhetas(a: PalhetaFase, b: PalhetaFase, c: ColunaPalheta, asc: boolean) {
  const x = valorColuna(a, c), y = valorColuna(b, c);
  if (x === null || y === null) return x === y ? a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }) : x === null ? 1 : -1;
  const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR", { numeric: true });
  return (asc ? r : -r) || a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true });
}

type DicaFases = { x: number; topo?: number; base?: number; nome: string; total: number; ativa: string; fases: { k: string; nome: string; cor: string; v: number }[] };

/** Visão do ciclo inteiro: onde cada palheta está e o que falta. */
export default function PainelCiclo({ lista, titulo, atualizacao = 0 }: { lista: PalhetaFase[]; titulo: string; atualizacao?: number }) {
  const [ds, setDs] = useState(""), [bairro, setBairro] = useState(""), [fase, setFase] = useState(""), [sel, setSel] = useState<PalhetaFase | null>(null);
  const [expandida] = useExpandida(), [dica, setDica] = useState<DicaFases | null>(null);
  useEffect(() => { if (!dica) return; const fechar = () => setDica(null); addEventListener("scroll", fechar, true); return () => removeEventListener("scroll", fechar, true); }, [!!dica]);
  const [edls, setEdls] = useState<EdlPainel[]>([]), [verEdls, setVerEdls] = useState(true), [erroEdls, setErroEdls] = useState(false);
  useEffect(() => { if (!pode("edl_ver", "campo")) return; let vivo = true; chamar<EdlPainel[]>("/edls").then((x) => { if (vivo) { setEdls((a) => (JSON.stringify(a) === JSON.stringify(x) ? a : x)); setErroEdls(false); } }).catch(() => { if (vivo) setErroEdls((e) => e || !edlsCarregadas.current); }); return () => { vivo = false; }; }, [atualizacao]);
  const edlsCarregadas = useRef(false); edlsCarregadas.current = edls.length > 0;
  const edlsTerritorio = useMemo(() => edls.filter((x) => (!ds || x.ds === ds) && (!bairro || x.bairro === bairro)), [edls, ds, bairro]);
  const edlsMapa = useMemo(() => (verEdls ? edlsTerritorio : []), [verEdls, edlsTerritorio]);
  const edlsVisitadas = edlsTerritorio.filter((x) => x.ultima_visita).length;
  const [reincidentes, setReincidentes] = useState<Set<string>>(new Set()), [soReincidentes, setSoReincidentes] = useState(false);
  useEffect(() => { if (!pode("ocorrencias")) return; let vivo = true; chamar<{ pontos: { codigo: string }[] }>("/ocorrencias?janela=12&minimo=3").then((x) => { if (vivo) setReincidentes(new Set(x.pontos.map((p) => p.codigo))); }).catch(() => { if (vivo) setReincidentes(new Set()); }); return () => { vivo = false; }; }, []);
  const noTerritorio = useMemo(() => lista.filter((p) => (!ds || p.ds === ds) && (!bairro || p.bairro === bairro)), [lista, ds, bairro]);
  const filtrada = useMemo(() => noTerritorio.filter((p) => (!fase || p.fase === fase) && (!soReincidentes || reincidentes.has(p.codigo))), [noTerritorio, fase, soReincidentes, reincidentes]);
  const qtdReincidentes = useMemo(() => noTerritorio.filter((p) => (!fase || p.fase === fase) && reincidentes.has(p.codigo)).length, [noTerritorio, fase, reincidentes]);
  const [ordem, setOrdem] = useState<{ c: ColunaPalheta; asc: boolean }>({ c: "armadilha", asc: true });
  const ordenada = useMemo(() => [...filtrada].sort((a, b) => compararPalhetas(a, b, ordem.c, ordem.asc)), [filtrada, ordem]);
  const conta = (k: string, l = noTerritorio) => l.filter((p) => p.fase === k).length;
  const total = noTerritorio.length;
  const chegou = { visitadas: noTerritorio.filter((p) => p.situacao).length, apoio: noTerritorio.filter((p) => p.apoio_em).length, lab: noTerritorio.filter((p) => p.laboratorio_em).length, lidas: noTerritorio.filter((p) => p.ovos !== null && !p.devolucao).length };
  const dsLista = [...new Set(lista.map((p) => p.ds))].sort((a, b) => dsNum(a) - dsNum(b));
  const bairros = [...new Set(lista.filter((p) => !ds || p.ds === ds).map((p) => p.bairro))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const territorioAtual = bairro ? `${bairro} · ${ds}` : ds || "Todos os distritos sanitários";
  const voltarTerritorio = () => bairro ? setBairro("") : setDs("");
  const [porAgente, setPorAgente] = useState(false);
  const grupos = useMemo(() => { const m = new Map<string, PalhetaFase[]>(); for (const p of noTerritorio) { const k = porAgente ? p.agente_rota ?? "Sem agente" : ds ? p.bairro : p.ds; const l = m.get(k); if (l) l.push(p); else m.set(k, [p]); } return [...m.entries()].sort((a, b) => (porAgente ? Number(a[0] === "Sem agente") - Number(b[0] === "Sem agente") || a[0].localeCompare(b[0], "pt-BR") : ds ? a[0].localeCompare(b[0], "pt-BR") : dsNum(a[0]) - dsNum(b[0]))); }, [noTerritorio, ds, porAgente]);
  const etapas: [string, number][] = [["Previstas", total], ["Visitadas", chegou.visitadas], ["No ponto de apoio", chegou.apoio], ["No laboratório", chegou.lab], ["Contadas", chegou.lidas]];
  const perdas = PERDAS.reduce((t, k) => t + conta(k), 0);
  const mostrarDica = (el: Element, nome: string, l: PalhetaFase[], ativa = "") => {
    const r = (el.closest(".op-barra") ?? el).getBoundingClientRect(), acima = r.bottom > innerHeight - 300;
    setDica({ x: Math.max(8, Math.min(r.left, innerWidth - 288)), ...(acima ? { base: innerHeight - r.top + 6 } : { topo: r.bottom + 6 }), nome, total: l.length, ativa, fases: FASES.map(([k, n, c]) => ({ k, nome: n, cor: c, v: conta(k, l) })).filter((f) => f.v) });
  };
  return <>
    <section class="cartao"><div class="op-cab"><div><h2>{titulo}: {num(chegou.lidas, 0)} de {num(total, 0)} palhetas contadas</h2><small>{num(conta("a_visitar"), 0)} ainda sem visita e {num(perdas, 0)} sem contagem possível</small></div>
      <div class="op-cal-acoes"><label class="op-filtro">Distrito Sanitário <select value={ds} onChange={(e) => { setDs((e.target as HTMLSelectElement).value); setBairro(""); }}><option value="">Todos</option>{dsLista.map((d) => <option key={d}>{d}</option>)}</select></label><label class="op-filtro">Bairro <select value={bairro} onChange={(e) => setBairro((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{bairros.map((b) => <option key={b}>{b}</option>)}</select></label></div></div>
      <ol class="op-funil">{etapas.map(([n, v]) => <li key={n}><span>{n}</span><b>{num(v, 0)}</b><small>{total ? num((v * 100) / total, 1) : "0"}%</small><i><u style={{ width: `${total ? (v * 100) / total : 0}%` }} /></i></li>)}</ol>
      <div class="op-chips" role="group" aria-label="Filtrar por fase"><button type="button" aria-pressed={!fase} class={!fase ? "ativo" : ""} onClick={() => setFase("")}>Todas ({num(total, 0)})</button>{FASES.map(([k, n, c]) => { const v = conta(k); return v ? <button type="button" key={k} aria-pressed={fase === k} class={fase === k ? "ativo" : ""} onClick={() => setFase(fase === k ? "" : k)}><i style={{ background: c }} />{n} ({num(v, 0)})</button> : null; })}{reincidentes.size > 0 && <button type="button" class={`op-reincidentes${soReincidentes ? " ativo" : ""}`} aria-pressed={soReincidentes} title="3 ou mais ocorrências nos últimos 12 ciclos" onClick={() => setSoReincidentes((x) => !x)}>Reincidentes ({num(qtdReincidentes, 0)})</button>}</div>
    </section>
    <div class={`op-painel${expandida ? " expandida" : ""}`}><section class="cartao"><div class="op-territorio-cab"><div><h2>Onde está cada palheta<Dica termo="fases" /></h2><small>Visão atual: <b>{territorioAtual}</b>. Clique em um ponto para ver o histórico.</small></div>{(ds || bairro) && <button type="button" class="op-voltar-territorio" onClick={voltarTerritorio} aria-label={bairro ? `Voltar para ${ds}` : "Voltar para todos os distritos sanitários"}>‹ {bairro ? `Voltar para ${ds}` : "Todos os distritos sanitários"}</button>}</div>{pode("edl_ver", "campo") && <div class="op-edl-mapa"><label><input type="checkbox" checked={verEdls} onChange={(e) => setVerEdls((e.target as HTMLInputElement).checked)} />Mostrar EDLs</label><span><i class="com" aria-hidden="true" />com visita</span><span><i aria-hidden="true" />sem visita</span><small>{erroEdls ? "Não foi possível carregar as EDLs" : `${num(edlsVisitadas, 0)} de ${num(edlsTerritorio.length, 0)} locais com visita registrada, em qualquer data`}</small></div>}{pode("pontos", "campo") ? <div class="op-mapa-caixa"><MapaFases lista={filtrada} edls={edlsMapa} enquadramento={`${ds}|${bairro}|${fase}|${soReincidentes}`} onPonto={(id) => setSel(lista.find((p) => p.id === id) ?? null)} /><BotaoExpandir /></div> : <p class="vazio">A posição das palhetas não fica disponível para este perfil.</p>}</section>
      <section class="cartao"><div class="op-territorio-cab"><div><h2>Andamento por {porAgente ? "agente" : ds ? "bairro" : "distrito sanitário"}</h2><small>Visão atual: <b>{territorioAtual}</b>. Barra mostra a fase atual das palhetas.</small><div class="janelas pequena op-agrupar" role="group" aria-label="Agrupar andamento"><button type="button" class={!porAgente ? "ativo" : ""} aria-pressed={!porAgente} onClick={() => setPorAgente(false)}>Território</button><button type="button" class={porAgente ? "ativo" : ""} aria-pressed={porAgente} onClick={() => setPorAgente(true)}>Agente</button></div></div>{(ds || bairro) && <button type="button" class="op-voltar-territorio" onClick={voltarTerritorio} aria-label={bairro ? `Voltar para ${ds}` : "Voltar para todos os distritos sanitários"}>‹ {bairro ? `Voltar para ${ds}` : "Todos os distritos sanitários"}</button>}</div><div class="rolavel op-andamento" tabIndex={0} role="region" aria-label="Andamento"><table><caption class="sr-only">Andamento por território</caption><thead><tr><th scope="col">{porAgente ? "Agente" : ds ? "Bairro" : "Distrito Sanitário"}</th><th scope="col" class="n">Total</th><th scope="col">Fases</th><th scope="col" class="n">Lidas</th></tr></thead><tbody>{grupos.map(([k, l]) => <tr key={k}><th scope="row">{porAgente ? k : <button type="button" class="op-link" onClick={() => (ds ? setBairro(k) : setDs(k))}>{k}</button>}</th><td class="n">{num(l.length, 0)}</td><td><span class="op-barra" tabIndex={0} role="img" aria-label={`${k}: ${FASES.filter((f) => conta(f[0], l)).map((f) => `${f[1]}, ${conta(f[0], l)}`).join("; ")}`} onMouseLeave={() => setDica(null)} onFocus={(e) => mostrarDica(e.currentTarget, k, l)} onBlur={() => setDica(null)}>{FASES.map((f) => { const v = conta(f[0], l); return v ? <i key={f[0]} style={{ flexGrow: v, background: f[2] }} onMouseEnter={(e) => mostrarDica(e.currentTarget, k, l, f[0])} /> : null; })}</span></td><td class="n">{num(conta("lida", l), 0)}</td></tr>)}</tbody></table></div></section></div>
    <section class="cartao"><h2>{num(filtrada.length, 0)} palhetas{fase ? `: ${NOME[fase]}` : ""}</h2><small>Clique no título para classificar e na armadilha para ver o histórico. Mostrando até 200</small>
      <div class="rolavel op-edls" tabIndex={0} role="region" aria-label="Palhetas"><table><caption class="sr-only">Palhetas e etapas</caption><thead><tr>{COLUNAS.map(([c, n, cl]) => <th scope="col" key={c} class={cl} aria-sort={ordem.c === c ? (ordem.asc ? "ascending" : "descending") : "none"}><button type="button" class="op-ordenar" onClick={() => setOrdem((o) => (o.c === c ? { c, asc: !o.asc } : { c, asc: !DESC_PRIMEIRO.includes(c) }))}>{n}<span aria-hidden="true">{ordem.c === c ? (ordem.asc ? " ↑" : " ↓") : " ↕"}</span></button></th>)}</tr></thead>
      <tbody>{ordenada.slice(0, 200).map((p) => <tr key={p.id}><td><button type="button" class="op-link" onClick={() => setSel(p)}>{p.codigo}</button></td><td>{p.bairro}</td><td>{p.ds}</td><td><span class="op-fase" style={{ "--c": COR[p.fase] } as any}>{NOME[p.fase]}</span>{p.conflito && <small class="op-atipico">conflito</small>}</td><td>{dataHoraBR(p.visita_em)}</td><td>{dataHoraBR(p.apoio_em)}</td><td>{dataHoraBR(p.laboratorio_em)}</td><td class="n">{p.ovos === null ? "—" : num(p.ovos, 0)}</td><td class="n">{p.contagens || "—"}</td><td>{p.tecnico ?? "—"}</td></tr>)}</tbody></table></div></section>
    {dica && <div class="op-dica-fases" role="tooltip" style={{ left: dica.x, top: dica.topo, bottom: dica.base }}><b>{dica.nome}</b><small>{num(dica.total, 0)} palhetas</small><ul>{dica.fases.map((f) => <li key={f.k} class={f.k === dica.ativa ? "ativa" : ""}><i style={{ background: f.cor }} /><span>{f.nome}</span><b>{num(f.v, 0)}</b><small>{num((f.v * 100) / dica.total, 1)}%</small></li>)}</ul></div>}
    {sel && <Auditoria key={sel.id} p={sel} onFechar={() => setSel(null)} />}
  </>;
}
