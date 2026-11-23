import { num } from "./api";
import { direcao, formatarVariacao, variacaoPct } from "./visual";
import type { ChaveTermo } from "./ajudaTermos";
import Dica from "./Dica";

type Props = {
  rotulo: string;
  valor: number | null | undefined;
  casas?: number;
  unidade?: string;
  anterior?: number | null;
  comparacao?: string;
  /** Em IDO, subir é pior. Em cobertura, subir é melhor. */
  subirE?: "pior" | "melhor" | "neutro";
  n?: number | null;
  nome_n?: string;
  serie?: (number | null)[];
  principal?: boolean;
  aviso?: string;
  nota?: string;
  /** Para percentuais: compara em pontos percentuais, com limite próprio de estabilidade. */
  emPontos?: number;
  unidadeDiferenca?: string;
  dica?: ChaveTermo;
};

const PALAVRA = { alta: "alta", queda: "queda", estavel: "oscilação comum" } as const;
const seta = (p: number) => (p > 0 ? "▲" : p < 0 ? "▼" : "=");

function Tendencia({ serie }: { serie: (number | null)[] }) {
  const validos = serie.filter((v): v is number => v !== null && Number.isFinite(v));
  if (validos.length < 2) return null;
  const min = Math.min(...validos), max = Math.max(...validos), L = 120, A = 32;
  const x = (i: number) => (serie.length === 1 ? L : (i * (L - 6)) / (serie.length - 1) + 2);
  const y = (v: number) => (max === min ? A / 2 : A - 4 - ((v - min) * (A - 8)) / (max - min));
  let d = "", aberto = false;
  serie.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) { aberto = false; return; }
    d += `${aberto ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    aberto = true;
  });
  const ultimo = serie.reduce<number>((m, v, i) => (v !== null && Number.isFinite(v) ? i : m), 0);
  return <svg class="kpi-serie" viewBox={`0 0 ${L} ${A}`} aria-hidden="true" preserveAspectRatio="none">
    <path d={d} fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    <path d={`M${x(ultimo).toFixed(1)} ${y(serie[ultimo] as number).toFixed(1)}h0`} fill="none" stroke="currentColor" stroke-width="7" vector-effect="non-scaling-stroke" stroke-linecap="round" />
  </svg>;
}

/** Valor, comparação com sinal, n e tendência. A leitura não depende só da cor. */
export default function Kpi({ rotulo, valor, casas = 1, unidade, anterior, comparacao, subirE = "neutro", n, nome_n = "armadilhas", serie, principal, aviso, nota, emPontos, unidadeDiferenca = "p.p.", dica }: Props) {
  const temBase = valor !== null && valor !== undefined && anterior !== null && anterior !== undefined;
  const p = emPontos !== undefined ? (temBase ? valor - anterior : null) : variacaoPct(valor, anterior);
  const d = emPontos !== undefined ? (p === null ? null : p >= emPontos ? "alta" : p <= -emPontos ? "queda" : "estavel") : direcao(p);
  const textoVariacao = emPontos !== undefined && p !== null ? `${p > 0 ? "+" : p < 0 ? "−" : ""}${num(Math.abs(p))} ${unidadeDiferenca === "dias" && Math.abs(p) === 1 ? "dia" : unidadeDiferenca}` : formatarVariacao(p);
  const efeito = d === null || d === "estavel" || subirE === "neutro" ? "neutro" : (d === "alta") === (subirE === "pior") ? "piora" : "melhora";
  const semValor = valor === null || valor === undefined;
  const descricao = [
    `${rotulo}: ${semValor ? "sem dado" : `${num(valor, casas)}${unidade ? ` ${unidade}` : ""}`}`,
    d && comparacao ? `${textoVariacao} ${comparacao}, ${PALAVRA[d]}` : null,
    n !== null && n !== undefined ? `${num(n, 0)} ${nome_n}` : null,
  ].filter(Boolean).join(", ");
  return <section class={`kpi${principal ? " principal" : ""}`} aria-label={descricao}>
    <h3>{rotulo}{dica && <Dica termo={dica} />}</h3>
    <p class="kpi-valor">{semValor ? "Sem dado" : num(valor, casas)}{!semValor && unidade && <small> {unidade}</small>}</p>
    {d && comparacao && <p class={`kpi-variacao ${efeito}`}><i aria-hidden="true">{seta(p as number)}</i> <b>{textoVariacao}</b> <span>{comparacao}{d === "estavel" ? " · oscilação comum" : ""}</span></p>}
    {nota && <p class="kpi-variacao">{nota}</p>}
    {serie && <Tendencia serie={serie} />}
    {n !== null && n !== undefined && <p class="kpi-n">n = {num(n, 0)} {nome_n}</p>}
    {aviso && <p class="kpi-aviso">{aviso}</p>}
  </section>;
}
