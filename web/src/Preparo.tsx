import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

type Dia = { data: string; chuva: number | null; tmin: number | null; tmax: number | null; umidade: number | null };
type LinhaAgua = { id: number; nome: string; ds: string; pct_hoje: number | null; pct_ultimos: number | null; dias_sem_ultimos: number | null; pct_proximos: number | null; dias_sem_proximos: number | null; dias: { data: string; pct_sem: number; pct_integral: number; cobertura: number }[] };
type Dados = { hoje: string; clima: Dia[]; chuva_observada: Pick<Dia, "data" | "chuva">[]; agua: { pct_hoje: number | null; dias_ultimos: number; dias_proximos: number; bairros: LinhaAgua[] } };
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
  const datas = Array.from({ length: 14 }, (_, i) => { const x = new Date(`${d.hoje.slice(0, 10)}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + i - 7); return x.toISOString().slice(0, 10); });
  const bairrosAgua = [...d.agua.bairros].sort((a, b) => Number(b.dias_sem_proximos ?? -1) - Number(a.dias_sem_proximos ?? -1) || a.nome.localeCompare(b.nome, "pt-BR")).slice(0, 8);
  return <section class="cartao preparo" aria-label="Preparar a equipe">
    <details class="preparo-detalhes" open>
      <summary><span><b>Clima e abastecimento para preparar a equipe</b><small>Últimos 7 dias: {num(chuvaObservada, 1)} mm de chuva observada ({d.chuva_observada.length} de 7 dias com dados). Próximos 7 dias: {num(chuva, 1)} mm previstos{d.agua.pct_hoje === null ? "." : `; hoje, ${num(d.agua.pct_hoje, 0)}% das economias têm interrupção programada.`}</small></span></summary>
      <div class="preparo-corpo">
      <div class="preparo-clima">
        <section aria-labelledby="preparo-prev-title"><h3 id="preparo-prev-title">Previsão para os próximos 7 dias</h3><ol class="preparo-dias">{d.clima.map((x) => <li key={x.data} class={`chuva-${faixaChuva(x.chuva)}`}><b>{diaSemana(x.data)}</b><small>{dataBR(x.data).slice(0, 5)}</small><strong>{num(x.chuva, 1)} mm</strong><span>{num(x.tmin, 0)}° a {num(x.tmax, 0)}°</span><small>{num(x.umidade, 0)}% umid.</small></li>)}</ol><p class="preparo-legenda">Chuva por dia: <i class="chuva-legenda chuva-baixa" /> até 5 mm · <i class="chuva-legenda chuva-media" /> 5 a 20 mm · <i class="chuva-legenda chuva-alta" /> acima de 20 mm</p></section>
        <section class="preparo-observado" aria-labelledby="preparo-observado-title"><div><h3 id="preparo-observado-title">Chuva acumulada nos últimos 7 dias</h3><small>{d.chuva_observada.length} de 7 dias com dados observados</small></div><strong>{num(chuvaObservada, 1)} <small>mm</small></strong></section>
      </div>
      <div class="preparo-agua-bloco"><h3>Abastecimento programado por bairro</h3><p class="fonte">Bairros com mais dias sem água, em média, nos próximos 7 dias.</p>
        <div class="agua-cal-rolagem" role="region" aria-label="Calendário de abastecimento por bairro" tabIndex={0}><table class="agua-cal"><caption class="sr-only">Calendário programado: sete dias anteriores e sete dias a partir de hoje</caption><thead><tr><th scope="col">Bairro · Distrito Sanitário</th>{datas.map((data, i) => <th scope="col" key={data} class={i === 7 ? "agua-hoje" : ""}>{i === 7 && <b>HOJE</b>}<span>{diaSemana(data)}</span><small>{dataBR(data).slice(0, 5)}</small></th>)}</tr></thead><tbody>{bairrosAgua.map((b) => <tr key={b.id}><th scope="row">{b.nome}<small>{b.ds}</small></th>{datas.map((data, i) => { const dia = b.dias.find((x) => x.data.slice(0, 10) === data); const pct = dia ? Number(dia.pct_sem) : null; const classe = !dia || Number(dia.cobertura) < 99.9 ? "indisponivel" : pct === 100 ? "agua-sem" : Number(dia.pct_integral) === 100 ? "agua-com" : "agua-parcial"; const texto = !dia ? "sem calendário" : `${num(pct, 1)}% das economias sem água programada; cobertura do calendário ${num(dia.cobertura, 1)}%`; return <td key={data} class={i === 7 ? "agua-hoje" : ""}><span class={`agua-quadrado ${classe}`} title={`${b.nome}, ${dataBR(data)}: ${texto}`} aria-label={`${b.nome}, ${dataBR(data)}: ${texto}`}>{classe === "agua-com" ? "✓" : classe === "agua-sem" ? "×" : classe === "agua-parcial" ? "◐" : "?"}</span></td>; })}</tr>)}</tbody></table></div>
        <p class="agua-legenda"><span><i class="agua-com">✓</i> todas com 24 h</span><span><i class="agua-parcial">◐</i> abastecimento parcial</span><span><i class="agua-sem">×</i> todas sem água</span><span><i class="indisponivel">?</i> calendário incompleto ou indisponível</span></p>
        <p class="fonte">Compesa: programação ponderada pelas economias, que pode diferir do ocorrido. Azul indica 24 horas para todas as economias; amarelo indica horários parciais ou diferenças entre áreas. Passe sobre um quadrado para ver os percentuais. <a href="#abastecimento">Ver mapa</a></p></div>
      </div>
      <p class="fonte">Em locais com falta de água, a equipe pode encontrar mais água estocada. Isso é orientação de campo, e a relação com os ovos ainda está em estudo.</p>
    </details>
  </section>;
}
