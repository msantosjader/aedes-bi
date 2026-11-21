import type uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

/** Mostra valores ao passar o cursor, sem zoom por arraste. O período vem dos controles da tela. */
export const CURSOR: uPlot.Cursor = { y: false, drag: { x: false, y: false, setScale: false } };

const FONTE = "11px system-ui";
const FONTE_TITULO = "600 11px system-ui";
const dois = (n: number) => String(n).padStart(2, "0");
const dataCompleta = (v: number) => {
  const d = new Date(v * 1000);
  return `${dois(d.getUTCDate())}/${dois(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};

/** Eixos com título, unidade e datas no padrão brasileiro. `x` em segundos UTC. */
export function eixosTempo(x: number[], tituloY: string, tituloX = "Data", marcasY?: number[]): uPlot.Axis[] {
  const css = getComputedStyle(document.documentElement);
  const texto = css.getPropertyValue("--texto2").trim();
  const grade = css.getPropertyValue("--borda").trim();
  const dias = x.length > 1 ? (x[x.length - 1] - x[0]) / 86400 : 0;
  const longo = dias > 420;
  const rotulo = (v: number) => {
    const d = new Date(v * 1000);
    return longo ? `${dois(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}` : `${dois(d.getUTCDate())}/${dois(d.getUTCMonth() + 1)}`;
  };
  const periodo = x.length ? ` · ${dataCompleta(x[0])} a ${dataCompleta(x[x.length - 1])}` : "";
  return [
    {
      stroke: texto, font: FONTE, size: 24, space: 64, grid: { show: false }, ticks: { show: true, stroke: grade, size: 4 },
      label: `${tituloX} (${longo ? "mês/ano" : "dia/mês"})${periodo}`, labelSize: 18, labelFont: FONTE_TITULO,
      values: (_u, valores) => valores.map(rotulo),
    },
    {
      stroke: texto, font: FONTE, size: 40, grid: { stroke: grade, width: 1 }, ticks: { show: false },
      label: tituloY, labelSize: 18, labelFont: FONTE_TITULO,
      ...(marcasY ? { splits: () => marcasY } : {}),
      values: (_u, valores) => valores.map((v) => v.toLocaleString("pt-BR")),
    },
  ];
}
