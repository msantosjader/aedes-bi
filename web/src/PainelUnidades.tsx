import { num } from "./api";
import type { DistritoAberto } from "./estado";

export type Unidade = { id: number; nome: string; distrito_id: number; distrito: string; valor: number | string | null; cobertura: number | string | null; origem?: string | null; pct_com_falta?: number | string | null };
export type RespUnidades = {
  camada: "chuva" | "temperatura" | "abastecimento"; nivel: "distrito" | "bairro"; dias: number; unidade: string; fonte: string; status: string;
  cobertura_minima: number | string; municipio: { valor: number | string | null; cobertura: number | string | null; pct_com_falta?: number | string | null }; unidades: Unidade[];
};

type Props = { r: RespUnidades | null; distrito: DistritoAberto; destaque: number | null; carregando: boolean; onAbrir: (u: Unidade) => void; onVoltar: () => void; onDestacar: (u: Unidade) => void };

const MINUSCULAS = new Set(["da", "de", "do", "das", "dos", "e"]);
/** Os nomes oficiais vêm em maiúsculas e sem acento. Distrito mantém a sigla. */
export const nomeUnidade = (n: string) => /^DS /.test(n) ? n : n.toLowerCase().split(" ").map((p, i) => (i && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");

const valorDe = (u: Unidade) => (u.valor === null ? null : Number(u.valor));
/** Uma casa fixa mantém a coluna alinhada e não faz 1,0 parecer diferente de 0,9 na precisão. */
const fx = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** O título é a conclusão, com número e comparação. Ele descreve o dado e não afirma causa. */
export function conclusao(r: RespUnidades, lista: Unidade[]) {
  const m = r.municipio.valor === null ? null : Number(r.municipio.valor);
  const pior = lista[0];
  if (!pior || valorDe(pior) === null || m === null) return `Sem dados suficientes para comparar ${r.nivel === "bairro" ? "os bairros" : "os distritos"} neste período.`;
  const v = valorDe(pior)!;
  const validas = lista.filter((u) => valorDe(u) !== null);
  const empatadas = validas.filter((u) => fx(valorDe(u)!) === fx(v));
  const tipo = r.nivel === "bairro" ? "bairros" : "distritos";
  const medida = r.camada === "chuva" ? `${fx(v)} mm em ${r.dias} dias` : r.camada === "temperatura" ? `${fx(v)} °C` : `${fx(v)} h/dia`;
  const tema = r.camada === "chuva" ? "chuva" : r.camada === "temperatura" ? "temperatura média" : "água programada";
  if (validas.length > 1 && empatadas.length === validas.length) return `Os ${validas.length} ${tipo} têm a mesma ${tema}: ${medida}.`;
  const juntar = (x: string[]) => x.length === 1 ? x[0] : `${x.slice(0, -1).join(", ")} e ${x[x.length - 1]}`;
  const nome = empatadas.length > 3 ? `${empatadas.length} ${tipo}` : juntar(empatadas.map((u) => nomeUnidade(u.nome)));
  const plural = empatadas.length > 1;
  // A janela pode incluir dias de previsão, e o texto não deve afirmar que já aconteceu.
  const inicio = r.status === "previsto" ? "Com previsão, " : "";
  const verbo = r.status === "previsto" ? (plural ? "têm" : "tem") : plural ? "tiveram" : "teve";
  const comparar = (dif: number, un: string) => Math.abs(dif) < 0.05 ? "igual a Recife" : `${fx(Math.abs(dif))} ${un} ${dif > 0 ? "acima" : "abaixo"} de Recife`;
  if (r.camada === "chuva") return `${inicio}${nome} ${verbo} a maior chuva: ${fx(v)} mm em ${r.dias} dias, ${comparar(v - m, "mm")}.`;
  if (r.camada === "temperatura") return `${inicio}${nome} ${verbo} a maior temperatura média: ${fx(v)} °C, ${comparar(v - m, "°C")}.`;
  const falta = plural || pior.pct_com_falta === null || pior.pct_com_falta === undefined ? "" : ` ${num(pior.pct_com_falta, 0)}% das economias tiveram ao menos um dia sem água.`;
  return `${nome} ${plural ? "tiveram" : "teve"} menos água programada: ${fx(v)} h/dia, contra ${fx(m)} h/dia em Recife.${falta}`;
}

export default function PainelUnidades({ r, distrito, destaque, carregando, onAbrir, onVoltar, onDestacar }: Props) {
  if (!r) return <section class="unidades"><p class="sub" role="status">{carregando ? "Carregando distritos e bairros…" : "Sem dados para este período."}</p></section>;
  const crescente = r.camada === "abastecimento";
  const lista = [...r.unidades].sort((a, b) => {
    const x = valorDe(a), y = valorDe(b);
    if (x === null || y === null) return x === y ? a.nome.localeCompare(b.nome) : x === null ? 1 : -1;
    return crescente ? x - y : y - x;
  });
  const validos = lista.map(valorDe).filter((v): v is number => v !== null);
  const m = r.municipio.valor === null ? null : Number(r.municipio.valor);
  const maximo = Math.max(...validos, m ?? 0, 1e-9);
  const semDado = lista.length - validos.length;
  return (
    <section class="unidades" aria-label={`Ranking por ${r.nivel}`}>
      <nav class="trilha" aria-label="Nível do território">
        {distrito ? <><button type="button" onClick={onVoltar}><i aria-hidden="true">‹</i> Recife</button><span aria-hidden="true">/</span><b aria-current="page">{distrito.nome}</b></> : <b aria-current="page">Recife, por distrito</b>}
      </nav>
      <h2 aria-live="polite">{conclusao(r, lista)}</h2>
      {m !== null && <p class="ref-unidades"><i aria-hidden="true" /> Recife: {fx(m)} {r.unidade}</p>}
      <ol class="ranking">
        {lista.map((u) => {
          const v = valorDe(u);
          const acao = distrito ? `Destacar ${nomeUnidade(u.nome)} no mapa` : `Abrir bairros de ${u.nome}`;
          return <li key={u.id} class={`${v !== null && fx(v) === fx(validos.length ? (crescente ? Math.min(...validos) : Math.max(...validos)) : v) && new Set(validos.map(fx)).size > 1 ? "lider " : ""}${destaque === u.id ? "selecionado" : ""}`}>
            <button type="button" aria-label={`${nomeUnidade(u.nome)}: ${v === null ? "sem dado" : `${fx(v)} ${r.unidade}`}. ${acao}`} onClick={() => (distrito ? onDestacar(u) : onAbrir(u))}>
              <span class="nome">{nomeUnidade(u.nome)}</span>
              <span class="trilho" aria-hidden="true">
                {v !== null && <u style={{ width: `${(v * 100) / maximo}%` }} />}
                {m !== null && <em style={{ left: `${(m * 100) / maximo}%` }} />}
              </span>
              <strong>{v === null ? "sem dado" : fx(v)}</strong>
              {!distrito && <i aria-hidden="true">›</i>}
            </button>
          </li>;
        })}
      </ol>
      <p class="fonte">{r.unidade}, {r.dias} dias. Fonte: {r.fonte}.{semDado > 0 ? ` ${semDado} sem dado: menos de ${num(r.cobertura_minima, 0)}% de cobertura, ou sem área atendida.` : ""}</p>
    </section>
  );
}
