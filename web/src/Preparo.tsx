import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

type Dia = { data: string; chuva: number | null; tmin: number | null; tmax: number | null; umidade: number | null };
type Bairro = { id: number; nome: string; ds: string; pct_hoje: number; dias_sem: number | null };
type LinhaAgua = { id: number; nome: string; ds: string; pct_hoje: number | null; pct_ultimos: number | null; dias_sem_ultimos: number | null; pct_proximos: number | null; dias_sem_proximos: number | null };
type Dados = { hoje: string; clima: Dia[]; chuva_observada: Pick<Dia, "data" | "chuva">[]; agua: { pct_hoje: number | null; dias_ultimos: number; dias_proximos: number; bairros: LinhaAgua[] } };
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSemana = (s: string) => SEMANA[new Date(`${s.slice(0, 10)}T12:00:00Z`).getUTCDay()];
const faixaChuva = (mm: number | null) => mm === null || mm <= 0 ? "sem" : mm < 5 ? "baixa" : mm < 20 ? "media" : "alta";

/** Panorama para preparar a equipe. Informa as condições, sem afirmar efeito sobre os ovos. */
export default function Preparo() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(false);
  const [periodoAgua, setPeriodoAgua] = useState<"ultimos" | "proximos">("proximos");
  useEffect(() => { let vivo = true; api<Dados>("/api/v1/preparo").then((x) => { if (vivo) setD(x); }).catch(() => { if (vivo) setErro(true); }); return () => { vivo = false; }; }, []);
  if (erro) return <section class="cartao"><p class="vazio">Não foi possível carregar a previsão e o abastecimento.</p></section>;
  if (!d) return <section class="cartao"><p class="vazio" role="status">Carregando a previsão…</p></section>;
  const chuva = d.clima.reduce((t, x) => t + Number(x.chuva ?? 0), 0), maisChuva = d.clima.reduce<Dia | null>((m, x) => (!m || Number(x.chuva) > Number(m.chuva) ? x : m), null);
  const chuvaObservada = d.chuva_observada.reduce((t, x) => t + Number(x.chuva ?? 0), 0);
  const tmax = d.clima.length ? Math.max(...d.clima.map((x) => Number(x.tmax))) : null;
  const pct = periodoAgua === "ultimos" ? "pct_ultimos" : "pct_proximos", dias = periodoAgua === "ultimos" ? "dias_sem_ultimos" : "dias_sem_proximos";
  const diasPeriodo = periodoAgua === "ultimos" ? d.agua.dias_ultimos : d.agua.dias_proximos;
  const bairrosAgua = d.agua.bairros.filter((b) => b[pct] !== null).sort((a, b) => Number(b[pct]) - Number(a[pct]) || Number(b[dias] ?? 0) - Number(a[dias] ?? 0) || a.nome.localeCompare(b.nome, "pt-BR")).slice(0, 8);
  return <section class="cartao preparo" aria-label="Preparar a equipe">
    <details class="preparo-detalhes" open>
      <summary><span><b>Clima e abastecimento para preparar a equipe</b><small>Últimos 7 dias: {num(chuvaObservada, 1)} mm de chuva observada ({d.chuva_observada.length} de 7 dias com dados). Próximos 7 dias: {num(chuva, 1)} mm previstos{d.agua.pct_hoje === null ? "." : `; hoje, ${num(d.agua.pct_hoje, 0)}% das economias têm interrupção programada.`}</small></span></summary>
      <div class="preparo-corpo">
      <div class="preparo-clima">
        <section aria-labelledby="preparo-prev-title"><h3 id="preparo-prev-title">Previsão para os próximos 7 dias</h3><ol class="preparo-dias">{d.clima.map((x) => <li key={x.data} class={`chuva-${faixaChuva(x.chuva)}`}><b>{diaSemana(x.data)}</b><small>{dataBR(x.data).slice(0, 5)}</small><strong>{num(x.chuva, 1)} mm</strong><span>{num(x.tmin, 0)}° a {num(x.tmax, 0)}°</span><small>{num(x.umidade, 0)}% umid.</small></li>)}</ol><p class="preparo-legenda">Chuva por dia: <i class="chuva-legenda chuva-baixa" /> até 5 mm · <i class="chuva-legenda chuva-media" /> 5 a 20 mm · <i class="chuva-legenda chuva-alta" /> acima de 20 mm</p></section>
        <section class="preparo-observado" aria-labelledby="preparo-observado-title"><div><h3 id="preparo-observado-title">Chuva acumulada nos últimos 7 dias</h3><small>{d.chuva_observada.length} de 7 dias com dados observados</small></div><strong>{num(chuvaObservada, 1)} <small>mm</small></strong></section>
      </div>
      <div class="preparo-agua-bloco"><h3>Interrupção programada por bairro</h3><p class="fonte">Dados do calendário programado da Compesa, ponderados pelo número de economias.</p><div class="preparo-periodos" role="group" aria-label="Período do abastecimento"><button type="button" aria-pressed={periodoAgua === "ultimos"} class={periodoAgua === "ultimos" ? "ativo" : ""} onClick={() => setPeriodoAgua("ultimos")}>Últimos 7 dias</button><button type="button" aria-pressed={periodoAgua === "proximos"} class={periodoAgua === "proximos" ? "ativo" : ""} onClick={() => setPeriodoAgua("proximos")}>Próximos 7 dias</button></div>{!bairrosAgua.length ? <p class="vazio">Calendário do período indisponível.</p> : <><div class="preparo-agua-cab"><span>Bairro · Distrito Sanitário</span><span>% das economias com ao menos 1 dia sem água</span><span>Média de dias sem água</span></div><ol class="preparo-agua">{bairrosAgua.map((b) => <li key={b.id}><span class="preparo-bairro"><strong>{b.nome}</strong><small>Bairro · {b.ds}</small></span><span class="preparo-hoje"><strong>{num(b[pct], 0)}%</strong><i aria-hidden="true"><u style={{ width: `${Number(b[pct])}%` }} /></i></span><span class="preparo-media"><strong>{b[dias] === null ? "—" : num(b[dias], 1)}</strong><small>dias / {diasPeriodo} disponíveis</small></span></li>)}</ol></>}
        <p class="fonte">O percentual indica as economias com ao menos um dia sem água programado no período. A média indica quantos dias sem água teve cada economia, em média. O calendário pode diferir do que ocorre. <a href="#abastecimento">Ver mapa</a></p></div>
      </div>
      <p class="fonte">Em locais com falta de água, a equipe pode encontrar mais água estocada. Isso é orientação de campo, e a relação com os ovos ainda está em estudo.</p>
    </details>
  </section>;
}
