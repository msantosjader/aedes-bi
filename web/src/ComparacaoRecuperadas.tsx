import { useEffect, useRef, useState } from "preact/hooks";
import { api, num } from "./api";
import { INDICADORES, type Indicador } from "./visual";

type Ponto = { id: number; ano: number; ciclo: number; n: number | null } & Record<string, number | null>;
const TOLERANCIA = 0.05;
const dec = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Resumo de como o indicador mudaria nos últimos ciclos ao incluir as recuperadas contadas. */
export default function ComparacaoRecuperadas({ unidade, indicador, cicloId, onFechar }: { unidade: { nivel: string; id: number; nome: string }; indicador: Indicador; cicloId: number; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [d, setD] = useState<{ o: Ponto[]; c: Ponto[] } | null>(null), [erro, setErro] = useState("");
  useEffect(() => { caixa.current?.showModal(); }, []);
  useEffect(() => {
    let vivo = true;
    const url = `/api/v1/ovitrampas/serie?nivel=${unidade.nivel}&id=${unidade.id}`;
    Promise.all([api<Ponto[]>(url), api<Ponto[]>(`${url}&recuperadas=1`)]).then(([o, c]) => { if (vivo) setD({ o, c }); }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [unidade.nivel, unidade.id]);
  const ind = INDICADORES[indicador], pct = ind.sufixo === "%";
  const fim = d ? d.o.findIndex((p) => p.id === cicloId) : -1;
  const linhas = d && fim >= 0 ? d.o.slice(Math.max(0, fim - 5), fim + 1).map((o) => {
    const c = d.c.find((x) => x.id === o.id), a = o[indicador] === null ? null : Number(o[indicador]), b = c?.[indicador] == null ? null : Number(c[indicador]);
    return { id: o.id, rotulo: `${o.ciclo}/${String(o.ano).slice(2)}`, contadas: Math.max(0, Number(c?.n ?? 0) - Number(o.n ?? 0)), a, b, dif: a === null || b === null ? null : b - a };
  }) : [];
  const mudam = linhas.filter((l) => l.dif !== null && Math.abs(l.dif) >= TOLERANCIA);
  const maior = mudam.reduce<(typeof linhas)[number] | null>((m, l) => (!m || Math.abs(l.dif!) > Math.abs(m.dif!) ? l : m), null);
  const fmt = (v: number | null) => (v === null ? "—" : `${dec(v)}${ind.sufixo}`);
  const dif = (v: number | null) => (v === null ? "—" : Math.abs(v) < TOLERANCIA ? "=" : `${v > 0 ? "+" : "−"}${dec(Math.abs(v))}${pct ? " p.p." : ""}`);
  return <dialog ref={caixa} class="op-dialogo comp-rec" aria-labelledby="comp-rec-t" onClose={onFechar}>
    <header><h2 id="comp-rec-t">{!d ? "Comparando ciclos…" : mudam.length ? `${ind.nome} mudaria em ${mudam.length} de ${linhas.length} ciclos` : `${ind.nome} não mudaria nos últimos ${linhas.length} ciclos`}</h2><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <p class="sub">{unidade.nome}{maior ? `. Maior diferença no ciclo ${maior.rotulo}: ${dif(maior.dif)}` : ""}</p>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    {linhas.length > 0 && <div class="rolavel" tabIndex={0} role="region" aria-label="Comparação por ciclo"><table><caption class="sr-only">{ind.nome} oficial e com recuperadas por ciclo</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">Recuperadas contadas</th><th scope="col" class="n">Oficial</th><th scope="col" class="n">Com recuperadas</th><th scope="col" class="n">Diferença</th></tr></thead>
      <tbody>{linhas.map((l) => <tr key={l.id} class={l.id === cicloId ? "atual" : ""}><th scope="row">{l.rotulo}</th><td class="n">{num(l.contadas, 0)}</td><td class="n">{fmt(l.a)}</td><td class="n">{fmt(l.b)}</td><td class="n"><b>{dif(l.dif)}</b></td></tr>)}</tbody></table></div>}
    <small>Quando nenhuma recuperada tem contagem, o valor continua igual ao oficial. A classificação de prioridade sempre usa o valor oficial.</small>
  </dialog>;
}
