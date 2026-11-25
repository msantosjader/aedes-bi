import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num, somaDias } from "./api";
import { useDia, usePeriodo } from "./estado";
import { consultaTerritorio, rotuloTerritorio, useMunicipios, useTerritorio } from "./territorio";
import Dica, { AjudaLink } from "./Dica";

type Dia = { data: string; chuva_mm: number | null; chuva_fonte: string | null; tmed_c: number | null; clima_status: string | null; horas_agua: number | null; pct_economias_sem_agua: number | null };

export default function Clima() {
  const [dia] = useDia(), [periodo, setPeriodo] = usePeriodo(), [territorio] = useTerritorio(), municipios = useMunicipios();
  const [dados, setDados] = useState<Dia[] | null>(null), [erro, setErro] = useState("");
  const consulta = consultaTerritorio(territorio), inicio = dia ? somaDias(dia, 1 - periodo) : "";
  useEffect(() => {
    if (!dia) return;
    let vivo = true; setDados(null); setErro("");
    api<Dia[]>(`/api/v1/cidade?de=${inicio}&ate=${dia}&${consulta}`).then((x) => { if (vivo) setDados(x); }).catch(() => { if (vivo) setErro("Não foi possível carregar o resumo climático."); });
    return () => { vivo = false; };
  }, [dia, periodo, consulta]);
  const chuva = dados?.filter((x) => x.chuva_mm !== null) ?? [], temperatura = dados?.filter((x) => x.tmed_c !== null) ?? [];
  const fontes = [...new Set(chuva.map((x) => x.chuva_fonte))], previstos = temperatura.filter((x) => x.clima_status === "previsto").length;
  const agua = dados?.filter((x) => x.horas_agua !== null) ?? [], horas = agua.reduce((s, x) => s + Number(x.horas_agua), 0) / (agua.length || 1), semAgua = agua.reduce((s, x) => s + Number(x.pct_economias_sem_agua ?? 0), 0) / (agua.length || 1);
  const total = chuva.reduce((s, x) => s + Number(x.chuva_mm), 0), media = temperatura.reduce((s, x) => s + Number(x.tmed_c), 0) / (temperatura.length || 1);
  return <div class="clima-resumo"><header><p class="vig-sobre">Contexto · {rotuloTerritorio(territorio, municipios)}</p><h1>Clima e água no período<AjudaLink /></h1><p>Chuva, temperatura e abastecimento programado de {dataBR(inicio)} a {dataBR(dia)}.</p></header>
    <div class="clima-periodos" role="group" aria-label="Período do resumo">{([7, 15, 30] as const).map((p) => <button type="button" aria-pressed={periodo === p} class={periodo === p ? "ativo" : ""} onClick={() => setPeriodo(p)}>{p} dias</button>)}</div>
    {erro ? <p class="alerta" role="alert">{erro}</p> : !dados ? <p role="status">Carregando clima…</p> : <div class="clima-cartoes">
      <section class="cartao clima-cartao"><span class="clima-simbolo" aria-hidden="true">☔</span><h2>Chuva acumulada</h2><strong>{chuva.length ? num(total, 1) : "—"} <small>mm</small></strong><p>{chuva.length} de {periodo} dias com dados{chuva.length < periodo ? " · acumulado incompleto" : ""}</p><small>{fontes.length > 1 ? "APAC e modelo Open-Meteo, conforme disponibilidade diária." : fontes[0] === "apac" ? "APAC · mediana das estações disponíveis por dia." : fontes[0] === "modelo" ? "Open-Meteo · estimativa do modelo." : "Sem dados para o período."}{chuva.some((x) => x.chuva_fonte === "modelo" && x.clima_status === "previsto") ? " Inclui previsão." : ""}</small><a href="#chuva">Explorar chuva e mapa →</a></section>
      <section class="cartao clima-cartao"><span class="clima-simbolo" aria-hidden="true">🌡</span><h2>Temperatura média</h2><strong>{temperatura.length ? num(media, 1) : "—"} <small>°C</small></strong><p>{temperatura.length} de {periodo} dias com dados{temperatura.length < periodo ? " · média parcial" : ""}</p><small>Open-Meteo · dados de modelo{previstos ? `, incluindo ${previstos} ${previstos === 1 ? "dia previsto" : "dias previstos"}` : ""}.</small><a href="#temperatura">Explorar temperatura e mapa →</a></section>
      <section class="cartao clima-cartao"><span class="clima-simbolo" aria-hidden="true">💧</span><h2>Água programada</h2><strong>{agua.length ? num(horas, 1) : "—"} <small>h/dia</small></strong><p>{agua.length ? <>{num(semAgua, 1)}% dos imóveis sem água programada por dia, em média<Dica termo="programado" /></> : "Calendário da Compesa indisponível no período"}{agua.length > 0 && agua.length < periodo ? ` · ${agua.length} de ${periodo} dias` : ""}</p><a href="#abastecimento">Explorar abastecimento e mapa →</a></section>
    </div>}
    <p class="fonte">O resumo usa a data e o território selecionados acima. A chuva reúne a mediana diária de estações disponíveis; onde não há dado aprovado<Dica termo="qc" />, usa a estimativa do modelo. Os valores são resumos do território e podem diferir dos mapas locais.</p>
  </div>;
}
