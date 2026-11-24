import { useMemo, useRef, useState } from "preact/hooks";

type Serie = { nome: string; valores: (number | null)[]; classe: "principal" | "referencia" };
type Props = { pontos: { id: number; rotulo: string; marca?: string }[]; series: Serie[]; formato: (v: number) => string; descricao: string; maximo?: number; detalhe?: (i: number) => string | null; nota?: { i: number; texto: string } | null; altura?: number; compacto?: boolean };

const E = 44, T = 18, B = 28;

/** Linhas com valor ao passar o mouse, foco por teclado e rótulos finais sem sobreposição. */
export default function GraficoLinhas({ pontos, series, formato, descricao, maximo, detalhe, nota, altura = 230, compacto = false }: Props) {
  // Na coluna lateral, a área menor mantém o texto do gráfico legível.
  const L = compacto ? 430 : 860, D = compacto ? 58 : 128;
  const caixa = useRef<HTMLDivElement>(null);
  const [i, setI] = useState<number | null>(null);
  const valores = series.flatMap((s) => s.valores).filter((v): v is number => v !== null);
  const max = maximo ?? Math.max(...valores, 1) * 1.08;
  const x = (k: number) => E + (k * (L - E - D)) / Math.max(pontos.length - 1, 1);
  const y = (v: number) => altura - B - (v * (altura - T - B)) / max;
  const topo = maximo ?? (Math.floor(max / 100) * 100 || Math.ceil(max / 5) * 5);
  const caminho = (s: Serie) => { let c = "", a = false; s.valores.forEach((v, k) => { if (v === null) { a = false; return; } c += `${a ? "L" : "M"}${x(k).toFixed(1)} ${y(v).toFixed(1)}`; a = true; }); return c; };
  const finais = useMemo(() => {
    const l = series.map((s) => { let k = s.valores.length - 1; while (k >= 0 && s.valores[k] === null) k--; return k < 0 ? null : { s, k, v: s.valores[k] as number, py: y(s.valores[k] as number) + 4 }; }).filter((z): z is NonNullable<typeof z> => !!z).sort((a, b) => a.py - b.py);
    for (let k = 1; k < l.length; k++) if (l[k].py - l[k - 1].py < 16) l[k].py = l[k - 1].py + 16;
    return l;
  }, [series, max, altura]);
  const mover = (e: PointerEvent) => {
    const r = caixa.current!.getBoundingClientRect(), px = ((e.clientX - r.left) * L) / r.width;
    setI(Math.max(0, Math.min(pontos.length - 1, Math.round(((px - E) * (pontos.length - 1)) / (L - E - D)))));
  };
  const tecla = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setI((a) => Math.max(0, Math.min(pontos.length - 1, (a ?? pontos.length) + (e.key === "ArrowLeft" ? -1 : 1)))); }
    if (e.key === "Escape") setI(null);
  };
  const dica = i === null ? null : { esq: (x(i) * 100) / L, invertida: x(i) > L * 0.62 };
  return <div class="grafico-linhas" ref={caixa} tabIndex={0} role="img" aria-label={`${descricao} Use as setas para ler cada ciclo.`} onPointerMove={mover} onPointerLeave={() => setI(null)} onKeyDown={tecla} onBlur={() => setI(null)}>
    <svg viewBox={`0 0 ${L} ${altura}`} aria-hidden="true">
      {[0, topo / 2, topo].map((v) => <g key={v}><line x1={E} x2={L - D} y1={y(v)} y2={y(v)} class="grade" /><text x={E - 6} y={y(v) + 4} text-anchor="end">{formato(v).replace(/,0$/, "")}</text></g>)}
      {pontos.map((p, k) => p.marca && <text key={p.id} x={x(k)} y={altura - 7} text-anchor="middle">{p.marca}</text>)}
      {[...series].reverse().map((s) => <path key={s.nome} d={caminho(s)} class={`l-${s.classe}`} />)}
      {nota && series[0].valores[nota.i] !== null && <g class="nota"><circle cx={x(nota.i)} cy={y(series[0].valores[nota.i] as number)} r="4" /><text x={x(nota.i)} y={Math.max(y(series[0].valores[nota.i] as number) - 9, 11)} text-anchor="middle">{nota.texto}</text></g>}
      {finais.map((f) => <g key={f.s.nome} class={`final ${f.s.classe}`}><circle cx={x(f.k)} cy={y(f.v)} r="4.5" /><text x={x(f.k) + 9} y={f.py}>{compacto ? formato(f.v) : `${f.s.nome.slice(0, 12)} ${formato(f.v)}`}</text></g>)}
      {i !== null && <g class="cursor"><line x1={x(i)} x2={x(i)} y1={T} y2={altura - B} />{series.map((s) => s.valores[i] !== null && <circle key={s.nome} class={s.classe} cx={x(i)} cy={y(s.valores[i] as number)} r="5" />)}</g>}
    </svg>
    {i !== null && dica && <div class={`dica-linhas${dica.invertida ? " invertida" : ""}`} style={{ left: `${dica.esq}%` }}>
      <b>{pontos[i].rotulo}</b>
      {series.map((s) => <span key={s.nome}><i class={s.classe} />{s.nome}<strong>{s.valores[i] === null ? "sem dado" : formato(s.valores[i] as number)}</strong></span>)}
      {detalhe?.(i) && <small>{detalhe(i)}</small>}
    </div>}
  </div>;
}
