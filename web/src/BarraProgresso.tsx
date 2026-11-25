import { num } from "./api";
import { FASES, PERDAS } from "./fases";

type ComFase = { fase: string };
const COR = Object.fromEntries(FASES.map((f) => [f[0], f[2]]));
const NOME = Object.fromEntries(FASES.map((f) => [f[0], f[1]]));

/** Grupos na ordem em que a barra enche: o que já terminou à esquerda, o que não terá contagem à direita. */
export const GRUPOS_PROGRESSO: { id: string; nome: string; fases: string[] }[] = [
  { id: "contadas", nome: "Contadas", fases: ["lida"] },
  { id: "andamento", nome: "Em andamento", fases: ["laboratorio", "apoio", "visitada"] },
  { id: "a_visitar", nome: "A visitar", fases: ["a_visitar"] },
  { id: "sem_contagem", nome: "Sem contagem", fases: PERDAS },
];

const pct = (v: number, total: number) => (total ? (v * 100) / total : 0);
const fx1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Progresso do ciclo numa barra só. A barra inteira são as palhetas previstas,
 * cada palheta aparece em um único pedaço e a soma fecha 100%.
 */
export default function BarraProgresso({ lista, titulo, compacta = false, fase = "", onFase }: { lista: ComFase[]; titulo?: string; compacta?: boolean; fase?: string; onFase?: (fase: string) => void }) {
  const total = lista.length;
  const conta = new Map<string, number>();
  for (const p of lista) conta.set(p.fase, (conta.get(p.fase) ?? 0) + 1);
  const de = (f: string) => conta.get(f) ?? 0;
  const grupos = GRUPOS_PROGRESSO.map((g) => ({ ...g, fases: g.fases.filter((f) => de(f) > 0), v: g.fases.reduce((s, f) => s + de(f), 0) }));
  const contadas = grupos[0].v;
  const resumo = `${num(contadas, 0)} de ${num(total, 0)} palhetas contadas, ${fx1(pct(contadas, total))}%. ${grupos.slice(1).map((g) => `${g.nome}: ${num(g.v, 0)}`).join(". ")}.`;
  const escolher = onFase ? (f: string) => onFase(fase === f ? "" : f) : undefined;
  return <div class={`cprog${compacta ? " compacta" : ""}`}>
    <p class="cprog-manchete">{titulo && <span>{titulo} · </span>}<b>{num(contadas, 0)}</b> de {num(total, 0)} palhetas contadas <strong>{fx1(pct(contadas, total))}%</strong></p>
    <div class="cprog-barra" role="img" aria-label={resumo}>
      {grupos.flatMap((g) => g.fases.map((f) => <i key={f} class={fase && fase !== f ? "apagada" : ""} style={{ width: `${pct(de(f), total)}%`, background: COR[f] }} title={`${NOME[f]}: ${num(de(f), 0)} (${fx1(pct(de(f), total))}%)`} />))}
    </div>
    {!compacta && <ul class="cprog-legenda">
      {grupos.map((g) => <li key={g.id} class={g.id}>
        <span class="cprog-grupo"><b>{g.nome}</b> {num(g.v, 0)} <small>{fx1(pct(g.v, total))}%</small></span>
        {g.fases.length > 0 && <ul>{g.fases.map((f) => <li key={f}>{escolher
          ? <button type="button" aria-pressed={fase === f} class={fase === f ? "ativo" : ""} onClick={() => escolher(f)}><i style={{ background: COR[f] }} />{NOME[f]} <b>{num(de(f), 0)}</b></button>
          : <span><i style={{ background: COR[f] }} />{NOME[f]} <b>{num(de(f), 0)}</b></span>}</li>)}</ul>}
      </li>)}
    </ul>}
  </div>;
}
