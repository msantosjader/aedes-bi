import { useEffect, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import { NIVEIS } from "./abastecimento";
import { api, dataBR, num, somaDias } from "./api";
import CalendarioArea from "./CalendarioArea";
import { CURSOR, eixosTempo } from "./grafico";
import { useTema } from "./tema";

export type Selecao = { tipo: "estacao" | "celula" | "area" | "grade"; id: string; nome: string };
type Props = { sel: Selecao; dia: string; camada: "chuva" | "temperatura" | "abastecimento"; expandida?: boolean; metricas?: any; diasMetricas?: number; onFechar: () => void };
const COR = { apac: "#0587ff", modelo: "#e8590c", tmax: "#e02b2b", tmed: "#d99a00", tmin: "#0587ff", horas: "#057373" };

function configurar(tipo: Selecao["tipo"], camada: Props["camada"]) {
  const barras = uPlot.paths.bars!({ size: [0.8, 10] });
  if (tipo === "estacao" || (tipo === "grade" && camada === "chuva")) return [
    { campo: "apac", opt: { label: tipo === "grade" ? "APAC automáticas interpoladas (mm)" : "APAC (mm)", stroke: COR.apac, fill: COR.apac + "66", paths: barras } },
    { campo: "modelo", opt: { label: "Open-Meteo (mm)", stroke: COR.modelo, width: 1.5 } },
  ];
  if (tipo === "area") return [{ campo: "horas", opt: { label: "Horas com água", stroke: COR.horas, fill: COR.horas + "33", width: 1.5, paths: uPlot.paths.stepped!({ align: 1 }) } }];
  if (camada === "chuva") return [{ campo: "chuva", opt: { label: "Chuva (mm)", stroke: COR.modelo, fill: COR.modelo + "66", paths: barras } }];
  return [
    { campo: "tmax", opt: { label: "Máx. (°C)", stroke: COR.tmax, width: 1.5 } },
    { campo: "tmed", opt: { label: "Média (°C)", stroke: COR.tmed, width: 2 } },
    { campo: "tmin", opt: { label: "Mín. (°C)", stroke: COR.tmin, width: 1.5 } },
  ];
}

/** Sequência atual até a data. Dia sem calendário interrompe a contagem. */
function situacaoArea(linhas: any[], dia: string) {
  const ate = linhas.filter((l) => l.data <= dia);
  const ultimo = ate[ate.length - 1];
  if (ultimo?.horas == null) return null;
  const sem = ultimo.horas === 0;
  let i = ate.length - 1;
  while (i >= 0 && ate[i].horas != null && (ate[i].horas === 0) === sem) i--;
  const anterior = i >= 0 ? ate[i] : null;
  return { sem, dias: ate.length - 1 - i, minimo: anterior?.horas == null, ultimaAgua: sem && anterior?.horas > 0 ? anterior.data : null, manutencao: !!ultimo.manutencao };
}

export default function Serie({ sel, dia, camada, expandida, metricas, diasMetricas, onFechar }: Props) {
  const alvo = useRef<HTMLDivElement>(null);
  const tema = useTema();
  const [janela, setJanela] = useState(180);
  const selecao = `${sel.tipo}/${sel.id}`;
  const [resultado, setResultado] = useState<{ selecao: string; dados?: any; erro?: string } | null>(null);
  const res = resultado?.selecao === selecao ? resultado.dados : undefined;
  const erro = resultado?.selecao === selecao ? resultado.erro : undefined;

  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      api(`/api/v1/serie/${sel.tipo}/${encodeURIComponent(sel.id)}?de=${somaDias(dia, -janela)}&ate=${somaDias(dia, 15)}`)
        .then((dados) => vivo && setResultado({ selecao, dados }))
        .catch((e) => vivo && setResultado({ selecao, erro: e.message }));
    }, 180);
    return () => { vivo = false; clearTimeout(t); };
  }, [selecao, dia, janela]);

  useEffect(() => {
    if (!alvo.current || !res?.linhas?.length) return;
    const linhas: any[] = res.linhas;
    const x = linhas.map((l) => Date.parse(`${l.data}T12:00:00Z`) / 1000);
    const cfg = configurar(sel.tipo, camada);
    const css = getComputedStyle(document.documentElement);
    const marca = css.getPropertyValue("--texto").trim();
    const tituloY = sel.tipo === "area" ? "Horas/dia" : camada === "temperatura" ? "Temperatura (°C)" : "Chuva (mm/dia)";
    const xDia = Date.parse(`${dia}T12:00:00Z`) / 1000;
    const altura = sel.tipo === "area" ? (expandida ? 280 : 170) : expandida ? 480 : 300;
    const u = new uPlot({
      width: alvo.current.clientWidth, height: altura, padding: [6, 24, 0, 0], cursor: CURSOR,
      scales: { x: { time: true }, ...(sel.tipo === "area" ? { y: { range: [0, 24] as [number, number] } } : {}) },
      axes: eixosTempo(x, tituloY, "Data", sel.tipo === "area" ? [0, 12, 24] : undefined),
      series: [{ label: "Data", value: (_u: uPlot, v: number | null) => (v == null ? "—" : new Date(v * 1000).toLocaleDateString("pt-BR", { timeZone: "UTC" })) },
        ...cfg.map((c) => ({ ...c.opt, value: (_u: uPlot, v: number | null) => (v == null ? "—" : num(v)) }))] as any,
      hooks: { draw: [(p) => {
        const px = Math.round(p.valToPos(xDia, "x", true));
        const c = p.ctx; c.save(); c.strokeStyle = marca; c.setLineDash([3, 3]); c.lineWidth = 1;
        c.beginPath(); c.moveTo(px, p.bbox.top); c.lineTo(px, p.bbox.top + p.bbox.height); c.stroke(); c.restore();
      }] },
    }, [x, ...cfg.map((c) => linhas.map((l) => (l[c.campo] === null || l[c.campo] === undefined ? null : Number(l[c.campo]))))] as any, alvo.current);
    const ro = new ResizeObserver(() => alvo.current && u.setSize({ width: alvo.current.clientWidth, height: altura }));
    ro.observe(alvo.current);
    return () => { ro.disconnect(); u.destroy(); };
  }, [res, camada, expandida, tema]);

  const i = res?.info, comp = res?.comparacao;
  const atual = res?.linhas?.find((l: any) => l.data === dia);
  const passado = (res?.linhas ?? []).filter((l: any) => l.data <= dia);
  const semApac = sel.tipo === "estacao" ? passado.filter((l: any) => l.apac === null).length : 0;
  const situacao = sel.tipo === "area" && res?.linhas ? situacaoArea(res.linhas, dia) : null;
  const nivel = metricas ? NIVEIS[metricas.nivel] : null;

  return (
    <section class="detalhe" aria-label={`Detalhes de ${sel.nome}`}>
      <div class="cab"><h2>{sel.nome}</h2><button class="fechar" aria-label="Fechar detalhes" onClick={onFechar}>×</button></div>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      {sel.tipo === "estacao" && i && <p class="sub">{i.id} · {i.tipo} · bacia {i.bacia ?? "—"} · dados de {dataBR(i.apac_ini)} a {dataBR(i.apac_fim)}</p>}
      {sel.tipo === "grade" && camada === "chuva" && i && <p class="sub">Até 4 estações automáticas aprovadas em 20 km{atual?.n ? ` · ${atual.n} estações a ${num(atual.dist_km)} km em média` : ""}. Quando não há superfície de estações, usa-se o Open-Meteo, se disponível.</p>}
      {sel.tipo === "grade" && camada === "temperatura" && i?.celula && <p class="sub">Temperatura do ponto {i.celula} do Open-Meteo. Hexágonos associados ao mesmo ponto compartilham o valor.</p>}
      {sel.tipo === "celula" && i && <p class="sub">Região mais próxima de um ponto {i.tipo === "costeira" ? "costeiro" : "de terra"} do modelo (grade de ~9 km) · {num(i.peso_pct)}% da área de Recife</p>}
      {sel.tipo === "area" && i && <p class="sub">{i.id} · {i.sistema ?? "—"} · {num(i.economias, 0)} unidades atendidas<br />{i.bairros}</p>}
      {atual && !(sel.tipo === "area" && situacao) && <p class="valor-dia"><b>{dataBR(dia)}:</b>{" "}
        {sel.tipo === "estacao" || (sel.tipo === "grade" && camada === "chuva") ? <>{sel.tipo === "grade" && <>Usado: {atual.origem_chuva === "apac" ? "APAC" : atual.origem_chuva === "modelo" ? "Open-Meteo" : "sem dados"} · </>}{sel.tipo === "grade" ? "APAC interpolada" : "APAC"} {atual.apac === null ? "sem registro" : `${num(atual.apac)} mm`} · Open-Meteo {num(atual.modelo)} mm</>
          : sel.tipo === "area" ? <>{atual.horas === null ? (atual.situacao === "nao_publicado" ? `calendário não publicado${atual.ultimo_horas != null ? ` · último regime ${num(atual.ultimo_horas)} h/dia` : ""}` : "sem dados") : atual.horas === 0 ? "sem água (0 h)" : `${num(atual.horas)} h com água`}{atual.manutencao ? " · manutenção programada" : ""}</>
          : camada === "chuva" ? <>{num(atual.chuva)} mm</> : <>{num(atual.tmed)} °C ({num(atual.tmin)} a {num(atual.tmax)})</>}
      </p>}
      {situacao && <div class={`situacao-area${situacao.sem ? " sem-agua" : ""}`}>
        <strong>{situacao.sem ? "Sem água" : "Com água"} há {situacao.minimo ? "pelo menos " : ""}{num(situacao.dias, 0)} {situacao.dias === 1 ? "dia" : "dias"}</strong>
        <small>até {dataBR(dia)}{situacao.ultimaAgua ? ` · última água em ${dataBR(situacao.ultimaAgua)}` : ""}{situacao.manutencao ? " · manutenção programada" : ""}</small>
        {nivel && <span><i style={{ background: nivel.cor }} />{nivel.nome} nos últimos {diasMetricas} dias</span>}
      </div>}
      {sel.tipo === "area" && <CalendarioArea areaId={sel.id} dia={dia} />}
      <div class="janelas pequena" role="group" aria-label="Período da série">
        {[[90, "90d"], [180, "180d"], [365, "1a"], [1095, "3a"]].map(([j, n]) => <button key={j} class={janela === j ? "ativo" : ""} aria-pressed={janela === j} onClick={() => setJanela(j as number)}>{n}</button>)}
      </div>
      <div ref={alvo} class="grafico-serie" role="img" aria-label={`Série histórica de ${sel.nome}, com linha pontilhada em ${dataBR(dia)}.`} />
      {sel.tipo === "estacao" && comp && <div class="comparacao">
        <h3>APAC × Open-Meteo</h3>
        {comp.dias < 30 ? <p class="sub">Só {comp.dias} dias em comum. Importe o clima do período para comparar.</p> : <dl>
          <div><dt>Dias comparados</dt><dd>{num(comp.dias, 0)}</dd></div>
          <div><dt>Correlação diária</dt><dd>{num(comp.corr, 2)}</dd></div>
          <div><dt>APAC ÷ modelo</dt><dd>{num(comp.razao, 2)}</dd></div>
          <div><dt>Erro médio</dt><dd>{num(comp.erro_mm)} mm/dia</dd></div>
        </dl>}
        {semApac > 0 && <p class="sub">{semApac} dias sem registro APAC neste período. O modelo aparece só como referência e não preenche a estação.</p>}
      </div>}
      {sel.tipo === "area" && metricas && <div class="comparacao">
        <h3>Últimos {diasMetricas} dias</h3>
        <dl>
          <div><dt>Média por dia</dt><dd>{num(metricas.h)} h</dd></div>
          <div><dt>Dias sem água</dt><dd>{num(metricas.dias_sem, 0)} de {num(metricas.dias, 0)}</dd></div>
          <div><dt>Seguidos sem água</dt><dd>{num(metricas.seq_sem, 0)}</dd></div>
          <div><dt>Seguidos com água</dt><dd>{num(metricas.seq_com, 0)}</dd></div>
        </dl>
      </div>}
    </section>
  );
}
