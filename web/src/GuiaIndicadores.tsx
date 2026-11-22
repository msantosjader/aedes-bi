import { useEffect, useRef, useState } from "preact/hooks";
import { num } from "./api";
import { consumirGuiaIndicadores } from "./estado";

type Numeros = { palhetas: number; examinadas: number; positivas: number; ovos: number; ipo: number | null; ido: number | null; idv: number | null; cobertura: number };

const Fracao = ({ a, b }: { a: string; b: string }) => <span class="guia-fracao"><span>{a}</span><span>{b}</span></span>;

/** O que cada sigla significa e como é calculada, com os números do ciclo em análise. */
export default function GuiaIndicadores({ m, ciclo, recuperadasContadas = null }: { m: Numeros; ciclo: { numero: number; ano: number }; recuperadasContadas?: number | null }) {
  const caixa = useRef<HTMLDetailsElement>(null), [abrir] = useState(consumirGuiaIndicadores);
  useEffect(() => { if (abrir) caixa.current?.scrollIntoView({ block: "nearest" }); }, []);
  const n = (v: number) => num(v, 0), r = (v: number | null) => (v === null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const itens = [
    { s: "IPO", nome: "Índice de Positividade de Ovitrampas", txt: "Porcentagem de armadilhas com ao menos um ovo.", f: <><Fracao a="Armadilhas positivas" b="Armadilhas examinadas" /> × 100</>, ex: `${n(m.positivas)} ÷ ${n(m.examinadas)} × 100 = ${r(m.ipo)}%` },
    { s: "IDO", nome: "Índice de Densidade de Ovos", txt: "Média de ovos apenas nas armadilhas positivas.", f: <Fracao a="Total de ovos" b="Armadilhas positivas" />, ex: `${n(m.ovos)} ÷ ${n(m.positivas)} = ${r(m.ido)} ovos` },
    { s: "IDV", nome: "Índice de Densidade Vetorial", txt: "Média de ovos por armadilha examinada, com ou sem ovos.", f: <Fracao a="Total de ovos" b="Armadilhas examinadas" />, ex: `${n(m.ovos)} ÷ ${n(m.examinadas)} = ${r(m.idv)} ovos` },
    { s: "Cobertura", nome: "Cobertura do ciclo", txt: "Porcentagem das palhetas previstas que foram examinadas.", f: <><Fracao a="Palhetas examinadas" b="Palhetas previstas" /> × 100</>, ex: `${n(m.examinadas)} ÷ ${n(m.palhetas)} × 100 = ${r(m.cobertura)}%` },
  ];
  return <details ref={caixa} class="cartao guia-indicadores" open={abrir}>
    <summary><span class="guia-i" aria-hidden="true">i</span><span class="guia-titulo">O que significam IPO, IDO, IDV e Cobertura?</span><span class="guia-seta" aria-hidden="true"><svg viewBox="0 0 12 8" width="12" height="8"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span></summary>
    <div class="guia-grade">{itens.map((i) => <section key={i.s}><h3>{i.s}</h3><b>{i.nome}</b><p>{i.txt}</p><div class="guia-formula">{i.f}</div><small>{i.ex}</small></section>)}</div>
    <p class="guia-nota">Contas com os números de Recife no ciclo {ciclo.numero} de {ciclo.ano}, {recuperadasContadas === null ? "sem palhetas recuperadas" : recuperadasContadas > 0 ? `incluindo ${n(recuperadasContadas)} palhetas recuperadas com contagem` : "sem mudança ao incluir recuperadas, porque nenhuma tem contagem neste ciclo"}.</p>
  </details>;
}
