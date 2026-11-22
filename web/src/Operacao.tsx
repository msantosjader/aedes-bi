import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";
import GraficoLinhas from "./GraficoLinhas";
import Kpi from "./Kpi";
import { tituloLeituras, type LeituraCiclo, ETAPAS, etapaMaisLenta, pendenciasOperacao, subtituloOperacao, tituloOperacao, type FluxoOvt, type ResumoOperacao } from "./narrativa";

const fx1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dia = (v: number | null | undefined) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
const perda = (v: FluxoOvt) => (v.palhetas ? ((v.palhetas - v.examinadas) * 100) / v.palhetas : 0);
const COLUNAS = [["d_coleta_apoio", "Coleta → apoio"], ["d_apoio_laboratorio", "Apoio → lab."], ["d_laboratorio_leitura", "Lab. → leitura"], ["d_leitura_digitacao", "Leitura → digit."], ["d_digitacao_envio", "Digit. → envio"]] as const;

function Etapas({ m }: { m: FluxoOvt }) {
  const lenta = etapaMaisLenta(m), maximo = Math.max(...ETAPAS.map(([k]) => Number(m[k] ?? 0)), 1);
  return <section class="cartao op-etapas" aria-label="Tempo por etapa">
    <h2>{lenta ? `${lenta.nome} é a etapa mais demorada` : "Tempo mediano por etapa"}</h2>
    <small>Mediana em dias. As etapas não somam o total, porque cada mediana usa suas próprias palhetas</small>
    <ol>{ETAPAS.map(([k, nome]) => <li key={k} class={lenta?.k === k ? "lenta" : ""}><span>{nome}</span><strong>{m[k] === null ? "sem dado" : `${dia(m[k])} ${m[k] === 1 ? "dia" : "dias"}`}</strong><span class="trilho" aria-hidden="true">{m[k] !== null && <u style={{ width: `${(Number(m[k]) * 100) / maximo}%` }} />}</span></li>)}</ol>
  </section>;
}

function TabelaDistritos({ r }: { r: ResumoOperacao }) {
  const campo = r.municipio.d_coleta_envio !== null ? "d_coleta_envio" : "d_coleta_leitura";
  const p90 = campo === "d_coleta_envio" ? "p90_coleta_envio" : "p90_coleta_leitura";
  const linhas = [...r.distritos].sort((a, b) => Number(b.v[campo] ?? -1) - Number(a.v[campo] ?? -1) || a.nome.localeCompare(b.nome));
  const lideres = linhas.filter((d) => d.v[campo] === linhas[0]?.v[campo]).map((d) => d.nome);
  const maior = (k: keyof FluxoOvt) => Math.max(...r.distritos.map((d) => Number(d.v[k] ?? -1)));
  const cel = (k: keyof FluxoOvt, v: FluxoOvt) => {
    const m = maior(k), x = v[k] as number | null, unico = r.distritos.filter((d) => Number(d.v[k] ?? -1) === m).length < r.distritos.length;
    return <td class={`n${x !== null && m > 0 && Number(x) === m && unico ? " max" : ""}`} style={x !== null && m > 0 ? { background: `color-mix(in srgb, var(--destaque) ${Math.round((Number(x) * 32) / m)}%, transparent)` } : undefined}>{dia(x)}</td>;
  };
  return <section class="cartao op-tabela" aria-label="Tempo por distrito">
    <h2>{linhas[0]?.v[campo] != null ? `${lideres.join(" e ")} ${lideres.length > 1 ? "levam" : "leva"} mais tempo: ${dia(linhas[0].v[campo])} dias até ${campo === "d_coleta_envio" ? "o envio" : "a leitura"}` : "Tempo por distrito"}</h2>
    <small>Mediana em dias, ordenada pelo total. Quanto mais escura a célula, maior a espera naquela etapa</small>
    <div class="rolavel" tabIndex={0} role="region" aria-label="Tabela de tempos por distrito"><table><caption class="sr-only">Mediana de dias por etapa e distrito</caption>
      <thead><tr><th scope="col">Distrito Sanitário</th>{COLUNAS.map(([k, n]) => <th key={k} scope="col" class="n">{n}</th>)}<th scope="col" class="n">Total</th><th scope="col" class="n" title="9 em cada 10 palhetas chegam até este prazo">P90</th></tr></thead>
      <tbody>{linhas.map((d) => <tr key={d.id}><th scope="row">{d.nome}</th>{COLUNAS.map(([k]) => <>{cel(k, d.v)}</>)}{cel(campo, d.v)}<td class="n">{dia(d.v[p90])}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

function Perdas({ r }: { r: ResumoOperacao }) {
  const linhas = [...r.distritos].sort((a, b) => perda(b.v) - perda(a.v));
  const maximo = Math.max(...linhas.map((d) => perda(d.v)), 1);
  const m = r.municipio, primeira = linhas[0];
  return <section class="cartao" aria-label="Perdas por distrito">
    <h2>{primeira ? `${primeira.nome} perdeu ${fx1(perda(primeira.v))}% das palhetas, contra ${fx1(perda(m))}% em Recife` : "Perdas"}</h2>
    <small>Palhetas previstas que não entraram no cálculo</small>
    <ol class="op-perdas">{linhas.map((d, i) => <li key={d.id} class={i === 0 ? "lider" : ""}><b>{d.nome}</b><span class="trilho" aria-hidden="true"><u style={{ width: `${(perda(d.v) * 100) / maximo}%` }} /></span><strong>{fx1(perda(d.v))}%</strong><small>{num(d.v.sem_acesso, 0)} sem acesso · {num(d.v.extraviadas, 0)} extraviadas · {num(d.v.recuperadas, 0)} recuperadas{d.v.sem_informacao ? ` · ${num(d.v.sem_informacao, 0)} sem informação` : ""}</small></li>)}</ol>
  </section>;
}

function SerieTempo({ r }: { r: ResumoOperacao }) {
  const s = r.serie;
  if (s.length < 2) return <section class="cartao op-serie"><h2>Evolução do tempo</h2><p class="vazio">As datas de fluxo existem só a partir de 2026.</p></section>;
  const u = s.length - 1, L1 = s[u].d_coleta_leitura;
  const primeiro = s.find((p) => p.d_coleta_leitura !== null)!;
  const mensagem = L1 !== null && primeiro.d_coleta_leitura !== null ? `A leitura passou de ${dia(primeiro.d_coleta_leitura)} para ${dia(L1)} dias após a coleta em ${s[u].ano}` : "Tempo por ciclo";
  const v = (k: "d_coleta_leitura" | "d_coleta_envio") => s.map((p) => (p[k] === null ? null : Number(p[k])));
  return <section class="cartao op-serie" aria-label="Evolução do tempo">
    <h2>{mensagem}</h2><small>Mediana em dias, por ciclo. O envio ao distrito só tem registro a partir do ciclo 8</small>
    <GraficoLinhas descricao={`${mensagem}.`} altura={240} formato={(x) => `${dia(x)} d`} pontos={s.map((p) => ({ id: p.ciclo_id, rotulo: `Ciclo ${p.ciclo} de ${p.ano}`, marca: String(p.ciclo) }))}
      series={[{ nome: "Leitura", classe: "principal", valores: v("d_coleta_leitura") }, { nome: "Envio", classe: "referencia", valores: v("d_coleta_envio") }]} />
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="Tempo por ciclo"><table><caption class="sr-only">Dias da coleta à leitura e ao envio por ciclo</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">Até a leitura</th><th scope="col" class="n">Até o envio</th></tr></thead><tbody>{[...s].reverse().map((p) => <tr key={p.ciclo_id}><td>{p.ciclo}/{p.ano}</td><td class="n">{dia(p.d_coleta_leitura)}</td><td class="n">{dia(p.d_coleta_envio)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

const PARTES: [keyof LeituraCiclo, string, string][] = [["examinadas", "Examinadas", "var(--destaque)"], ["recuperadas", "Recuperadas", "#f0a468"], ["sem_acesso", "Sem acesso", "#b13f0c"], ["extraviadas", "Extraviadas", "#5b3a8c"], ["sem_informacao", "Sem informação", "#acb0b6"]];

/** Mostra quanto do ciclo entrou no cálculo, para variação de esforço não parecer variação de ovos. */
function Leituras() {
  const [s, setS] = useState<LeituraCiclo[]>([]);
  useEffect(() => { let vivo = true; api<LeituraCiclo[]>("/api/v1/operacao/leituras").then((x) => { if (vivo) setS(x); }).catch(() => { if (vivo) setS([]); }); return () => { vivo = false; }; }, []);
  if (!s.length) return null;
  const max = Math.max(...s.map((x) => x.palhetas));
  return <section class="cartao op-leituras" aria-label="Leituras válidas e ausentes">
    <h2>{tituloLeituras(s)}</h2><small>Palhetas por ciclo, últimos {s.length} ciclos. Perda de amostra não indica queda de infestação</small>
    <ul class="legenda-classes em-linha">{PARTES.map(([k, n, c]) => <li key={k}><i style={{ background: c }} />{n}</li>)}</ul>
    <div class="op-colunas" role="img" aria-label={tituloLeituras(s)}>{s.map((x) => <div key={x.ciclo_id} title={`Ciclo ${x.ciclo} de ${x.ano}: ${PARTES.map(([k, n]) => `${n} ${num(x[k] as number, 0)}`).join(", ")}`}><span style={{ height: `${(x.palhetas * 100) / max}%` }}>{[...PARTES].reverse().map(([k, , c]) => Number(x[k]) > 0 && <i key={k} style={{ flexGrow: Number(x[k]), background: c }} />)}</span><small>{x.ciclo}</small></div>)}</div>
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="Palhetas por ciclo"><table><caption class="sr-only">Palhetas por ciclo e situação</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">Total</th>{PARTES.map(([k, n]) => <th key={k} scope="col" class="n">{n}</th>)}</tr></thead><tbody>{[...s].reverse().map((x) => <tr key={x.ciclo_id}><td>{x.ciclo}/{x.ano}</td><td class="n">{num(x.palhetas, 0)}</td>{PARTES.map(([k]) => <td key={k} class="n">{num(x[k] as number, 0)}</td>)}</tr>)}</tbody></table></div></details>
  </section>;
}

/** Painel operacional: o que falta, onde demora e onde se perde. */
export default function Operacao() {
  const [cicloId, setCicloId] = useState<number | null>(null);
  const [r, setR] = useState<ResumoOperacao | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    api<ResumoOperacao>(`/api/v1/operacao/resumo${cicloId ? `?ciclo=${cicloId}` : ""}`).then((x) => { if (vivo) { setR(x); setErro(""); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [cicloId]);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando a operação do ciclo…</p></div>;
  const m = r.municipio, i = r.ciclos.findIndex((c) => c.id === r.ciclo.id), anterior = r.ciclos[i - 1], proximo = r.ciclos[i + 1];
  const temFluxo = m.d_coleta_leitura !== null || m.d_coleta_envio !== null;
  const usaEnvio = m.d_coleta_envio !== null;
  const pos = r.serie.findIndex((p) => p.ciclo_id === r.ciclo.id), previo = pos > 0 ? r.serie[pos - 1] : null;
  const pendencias = pendenciasOperacao(r), perdidas = m.palhetas - m.examinadas;
  return (
    <div class="pagina vigilancia">
      <header class="vig-topo">
        <div>
          <p class="vig-sobre">Fluxo do ciclo em Recife · instalação em {dataBR(r.ciclo.instalacao)}, coleta prevista em {dataBR(r.ciclo.coleta)}</p>
          <h1 aria-live="polite">{tituloOperacao(r)}</h1>
          {temFluxo && <p class="vig-sub">{subtituloOperacao(r)}</p>}
        </div>
        <div class="vig-ciclo" role="group" aria-label="Escolher ciclo">
          <button type="button" disabled={!anterior} aria-label="Ciclo anterior" onClick={() => setCicloId(anterior.id)}>‹</button>
          <select aria-label="Ciclo" value={r.ciclo.id} onChange={(e) => setCicloId(Number((e.target as HTMLSelectElement).value))}>{[...r.ciclos].reverse().map((c) => <option key={c.id} value={c.id}>Ciclo {c.numero} de {c.ano}</option>)}</select>
          <button type="button" disabled={!proximo} aria-label="Próximo ciclo" onClick={() => setCicloId(proximo.id)}>›</button>
        </div>
      </header>
      {pendencias.map((p) => <p class="op-alerta" role="status" key={p}><i aria-hidden="true">!</i><span>{p}</span></p>)}
      <div class="kpi-grade">
        <Kpi principal rotulo={usaEnvio ? "Da coleta ao envio ao distrito" : "Da coleta à leitura"} valor={usaEnvio ? m.d_coleta_envio : m.d_coleta_leitura} casas={1} unidade="dias, mediana" anterior={previo ? (usaEnvio ? previo.d_coleta_envio : previo.d_coleta_leitura) : null} comparacao="contra o ciclo anterior" subirE="pior" emPontos={2} unidadeDiferenca="dias" nota={(usaEnvio ? m.p90_coleta_envio : m.p90_coleta_leitura) === null ? undefined : `9 em cada 10 palhetas: até ${dia(usaEnvio ? m.p90_coleta_envio : m.p90_coleta_leitura)} dias`} serie={r.serie.map((p) => (p[usaEnvio ? "d_coleta_envio" : "d_coleta_leitura"] === null ? null : Number(p[usaEnvio ? "d_coleta_envio" : "d_coleta_leitura"])))} />
        <Kpi rotulo="Palhetas examinadas" valor={m.examinadas} casas={0} unidade={`de ${num(m.palhetas, 0)}`} nota={`${fx1((m.examinadas * 100) / m.palhetas)}% das previstas`} />
        <Kpi rotulo="Palhetas perdidas" valor={perdidas} casas={0} nota={`${num(m.sem_acesso, 0)} sem acesso · ${num(m.extraviadas, 0)} extraviadas · ${num(m.recuperadas, 0)} recuperadas`} />
        <Kpi rotulo="Ciclos sem leitura no sistema" valor={r.sem_dados.length} casas={0} nota={r.sem_dados.length ? `Desde a coleta de ${dataBR(r.sem_dados[0].coleta)}` : "Em dia"} />
      </div>
      {temFluxo ? <div class="op-corpo"><Etapas m={m} /><TabelaDistritos r={r} /></div> : <p class="aviso-cobertura">Este ciclo não tem datas de apoio, laboratório, leitura ou envio. Por isso, só as perdas podem ser analisadas.</p>}
      <div class="op-duas"><Perdas r={r} /><SerieTempo r={r} /></div>
      <Leituras />
      <section class="cartao" aria-label="O que fazer"><h2>O que fazer com isso</h2><ul class="vig-lista">
        {r.sem_dados.length > 0 && <li><b>Primeiro:</b> obter e importar as planilhas dos ciclos sem leitura. Sem elas, os painéis mostram uma situação antiga.</li>}
        {temFluxo && etapaMaisLenta(m) && <li><b>Fluxo:</b> verificar com os distritos mais lentos a etapa “{etapaMaisLenta(m)!.nome.toLowerCase()}”.</li>}
        <li><b>Perdas:</b> revisar sem acesso e extravio no distrito com mais perdas antes de comparar seu IDO com os demais.</li>
        <li><b>Acompanhar:</b> tempo até o envio e percentual de perdas no ciclo seguinte. Não há meta oficial, então a referência é o próprio histórico.</li>
      </ul></section>
      <p class="fonte">Fonte: planilhas da GEVACZ · datas de fluxo disponíveis só em 2026 · ciclo na versão {r.ciclo.versao}. Datas ausentes indicam falta de registro.</p>
    </div>
  );
}
