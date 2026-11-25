import BotaoExpandir from "./BotaoExpandir";
import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, num } from "./api";
import { abrirGrupo, adicionarPontos, CATEGORIA, comDistanciaEdl, desenharAcao, mostrarModoRaio, mostrarPontos, pintarRaio, pontoEm, RAIO_ACAO_M, SITUACAO as SITUACAO_PONTO, type TipoPonto } from "./camadasPontos";
import { adicionarDestaqueDistrito, atualizarDestaqueDistrito } from "./camadasDistrito";
import { adicionarRotulosBairros, mostrarRotulosBairros } from "./rotulosBairros";
import LegendaEdl from "./LegendaEdl";
import { useVisual } from "./estado";
import { ControleEnquadrar } from "./mapaBase";
import { carregarNomesHexagono, nomeHexagono } from "./hexagonos";
import SeletorPontos, { type EstadoPontos } from "./SeletorPontos";
import SeletorVisual from "./SeletorVisual";
import { AMOSTRA_MINIMA, COR_SEM_DADO, expressaoClasses, INDICADORES, rotulosEscala, type Indicador } from "./visual";

export type NivelOvt = "hexagono" | "bairro" | "distrito";
export type ValorOvt = { ido: number | null; idv: number | null; ipo: number | null; cobertura: number | null; n: number; palhetas: number; situacao: string; variacao_pct: number | null; nome?: string | null; distrito?: string | null; distrito_id?: number | null };
export type ValoresOvt = Record<string, ValorOvt>;
export type UnidadeSelecionada = { nivel: "municipio" | NivelOvt; id: number; nome: string };

export const SITUACAO: Record<string, string> = { sustentada: "Elevação sustentada", atencao: "Alta neste ciclo", dentro_do_padrao: "Dentro do padrão", amostra_baixa: "Amostra baixa", sem_base: "Histórico curto" };
const LIMITES: [[number, number], [number, number]] = [[-35.0167, -8.1551], [-34.859, -7.9292]];
const CONSULTA = "municipios=2611606";
const CAMADAS = ["vig-grade", "vig-distritos", "vig-bairros"];
const enquadramento = (el: HTMLElement) => (el.clientWidth < 560 ? { top: 16, bottom: 36, left: 16, right: 16 } : { top: 20, bottom: 42, left: 170, right: 56 });

function limitesDe(features: any[]): [[number, number], [number, number]] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const ver = (x: any) => { if (typeof x[0] === "number") { a = Math.min(a, x[0]); b = Math.min(b, x[1]); c = Math.max(c, x[0]); d = Math.max(d, x[1]); } else x.forEach(ver); };
  features.forEach((f) => ver(f.geometry.coordinates));
  return Number.isFinite(a) ? [[a, b], [c, d]] : null;
}

export function useValoresOvt(ciclo: number | null | undefined, nivel: NivelOvt, recuperadas = false) {
  const [v, setV] = useState<ValoresOvt | null>(null);
  useEffect(() => {
    if (!ciclo) return;
    let vivo = true;
    api<{ valores: ValoresOvt }>(`/api/v1/vigilancia/territorios?ciclo=${ciclo}&nivel=${nivel}${recuperadas ? "&recuperadas=1" : ""}`).then((j) => { if (vivo) setV(j.valores); }).catch(() => { if (vivo) setV({}); });
    return () => { vivo = false; };
  }, [ciclo, nivel, recuperadas]);
  return v;
}

export type MapaExterno = { nome: string; sufixo: string; escala: { readonly quebras: readonly number[]; readonly cores: readonly string[] }; rotuloHachura: string; rotuloClasse?: string; valores: Record<string, { valor: number | null; pontos: number; edls: number; nome?: string | null }> };
type Props = { recuperadas?: boolean; categoriaEdl?: string | null; raio?: number; raioAcao?: number; externo?: MapaExterno | null; pontosIniciais?: Partial<EstadoPontos>; cicloId: number | null; indicador?: Indicador; titulo: string; foco?: { id: number | string; nivel?: string } | null; onLimparFoco?: () => void; onSelecionar?: (u: UnidadeSelecionada) => void; comPontos?: boolean; pontoFoco?: string | null; onPonto?: (codigo: string | null) => void; comExpandir?: boolean };

export default function MapaOvt({ recuperadas = false, categoriaEdl = null, raio, raioAcao = RAIO_ACAO_M, externo, pontosIniciais, cicloId, indicador = "ido", titulo, foco, onLimparFoco, onSelecionar, comPontos, pontoFoco = null, onPonto, comExpandir = false }: Props) {
  const alvo = useRef<HTMLDivElement>(null);
  const mapa = useRef<MLMap | null>(null);
  const geo = useRef<{ distritos: any[]; bairros: any[] }>({ distritos: [], bairros: [] });
  const [pronto, setPronto] = useState(false);
  useEffect(() => { carregarNomesHexagono(); }, []);
  const ultimoEnquadramento = useRef<[[number, number], [number, number]] | null>(null);
  const { visual, distrito, setDistrito } = useVisual();
  const nivel: NivelOvt = visual === "hexagonos" ? "hexagono" : visual === "bairros" || distrito ? "bairro" : "distrito";
  const valores = useValoresOvt(cicloId, nivel, recuperadas);
  const valoresAtual = useRef<ValoresOvt>({});
  valoresAtual.current = valores ?? {};
  const indicadorAtual = useRef(indicador);
  indicadorAtual.current = indicador;
  const selecionar = useRef(onSelecionar);
  selecionar.current = onSelecionar;
  const avisarPonto = useRef(onPonto);
  avisarPonto.current = onPonto;
  const pontoAberto = useRef<string | null>(null);
  const distritoAtual = useRef(distrito);
  distritoAtual.current = distrito;
  const limparFoco = useRef(onLimparFoco);
  limparFoco.current = onLimparFoco;
  const nivelAtual = useRef(nivel);
  nivelAtual.current = nivel;
  const popup = useRef<maplibregl.Popup | null>(null);
  const hexAplicados = useRef<string[]>([]);
  const hexMarcado = useRef<number | null>(null);
  const focoAtual = useRef(foco);
  focoAtual.current = foco;
  const [pontos, setPontos] = useState<EstadoPontos>({ ovt: false, edl: false, acao: false, ...pontosIniciais });
  const externoAtual = useRef(externo);
  externoAtual.current = externo;
  const pontosAtual = useRef(pontos);
  pontosAtual.current = pontos;
  const [totalPontos, setTotalPontos] = useState<{ ovt: number | null; edl: number | null }>({ ovt: null, edl: null });
  const carregados = useRef<Record<TipoPonto, boolean>>({ ovt: false, edl: false });
  const centro = useRef<[number, number] | null>(null);
  const brutos = useRef<{ ovt?: any; edl?: any }>({});
  const raioAtual = useRef(raio);
  raioAtual.current = raio;
  const raioAcaoAtual = useRef(raioAcao);
  raioAcaoAtual.current = raioAcao;
  const [dadosPontos, setDadosPontos] = useState(0);
  const edlVisiveis = () => { const e = brutos.current.edl; return e && categoriaEdl ? { ...e, features: e.features.filter((f: any) => f.properties.categoria === categoriaEdl) } : e; };

  function fecharPopup() {
    popup.current?.remove();
    popup.current = null;
    pontoAberto.current = null;
    centro.current = null;
    if (mapa.current?.getSource("acao")) desenharAcao(mapa.current, null, raioAcaoAtual.current);
  }

  function abrirPopup(m: MLMap, lngLat: any, linhas: [string, string][]) {
    fecharPopup();
    const el = document.createElement("div");
    for (const [tag, texto] of linhas) { const x = document.createElement(tag); x.textContent = texto; el.append(x); }
    const novo = new maplibregl.Popup({ maxWidth: "240px", closeOnClick: false, offset: 8 });
    novo.on("close", () => { if (popup.current === novo) { popup.current = null; pontoAberto.current = null; centro.current = null; desenharAcao(m, null, raioAcaoAtual.current); } });
    popup.current = novo;
    novo.setLngLat(lngLat).setDOMContent(el).addTo(m);
  }

  function abrirPonto(m: MLMap, f: any) {
    const p = f.properties, c = f.geometry.coordinates as [number, number];
    const linhas: [string, string][] = f.source === "ovt" || f.source === "ovt-raio"
      ? [["strong", `Ovitrampa ${p.id}`], ["div", p.situacao ? SITUACAO_PONTO[p.situacao] ?? p.situacao : "Sem contagem"], ["small", `${p.bairro} · ${p.distrito}`], ...(p.ciclo ? [["small", `Último ciclo: ${p.ciclo} de ${p.ano}`] as [string, string]] : []), ...(p.d_edl != null ? [["small", `EDL mais próxima: ${num(p.d_edl, 0)} m`] as [string, string]] : [])]
      : [["strong", "Estação disseminadora"], ["div", CATEGORIA[p.categoria] ?? p.categoria], ["small", `${p.bairro ?? "Bairro não identificado"} · ${p.distrito}`], ...(p.quantidade != null ? [["small", `${num(p.quantidade, 0)} EDLs de referência`] as [string, string]] : [])];
    if (pontosAtual.current.acao && raioAtual.current === undefined) linhas.push(["small", `Raio de ação: ${num(raioAcaoAtual.current, 0)} m`]);
    abrirPopup(m, c, linhas);
    if (f.source === "ovt" || f.source === "ovt-raio") { pontoAberto.current = String(p.id); avisarPonto.current?.(String(p.id)); }
    centro.current = c;
    if (pontosAtual.current.acao && raioAtual.current === undefined) desenharAcao(m, c, raioAcaoAtual.current);
  }

  useEffect(() => {
    const m = new maplibregl.Map({ container: alvo.current!, style: "https://tiles.openfreemap.org/styles/positron", bounds: LIMITES, fitBoundsOptions: { padding: enquadramento(alvo.current!) }, attributionControl: { compact: true } });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new ControleEnquadrar(() => {
      const l = ultimoEnquadramento.current ?? LIMITES;
      m.fitBounds(l, { padding: enquadramento(m.getContainer()), duration: 400, maxZoom: 14 });
    }), "top-right");
    // Sem o mapa de fundo, os dados continuam legíveis sobre um fundo neutro.
    let reserva = false;
    m.on("error", () => { if (!reserva && !m.loaded() && !m.getStyle()?.layers?.length) { reserva = true; m.setStyle({ version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf", sources: {}, layers: [{ id: "fundo", type: "background", paint: { "background-color": "#eef1f4" } }] }); } });
    m.on("load", async () => {
      const [d, b] = await Promise.all([api<any>("/geo/distritos.json"), api<any>("/geo/bairros.json")]);
      geo.current = { distritos: d.features, bairros: b.features };
      m.addSource("distritos", { type: "geojson", data: d, promoteId: "id" });
      m.addSource("bairros", { type: "geojson", data: b, promoteId: "id" });
      m.addSource("grade", { type: "vector", tiles: [`${location.origin}/tiles/grade/{z}/{x}/{y}.mvt?${CONSULTA}`], minzoom: 7, maxzoom: 15, promoteId: { grade: "id" } });
      const tela = document.createElement("canvas"); tela.width = tela.height = 8;
      const c = tela.getContext("2d")!; c.strokeStyle = "#40505f"; c.lineWidth = 1.1; c.beginPath(); c.moveTo(0, 8); c.lineTo(8, 0); c.moveTo(-2, 2); c.lineTo(2, -2); c.moveTo(6, 10); c.lineTo(10, 6); c.stroke();
      m.addImage("amostra", c.getImageData(0, 0, 8, 8));
      const fill = { "fill-color": expressaoClasses(INDICADORES[indicadorAtual.current].escala), "fill-opacity": 0.88 } as any;
      const hachura = { "fill-pattern": "amostra", "fill-opacity": ["case", ["boolean", ["feature-state", "b"], false], 0.8, 0] } as any;
      m.addLayer({ id: "vig-grade", type: "fill", source: "grade", "source-layer": "grade", layout: { visibility: "none" }, paint: { ...fill, "fill-outline-color": "rgba(255,255,255,.35)" } });
      m.addLayer({ id: "vig-grade-h", type: "fill", source: "grade", "source-layer": "grade", layout: { visibility: "none" }, paint: hachura });
      m.addLayer({ id: "vig-grade-sel", type: "line", source: "grade", "source-layer": "grade", layout: { visibility: "none" }, paint: { "line-color": "#05234b", "line-width": 3.5, "line-opacity": ["case", ["boolean", ["feature-state", "s"], false], 1, 0] } });
      m.addLayer({ id: "vig-distritos", type: "fill", source: "distritos", layout: { visibility: "none" }, paint: fill });
      m.addLayer({ id: "vig-bairros", type: "fill", source: "bairros", layout: { visibility: "none" }, paint: fill });
      m.addLayer({ id: "vig-bairros-h", type: "fill", source: "bairros", layout: { visibility: "none" }, paint: hachura });
      m.addLayer({ id: "vig-bairros-l", type: "line", source: "bairros", layout: { visibility: "none" }, paint: { "line-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#ffffff"], "line-width": ["case", ["boolean", ["feature-state", "s"], false], 3, 0.8] } });
      m.addLayer({ id: "vig-distritos-l", type: "line", source: "distritos", paint: { "line-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#05234b"], "line-width": ["case", ["boolean", ["feature-state", "s"], false], 3.5, 1.3] } });
      adicionarDestaqueDistrito(m, "distritos");
      adicionarRotulosBairros(m, "distritos-rotulo");
      adicionarPontos(m);
      for (const l of CAMADAS) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
      }
      m.on("click", (e) => {
        const ponto = pontoEm(m, e.point);
        if (ponto) { if ((ponto.properties as any).cluster) abrirGrupo(m, ponto).catch(() => {}); else abrirPonto(m, ponto); return; }
        const ativas = CAMADAS.filter((l) => m.getLayoutProperty(l, "visibility") === "visible");
        const f = ativas.length ? m.queryRenderedFeatures(e.point, { layers: ativas })[0] : null;
        avisarPonto.current?.(null);
        if (!f) { fecharPopup(); if (distritoAtual.current || focoAtual.current) limparFoco.current?.(); if (distritoAtual.current) setDistrito(null); return; }
        const p: any = f.properties, id = Number(f.id);
        if (f.layer.id === "vig-distritos") { fecharPopup(); selecionar.current?.({ nivel: "distrito", id, nome: String(p.nome) }); setDistrito({ id, nome: String(p.nome) }); return; }
        const ex = externoAtual.current;
        if (ex) {
          const u = ex.valores[String(f.id)];
          const nomeEx = f.layer.id === "vig-grade" ? nomeHexagono(id) : String(p.nome);
          abrirPopup(m, e.lngLat, [["strong", nomeEx], ["div", u?.edls ? `${num(u.edls, 0)} EDLs em ${num(u.pontos, 0)} ${u.pontos === 1 ? "ponto" : "pontos"}` : "Sem EDL cadastrada"], ...(u?.edls ? [["small", `${num(u.valor)} ${ex.sufixo}`] as [string, string]] : [])]);
          return;
        }
        const v = valoresAtual.current[String(f.id)], ind = INDICADORES[indicadorAtual.current], valor = v?.[indicadorAtual.current];
        const nome = f.layer.id === "vig-grade" ? nomeHexagono(id) : String(p.nome);
        abrirPopup(m, e.lngLat, [["strong", nome], ["div", valor == null ? "Sem armadilha ou sem contagem" : `${ind.nome} ${num(valor)}${ind.sufixo}`], ...(v ? [["small", `n = ${num(v.n, 0)} examinadas · ${SITUACAO[v.situacao] ?? ""}`] as [string, string]] : [])]);
        selecionar.current?.({ nivel: f.layer.id === "vig-grade" ? "hexagono" : "bairro", id, nome });
      });
      setPronto(true);
    });
    // O layout pode mudar durante a animação. Sem refazer o enquadramento, o distrito abre pequeno.
    const ajuste = new ResizeObserver(() => {
      m.resize();
      if (ultimoEnquadramento.current) m.fitBounds(ultimoEnquadramento.current, { padding: enquadramento(m.getContainer()), duration: 0, maxZoom: 14 });
    });
    ajuste.observe(alvo.current!);
    // Com o balão aberto, remover o mapa antes dele quebrava a troca de tela.
    return () => { ajuste.disconnect(); fecharPopup(); m.remove(); };
  }, []);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    const ver = (l: string, v: boolean) => m.setLayoutProperty(l, "visibility", v ? "visible" : "none");
    ver("vig-grade", nivel === "hexagono"); ver("vig-grade-h", nivel === "hexagono"); ver("vig-grade-sel", nivel === "hexagono"); ver("vig-distritos", visual === "distritos");
    ver("vig-bairros", nivel === "bairro"); ver("vig-bairros-h", nivel === "bairro"); ver("vig-bairros-l", nivel === "bairro");
    const filtro: any = distrito ? ["==", ["get", "distrito_id"], distrito.id] : null;
    for (const l of ["vig-bairros", "vig-bairros-h", "vig-bairros-l"]) m.setFilter(l, filtro);
    mostrarRotulosBairros(m, nivel === "bairro" ? "todos" : nivel === "hexagono" ? "zoom" : "nenhum", filtro);
    atualizarDestaqueDistrito(m, "vig-distritos", nivel !== "hexagono", nivel === "bairro" && distrito ? distrito.id : null);
    fecharPopup();
    const limites = nivel === "bairro" && distrito ? limitesDe(geo.current.bairros.filter((f) => f.properties.distrito_id === distrito.id)) : LIMITES;
    ultimoEnquadramento.current = limites;
    if (limites) m.fitBounds(limites, { padding: enquadramento(m.getContainer()), duration: 400, maxZoom: 14 });
  }, [pronto, nivel, visual, distrito?.id]);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || (!valores && !externo)) return;
    const escala = expressaoClasses(externo?.escala ?? INDICADORES[indicador].escala);
    for (const l of CAMADAS) if (l !== "vig-distritos" || nivel === "distrito") m.setPaintProperty(l, "fill-color", escala);
    // Sem EDL é comum nos hexágonos, então a hachura fica leve para não dominar o mapa.
    const forca = externo ? 0.22 : 0.8;
    for (const l of ["vig-grade-h", "vig-bairros-h"]) m.setPaintProperty(l, "fill-opacity", ["case", ["boolean", ["feature-state", "b"], false], forca, 0]);
    const estado = (source: string, sourceLayer: string | undefined, id: any) => {
      if (externo) {
        const u = externo.valores[String(id)];
        m.setFeatureState({ source, sourceLayer, id }, { v: u?.valor ?? null, b: u?.valor === 0 });
        return;
      }
      const v = valores?.[String(id)];
      m.setFeatureState({ source, sourceLayer, id }, { v: v?.[indicador] ?? null, b: !!v && v.n < AMOSTRA_MINIMA });
    };
    if (nivel === "hexagono") {
      // Hexágono que tinha valor em outro ciclo não pode conservar a cor antiga.
      const atuais = Object.keys(externo?.valores ?? valores ?? {});
      const ids = new Set([...hexAplicados.current, ...atuais]);
      for (const id of ids) estado("grade", "grade", id);
      hexAplicados.current = atuais;
    } else {
      const fonte = nivel === "bairro" ? "bairros" : "distritos";
      for (const f of geo.current[fonte]) estado(fonte, undefined, f.id);
    }
  }, [pronto, valores, indicador, nivel, externo]);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    for (const f of geo.current.bairros) m.setFeatureState({ source: "bairros", id: f.id }, { s: foco?.nivel !== "hexagono" && String(f.id) === String(foco?.id) });
    // O id promovido da malha não funciona em filtro, por isso o destaque usa o estado da feição.
    const hexNovo = nivel === "hexagono" && foco?.nivel === "hexagono" ? Number(foco.id) : null;
    if (hexMarcado.current !== null && hexMarcado.current !== hexNovo) m.setFeatureState({ source: "grade", sourceLayer: "grade", id: hexMarcado.current }, { s: false });
    if (hexNovo !== null) m.setFeatureState({ source: "grade", sourceLayer: "grade", id: hexNovo }, { s: true });
    hexMarcado.current = hexNovo;
    if (!foco || nivel !== "bairro" || foco.nivel === "hexagono" || !distrito) return;
    const f = geo.current.bairros.find((x) => String(x.id) === String(foco.id));
    const l = f ? limitesDe([f]) : null;
    ultimoEnquadramento.current = l;
    if (l) m.fitBounds(l, { padding: 70, duration: 450, maxZoom: 15 });
  }, [pronto, foco?.id, foco?.nivel, nivel]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && (distritoAtual.current || focoAtual.current)) { fecharPopup(); limparFoco.current?.(); if (distritoAtual.current) setDistrito(null); } };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, []);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || !comPontos) return;
    for (const tipo of ["ovt", "edl"] as TipoPonto[]) {
      mostrarPontos(m, tipo, pontos[tipo]);
      if (pontos[tipo] && !carregados.current[tipo]) {
        carregados.current[tipo] = true;
        api<any>(`/geo/${tipo === "ovt" ? "ovitrampas" : "edls"}.json`).then((g) => { if (!m.style) return; brutos.current[tipo] = g; (m.getSource(tipo) as maplibregl.GeoJSONSource).setData(g); setTotalPontos((t) => ({ ...t, [tipo]: g.features.length })); setDadosPontos((n) => n + 1); }).catch(() => { carregados.current[tipo] = false; });
      }
    }
    const emRaio = raio !== undefined && pontos.ovt && pontos.edl && !!brutos.current.ovt && !!brutos.current.edl;
    mostrarModoRaio(m, emRaio);
    if (raio !== undefined) {
      desenharAcao(m, pontos.acao && pontos.edl && brutos.current.edl ? edlVisiveis().features.map((f: any) => f.geometry.coordinates) : null, raio);
      pintarRaio(m, raio);
    } else desenharAcao(m, pontos.acao ? centro.current : null, raioAcao);
  }, [pronto, pontos, comPontos, raio, raioAcao, dadosPontos, categoriaEdl]);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || raio === undefined || !brutos.current.ovt || !brutos.current.edl) return;
    const edl = edlVisiveis();
    (m.getSource("edl") as maplibregl.GeoJSONSource).setData(edl);
    (m.getSource("ovt-raio") as maplibregl.GeoJSONSource).setData(comDistanciaEdl(brutos.current.ovt, edl));
  }, [pronto, dadosPontos, categoriaEdl]);

  // A busca abre a mesma OVT do clique, ligando a camada se ela estiver desligada.
  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || !comPontos) return;
    if (!pontoFoco) { if (pontoAberto.current) fecharPopup(); return; }
    if (pontoAberto.current === pontoFoco) return;
    if (!pontos.ovt) { setPontos((p) => ({ ...p, ovt: true })); return; }
    const f = brutos.current.ovt?.features.find((x: any) => String(x.properties.id) === pontoFoco);
    if (!f) return;
    m.easeTo({ center: f.geometry.coordinates, zoom: Math.max(m.getZoom(), 15.5), duration: 450 });
    abrirPonto(m, { ...f, source: "ovt" });
  }, [pronto, comPontos, pontoFoco, pontos.ovt, dadosPontos]);

  const ind = externo ? { nome: externo.nome, escala: externo.escala, sufixo: externo.rotuloClasse ?? "" } : INDICADORES[indicador];
  return <section class="cartao vig-mapa" aria-label={`Mapa de ${ind.nome}`}>
    <div class="cab"><div><h2>{titulo}</h2><small>{nivel === "hexagono" ? "Hexágonos de 500 m de lado" : distrito ? `Bairros do ${distrito.nome}` : visual === "bairros" ? "Os 94 bairros de Recife" : "Distritos. Selecione um para abrir os bairros"}</small></div><SeletorVisual /></div>
    {comPontos && <SeletorPontos valor={pontos} total={{ ...totalPontos, edl: categoriaEdl && brutos.current.edl ? edlVisiveis().features.length : totalPontos.edl }} rotuloAcao={`Mostrar raio de ${num(raio ?? raioAcao, 0)} m`} descricaoAcao={raio === undefined ? `Usa o raio salvo na tela EDL (${num(raioAcao, 0)} m). A referência de ação da Nota Técnica nº 3/2025 é 200 m.` : `Raio de proximidade escolhido na tela EDL: ${num(raio, 0)} m.`} onChange={(v) => setPontos(!v.ovt && !v.edl ? { ...v, acao: false } : v)} />}
    <div class="vig-mapa-corpo">
      <div ref={alvo} class="mapa" role="application" aria-label={`Mapa de ${ind.nome}. Os valores estão no ranking e nas tabelas desta página.`} />
      {foco ? <button type="button" class="mapa-voltar" onClick={() => { fecharPopup(); onLimparFoco?.(); }}><span aria-hidden="true">‹</span> {distrito ? `Voltar para ${distrito.nome}` : "Todo o Recife"}</button> : distrito && <button type="button" class="mapa-voltar" aria-label="Voltar para todos os distritos" onClick={() => { onLimparFoco?.(); setDistrito(null); }}><span aria-hidden="true">‹</span> Todos os distritos <b>· {distrito.nome}</b></button>}
      {comExpandir && <BotaoExpandir />}
      <div class="vig-legenda"><b>{ind.nome}</b><ul class="legenda-classes">{[...rotulosEscala(ind.escala, ind.sufixo)].reverse().map((c) => <li key={c.nome}><i style={{ background: c.cor }} />{c.nome}</li>)}{externo ? <li><i class="sem-dado" />{externo.rotuloHachura}</li> : <><li><i style={{ background: COR_SEM_DADO }} />sem armadilha ou contagem</li>{nivel !== "distrito" && <li><i class="sem-dado" />menos de {AMOSTRA_MINIMA} palhetas</li>}</>}</ul>{raio !== undefined && pontos.ovt && pontos.edl && <span class="forma-legenda"><span><i class="forma-ovt" />ovitrampa até {num(raio, 0)} m</span><span><i class="forma-ovt vazada" />ovitrampa mais distante</span></span>}{comPontos && pontos.edl && <LegendaEdl />}<small>Quebras naturais, classes fixas</small></div>
    </div>
  </section>;
}
