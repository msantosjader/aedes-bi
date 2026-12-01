import { pode } from "./acesso";
import { useEffect, useState } from "preact/hooks";
import { dataBR } from "./api";

type CicloLista = { id: number; ano: number; numero: number };
type CicloAtual = CicloLista & { instalacao?: string | null; coleta?: string | null };

/** Ciclo aberto na operação de demonstração, quando ela está ligada. */
export function useCicloAbertoDemo() {
  const [aberto, setAberto] = useState<{ ano: number; numero: number } | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch("/api/v1/demo/estado").then((x) => (x.ok ? x.json() : null)).then((x) => { if (vivo) setAberto(x?.ciclos?.find((c: any) => c.status === "aberto") ?? null); }).catch(() => { if (vivo) setAberto(null); });
    return () => { vivo = false; };
  }, []);
  return aberto;
}

/** Único seletor de ciclo da página. Fica fixo no topo durante a rolagem. */
export default function BarraCiclo({ ciclo, ciclos, onMudar }: { ciclo: CicloAtual; ciclos: CicloLista[]; onMudar: (id: number) => void }) {
  // As datas são do calendário. Só a coleta ainda por vir é chamada de prevista.
  const passada = !!ciclo.coleta && ciclo.coleta < new Date().toLocaleDateString("sv-SE");
  const aberto = useCicloAbertoDemo();
  const i = ciclos.findIndex((c) => c.id === ciclo.id), anterior = ciclos[i - 1], proximo = ciclos[i + 1], ultimo = ciclos[ciclos.length - 1];
  return <div class="barra-ciclo" role="group" aria-label="Ciclo em análise">
    <p class="barra-ciclo-info"><b>Ciclo em análise</b>{ciclo.instalacao && ciclo.coleta && <span title="Datas do calendário do ciclo">Calendário: instalação em {dataBR(ciclo.instalacao)}, coleta {passada ? "em" : "prevista em"} {dataBR(ciclo.coleta)}</span>}</p>
    <div class="barra-ciclo-acoes">
      <div class="vig-ciclo">
        <button type="button" disabled={!anterior} aria-label="Ciclo anterior" onClick={() => onMudar(anterior.id)}>‹</button>
        <select aria-label="Ciclo" value={ciclo.id} onChange={(e) => onMudar(Number((e.target as HTMLSelectElement).value))}>{[...ciclos].reverse().map((c) => <option key={c.id} value={c.id}>Ciclo {c.numero} de {c.ano}</option>)}</select>
        <button type="button" disabled={!proximo} aria-label="Próximo ciclo" onClick={() => onMudar(proximo.id)}>›</button>
      </div>
      <div class="vig-ciclo-atalhos">
        {ultimo && <button type="button" disabled={ciclo.id === ultimo.id} onClick={() => onMudar(ultimo.id)}>Último publicado · {ultimo.numero}/{ultimo.ano}</button>}
        {aberto && pode("operacao_ver") && <a href="#painel">Acompanhar ciclo aberto · {aberto.numero}/{aberto.ano}</a>}
      </div>
    </div>
  </div>;
}
