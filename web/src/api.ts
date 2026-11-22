export type MetaAnalise = {
  min: string;
  max: string;
  hoje: string;
  previsao_desde: string | null;
  infodengue_consolidacao_desde: string | null;
  infodengue_inicio: string | null;
  infodengue_ultima_semana: string | null;
  compesa_pendencias: { de: string; ate: string }[];
};

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (r.status === 401) location.reload();
  if (!r.ok) {
    const corpo = await r.json().catch(() => null);
    throw new Error(corpo?.erro ?? `Erro ${r.status}`);
  }
  return r.status === 204 ? (undefined as T) : r.json();
}

export const enviar = (url: string, method: string, body?: unknown) =>
  api(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export const dataBR = (s?: string | null) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
export const dataHora = (s?: string | null) => (s ? new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
export const num = (n: unknown, casas = 1) => (n === null || n === undefined || n === "" ? "—" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: casas }));
export const bytes = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`);
export const somaDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const difDias = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const diaMes = (d: string) => dataBR(d).slice(0, 5);
const se = (n: number) => `${String(n % 100).padStart(2, "0")}/${Math.floor(n / 100)}`;
export const inicioSemana = (dia: string) => somaDias(dia, -new Date(`${dia}T00:00:00Z`).getUTCDay());

export function numeroSemana(inicio: string) {
  const quarta = somaDias(inicio, 3);
  const ano = quarta.slice(0, 4);
  return Number(ano) * 100 + Math.floor(difDias(`${ano}-01-01`, quarta) / 7) + 1;
}

export const rotuloNumeroSemana = (inicio: string) => `SE ${se(numeroSemana(inicio))}`;

/** Semana epidemiológica: domingo a sábado, numerada de 1 a 52 ou 53. */
export const rotuloSemana = (n: number, inicio: string) => `SE ${se(n)} · ${diaMes(inicio)} a ${dataBR(somaDias(inicio, 6))}`;
export const rotuloPeriodo = (ini: number, fim: number, dIni: string, dFim: string) => {
  if (ini === fim) return rotuloSemana(ini, dIni);
  const semanas = Math.floor(ini / 100) === Math.floor(fim / 100) ? `SE ${String(ini % 100).padStart(2, "0")} a ${se(fim)}` : `SE ${se(ini)} a ${se(fim)}`;
  return `${semanas} · ${dataBR(dIni)} a ${dataBR(somaDias(dFim, 6))}`;
};
