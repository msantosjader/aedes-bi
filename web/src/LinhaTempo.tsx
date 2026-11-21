import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { dataBR, difDias, inicioSemana, numeroSemana, rotuloNumeroSemana, rotuloSemana, somaDias } from "./api";
import { COR_PENDENTE } from "./abastecimento";
import CampoData from "./CampoData";
import { useDia } from "./estado";

type Props = {
  min: string; hoje: string; max: string; provisorioDesde?: string; previsaoDesde?: string | null; passo?: number;
  pendencias?: { de: string; ate: string }[];
  rotulos?: { consolidado: string; provisorio?: string; previsto?: string } | null;
  antes?: ComponentChildren;
};
const PADRAO = { consolidado: "histórico", previsto: "previsão" };

/** Slider de datas comum às abas de análise. */
export default function LinhaTempo({ min, hoje, max, provisorioDesde, previsaoDesde, pendencias, passo = 1, rotulos = PADRAO, antes }: Props) {
  const [diaSelecionado, setDia] = useDia();
  const semanal = passo === 7;
  const limitar = (d: string) => (d < min ? min : d > max ? max : d);
  const limitarSelecao = (d: string) => limitar(semanal ? inicioSemana(d) : d);
  const dia = diaSelecionado ? limitarSelecao(diaSelecionado) : "";
  const [janela, setJanela] = useState(90);
  const inicioJanela = (j: number) => {
    if (!j) return min;
    const inicioBruto = somaDias(hoje, -j);
    return limitar(semanal ? inicioSemana(inicioBruto) : inicioBruto);
  };
  const inicio = inicioJanela(janela);
  useEffect(() => { if (janela && dia && dia < inicio) setJanela(0); }, [dia, inicio, janela]);
  const total = difDias(inicio, max);
  const idx = dia ? Math.max(0, difDias(inicio, dia) / passo) : 0;
  const pct = (d: string) => (total ? Math.max(0, Math.min(100, (difDias(inicio, d) / total) * 100)) : 0);
  const rotulo = (d: string) => semanal && d ? rotuloNumeroSemana(d) : dataBR(d);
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
  const mudar = (n: number) => {
    const x = limitar(somaDias(dia || hoje, n));
    if (x < inicio) setJanela(0);
    setDia(x);
  };
  const trocarJanela = (j: number) => {
    setJanela(j);
    const novoInicio = inicioJanela(j);
    if (j && dia && dia < novoInicio) setDia(novoInicio);
  };
  const rotuloSelecao = semanal && dia ? rotuloSemana(numeroSemana(dia), dia) : dataBR(dia);
  const janelas = [[90, "90d"], [365, "1a"], [0, "Tudo"]] as const;
  return (
    <div class="linha-tempo" role="group" aria-label="Data da análise">
      {antes}
      <button aria-label={passo === 7 ? "Semana anterior" : "Dia anterior"} onClick={() => mudar(-passo)}>◀</button>
      <div class="slider">
        <input type="range" min={0} max={total / passo} value={idx} disabled={!min} style={{ background: faixa }} aria-label={semanal ? "Semana epidemiológica" : "Data"} aria-valuetext={diaPendente ? `${rotuloSelecao}, há áreas sem calendário publicado` : rotuloSelecao}
          onInput={(e) => setDia(somaDias(inicio, Number((e.target as HTMLInputElement).value) * passo))} />
        <div class="escala"><span>{rotulo(inicio)}</span>{visiveis.length > 0 && <span class="chaves"><i style={{ background: COR_PENDENTE }} />Há áreas sem calendário publicado</span>}{rotulos && <span class="chaves"><i class="consolidado" />{rotulos.consolidado}{provisorioDesde && rotulos.provisorio && <> <i class="provisorio" />{rotulos.provisorio}</>}{previsaoDesde && rotulos.previsto && <> <i class="previsto" />{rotulos.previsto}</>}</span>}<span>{rotulo(max)}</span></div>
      </div>
      <button aria-label={passo === 7 ? "Próxima semana" : "Próximo dia"} onClick={() => mudar(passo)}>▶</button>
      <button class="hoje" onClick={() => setDia(hoje)}>{semanal ? "Semana ativa" : "Hoje"}</button>
      <CampoData classe="ir-data" rotulo={semanal ? "Buscar semana pela data" : "Ir para a data"} valor={dia} min={min} max={semanal ? somaDias(max, 6) : max} normalizar={semanal ? inicioSemana : undefined}
        onChange={(v) => { const data = limitarSelecao(v); if (data < inicio) setJanela(0); setDia(data); }} />
      <div class="janelas" role="group" aria-label="Período do slider">
        {janelas.map(([j, n]) => <button key={j} class={janela === j ? "ativo" : ""} aria-pressed={janela === j} onClick={() => trocarJanela(j)}>{n}</button>)}
      </div>
    </div>
  );
}
