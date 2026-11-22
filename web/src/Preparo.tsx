import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

type Dia = { data: string; chuva: number | null; tmin: number | null; tmax: number | null; umidade: number | null };
type Bairro = { id: number; nome: string; ds: string; pct_hoje: number; dias_sem: number | null };
type Dados = { hoje: string; clima: Dia[]; agua: { pct_hoje: number | null; dias_publicados: number; bairros: Bairro[] } };
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSemana = (s: string) => SEMANA[new Date(`${s.slice(0, 10)}T12:00:00Z`).getUTCDay()];

/** Panorama para preparar a equipe. Informa as condições, sem afirmar efeito sobre os ovos. */
export default function Preparo() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(false);
  useEffect(() => { let vivo = true; api<Dados>("/api/v1/preparo").then((x) => { if (vivo) setD(x); }).catch(() => { if (vivo) setErro(true); }); return () => { vivo = false; }; }, []);
  if (erro) return <section class="cartao"><p class="vazio">Não foi possível carregar a previsão e o abastecimento.</p></section>;
  if (!d) return <section class="cartao"><p class="vazio" role="status">Carregando a previsão…</p></section>;
  const chuva = d.clima.reduce((t, x) => t + Number(x.chuva ?? 0), 0), maisChuva = d.clima.reduce<Dia | null>((m, x) => (!m || Number(x.chuva) > Number(m.chuva) ? x : m), null);
  const tmax = d.clima.length ? Math.max(...d.clima.map((x) => Number(x.tmax))) : null;
  return <section class="cartao preparo" aria-label="Preparar a equipe">
    <h2>Para preparar a equipe: {num(chuva, 0)} mm de chuva previstos em 7 dias{d.agua.pct_hoje === null ? "" : `, e ${num(d.agua.pct_hoje, 0)}% das economias sem água programada hoje`}</h2>
    <small>{maisChuva && Number(maisChuva.chuva) > 0 ? `Dia mais chuvoso: ${diaSemana(maisChuva.data)}, ${dataBR(maisChuva.data)}. ` : ""}{tmax !== null ? `Máxima de até ${num(tmax, 1)} °C.` : ""}</small>
    <div class="preparo-corpo">
      <div><h3>Previsão do tempo</h3><ol class="preparo-dias">{d.clima.map((x) => <li key={x.data}><b>{diaSemana(x.data)}</b><small>{dataBR(x.data).slice(0, 5)}</small><strong>{num(x.chuva, 1)} mm</strong><span>{num(x.tmin, 0)}° a {num(x.tmax, 0)}°</span><small>{num(x.umidade, 0)}% umid.</small></li>)}</ol></div>
      <div><h3>Onde está sem água hoje</h3>{!d.agua.bairros.length ? <p class="vazio">Calendário de hoje indisponível.</p> : <ol class="preparo-agua">{d.agua.bairros.map((b) => <li key={b.id}><span>{b.nome} <small>{b.ds}</small></span><i aria-hidden="true"><u style={{ width: `${Number(b.pct_hoje)}%` }} /></i><strong>{num(b.pct_hoje, 0)}%</strong><small>{b.dias_sem === null ? "—" : `${num(b.dias_sem, 1)} de ${d.agua.dias_publicados} dias`}</small></li>)}</ol>}
        <p class="fonte">% das economias sem período de água hoje, e média de dias sem água nos dias já publicados. É o calendário programado da Compesa, e pode diferir do que ocorre. <a href="#abastecimento">Ver mapa</a></p></div>
    </div>
    <p class="fonte">Em locais com falta de água, a equipe pode encontrar mais água estocada. Isso é orientação de campo, e a relação com os ovos ainda está em estudo.</p>
  </section>;
}
