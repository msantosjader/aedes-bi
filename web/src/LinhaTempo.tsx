import { useEffect, useState } from "preact/hooks";
import { dataBR, difDias, somaDias } from "./api";
import { COR_PENDENTE } from "./abastecimento";
import CampoData from "./CampoData";
import { useDia } from "./estado";

type Props = {
  min: string; hoje: string; max: string; provisorioDesde?: string; previsaoDesde?: string | null; passo?: number;
  pendencias?: { de: string; ate: string }[];
  rotulos?: { consolidado: string; provisorio?: string; previsto?: string } | null;
};
const PADRAO = { consolidado: "histórico", previsto: "previsão" };

/** Slider de datas comum às abas de análise. */
export default function LinhaTempo({ min, hoje, max, provisorioDesde, previsaoDesde, pendencias, passo = 1, rotulos = PADRAO }: Props) {
  const [diaSelecionado, setDia] = useDia();
  const dia = diaSelecionado > max ? max : diaSelecionado;
  const [janela, setJanela] = useState(90);
  useEffect(() => { if (min && janela && dia && dia < somaDias(hoje, -janela)) setJanela(0); }, [dia, min]);
  const inicio = min ? (janela && somaDias(hoje, -janela) > min ? somaDias(hoje, -janela) : min) : "";
  const total = min ? difDias(inicio, max) : 0;
  const idx = min && dia ? Math.max(0, Math.min(total, difDias(inicio, dia))) : 0;
  const pct = (d: string) => (total ? Math.max(0, Math.min(100, (difDias(inicio, d) / total) * 100)) : 0);
  let faixa = "var(--consolidado)";
  const visiveis = pendencias?.filter(({ de, ate }) => de <= max && ate >= inicio) ?? [];
  const diaPendente = visiveis.some(({ de, ate }) => de <= dia && dia <= ate);
  if (visiveis.length) {
    if (!total) {
      faixa = COR_PENDENTE;
    } else {
      // As bordas passam entre os dias para que uma pendência de um dia apareça na faixa.
      const meioDia = 50 / total;
      const trechos = visiveis.map(({ de, ate }) => {
        const a = Math.max(0, pct(de) - meioDia);
        const b = Math.min(100, pct(ate) + meioDia);
        return `var(--consolidado) ${a}%, ${COR_PENDENTE} ${a}% ${b}%, var(--consolidado) ${b}%`;
      });
      faixa = `linear-gradient(90deg, ${trechos.join(", ")})`;
    }
  } else if (provisorioDesde) {
    const corte = pct(provisorioDesde);
    faixa = `linear-gradient(90deg, var(--consolidado) ${corte}%, var(--provisorio) ${corte}%)`;
  } else if (previsaoDesde) {
    const corte = pct(previsaoDesde);
    faixa = `linear-gradient(90deg, var(--consolidado) ${corte}%, var(--previsto) ${corte}%)`;
  }
  const limitar = (x: string) => (x < min ? min : x > max ? max : x);
  const mudar = (n: number) => min && setDia((d) => { const x = limitar(somaDias(limitar(d), n)); if (x < inicio) setJanela(0); return x; });
  const trocarJanela = (j: number) => { setJanela(j); if (min && j && dia < somaDias(hoje, -j)) setDia(limitar(somaDias(hoje, -j))); };
  return (
    <div class="linha-tempo" role="group" aria-label="Data da análise">
      <button aria-label={passo === 7 ? "Semana anterior" : "Dia anterior"} onClick={() => mudar(-passo)}>◀</button>
      <div class="slider">
        <input type="range" min={0} max={total} value={idx} disabled={!min} style={{ background: faixa }} aria-label="Data" aria-valuetext={diaPendente ? `${dataBR(dia)}, há áreas sem calendário publicado` : dataBR(dia)}
          onInput={(e) => setDia(somaDias(inicio, Number((e.target as HTMLInputElement).value)))} />
        <div class="escala"><span>{dataBR(inicio)}</span>{visiveis.length > 0 && <span class="chaves"><i style={{ background: COR_PENDENTE }} />Há áreas sem calendário publicado</span>}{rotulos && <span class="chaves"><i class="consolidado" />{rotulos.consolidado}{provisorioDesde && rotulos.provisorio && <> <i class="provisorio" />{rotulos.provisorio}</>}{previsaoDesde && rotulos.previsto && <> <i class="previsto" />{rotulos.previsto}</>}</span>}<span>{dataBR(max)}</span></div>
      </div>
      <button aria-label={passo === 7 ? "Próxima semana" : "Próximo dia"} onClick={() => mudar(passo)}>▶</button>
      <button class="hoje" onClick={() => min && setDia(hoje)}>Hoje</button>
      <CampoData classe="ir-data" rotulo="Ir para a data" valor={dia} min={min} max={max}
        onChange={(v) => { if (min) { if (v < inicio) setJanela(0); setDia(limitar(v)); } }} />
      <div class="janelas" role="group" aria-label="Período do slider">
        {([[90, "90d"], [365, "1a"], [0, "Tudo"]] as const).map(([j, n]) => <button key={j} class={janela === j ? "ativo" : ""} aria-pressed={janela === j} onClick={() => trocarJanela(j)}>{n}</button>)}
      </div>
    </div>
  );
}
