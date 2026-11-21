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
