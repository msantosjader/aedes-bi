import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";
import { janelasDoCiclo, tituloJanelas } from "./narrativa";

type Resp = { municipio: { valor: number | string | null }; unidades: { id: number; valor: number | string | null }[] };
type Unidade = { nivel: "municipio" | "hexagono" | "bairro" | "distrito"; id: number; nome: string };
const CAMADAS = [["chuva", "Chuva", "mm", 0], ["temperatura", "Temperatura", "°C", 1], ["abastecimento", "Água programada", "h/dia", 1]] as const;

/** Mostra o antes e o durante lado a lado. A janela muda o contexto, e nunca o IDO do ciclo. */
export default function ContextoJanelas({ instalacao, coleta, unidade }: { instalacao: string; coleta: string; unidade: Unidade }) {
  const janelas = janelasDoCiclo(instalacao, coleta);
  const propria = unidade.nivel === "bairro" || unidade.nivel === "distrito";
  const [valores, setValores] = useState<Record<string, number | null> | null>(null);
  useEffect(() => {
    let vivo = true;
    setValores(null);
    const nivel = propria ? unidade.nivel : "distrito";
    Promise.all(CAMADAS.flatMap(([c]) => janelas.map(async (j) => {
      try {
        const r = await api<Resp>(`/api/v1/unidades/${c}/${j.ate}?janela=ciclo&dias=${j.dias}&nivel=${nivel}`);
        const v = propria ? r.unidades.find((u) => u.id === unidade.id)?.valor : r.municipio.valor;
        return [`${c}:${j.chave}`, v === null || v === undefined ? null : Number(v)] as const;
      } catch { return [`${c}:${j.chave}`, null] as const; }
    }))).then((l) => { if (vivo) setValores(Object.fromEntries(l)); });
    return () => { vivo = false; };
  }, [instalacao, coleta, unidade.nivel, unidade.id]);
  const nome = propria ? unidade.nome : "Recife";
  const chuva = (k: string) => valores?.[`chuva:${k}`] ?? null;
  return <section class="cartao ctx-janelas" aria-label="Contexto antes e durante o ciclo">
    <h2>{valores ? tituloJanelas(nome, chuva("recente"), chuva("exposicao")) : `Contexto de ${nome}`}</h2>
    <small>{unidade.nivel === "hexagono" ? "O hexágono usa o contexto de Recife. " : ""}Contando a partir da instalação. Mostra o período, sem provar relação com os ovos</small>
    <div class="rolavel" tabIndex={0} role="region" aria-label="Contexto por janela"><table><caption class="sr-only">Chuva, temperatura e água em três janelas</caption>
      <thead><tr><th scope="col">{nome}</th>{janelas.map((j) => <th scope="col" class="n" key={j.chave}>{j.nome}<small>{dataBR(j.de)} a {dataBR(j.ate)}</small></th>)}</tr></thead>
      <tbody>{CAMADAS.map(([c, n, u, casas]) => <tr key={c}><th scope="row">{n}</th>{janelas.map((j) => { const v = valores?.[`${c}:${j.chave}`]; return <td class="n" key={j.chave}>{!valores ? "…" : v === null || v === undefined ? "sem dado" : `${num(v, casas)} ${u}`}</td>; })}</tr>)}</tbody>
    </table></div>
  </section>;
}
