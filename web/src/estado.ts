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
