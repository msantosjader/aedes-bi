import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

type Dia = { data: string; chuva: number | null; tmin: number | null; tmax: number | null; umidade: number | null; codigo: number | null };
type Dados = { hoje: string; clima: Dia[]; chuva_observada: Pick<Dia, "data" | "chuva">[]; agua: { pct_hoje: number | null } };
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSemana = (s: string) => SEMANA[new Date(`${s.slice(0, 10)}T12:00:00Z`).getUTCDay()];
const faixaChuva = (mm: number | null) => mm === null || mm <= 0 ? "sem" : mm < 5 ? "baixa" : mm < 20 ? "media" : "alta";

function condicao(c: number | null) {
  if (c === null || c === undefined) return { icone: "", nome: "Condição indisponível" };
  if (c === 0) return { icone: "☀️", nome: "Céu limpo" };
  if (c === 1 || c === 2) return { icone: "🌤️", nome: "Parcialmente nublado" };
  if (c === 3) return { icone: "☁️", nome: "Encoberto" };
  if (c === 45 || c === 48) return { icone: "🌫️", nome: "Nevoeiro" };
  if ([51, 53, 55, 56, 57].includes(c)) return { icone: "🌦️", nome: "Garoa" };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return { icone: "🌧️", nome: "Chuva ou pancadas" };
  if ([71, 73, 75, 77, 85, 86].includes(c)) return { icone: "🌨️", nome: "Neve" };
  if ([95, 96, 99].includes(c)) return { icone: "⛈️", nome: "Tempestade" };
  return { icone: "", nome: "Condição indisponível" };
}

function Gota({ tamanho = 22 }: { tamanho?: number }) {
  return <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3C9.4 6.8 5.5 10.6 5.5 14.2a6.5 6.5 0 0 0 13 0C18.5 10.6 14.6 6.8 12 3Z"/><path d="M8.5 15.2c.2 1.5 1.3 2.5 2.8 2.8"/></svg>;
}

/** Panorama para preparar a equipe. Informa as condições, sem afirmar efeito sobre os ovos. */
export default function Preparo() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(false);
  useEffect(() => { let vivo = true; api<Dados>("/api/v1/preparo?versao=condicao").then((x) => { if (vivo) setD(x); }).catch(() => { if (vivo) setErro(true); }); return () => { vivo = false; }; }, []);
  if (erro) return <section class="cartao"><p class="vazio">Não foi possível carregar a previsão e o abastecimento.</p></section>;
  if (!d) return <section class="cartao"><p class="vazio" role="status">Carregando a previsão…</p></section>;
  const chuva = d.clima.reduce((t, x) => t + Number(x.chuva ?? 0), 0), maisChuva = d.clima.reduce<Dia | null>((m, x) => (!m || Number(x.chuva) > Number(m.chuva) ? x : m), null);
  const chuvaObservada = d.chuva_observada.reduce((t, x) => t + Number(x.chuva ?? 0), 0);
  const tmax = d.clima.length ? Math.max(...d.clima.map((x) => Number(x.tmax))) : null;
  return <section class="cartao preparo" aria-label="Preparar a equipe">
    <details class="preparo-detalhes" open>
      <summary><span><b>Clima e abastecimento para o trabalho de campo</b><small>Últimos 7 dias: {num(chuvaObservada, 1)} mm de chuva observada ({d.chuva_observada.length} de 7 dias com dados). Próximos 7 dias: {num(chuva, 1)} mm previstos{d.agua.pct_hoje === null ? "." : `; hoje, ${num(d.agua.pct_hoje, 0)}% das unidades atendidas têm interrupção programada.`}</small></span></summary>
      <div class="preparo-corpo">
      <div class="preparo-clima-titulos"><h3 id="preparo-prev-title">Previsão para os próximos 7 dias</h3><h3 id="preparo-observado-title">Chuva observada</h3></div>
      <div class="preparo-clima">
        <section class="preparo-previsao" aria-labelledby="preparo-prev-title"><ol class="preparo-dias">{d.clima.map((x) => <li key={x.data} class={`chuva-${faixaChuva(x.chuva)}`}><b>{diaSemana(x.data)}</b><small>{dataBR(x.data).slice(0, 5)}</small><span class="preparo-icone-tempo" aria-hidden="true">{condicao(x.codigo).icone || "—"}</span><small class="preparo-condicao">{condicao(x.codigo).nome}</small><strong>{x.chuva === null ? "—" : num(x.chuva, 1)} <small>mm</small></strong><span class="preparo-temp" aria-label={`Mínima ${num(x.tmin, 0)} e máxima ${num(x.tmax, 0)} graus`}>{num(x.tmin, 0)}° <span> / </span> {num(x.tmax, 0)}°</span><small class="preparo-umidade"><Gota tamanho={13} /> {num(x.umidade, 0)}% umidade</small></li>)}</ol><p class="preparo-legenda">Condição mais frequente entre os pontos de Recife; o código resume a condição mais intensa do dia. Volume de chuva previsto: <i class="chuva-legenda chuva-baixa" /> menos de 5 mm · <i class="chuva-legenda chuva-media" /> 5 a menos de 20 mm · <i class="chuva-legenda chuva-alta" /> 20 mm ou mais.</p></section>
        <section class="preparo-observado" aria-labelledby="preparo-observado-title"><span class="preparo-observado-periodo">Últimos 7 dias</span><div class="preparo-observado-valor"><span class="preparo-icone-observado"><Gota tamanho={30} /></span><strong>{d.chuva_observada.length ? num(chuvaObservada, 1) : "—"} <small>mm</small></strong></div><span class="preparo-observado-nota">Chuva acumulada · {d.chuva_observada.length} de 7 dias com dados{d.chuva_observada.length < 7 ? " · acumulado incompleto" : ""}</span><a href="#clima">Ver clima e histórico →</a></section>
      </div>
      <section class="preparo-agua-resumo" aria-label="Abastecimento programado hoje"><div><h3>Abastecimento programado hoje</h3><p>{d.agua.pct_hoje === null ? "Calendário indisponível para hoje." : Number(d.agua.pct_hoje) > 0 ? `Há locais sem água programada hoje: ${num(d.agua.pct_hoje, 0)}% das unidades atendidas com calendário disponível.` : "Não há unidades atendidas sem água no calendário disponível para hoje."}</p><small>Calendário da Compesa; a situação real pode ser diferente. Unidades são economias cadastradas, como casas, apartamentos e estabelecimentos.</small></div><a href="#abastecimento">Ver mapa de abastecimento <span aria-hidden="true">→</span></a></section>
      </div>
      <p class="fonte">Em locais com falta de água, a equipe pode encontrar mais água estocada. Isso é orientação de campo, e a relação com os ovos ainda está em estudo.</p>
    </details>
  </section>;
}
