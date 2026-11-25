import { useEffect, useState } from "preact/hooks";
import { pode } from "./acesso";
import { dataBR, num } from "./api";
import BarraProgresso from "./BarraProgresso";

type CicloDemo = { id: number; ano: number; numero: number; coleta: string; status: string; conflitos: number; enderecos?: number; atipicas_sem_conferir: number };

/** Resumo do ciclo em andamento no topo do Início. Some quando não há operação ou ciclo aberto. */
export default function FaixaCicloAberto() {
  const [c, setC] = useState<CicloDemo | null>(null), [lista, setLista] = useState<{ fase: string }[] | null>(null), [recuperar, setRecuperar] = useState(0);
  useEffect(() => {
    if (!pode("operacao_ver")) return;
    let vivo = true;
    const ler = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    ler("/api/v1/demo/estado").then(async (e) => {
      const aberto: CicloDemo | undefined = e?.ciclos?.find((x: CicloDemo) => x.status === "aberto");
      if (!vivo || !aberto) return;
      const [p, r] = await Promise.all([ler(`/api/v1/demo/ciclos/${aberto.id}/palhetas`), pode("pendencias", "pendencias_ver") ? ler("/api/v1/demo/recuperacoes") : null]);
      if (!vivo) return;
      setC(aberto); setLista(p ?? []); setRecuperar(r?.pendentes?.length ?? 0);
    });
    return () => { vivo = false; };
  }, []);
  if (!c || !lista) return null;
  const pendencias = c.conflitos + (c.enderecos ?? 0) + recuperar, conferir = pode("conferencia", "conferencia_ver") ? c.atipicas_sem_conferir : 0;
  const coletaPassou = c.coleta < new Date().toISOString().slice(0, 10);
  return <section class="cartao inicio-faixa" aria-label={`Ciclo ${c.numero} de ${c.ano} em andamento`}>
    <div class="inicio-faixa-cab"><h2>Ciclo {c.numero} de {c.ano} em andamento</h2><a href="#painel">Ver painel do ciclo →</a></div>
    <BarraProgresso lista={lista} compacta />
    <p class="inicio-faixa-pend">
      {pendencias > 0 ? <a href="#pendencias">{num(pendencias, 0)} {pendencias === 1 ? "pendência" : "pendências"}</a> : <span>Sem pendências</span>}
      {conferir > 0 && <> · <a href="#conferencia">{num(conferir, 0)} {conferir === 1 ? "contagem atípica a conferir" : "contagens atípicas a conferir"}</a></>}
      {" · "}<span>coleta {coletaPassou ? "prevista era" : "prevista em"} {dataBR(c.coleta)}</span>
    </p>
  </section>;
}
