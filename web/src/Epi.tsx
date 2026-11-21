import { useEffect, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import { api, num, rotuloSemana } from "./api";
import { CURSOR, eixosTempo } from "./grafico";
import { useTema } from "./tema";

export const DOENCAS = [["todas", "Consolidado"], ["dengue", "Dengue"], ["chikungunya", "Chikungunya"], ["zika", "Zika"]] as const;
const NIVEL: Record<number, [string, string]> = { 1: ["Verde", "n1"], 2: ["Amarelo", "n2"], 3: ["Laranja", "n3"], 4: ["Vermelho", "n4"] };
const semana = (se: number) => `SE ${String(se % 100).padStart(2, "0")}/${Math.floor(se / 100)}`;
const COR_CASOS = "#0587ff", COR_ESTIMATIVA = "#e8590c";
const MEIA_SEMANA = 3.5 * 86400;

export default function Epi({ dia, expandida, municipio = "2611606", doenca = "todas", nome = "Recife" }: { dia: string; expandida?: boolean; municipio?: string; doenca?: string; nome?: string }) {
  const alvo = useRef<HTMLDivElement>(null);
  const tema = useTema();
  const [linhas, setLinhas] = useState<any[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      api<any[]>(`/api/v1/epi?doenca=${doenca}&ate=${dia}&municipios=${municipio}`).then((l) => { if (vivo) { setLinhas(l); setErro(""); } }).catch((e) => vivo && setErro(e.message));
    }, 200);
    return () => { vivo = false; clearTimeout(t); };
  }, [doenca, dia, municipio]);

  useEffect(() => {
    if (!alvo.current || !linhas?.length) return;
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const x = linhas.map((l) => Date.parse(`${l.data}T12:00:00Z`) / 1000);
    const inteiro = (_u: uPlot, v: number | null) => (v == null ? "—" : num(v, 0));
    const primeira = linhas.findIndex((l) => l.em_consolidacao && l.casos !== null);
    const altura = expandida ? 400 : 260;
    // Semana fechada não tem estimativa própria, então a legenda mostra só os casos.
    const ajustarLegenda = (g: uPlot) => {
      const i = g.legend.idx;
      const mostrar = i == null ? linhas.some((l) => l.em_consolidacao) : !!linhas[i]?.em_consolidacao;
      g.root.querySelectorAll<HTMLElement>(".u-legend .u-series").forEach((el, n) => { if (n >= 2) el.style.display = mostrar ? "" : "none"; });
    };
    const consolidado = doenca === "todas";
    // Nas semanas fechadas, notificados e estimativa coincidem: só as recentes mostram a estimativa.
    const recente = (c: string) => linhas.map((l) => (l.em_consolidacao ? n(l[c]) : null));
    const u = new uPlot({
      width: alvo.current.clientWidth, height: altura, padding: [6, 24, 0, 0], cursor: CURSOR, scales: { x: { time: true } },
      axes: eixosTempo(x, "Casos por semana", "Início da semana"),
      bands: consolidado ? [] : [{ series: [4, 3], fill: COR_ESTIMATIVA + "40" }],
      series: [
        { label: "Semana", value: (_u: uPlot, v: number | null, _s: number, i: number | null) => (v == null || i == null ? "—" : rotuloSemana(linhas[i].se, linhas[i].data)) },
        { label: "Casos notificados", stroke: COR_CASOS, fill: COR_CASOS + "66", paths: uPlot.paths.bars!({ size: [0.75, 12] }), value: inteiro },
        { label: "Estimativa", stroke: COR_ESTIMATIVA, width: 2, value: inteiro },
        ...(consolidado ? [] : [
          { label: "Mín. estimado", stroke: COR_ESTIMATIVA + "80", width: 1, dash: [3, 3], value: inteiro },
          { label: "Máx. estimado", stroke: COR_ESTIMATIVA + "80", width: 1, dash: [3, 3], value: inteiro },
        ]),
      ],
      hooks: {
        ready: [ajustarLegenda], setLegend: [ajustarLegenda],
        ...(primeira < 0 ? {} : {
        drawClear: [(g) => {
          const ini = Math.max(g.bbox.left, Math.round(g.valToPos(x[primeira] - MEIA_SEMANA, "x", true)));
          const c = g.ctx;
          c.save(); c.fillStyle = "rgba(255, 194, 14, 0.13)"; c.fillRect(ini, g.bbox.top, g.bbox.left + g.bbox.width - ini, g.bbox.height); c.restore();
        }],
        draw: [(g) => {
          const ini = Math.max(g.bbox.left, Math.round(g.valToPos(x[primeira] - MEIA_SEMANA, "x", true)));
          const c = g.ctx, r = devicePixelRatio || 1;
          c.save(); c.strokeStyle = "#ffc20e"; c.lineWidth = r; c.setLineDash([4 * r, 3 * r]);
          c.beginPath(); c.moveTo(ini, g.bbox.top); c.lineTo(ini, g.bbox.top + g.bbox.height); c.stroke();
          c.setLineDash([]); c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--provisorio-t").trim();
          c.font = `600 ${11 * r}px system-ui`; c.textAlign = "right"; c.textBaseline = "top";
          c.fillText("em consolidação", g.bbox.left + g.bbox.width - 4 * r, g.bbox.top + 3 * r); c.restore();
        }],
        }),
      },
    }, [x, linhas.map((l) => n(l.casos)), recente("casos_est"), ...(consolidado ? [] : [recente("casos_est_min"), recente("casos_est_max")])] as any, alvo.current);
    const ro = new ResizeObserver(() => alvo.current && u.setSize({ width: alvo.current.clientWidth, height: altura }));
    ro.observe(alvo.current);
    return () => { ro.disconnect(); u.destroy(); };
  }, [linhas, expandida, doenca, tema]);

  const ult = linhas?.[linhas.length - 1];
  const nivel = ult?.nivel ? NIVEL[ult.nivel] : null;
  const nomeDoenca = DOENCAS.find(([k]) => k === doenca)?.[1];
  const semDados = ult && ult.casos === null && ult.casos_est === null;
  const consolidando = ult?.em_consolidacao && !semDados;
  const estimativa = <div class={consolidando ? "destaque" : ""}><span>Estimativa</span><b>{num(ult?.casos_est, 0)}</b>{consolidando && ult.casos_est_min != null && <small>{num(ult.casos_est_min, 0)} a {num(ult.casos_est_max, 0)}</small>}</div>;
  const casos = <div><span>{consolidando ? "Notificados até agora" : "Casos"}</span><b>{num(ult?.casos, 0)}</b></div>;

  return (
    <section class="epi" aria-label="InfoDengue">
      <div class="cab"><h2>{nomeDoenca} em {nome}</h2>
      </div>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      {linhas && !linhas.length && <p class="vazio">Sem dados de {doenca} até esta data. Importe o InfoDengue na aba Importar.</p>}
      {ult && <>
        <p class="sub">{rotuloSemana(ult.se, ult.data)}{semDados ? ` · sem dados de ${nomeDoenca} nesta semana` : consolidando ? " · em consolidação" : ""}</p>
        <div class="epi-kpis">
          {consolidando ? <>{estimativa}{casos}</> : casos}
          {doenca !== "todas" && <div><span>Rt</span><b>{num(ult.rt, 2)}</b></div>}
          <div><span>{doenca === "todas" ? "Maior alerta" : "Alerta"}</span><b class={`nivel ${nivel?.[1] ?? ""}`}>{nivel?.[0] ?? "—"}</b>{doenca === "todas" && ult.doenca_nivel && <small>{ult.doenca_nivel}</small>}</div>
        </div>
        {consolidando && <p class="sub">As notificações desta semana ainda estão chegando. Use a estimativa como referência.</p>}
        <div ref={alvo} class="grafico-epi" role="img" aria-label={`${nomeDoenca} em ${nome}, ${semana(ult.se)}: ${semDados ? "sem dados" : consolidando ? `estimativa de ${num(ult.casos_est, 0)} casos, ${num(ult.casos, 0)} notificados até agora` : `${num(ult.casos, 0)} casos`}. Série semanal de casos e estimativa.`} />
      </>}
    </section>
  );
}
