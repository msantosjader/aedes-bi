import { useEffect, useState } from "preact/hooks";

export type Tema = "claro" | "escuro";
const CHAVE = "aedes.tema";
const COR_BARRA: Record<Tema, string> = { claro: "#ffffff", escuro: "#05234b" };
const ouvintes = new Set<(t: Tema) => void>();

export const temaAtual = (): Tema => (document.documentElement.dataset.theme === "dark" ? "escuro" : "claro");

function aplicar(t: Tema) {
  document.documentElement.dataset.theme = t === "escuro" ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COR_BARRA[t]);
  ouvintes.forEach((f) => f(t));
}

function salvo(): string | null {
  try { return localStorage.getItem(CHAVE); } catch { return null; }
}

export function alternarTema() {
  const novo: Tema = temaAtual() === "escuro" ? "claro" : "escuro";
  try { localStorage.setItem(CHAVE, novo); } catch { /* preferência opcional */ }
  aplicar(novo);
}

// Sem escolha salva, acompanha o sistema operacional.
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
  if (!salvo()) aplicar(e.matches ? "escuro" : "claro");
});
aplicar(temaAtual());

export function useTema(): Tema {
  const [t, setT] = useState(temaAtual);
  useEffect(() => {
    ouvintes.add(setT);
    setT(temaAtual());
    return () => { ouvintes.delete(setT); };
  }, []);
  return t;
}
