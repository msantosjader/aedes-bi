import { useEffect, useState } from "preact/hooks";
import { api } from "./api";

export const RECIFE = "2611606";
export type Territorio = { modo: "recife" } | { modo: "municipios"; ids: string[] } | { modo: "pe" };
export type FonteCobertura = "chuvas" | "clima" | "compesa" | "infodengue";
export type MunicipioInfo = { ibge: string; nome: string; uf: string; bbox: [number, number, number, number] } & Record<FonteCobertura, boolean>;

const CHAVE = "aedes.territorio";

function normalizar(t: any): Territorio {
  if (t?.modo === "pe") return { modo: "pe" };
  if (t?.modo === "municipios" && Array.isArray(t.ids)) {
    const ids = [...new Set<string>(t.ids.filter((x: unknown) => typeof x === "string" && /^\d{7}$/.test(x)))];
    if (ids.length && !(ids.length === 1 && ids[0] === RECIFE)) return { modo: "municipios", ids };
  }
  return { modo: "recife" };
}

let atual: Territorio = (() => { try { return normalizar(JSON.parse(localStorage.getItem(CHAVE) ?? "null")); } catch { return { modo: "recife" } as Territorio; } })();
const ouvintes = new Set<(t: Territorio) => void>();

function definirTerritorio(t: Territorio) {
  atual = normalizar(t);
  try { localStorage.setItem(CHAVE, JSON.stringify(atual)); } catch { /* preferência opcional */ }
  ouvintes.forEach((f) => f(atual));
}

/** Território dos painéis, compartilhado entre as abas. */
export function useTerritorio(): [Territorio, (t: Territorio) => void] {
  const [v, setV] = useState(atual);
  useEffect(() => {
    ouvintes.add(setV);
    setV(atual);
    return () => { ouvintes.delete(setV); };
  }, []);
  return [v, definirTerritorio];
}

let cacheMunicipios: Promise<MunicipioInfo[]> | null = null;

export function useMunicipios(): MunicipioInfo[] {
  const [lista, setLista] = useState<MunicipioInfo[]>([]);
  useEffect(() => {
    let vivo = true;
    cacheMunicipios ??= api<MunicipioInfo[]>("/api/v1/municipios").catch((e) => { cacheMunicipios = null; throw e; });
    cacheMunicipios.then((l) => { if (vivo) setLista(l); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  return lista;
}

export const atualizarMunicipios = () => { cacheMunicipios = null; };

export const consultaTerritorio = (t: Territorio) => (t.modo === "pe" ? "uf=PE" : `municipios=${t.modo === "recife" ? RECIFE : t.ids.join(",")}`);

export const idsTerritorio = (t: Territorio, lista: MunicipioInfo[]) => (t.modo === "pe" ? lista.map((m) => m.ibge) : t.modo === "recife" ? [RECIFE] : t.ids);

export function rotuloTerritorio(t: Territorio, lista: MunicipioInfo[]) {
  if (t.modo === "recife") return "Recife";
  if (t.modo === "pe") return "Pernambuco";
  if (t.ids.length === 1) return lista.find((m) => m.ibge === t.ids[0])?.nome ?? "1 município";
  return `${t.ids.length} municípios`;
}

export function limitesTerritorio(t: Territorio, lista: MunicipioInfo[]): [[number, number], [number, number]] | null {
  const ids = new Set(idsTerritorio(t, lista));
  const caixas = lista.filter((m) => ids.has(m.ibge)).map((m) => m.bbox);
  if (!caixas.length) return null;
  return [[Math.min(...caixas.map((b) => b[0])), Math.min(...caixas.map((b) => b[1]))],
    [Math.max(...caixas.map((b) => b[2])), Math.max(...caixas.map((b) => b[3]))]];
}
