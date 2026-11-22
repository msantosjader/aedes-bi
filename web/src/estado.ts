import { useEffect, useState } from "preact/hooks";

type Valor = string | ((atual: string) => string);
let dia = "";
const ouvintes = new Set<(d: string) => void>();

export function definirDia(v: Valor) {
  const novo = typeof v === "function" ? v(dia) : v;
  if (novo === dia) return;
  dia = novo;
  ouvintes.forEach((f) => f(dia));
}

/** Data compartilhada entre as abas de análise. */
export function useDia(): [string, (v: Valor) => void] {
  const [d, setD] = useState(dia);
  useEffect(() => {
    ouvintes.add(setD);
    setD(dia);
    return () => { ouvintes.delete(setD); };
  }, []);
  return [d, definirDia];
}

const CHAVE_PAINEL = "aedes.painel";
let expandida = (() => { try { return localStorage.getItem(CHAVE_PAINEL) === "expandido"; } catch { return false; } })();
const ouvintesPainel = new Set<(v: boolean) => void>();

function definirExpandida(v: boolean | ((atual: boolean) => boolean)) {
  expandida = typeof v === "function" ? v(expandida) : v;
  try { localStorage.setItem(CHAVE_PAINEL, expandida ? "expandido" : "normal"); } catch { /* preferência opcional */ }
  ouvintesPainel.forEach((f) => f(expandida));
}

/** Largura da barra lateral, compartilhada entre as abas. */
export function useExpandida(): [boolean, typeof definirExpandida] {
  const [v, setV] = useState(expandida);
  useEffect(() => {
    ouvintesPainel.add(setV);
    setV(expandida);
    return () => { ouvintesPainel.delete(setV); };
  }, []);
  return [v, definirExpandida];
}

export const PERIODOS = [7, 15, 30] as const;
export type Periodo = (typeof PERIODOS)[number];
const CHAVE_PERIODO = "aedes.periodo";
let periodo: Periodo = (() => { try { const v = Number(localStorage.getItem(CHAVE_PERIODO)); return PERIODOS.includes(v as Periodo) ? (v as Periodo) : 7; } catch { return 7; } })();
const ouvintesPeriodo = new Set<(p: Periodo) => void>();

function definirPeriodo(p: Periodo) {
  periodo = p;
  try { localStorage.setItem(CHAVE_PERIODO, String(p)); } catch { /* preferência opcional */ }
  ouvintesPeriodo.forEach((f) => f(p));
}

/** Período de análise, compartilhado entre as abas com mapa. */
export function usePeriodo(): [Periodo, (p: Periodo) => void] {
  const [v, setV] = useState(periodo);
  useEffect(() => {
    ouvintesPeriodo.add(setV);
    setV(periodo);
    return () => { ouvintesPeriodo.delete(setV); };
  }, []);
  return [v, definirPeriodo];
}

export type Visual = "hexagonos" | "distritos" | "bairros";
export type DistritoAberto = { id: number; nome: string } | null;
const CHAVE_VISUAL = "aedes.visual";
const CHAVE_DISTRITO = "aedes.visual.distrito";
let visual: Visual = (() => {
  try {
    const v = localStorage.getItem(CHAVE_VISUAL);
    return v === "unidades" || v === "distritos" ? "distritos" : v === "bairros" ? "bairros" : "hexagonos"; // "unidades" é a preferência antiga.
  } catch { return "hexagonos"; }
})();
let distritoAberto: DistritoAberto = (() => {
  try {
    if (visual !== "distritos") return null;
    const d = JSON.parse(localStorage.getItem(CHAVE_DISTRITO) ?? "null");
    return Number.isInteger(d?.id) && d.id > 0 && typeof d.nome === "string" ? { id: d.id, nome: d.nome } : null;
  } catch { return null; }
})();
const ouvintesVisual = new Set<() => void>();

function avisarVisual() { ouvintesVisual.forEach((f) => f()); }

function definirVisual(v: Visual) {
  // Malha e Bairros mostram Recife inteiro. Só a visão Distritos mantém um distrito aberto.
  if (v !== visual) { distritoAberto = null; try { localStorage.removeItem(CHAVE_DISTRITO); } catch { /* preferência opcional */ } }
  visual = v;
  try { localStorage.setItem(CHAVE_VISUAL, v); } catch { /* preferência opcional */ }
  avisarVisual();
}

function definirDistrito(d: DistritoAberto) {
  distritoAberto = d;
  try { d ? localStorage.setItem(CHAVE_DISTRITO, JSON.stringify(d)) : localStorage.removeItem(CHAVE_DISTRITO); } catch { /* preferência opcional */ }
  avisarVisual();
}

/** Visual territorial e distrito aberto, compartilhados entre as abas e guardados ao recarregar. */
export function useVisual(): { visual: Visual; distrito: DistritoAberto; setVisual: (v: Visual) => void; setDistrito: (d: DistritoAberto) => void } {
  const [, atualizar] = useState(0);
  useEffect(() => {
    const f = () => atualizar((n) => n + 1);
    ouvintesVisual.add(f);
    f();
    return () => { ouvintesVisual.delete(f); };
  }, []);
  return { visual, distrito: distritoAberto, setVisual: definirVisual, setDistrito: definirDistrito };
}

let cicloSelecionado: number | null = null;
const ouvintesCiclo = new Set<(id: number | null) => void>();

function definirCiclo(id: number | null) {
  if (id === cicloSelecionado) return;
  cicloSelecionado = id;
  ouvintesCiclo.forEach((f) => f(id));
}

/** Ciclo escolhido, mantido ao trocar de aba. Ao recarregar, volta ao último publicado. */
export function useCiclo(): [number | null, (id: number | null) => void] {
  const [v, setV] = useState(cicloSelecionado);
  useEffect(() => {
    ouvintesCiclo.add(setV);
    setV(cicloSelecionado);
    return () => { ouvintesCiclo.delete(setV); };
  }, []);
  return [v, definirCiclo];
}

let guiaPedido = false;
/** Pede que a explicação dos indicadores abra na próxima visita a Ovitrampas. */
export const pedirGuiaIndicadores = () => { guiaPedido = true; };
export const consumirGuiaIndicadores = () => { const v = guiaPedido; guiaPedido = false; return v; };

const CHAVE_RAIO_EDL = "aedes.raio-edl";
const raioValido = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 50 && v <= 1000 && v % 50 === 0;
let raioProximidade = (() => { try { const v = Number(localStorage.getItem(CHAVE_RAIO_EDL)); return raioValido(v) ? v : 200; } catch { return 200; } })();
const ouvintesRaio = new Set<(v: number) => void>();

function definirRaioProximidade(v: number) {
  if (!raioValido(v) || v === raioProximidade) return;
  raioProximidade = v;
  try { localStorage.setItem(CHAVE_RAIO_EDL, String(v)); } catch { /* preferência opcional */ }
  ouvintesRaio.forEach((f) => f(v));
}

/** Raio de proximidade escolhido em EDL, compartilhado com o mapa de Ovitrampas e salvo no aparelho. */
export function useRaioProximidade(): [number, (v: number) => void] {
  const [v, setV] = useState(raioProximidade);
  useEffect(() => {
    ouvintesRaio.add(setV);
    setV(raioProximidade);
    return () => { ouvintesRaio.delete(setV); };
  }, []);
  return [v, definirRaioProximidade];
}
