import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";
import { useVisual } from "./estado";
import Kpi from "./Kpi";
import { ressalvas, subtitulo, titulo, type Prioridade, type ResumoVigilancia } from "./narrativa";
import MapaOvt, { SITUACAO } from "./MapaOvt";
import { formatarVariacao } from "./visual";

const fx = (v: number | string | null) => (v === null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
function Evolucao({ r }: { r: ResumoVigilancia }) {
  const L = 760, A = 190, e = 40, d = 92, t = 18, b = 26;
  const s = r.serie, max = Math.max(...s.map((x) => Number(x.ido ?? 0)), 1) * 1.08;
  const x = (i: number) => e + (i * (L - e - d)) / Math.max(s.length - 1, 1), y = (v: number) => A - b - (v * (A - t - b)) / max;
  let caminho = "", aberto = false;
  s.forEach((p, i) => { if (p.ido === null) { aberto = false; return; } caminho += `${aberto ? "L" : "M"}${x(i).toFixed(1)} ${y(Number(p.ido)).toFixed(1)}`; aberto = true; });
  const u = s.length - 1, atual = s[u], ano = s.findIndex((p) => p.ano === atual.ano - 1 && p.ciclo === atual.ciclo);
  const topo = Math.floor(max / 100) * 100;
  const marcas = [0, topo / 2, topo].filter((v, i, a) => a.indexOf(v) === i);
  const inicios = s.map((p, i) => ({ p, i })).filter(({ p, i }) => p.ciclo === 1 || i === 0);
  const m = r.municipio;
  const mensagem = m.variacao_ano_pct === null ? `O IDO do ciclo ${atual.ciclo} de ${atual.ano} foi de ${num(atual.ido)}.` : `O ciclo ${atual.ciclo} ficou ${num(Math.abs(Number(m.variacao_ano_pct)))}% ${Number(m.variacao_ano_pct) < 0 ? "abaixo" : "acima"} do mesmo ciclo de ${atual.ano - 1}.`;
  return <section class="cartao vig-evolucao" aria-label="Evolução do IDO">
    <h2>{mensagem}</h2><small>IDO de Recife por ciclo, últimos {s.length} ciclos</small>
    <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={`${mensagem} A tabela a seguir traz os valores.`}>
      {marcas.map((v) => <g key={v}><line x1={e} x2={L - d} y1={y(v)} y2={y(v)} class="grade" /><text x={e - 6} y={y(v) + 4} text-anchor="end">{num(v, 0)}</text></g>)}
      {inicios.map(({ p, i }) => <text key={i} x={x(i)} y={A - 7} text-anchor="middle">{p.ano}</text>)}
      <path d={caminho} class="linha" />
      {s.map((p, i) => p.ido !== null && <circle key={p.id} cx={x(i)} cy={y(Number(p.ido))} r="9" class="alvo"><title>Ciclo {p.ciclo} de {p.ano}: IDO {num(p.ido)}, n = {num(p.examinadas, 0)}</title></circle>)}
      {ano >= 0 && s[ano].ido !== null && <g class="nota"><circle cx={x(ano)} cy={y(Number(s[ano].ido))} r="4" /><text x={x(ano)} y={y(Number(s[ano].ido)) - 9} text-anchor="middle">{num(s[ano].ido, 0)} em {atual.ano - 1}</text></g>}
      {atual.ido !== null && <g class="atual"><circle cx={x(u)} cy={y(Number(atual.ido))} r="5" /><text x={x(u) + 9} y={y(Number(atual.ido)) + 4}>{num(atual.ido, 1)}</text></g>}
    </svg>
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="IDO por ciclo"><table><caption class="sr-only">IDO de Recife por ciclo</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">IDO</th><th scope="col" class="n">Examinadas</th></tr></thead><tbody>{[...s].reverse().map((p) => <tr key={p.id}><td>{p.ciclo}/{p.ano}</td><td class="n">{num(p.ido)}</td><td class="n">{num(p.examinadas, 0)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

/** Responde: onde a infestação está subindo e onde a equipe deve agir neste ciclo? */
export default function VisaoGeral() {
  const [cicloId, setCicloId] = useState<number | null>(null);
  const [r, setR] = useState<ResumoVigilancia | null>(null);
  const [erro, setErro] = useState("");
  const [foco, setFoco] = useState<Prioridade | null>(null);
  const { setVisual, setDistrito } = useVisual();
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
  const serie = r.serie.slice(-12).map((p) => (p.ido === null ? null : Number(p.ido)));
  const focar = (p: Prioridade) => { setVisual("unidades"); setDistrito({ id: p.distrito_id, nome: p.distrito }); setFoco(p); };
  const avisos = ressalvas(r, hoje);
  return (
    <div class="pagina vigilancia">
      <header class="vig-topo">
        <div>
          <p class="vig-sobre">Vigilância entomológica em Recife · instalação em {dataBR(r.ciclo.instalacao)}, coleta prevista em {dataBR(r.ciclo.coleta)}</p>
          <h1 aria-live="polite">{titulo(r)}</h1>
          <p class="vig-sub">{subtitulo(r)}</p>
        </div>
        <div class="vig-ciclo" role="group" aria-label="Escolher ciclo">
          <button type="button" disabled={!anterior} aria-label="Ciclo anterior" onClick={() => setCicloId(anterior.id)}>‹</button>
          <select aria-label="Ciclo" value={r.ciclo.id} onChange={(e) => setCicloId(Number((e.target as HTMLSelectElement).value))}>{[...r.ciclos].reverse().map((c) => <option key={c.id} value={c.id}>Ciclo {c.numero} de {c.ano}</option>)}</select>
          <button type="button" disabled={!proximo} aria-label="Próximo ciclo" onClick={() => setCicloId(proximo.id)}>›</button>
        </div>
      </header>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <div class="kpi-grade">
        <Kpi principal rotulo={`IDO do ciclo ${r.ciclo.numero} de ${r.ciclo.ano}`} valor={m.ido === null ? null : Number(m.ido)} anterior={m.ido_anterior === null ? null : Number(m.ido_anterior)} comparacao="contra o ciclo anterior" subirE="pior" n={m.examinadas} nome_n="palhetas examinadas" serie={serie} />
        <Kpi rotulo="Bairros em elevação sustentada" valor={r.contagem.sustentada} casas={0} unidade={`de ${r.contagem.bairros - r.contagem.amostra_baixa} avaliados`} aviso={r.contagem.atencao ? `+ ${r.contagem.atencao} com alta neste ciclo` : undefined} />
        <Kpi rotulo="Cobertura do ciclo" valor={Number(m.cobertura)} unidade="%" anterior={r.cobertura_anterior === null ? null : Number(r.cobertura_anterior)} comparacao="contra o ciclo anterior" subirE="melhor" emPontos={3} n={m.palhetas} nome_n="palhetas previstas" />
        <Kpi rotulo={`Mesmo ciclo de ${r.ciclo.ano - 1}`} valor={m.ido_ano_anterior === null ? null : Number(m.ido_ano_anterior)} aviso={m.ido_ano_anterior === null ? "Sem ciclo equivalente" : undefined} nota={m.variacao_ano_pct === null ? undefined : `Hoje: ${formatarVariacao(Number(m.variacao_ano_pct))}`} />
      </div>
      <div class="vig-corpo">
        <MapaOvt cicloId={r.ciclo.id} titulo="Onde o IDO está mais alto" foco={foco} onLimparFoco={() => setFoco(null)} />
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
          <div class="rolavel" tabIndex={0} role="region" aria-label="IDO e cobertura por distrito"><table><caption class="sr-only">IDO, variação e cobertura por distrito no ciclo</caption><thead><tr><th scope="col">Distrito</th><th scope="col" class="n">IDO</th><th scope="col" class="n">Variação</th><th scope="col" class="n">Cobertura</th></tr></thead>
            <tbody>{r.distritos.map((d) => <tr key={d.id}><th scope="row">{d.nome}</th><td class="n">{fx(d.ido)}</td><td class="n">{formatarVariacao(d.variacao_pct === null ? null : Number(d.variacao_pct))}</td><td class="n">{fx(d.cobertura)}%</td></tr>)}</tbody></table></div>
        </section>
      </div>
      <div class="vig-duas iguais">
        <section class="cartao" aria-label="O que considerar"><h2>Antes de concluir</h2><ul class="vig-lista">{avisos.map((a) => <li key={a}>{a}</li>)}<li>Palhetas recuperadas ficam fora do cálculo, por isso o IDO pode diferir dos resumos da GEVACZ.</li></ul></section>
        <section class="cartao" aria-label="O que fazer"><h2>O que fazer com isso</h2><ul class="vig-lista"><li><b>Agir:</b> inspecionar os bairros prioritários e intensificar as ações em raio de 200 m (Nota Técnica nº 3/2025, item 4.29).</li><li><b>Acompanhar:</b> o bairro sai da prioridade quando o IDO volta a menos de 25% acima da própria média recente.</li>{r.contexto && <li><b>Contexto:</b> na janela do ciclo, houve {num(r.contexto.chuva_mm, 0)} mm de chuva e {num(r.contexto.tmed_c)} °C de média. Isso é contexto, e não explica a variação.</li>}</ul></section>
      </div>
      <p class="fonte">Fonte: planilhas da GEVACZ · ciclo na versão {r.ciclo.versao} · IPO {fx(m.ipo)}% · IDV {fx(m.idv)}.</p>
    </div>
  );
}
