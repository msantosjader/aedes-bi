import { num } from "./api";
import { PALETAS } from "./paletas";

type Escala = { readonly quebras: readonly number[]; readonly cores: readonly string[] };
export type Direcao = "alta" | "queda" | "estavel";

export const ESCALA_IDO: Escala = PALETAS.ido;
export const ESCALA_VARIACAO: Escala = PALETAS.variacao;
export const COR_SEM_DADO = PALETAS.semDado;
export const COR_CONTORNO = PALETAS.contorno;
/** Abaixo disso a taxa é instável: a unidade continua visível, com hachura. */
export const AMOSTRA_MINIMA = 3;
const LIMITE_ESTAVEL = PALETAS.variacao.quebras[2];

/** Índice da classe. Sem valor continua sem classe, para nunca parecer zero. */
export const classe = (v: number | null | undefined, e: Escala) =>
  v === null || v === undefined || !Number.isFinite(v) ? null : e.quebras.filter((q) => v >= q).length;

export const corDe = (v: number | null | undefined, e: Escala) => {
  const c = classe(v, e);
  return c === null ? COR_SEM_DADO : e.cores[c];
};

/** Variação percentual contra o período anterior. Sem base válida, não há variação. */
export function variacaoPct(atual?: number | null, anterior?: number | null) {
  if (atual === null || atual === undefined || anterior === null || anterior === undefined || anterior <= 0) return null;
  return ((atual - anterior) * 100) / anterior;
}

export const direcao = (p: number | null): Direcao | null =>
  p === null ? null : p >= LIMITE_ESTAVEL ? "alta" : p <= -LIMITE_ESTAVEL ? "queda" : "estavel";

/** Sempre com sinal, porque em cinza ou daltonismo a cor não basta. */
export function formatarVariacao(p: number | null, casas = 1) {
  if (p === null) return "—";
  const texto = num(Math.abs(p), casas);
  return `${p > 0 ? "+" : p < 0 ? "−" : ""}${texto}%`;
}

/** Expressão do MapLibre com as mesmas classes em hexágono, bairro e distrito. */
export const expressaoClasses = (e: Escala, estado = "v"): any => ["case",
  ["==", ["feature-state", estado], null], COR_SEM_DADO,
  ["step", ["to-number", ["feature-state", estado]], e.cores[0], ...e.quebras.flatMap((q, i) => [q, e.cores[i + 1]])]];

export function rotulosIdo() {
  const q = ESCALA_IDO.quebras;
  return ESCALA_IDO.cores.map((cor, i) => ({
    cor, nome: i === 0 ? `até ${num(q[0], 0)}` : i === q.length ? `${num(q[i - 1], 0)} ou mais` : `${num(q[i - 1], 0)} a ${num(q[i], 0)}`,
  }));
}

export function rotulosVariacao() {
  const [a, b, c, d] = ESCALA_VARIACAO.quebras.map((x) => num(Math.abs(x), 0));
  const nomes = [`queda de ${a}% ou mais`, `queda de ${b}% a ${a}%`, `estável, até ${c}%`, `alta de ${c}% a ${d}%`, `alta de ${d}% ou mais`];
  return ESCALA_VARIACAO.cores.map((cor, i) => ({ cor, nome: nomes[i] }));
}
