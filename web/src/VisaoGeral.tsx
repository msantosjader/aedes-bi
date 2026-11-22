import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";
import { useRaioProximidade, useVisual } from "./estado";
import GraficoLinhas from "./GraficoLinhas";
import Preparo from "./Preparo";
import Kpi from "./Kpi";
import { ressalvas, subtitulo, titulo, type Prioridade, type ResumoVigilancia } from "./narrativa";
import MapaOvt, { SITUACAO } from "./MapaOvt";
import { formatarVariacao } from "./visual";

const fx = (v: number | string | null) => (v === null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
function Evolucao({ r }: { r: ResumoVigilancia }) {
  const s = r.serie, u = s.length - 1, atual = s[u], ano = s.findIndex((p) => p.ano === atual.ano - 1 && p.ciclo === atual.ciclo), m = r.municipio;
  const mensagem = m.variacao_ano_pct === null ? `O IDO do ciclo ${atual.ciclo} de ${atual.ano} foi de ${num(atual.ido)}.` : `O ciclo ${atual.ciclo} ficou ${num(Math.abs(Number(m.variacao_ano_pct)))}% ${Number(m.variacao_ano_pct) < 0 ? "abaixo" : "acima"} do mesmo ciclo de ${atual.ano - 1}.`;
  return <section class="cartao vig-evolucao" aria-label="Evolução do IDO">
    <h2>{mensagem}</h2><small>IDO de Recife por ciclo, últimos {s.length} ciclos. Passe o mouse para ler os valores</small>
    <GraficoLinhas descricao={mensagem} altura={200} formato={fx} pontos={s.map((p, i) => ({ id: p.id, rotulo: `Ciclo ${p.ciclo} de ${p.ano}`, marca: p.ciclo === 1 || i === 0 ? String(p.ano) : undefined }))}
      series={[{ nome: "Recife", classe: "principal", valores: s.map((p) => (p.ido === null ? null : Number(p.ido))) }]} detalhe={(i) => `n = ${num(s[i].examinadas, 0)} examinadas`}
      nota={ano >= 0 && s[ano].ido !== null ? { i: ano, texto: `${num(s[ano].ido, 0)} em ${atual.ano - 1}` } : null} />
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="IDO por ciclo"><table><caption class="sr-only">IDO de Recife por ciclo</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">IDO</th><th scope="col" class="n">Examinadas</th></tr></thead><tbody>{[...s].reverse().map((p) => <tr key={p.id}><td>{p.ciclo}/{p.ano}</td><td class="n">{num(p.ido)}</td><td class="n">{num(p.examinadas, 0)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

/** Responde: onde a infestação está subindo e onde a equipe deve agir neste ciclo? */
export default function VisaoGeral() {
  const [cicloId, setCicloId] = useState<number | null>(null);
  const [r, setR] = useState<ResumoVigilancia | null>(null);
  const [erro, setErro] = useState("");
  const [foco, setFoco] = useState<Prioridade | null>(null);
  const [cicloAbertoDemo, setCicloAbertoDemo] = useState<{ ano: number; numero: number } | null>(null);
  const [manutencao, setManutencao] = useState<{ sem_registro: number; atrasada: number; em_dia: number } | null>(null);
  const [raioAcao] = useRaioProximidade();
  const { setVisual, setDistrito } = useVisual();
  useEffect(() => { fetch("/api/v1/demo/estado").then((x) => x.ok ? x.json() : null).then((x) => setCicloAbertoDemo(x?.ciclos?.find((c: any) => c.status === "aberto") ?? null)).catch(() => setCicloAbertoDemo(null)); }, []);
  useEffect(() => { api<{ manutencao: { sem_registro: number; atrasada: number; em_dia: number } }>("/api/v1/edl/resumo").then((x) => setManutencao(x.manutencao)).catch(() => setManutencao(null)); }, []);
  useEffect(() => {
    let vivo = true;
    api<ResumoVigilancia>(`/api/v1/vigilancia/resumo${cicloId ? `?ciclo=${cicloId}` : ""}`).then((x) => { if (vivo) { setR(x); setErro(""); setFoco(null); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [cicloId]);
  const hoje = useMemo(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), []);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando a situação do ciclo…</p></div>;
  const m = r.municipio, i = r.ciclos.findIndex((c) => c.id === r.ciclo.id);
  const anterior = r.ciclos[i - 1], proximo = r.ciclos[i + 1];
  const ultimoFechado = r.ciclos.find((c) => c.id === r.ultimo_ciclo);
  const serie = r.serie.slice(-12).map((p) => (p.ido === null ? null : Number(p.ido)));
  const focar = (p: Prioridade) => { setVisual("distritos"); setDistrito({ id: p.distrito_id, nome: p.distrito }); setFoco(p); };
  const avisos = ressalvas(r, hoje);
  return (
    <div class="pagina vigilancia">
      <header class="vig-topo">
        <div>
          <p class="vig-sobre">Vigilância entomológica em Recife · instalação em {dataBR(r.ciclo.instalacao)}, coleta prevista em {dataBR(r.ciclo.coleta)}</p>
          <h1 aria-live="polite">{titulo(r)}</h1>
          <p class="vig-sub">{subtitulo(r)}</p>
        </div>
        <div class="vig-ciclo-coluna"><div class="vig-ciclo" role="group" aria-label="Escolher ciclo">
          <button type="button" disabled={!anterior} aria-label="Ciclo anterior" onClick={() => setCicloId(anterior.id)}>‹</button>
          <select aria-label="Ciclo" value={r.ciclo.id} onChange={(e) => setCicloId(Number((e.target as HTMLSelectElement).value))}>{[...r.ciclos].reverse().map((c) => <option key={c.id} value={c.id}>Ciclo {c.numero} de {c.ano}</option>)}</select>
          <button type="button" disabled={!proximo} aria-label="Próximo ciclo" onClick={() => setCicloId(proximo.id)}>›</button>
        </div><div class="vig-ciclo-atalhos"><button type="button" disabled={!ultimoFechado || r.ciclo.id === ultimoFechado.id} onClick={() => ultimoFechado && setCicloId(ultimoFechado.id)}>{ultimoFechado ? `Último publicado · ${ultimoFechado.numero}/${ultimoFechado.ano}` : "Último ciclo publicado"}</button>{cicloAbertoDemo && <a href="#painel">Acompanhar ciclo aberto · {cicloAbertoDemo.numero}/{cicloAbertoDemo.ano}</a>}</div></div>
      </header>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <p class="vig-contexto-ciclo">Os indicadores abaixo usam o ciclo {r.ciclo.numero} de {r.ciclo.ano}, já publicado. Eles ajudam a preparar as ações; o andamento do ciclo aberto fica no Painel do ciclo.</p>
      <div class="kpi-grade tres">
        <Kpi principal rotulo={`IDO do ciclo ${r.ciclo.numero} de ${r.ciclo.ano}`} valor={m.ido === null ? null : Number(m.ido)} anterior={m.ido_anterior === null ? null : Number(m.ido_anterior)} comparacao="contra o ciclo anterior" subirE="pior" nota={m.variacao_ano_pct === null ? `Sem ciclo ${r.ciclo.numero} de ${r.ciclo.ano - 1} para comparar` : `${Number(m.variacao_ano_pct) > 0 ? "▲" : Number(m.variacao_ano_pct) < 0 ? "▼" : "="} ${formatarVariacao(Number(m.variacao_ano_pct))} contra o ciclo ${r.ciclo.numero} de ${r.ciclo.ano - 1}`} />
        <Kpi rotulo="Bairros em elevação sustentada" valor={r.contagem.sustentada} casas={0} unidade={`de ${r.contagem.bairros - r.contagem.amostra_baixa} avaliados`} aviso={r.contagem.atencao ? `+ ${r.contagem.atencao} com alta neste ciclo` : undefined} />
        <Kpi rotulo="Cobertura do ciclo" valor={Number(m.cobertura)} unidade="%" anterior={r.cobertura_anterior === null ? null : Number(r.cobertura_anterior)} comparacao="contra o ciclo anterior" subirE="melhor" emPontos={3} n={m.palhetas} nome_n="palhetas previstas" />
      </div>
      <Preparo />
      <section class="cartao preparo-operacao"><h2>Pontos de atenção para a equipe</h2><div class="preparo-operacao-grade"><div><h3>Leituras do ciclo {r.ciclo.numero} de {r.ciclo.ano}</h3>{r.dificuldades?.length ? <><p>Mais registros de sem acesso ou extravio:</p><ul>{r.dificuldades.map((d) => <li key={d.nome}><b>{d.nome}</b> · {d.distrito}: {num(d.sem_acesso, 0)} sem acesso, {num(d.extraviadas, 0)} extraviadas <small>de {num(d.palhetas, 0)} palhetas</small></li>)}</ul><small>Ordenado pela quantidade; não inclui recuperadas ou registros sem informação.</small></> : <p>Não há registros de sem acesso ou extravio neste ciclo.</p>}<a href="#operacao">Ver fluxo do ciclo →</a></div><div><h3>Manutenção das EDLs</h3>{manutencao ? <><p><b>{num(manutencao.atrasada, 0)}</b> pontos com manutenção atrasada · <b>{num(manutencao.sem_registro, 0)}</b> sem registro de visita.</p><small>Dados oficiais disponíveis; sem registro não significa que a visita não ocorreu.</small></> : <p>Dados de manutenção indisponíveis.</p>}<a href="#edls">Ver painel de EDLs →</a>{cicloAbertoDemo && <> · <a href="#manutencao">Visitas no modo de demonstração →</a></>}</div></div></section>
      <div class="vig-mapa-ciclo"><div><b>Explorar o mapa por ciclo</b><small>Selecione outro ciclo para atualizar o mapa e os indicadores da página.</small></div><div class="vig-ciclo vig-mapa-ciclo-controles" role="group" aria-label="Escolher ciclo do mapa"><button type="button" disabled={!anterior} aria-label="Ciclo anterior" onClick={() => setCicloId(anterior.id)}>‹</button><select aria-label="Ciclo do mapa" value={r.ciclo.id} onChange={(e) => setCicloId(Number((e.target as HTMLSelectElement).value))}>{[...r.ciclos].reverse().map((c) => <option key={c.id} value={c.id}>Ciclo {c.numero} de {c.ano}</option>)}</select><button type="button" disabled={!proximo} aria-label="Próximo ciclo" onClick={() => setCicloId(proximo.id)}>›</button></div></div>
      <div class="vig-corpo">
        <MapaOvt cicloId={r.ciclo.id} raioAcao={raioAcao} titulo={`Onde o IDO está mais alto · ciclo ${r.ciclo.numero} de ${r.ciclo.ano}`} foco={foco} onLimparFoco={() => setFoco(null)} />
        <section class="cartao vig-prioridades" aria-label="Bairros prioritários">
          <h2>{r.prioridades.length ? "Onde agir primeiro" : "Nenhum bairro exige prioridade"}</h2>
          <small>Comparado à média dos 6 ciclos anteriores de cada bairro</small>
          {r.prioridades.length > 0 && <ol>{r.prioridades.map((p) => <li key={p.id} class={`${p.situacao}${foco?.id === p.id ? " selecionado" : ""}`}><button type="button" onClick={() => focar(p)} aria-label={`${p.nome}, ${p.distrito}. ${SITUACAO[p.situacao]}. IDO ${num(p.ido)}, ${formatarVariacao(Number(p.acima_media_pct), 0)} sobre a média recente. Mostrar no mapa.`}>
            <span class="nome"><b>{p.nome}</b><small>{p.distrito} · n = {num(p.examinadas, 0)}</small></span>
            <span class="selo-situacao"><i aria-hidden="true">{p.situacao === "sustentada" ? "▲▲" : "▲"}</i> {SITUACAO[p.situacao]}</span>
            <span class="numero"><b>{num(p.ido, 0)}</b><small>{formatarVariacao(Number(p.acima_media_pct), 0)} sobre {num(p.media_6, 0)}</small></span>
          </button></li>)}</ol>}
        </section>
      </div>
      <div class="vig-duas">
        <Evolucao r={r} />
        <section class="cartao vig-distritos" aria-label="Distritos sanitários">
          <h2>{r.distritos[0]?.ido != null ? `${r.distritos[0].nome} tem o maior IDO: ${num(r.distritos[0].ido)}` : "Distritos"}</h2>
          <div class="rolavel" tabIndex={0} role="region" aria-label="IDO e cobertura por distrito sanitário"><table><caption class="sr-only">IDO, variação e cobertura por distrito sanitário no ciclo</caption><thead><tr><th scope="col">Distrito Sanitário</th><th scope="col" class="n">IDO</th><th scope="col" class="n">Variação</th><th scope="col" class="n">Cobertura</th></tr></thead>
            <tbody>{r.distritos.map((d) => <tr key={d.id}><th scope="row">{d.nome}</th><td class="n">{fx(d.ido)}</td><td class="n">{formatarVariacao(d.variacao_pct === null ? null : Number(d.variacao_pct))}</td><td class="n">{fx(d.cobertura)}%</td></tr>)}</tbody></table></div>
        </section>
      </div>
      <div class="vig-duas iguais">
        <section class="cartao" aria-label="O que considerar"><h2>Antes de concluir</h2><ul class="vig-lista">{avisos.map((a) => <li key={a}>{a}</li>)}<li>Palhetas recuperadas ficam fora do cálculo, por isso o IDO pode diferir dos resumos da GEVACZ.</li></ul></section>
        <section class="cartao" aria-label="O que fazer"><h2>O que fazer com isso</h2><ul class="vig-lista"><li><b>Agir:</b> inspecionar os bairros prioritários e intensificar as ações em raio de 200 m (Nota Técnica nº 3/2025, item 4.29).</li><li><b>Acompanhar:</b> o bairro sai da prioridade quando o IDO volta a menos de 25% acima da própria média recente.</li></ul></section>
      </div>
      <p class="fonte">Fonte: planilhas da GEVACZ · ciclo na versão {r.ciclo.versao} · IPO {fx(m.ipo)}% · IDV {fx(m.idv)}.</p>
    </div>
  );
}
