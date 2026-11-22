import { useEffect, useState } from "preact/hooks";
import { api, num } from "./api";
import { semSazonalidade, sinalContexto, spearman, temSinal, type SinalContexto } from "./relacoes";

type Janela = "recente" | "anterior" | "trinta";
type Dados = { ciclos: { id: number; ano: number; ciclo: number; janelas: Record<string, { chuva: number | null; tmed: number | null }> }[]; territorios: { id: number; valores: Record<string, { ido: number | null; n: number }> }[] };
const JANELAS: [Janela, string][] = [["recente", "nos 14 dias antes"], ["anterior", "de 15 a 28 dias antes"], ["trinta", "nos 30 dias antes"]];

/** Usa, para cada contexto, a janela anterior ao ciclo com associação mais clara com o IDO. */
function calcular(d: Dados, cicloId: number, campo: "chuva" | "tmed") {
  const recife = d.territorios.find((t) => t.id === 0);
  if (!recife) return null;
  const opcoes = JANELAS.map(([k, nome]) => {
    const x = (c: Dados["ciclos"][0]) => { const v = c.janelas?.[k]?.[campo]; return v === null || v === undefined ? null : Number(v); };
    const s = semSazonalidade(d.ciclos.map((c) => { const y = recife.valores[c.id]; return { numero: c.ciclo, x: x(c), y: y?.ido === null || y?.ido === undefined || Number(y.n) < 10 ? null : Number(y.ido) }; }));
    return { k, nome, x, a: spearman(s.map((p) => p.x), s.map((p) => p.y)) };
  }).filter((o) => temSinal(o.a));
  if (!opcoes.length) return null;
  // Em empate na precisão exibida, fica a janela mais curta, a primeira da lista.
  const melhor = opcoes.reduce((m, o) => (Math.abs(o.a!.r) > Math.abs(m.a!.r) + 0.005 ? o : m));
  return sinalContexto(campo === "chuva" ? "chuva" : "temperatura", melhor.nome, melhor.a!.r, d.ciclos.map((c) => ({ id: c.id, ano: c.ano, ciclo: c.ciclo, valor: melhor.x(c) })), cicloId);
}

export default function SinaisContexto({ cicloId }: { cicloId: number }) {
  const [d, setD] = useState<Dados | null>(null);
  useEffect(() => { let vivo = true; api<Dados>("/api/v1/relacoes").then((x) => { if (vivo) setD(x); }).catch(() => { if (vivo) setD(null); }); return () => { vivo = false; }; }, []);
  if (!d) return null;
  const sinais = [["Chuva", calcular(d, cicloId, "chuva")], ["Temperatura", calcular(d, cicloId, "tmed")]] as [string, SinalContexto | null][];
  return <section class="cartao sinais-contexto" aria-label="Sinais de contexto"><h2>Sinais de contexto antes do ciclo</h2><small>Compara com o mesmo ciclo dos outros anos, na janela que mais acompanhou o IDO. Associação não é causa</small>
    <ul>{sinais.map(([n, s]) => <li key={n}><b>{n}</b>{s ? <><span>{s.texto}</span><small>r = {num(s.r, 2)}</small></> : <span>Sem dado ou associação suficiente neste ciclo.</span>}</li>)}<li><b>Abastecimento</b><span>Ainda sem histórico para comparar. Só há dados de 2026.</span></li></ul>
    <a href="#relacoes">Ver análise em Relações</a></section>;
}
