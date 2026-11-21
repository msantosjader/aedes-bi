import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num, rotuloSemana, somaDias } from "./api";
import CampoData from "./CampoData";
import { useDia } from "./estado";

function Tendencia({ valores, rotulo }: { valores: (number | null)[]; rotulo: string }) {
  const v = valores.filter((x): x is number => x !== null);
  if (v.length < 2) return <div class="tendencia vazia">sem série</div>;
  const min = Math.min(...v), max = Math.max(...v), n = valores.length - 1;
  const y = (x: number) => (max === min ? 18 : 33 - ((x - min) / (max - min)) * 30);
  const partes: string[] = [];
  let aberto = false;
  valores.forEach((x, i) => {
    if (x === null) { aberto = false; return; }
    partes.push(`${aberto ? "L" : "M"}${((i / n) * 200).toFixed(1)} ${y(x).toFixed(1)}`);
    aberto = true;
  });
  return <svg class="tendencia" viewBox="0 0 200 36" preserveAspectRatio="none" role="img" aria-label={rotulo}><path d={partes.join(" ")} /></svg>;
}

export default function VisaoGeral() {
  const [dia, setDia] = useDia();
  const [meta, setMeta] = useState<any>(null);
  const [c, setC] = useState<any[]>([]);
  const [e, setE] = useState<any[]>([]);
  const [erro, setErro] = useState("");
  useEffect(() => { api("/api/v1/meta").then((m) => { setMeta(m); setDia((d) => d || m.hoje); }).catch((x) => setErro(x.message)); }, []);
  useEffect(() => {
    if (!dia) return;
    let vivo = true;
    Promise.all([api<any[]>(`/api/v1/cidade?de=${somaDias(dia, -29)}&ate=${dia}`), api<any[]>(`/api/v1/epi?doenca=todas&ate=${dia}`)])
      .then(([a, b]) => { if (vivo) { setC(a); setE(b); setErro(""); } }).catch((x) => vivo && setErro(x.message));
    return () => { vivo = false; };
  }, [dia]);
  const hoje = c.find((x) => x.data === dia), antes = c.find((x) => x.data === somaDias(dia, -7));
  const semana = e[e.length - 1];
  const chuva7 = c.filter((x) => x.data > somaDias(dia, -7) && x.chuva_mm !== null).reduce((t, x) => t + Number(x.chuva_mm), 0);
  const delta = (campo: string, un: string) => {
    if (hoje?.[campo] == null || antes?.[campo] == null) return "sem comparação";
    const d = Number(hoje[campo]) - Number(antes[campo]);
    return `${d > 0 ? "▲ +" : d < 0 ? "▼ −" : "= "}${num(Math.abs(d))} ${un} em 7 dias`;
  };
  const serie = (campo: string) => c.map((x) => (x[campo] === null ? null : Number(x[campo])));
  const niveis: Record<number, string> = { 1: "Verde", 2: "Amarelo", 3: "Laranja", 4: "Vermelho" };
  return (
    <div class="pagina visao">
      <header class="visao-topo">
        <div><h1>Situação em Recife</h1><p class="sub">Dados de {dataBR(dia)}{semana?.em_consolidacao ? " · arboviroses em consolidação" : ""}</p></div>
        <div class="visao-data"><span>Data</span><CampoData rotulo="Data" valor={dia} min={meta?.min} max={meta?.max} onChange={setDia} /></div>
      </header>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <a class="cartao destaque-visao" href="#arboviroses">
        <span>Arboviroses{semana ? ` · ${rotuloSemana(semana.se, semana.data)}` : ""}</span>
        <strong>{num(semana?.em_consolidacao ? semana?.casos_est : semana?.casos, 0)} <small>{semana?.em_consolidacao ? "casos estimados" : "casos"}</small></strong>
        <p>Dengue, chikungunya e zika{semana?.em_consolidacao ? ` · ${num(semana?.casos, 0)} notificados até agora` : ""}{semana?.nivel ? ` · maior alerta: ${niveis[semana.nivel]} (${semana.doenca_nivel})` : ""}</p>
        <Tendencia valores={e.slice(-30).map((x) => (x.casos_est === null ? null : Number(x.casos_est)))} rotulo="Tendência de casos estimados nas últimas 30 semanas" />
      </a>
      <div class="visao-grade">
        <a class="cartao" href="#chuva"><span>Chuva em 7 dias</span><strong>{num(chuva7)} <small>mm</small></strong><p>{hoje?.chuva_fonte === "apac" ? "Estações APAC" : "Modelo Open-Meteo"}</p><Tendencia valores={serie("chuva_mm")} rotulo="Tendência de chuva em 30 dias" /></a>
        <a class="cartao" href="#temperatura"><span>Temperatura média</span><strong>{num(hoje?.tmed_c)} <small>°C</small></strong><p>{delta("tmed_c", "°C")}</p><Tendencia valores={serie("tmed_c")} rotulo="Tendência de temperatura em 30 dias" /></a>
        <a class="cartao" href="#abastecimento"><span>Áreas sem água programada</span><strong>{hoje?.areas_compesa ? `${num(hoje.areas_sem_agua, 0)} de ${num(hoje.areas_compesa, 0)}` : "—"}</strong><p>{hoje?.areas_compesa ? `${num(hoje.pct_economias_sem_agua)}% das economias` : "sem calendário publicado"}</p><Tendencia valores={serie("areas_sem_agua")} rotulo="Tendência de áreas sem água em 30 dias" /></a>
      </div>
    </div>
  );
}
