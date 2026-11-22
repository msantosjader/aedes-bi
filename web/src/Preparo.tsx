import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

type Dia = { data: string; chuva: number | null; tmin: number | null; tmax: number | null; umidade: number | null };
type Dados = { hoje: string; clima: Dia[]; chuva_observada: Pick<Dia, "data" | "chuva">[]; agua: { pct_hoje: number | null } };
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSemana = (s: string) => SEMANA[new Date(`${s.slice(0, 10)}T12:00:00Z`).getUTCDay()];
const faixaChuva = (mm: number | null) => mm === null || mm <= 0 ? "sem" : mm < 5 ? "baixa" : mm < 20 ? "media" : "alta";

/** Panorama para preparar a equipe. Informa as condições, sem afirmar efeito sobre os ovos. */
export default function Preparo() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(false);
  useEffect(() => { let vivo = true; api<Dados>("/api/v1/preparo").then((x) => { if (vivo) setD(x); }).catch(() => { if (vivo) setErro(true); }); return () => { vivo = false; }; }, []);
  if (erro) return <section class="cartao"><p class="vazio">Não foi possível carregar a previsão e o abastecimento.</p></section>;
  if (!d) return <section class="cartao"><p class="vazio" role="status">Carregando a previsão…</p></section>;
  const chuva = d.clima.reduce((t, x) => t + Number(x.chuva ?? 0), 0), maisChuva = d.clima.reduce<Dia | null>((m, x) => (!m || Number(x.chuva) > Number(m.chuva) ? x : m), null);
  const chuvaObservada = d.chuva_observada.reduce((t, x) => t + Number(x.chuva ?? 0), 0);
  const tmax = d.clima.length ? Math.max(...d.clima.map((x) => Number(x.tmax))) : null;
  return <section class="cartao preparo" aria-label="Preparar a equipe">
    <details class="preparo-detalhes" open>
      <summary><span><b>Clima e abastecimento para preparar a equipe</b><small>Últimos 7 dias: {num(chuvaObservada, 1)} mm de chuva observada ({d.chuva_observada.length} de 7 dias com dados). Próximos 7 dias: {num(chuva, 1)} mm previstos{d.agua.pct_hoje === null ? "." : `; hoje, ${num(d.agua.pct_hoje, 0)}% das economias têm interrupção programada.`}</small></span></summary>
      <div class="preparo-corpo">
      <div class="preparo-clima">
        <section aria-labelledby="preparo-prev-title"><h3 id="preparo-prev-title">Previsão para os próximos 7 dias</h3><ol class="preparo-dias">{d.clima.map((x) => <li key={x.data} class={`chuva-${faixaChuva(x.chuva)}`}><b>{diaSemana(x.data)}</b><small>{dataBR(x.data).slice(0, 5)}</small><strong>{num(x.chuva, 1)} mm</strong><span>{num(x.tmin, 0)}° a {num(x.tmax, 0)}°</span><small>{num(x.umidade, 0)}% umid.</small></li>)}</ol><p class="preparo-legenda">Chuva por dia: <i class="chuva-legenda chuva-baixa" /> até 5 mm · <i class="chuva-legenda chuva-media" /> 5 a 20 mm · <i class="chuva-legenda chuva-alta" /> acima de 20 mm</p></section>
        <section class="preparo-observado" aria-labelledby="preparo-observado-title"><div><h3 id="preparo-observado-title">Chuva observada</h3><small>Acumulado dos últimos 7 dias</small></div><strong>{d.chuva_observada.length ? num(chuvaObservada, 1) : "—"} <small>mm</small></strong><small>{d.chuva_observada.length} de 7 dias com dados{d.chuva_observada.length < 7 ? " · acumulado incompleto" : ""}</small></section>
      </div>
      <section class="preparo-agua-resumo" aria-label="Abastecimento programado hoje"><div><h3>Abastecimento programado hoje</h3><p>{d.agua.pct_hoje === null ? "Calendário indisponível para hoje." : Number(d.agua.pct_hoje) > 0 ? `Há locais sem água programada hoje: ${num(d.agua.pct_hoje, 0)}% das economias com calendário disponível.` : "Não há economias sem água no calendário disponível para hoje."}</p><small>Calendário da Compesa; a situação real pode ser diferente.</small></div><a href="#abastecimento">Ver mapa de abastecimento <span aria-hidden="true">→</span></a></section>
      </div>
      <p class="fonte">Em locais com falta de água, a equipe pode encontrar mais água estocada. Isso é orientação de campo, e a relação com os ovos ainda está em estudo.</p>
    </details>
  </section>;
}
