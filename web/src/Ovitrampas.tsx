import { useEffect, useMemo, useState } from "preact/hooks";
import { api, num } from "./api";
import { useVisual } from "./estado";
import MapaOvt, { SITUACAO, useValoresOvt, type UnidadeSelecionada } from "./MapaOvt";
import { tituloCalor, tituloRanking, type ResumoVigilancia } from "./narrativa";
import { AMOSTRA_MINIMA, COR_SEM_DADO, corDe, INDICADORES, rotulosEscala, type Indicador } from "./visual";

type PontoSerie = { id: number; ano: number; ciclo: number; n: number | null } & Record<string, number | null>;
type LinhaCalor = { id: number; nome: string; distrito_id: number; distrito: string; n: (number | null)[] } & Record<Indicador, (number | null)[]>;
type Calor = { ciclos: { id: number; ano: number; numero: number }[]; bairros: LinhaCalor[] };

const LISTA: Indicador[] = ["ido", "idv", "ipo", "cobertura"];
const fx = (v: number | string | null | undefined) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const RECIFE: UnidadeSelecionada = { nivel: "municipio", id: 2611606, nome: "Recife" };

function Ranking({ indicador, ciclo, nivel, distrito, recife, sel, onEscolher }: { indicador: Indicador; ciclo: ResumoVigilancia["ciclo"]; nivel: "bairro" | "distrito"; distrito: { id: number; nome: string } | null; recife: number | null; sel: UnidadeSelecionada; onEscolher: (u: UnidadeSelecionada) => void }) {
  const valores = useValoresOvt(ciclo.id, nivel);
  const ind = INDICADORES[indicador], menorPrimeiro = indicador === "cobertura";
  const linhas = useMemo(() => Object.entries(valores ?? {}).filter(([, v]) => !distrito || nivel !== "bairro" || v.distrito_id === distrito.id).map(([id, v]) => ({ id, nome: v.nome ?? id, valor: v[indicador] === null ? null : Number(v[indicador]), n: v.n, situacao: v.situacao }))
    .sort((a, b) => {
      const ba = a.valor === null || a.n < AMOSTRA_MINIMA, bb = b.valor === null || b.n < AMOSTRA_MINIMA;
      if (ba !== bb) return ba ? 1 : -1;
      return (menorPrimeiro ? Number(a.valor) - Number(b.valor) : Number(b.valor) - Number(a.valor)) || a.nome.localeCompare(b.nome);
    }), [valores, indicador, distrito?.id, nivel]);
  const maximo = indicador === "ipo" || indicador === "cobertura" ? 100 : Math.max(...linhas.map((l) => l.valor ?? 0), recife ?? 0, 1);
  const titulo = tituloRanking(indicador, ind.nome, `ciclo ${ciclo.numero}`, linhas, recife, nivel);
  // O destaque acompanha o título: amostra pequena não vira líder.
  const lider = indicador === "ipo" ? null : linhas.find((l) => l.valor !== null && l.n >= 10)?.id;
  return <section class="cartao ovt-ranking" aria-label={`Ranking de ${ind.nome}`}>
    <h2 aria-live="polite">{titulo}</h2>
    {recife !== null && <p class="ref-unidades"><i aria-hidden="true" /> Recife: {fx(recife)}{ind.sufixo}</p>}
    <ol class="ranking">{linhas.map((l) => {
      const baixa = l.valor !== null && l.n < 10;
      return <li key={l.id} class={`${l.id === lider ? "lider " : ""}${String(sel.id) === l.id && sel.nivel === nivel ? "selecionado " : ""}${baixa ? "baixa" : ""}`}>
        <button type="button" aria-pressed={String(sel.id) === l.id && sel.nivel === nivel} aria-label={`${l.nome}: ${l.valor === null ? "sem dado" : `${fx(l.valor)}${ind.sufixo}`}, n = ${l.n}. ${SITUACAO[l.situacao] ?? ""}. Ver evolução.`} onClick={() => onEscolher({ nivel, id: Number(l.id), nome: l.nome })}>
          <span class="nome">{l.nome}</span>
          <span class="trilho" aria-hidden="true">{l.valor !== null && <u style={{ width: `${(l.valor * 100) / maximo}%` }} />}{recife !== null && <em style={{ left: `${(recife * 100) / maximo}%` }} />}</span>
          <strong>{l.valor === null ? "sem dado" : fx(l.valor)}</strong><small class="n-linha">n {num(l.n, 0)}</small>
        </button></li>;
    })}</ol>
    <p class="fonte">Barras a partir de zero. Com menos de 10 palhetas, a linha fica mais clara e não recebe destaque. Com menos de {AMOSTRA_MINIMA}, vai para o fim.</p>
  </section>;
}

function SerieUnidade({ unidade, indicador, cicloId }: { unidade: UnidadeSelecionada; indicador: Indicador; cicloId: number }) {
  const [dados, setDados] = useState<PontoSerie[]>([]);
  useEffect(() => {
    let vivo = true;
    api<PontoSerie[]>(`/api/v1/ovitrampas/serie?nivel=${unidade.nivel}&id=${unidade.id}`).then((d) => { if (vivo) setDados(d); }).catch(() => { if (vivo) setDados([]); });
    return () => { vivo = false; };
  }, [unidade.nivel, unidade.id]);
  const fim = dados.findIndex((p) => p.id === cicloId);
  const s = fim >= 0 ? dados.slice(0, fim + 1) : dados;
  if (!s.length) return <section class="cartao ovt-serie"><p class="vazio" role="status">Carregando a evolução…</p></section>;
  const ind = INDICADORES[indicador], L = 860, A = 230, e = 42, d = 110, t = 16, b = 26, proprio = unidade.nivel === "municipio";
  const vals = s.flatMap((p) => [p[indicador], p[`m_${indicador}`]]).filter((v): v is number => v !== null).map(Number);
  const max = indicador === "ipo" || indicador === "cobertura" ? 100 : Math.max(...vals, 1) * 1.08;
  const x = (i: number) => e + (i * (L - e - d)) / Math.max(s.length - 1, 1), y = (v: number) => A - b - (v * (A - t - b)) / max;
  const linha = (k: string) => { let c = "", ab = false; s.forEach((p, i) => { const v = p[k]; if (v === null) { ab = false; return; } c += `${ab ? "L" : "M"}${x(i).toFixed(1)} ${y(Number(v)).toFixed(1)}`; ab = true; }); return c; };
  const topo = indicador === "ipo" || indicador === "cobertura" ? 100 : Math.floor(max / 100) * 100;
  const u = s.length - 1, atual = s[u][indicador], ref = s[u][`m_${indicador}`], vazios = s.filter((p) => p[indicador] === null).length;
  const validos = s.map((p) => p[indicador]).filter((v): v is number => v !== null).map(Number);
  const pico = validos.length ? Math.max(...validos) : null, iPico = pico === null ? -1 : s.findIndex((p) => p[indicador] !== null && Number(p[indicador]) === pico);
  const mensagem = atual === null ? `${unidade.nome} não tem ${ind.nome} no ciclo ${s[u].ciclo} de ${s[u].ano}.`
    : proprio || ref === null ? `${unidade.nome}: ${ind.nome} de ${fx(atual)}${ind.sufixo} no ciclo ${s[u].ciclo} de ${s[u].ano}.`
    : `${unidade.nome} está ${Number(atual) >= Number(ref) ? "acima" : "abaixo"} de Recife: ${fx(atual)}${ind.sufixo} contra ${fx(ref)}${ind.sufixo}.`;
  const inicios = s.map((p, i) => ({ p, i })).filter(({ p, i }) => p.ciclo === 1 || i === 0);
  return <section class="cartao ovt-serie" aria-label={`Evolução de ${unidade.nome}`}>
    <h2>{mensagem}</h2><small>{ind.nome}, {ind.explica}, por ciclo{vazios ? `. ${vazios} ciclos sem dado interrompem a linha` : ""}</small>
    <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={`${mensagem} A tabela a seguir traz os valores.`}>
      {[0, topo / 2, topo].map((v) => <g key={v}><line x1={e} x2={L - d} y1={y(v)} y2={y(v)} class="grade" /><text x={e - 6} y={y(v) + 4} text-anchor="end">{num(v, 0)}</text></g>)}
      {inicios.map(({ p, i }) => <text key={i} x={x(i)} y={A - 7} text-anchor="middle">{p.ano}</text>)}
      {!proprio && <path d={linha(`m_${indicador}`)} class="linha-ref" />}
      <path d={linha(indicador)} class="linha-unidade" />
      {s.map((p, i) => p[indicador] !== null && <circle key={p.id} cx={x(i)} cy={y(Number(p[indicador]))} r="8" class="alvo"><title>Ciclo {p.ciclo} de {p.ano}: {fx(p[indicador])}{ind.sufixo}, n = {num(p.n, 0)}</title></circle>)}
      {iPico >= 0 && iPico !== u && <g class="nota"><circle cx={x(iPico)} cy={y(pico!)} r="4" /><text x={x(iPico)} y={Math.max(y(pico!) - 9, 11)} text-anchor="middle">pico {fx(pico)}</text></g>}
      {atual !== null && <g class="atual"><circle cx={x(u)} cy={y(Number(atual))} r="5" /><text x={x(u) + 9} y={y(Number(atual)) + 4}>{proprio ? "Recife" : unidade.nome.slice(0, 13)} {num(atual, 0)}</text></g>}
      {!proprio && ref !== null && <text class="rotulo-ref" x={x(u) + 9} y={Math.abs(y(Number(ref)) - y(Number(atual ?? -999))) < 15 ? y(Number(ref)) + 18 : y(Number(ref)) + 4}>Recife {num(ref, 0)}</text>}
    </svg>
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="Valores por ciclo"><table><caption class="sr-only">{ind.nome} de {unidade.nome} por ciclo</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">{unidade.nome}</th><th scope="col" class="n">Recife</th><th scope="col" class="n">n</th></tr></thead><tbody>{[...s].reverse().map((p) => <tr key={p.id}><td>{p.ciclo}/{p.ano}</td><td class="n">{fx(p[indicador])}</td><td class="n">{fx(p[`m_${indicador}`])}</td><td class="n">{num(p.n, 0)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

function MapaCalor({ indicador, cicloId, distrito, sel, onEscolher }: { indicador: Indicador; cicloId: number; distrito: { id: number; nome: string } | null; sel: UnidadeSelecionada; onEscolher: (u: UnidadeSelecionada) => void }) {
  const [c, setC] = useState<Calor | null>(null);
  useEffect(() => {
    let vivo = true;
    api<Calor>(`/api/v1/ovitrampas/calor?ciclo=${cicloId}${distrito ? `&distrito=${distrito.id}` : ""}`).then((x) => { if (vivo) setC(x); }).catch(() => { if (vivo) setC(null); });
    return () => { vivo = false; };
  }, [cicloId, distrito?.id]);
  const ind = INDICADORES[indicador];
  const linhas = useMemo(() => {
    if (!c) return [];
    const u = c.ciclos.length - 1, menor = indicador === "cobertura";
    return [...c.bairros].sort((a, b) => {
      const x = a[indicador][u], y = b[indicador][u];
      if (x === null || y === null) return x === y ? a.nome.localeCompare(b.nome) : x === null ? 1 : -1;
      return menor ? Number(x) - Number(y) : Number(y) - Number(x);
    });
  }, [c, indicador]);
  if (!c) return <section class="cartao ovt-calor"><p class="vazio" role="status">Carregando o mapa de calor…</p></section>;
  const anos = c.ciclos.reduce<{ ano: number; n: number }[]>((a, x) => { const f = a[a.length - 1]; if (f?.ano === x.ano) f.n++; else a.push({ ano: x.ano, n: 1 }); return a; }, []);
  const titulo = tituloCalor(indicador, ind.nome, ind.escala.quebras, linhas.map((l) => ({ nome: l.nome, valores: l[indicador], n: l.n })));
  return <section class="cartao ovt-calor" aria-label={`Mapa de calor de ${ind.nome} por bairro e ciclo`}>
    <h2>{titulo}</h2><small>{distrito ? `Bairros do ${distrito.nome}` : "Todos os bairros"}, últimos {c.ciclos.length} ciclos, ordenados pelo ciclo mais recente</small>
    <ul class="legenda-classes em-linha">{rotulosEscala(ind.escala, ind.sufixo).map((x) => <li key={x.nome}><i style={{ background: x.cor }} />{x.nome}</li>)}<li><i style={{ background: COR_SEM_DADO }} />sem dado</li><li><i class="sem-dado" />n &lt; {AMOSTRA_MINIMA}</li></ul>
    <div class="calor-rolagem" tabIndex={0} role="region" aria-label="Tabela de calor, role para ver todos os ciclos">
      <table class="calor"><caption class="sr-only">{ind.nome} por bairro nas colunas de ciclo</caption>
        <thead><tr><th scope="col" rowSpan={2} class="canto">Bairro</th>{anos.map((a) => <th key={a.ano} scope="colgroup" colSpan={a.n}>{a.ano}</th>)}</tr><tr>{c.ciclos.map((x) => <th key={x.id} scope="col" title={`Ciclo ${x.numero} de ${x.ano}`}>{x.numero}</th>)}</tr></thead>
        <tbody>{linhas.map((l) => <tr key={l.id} class={sel.nivel === "bairro" && sel.id === l.id ? "selecionado" : ""}>
          <th scope="row"><button type="button" onClick={() => onEscolher({ nivel: "bairro", id: l.id, nome: l.nome })}>{l.nome}</button></th>
          {l[indicador].map((v, i) => { const n = l.n[i] ?? 0, texto = v === null ? "sem dado" : `${fx(v)}${ind.sufixo}, n ${n}`; return <td key={i} class={v !== null && n < AMOSTRA_MINIMA ? "baixa" : ""} style={{ background: corDe(v === null ? null : Number(v), ind.escala) }} title={`${l.nome}, ciclo ${c.ciclos[i].numero} de ${c.ciclos[i].ano}: ${texto}`}><span class="sr-only">{texto}</span></td>; })}
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

/** Painel tático: onde está mais alto, como evoluiu e quais bairros repetem o padrão. */
export default function Ovitrampas() {
  const [cicloId, setCicloId] = useState<number | null>(null);
  const [r, setR] = useState<ResumoVigilancia | null>(null);
  const [erro, setErro] = useState("");
  const [indicador, setIndicador] = useState<Indicador>("ido");
  const [sel, setSel] = useState<UnidadeSelecionada>(RECIFE);
  const { visual, distrito, setDistrito } = useVisual();
  useEffect(() => {
    let vivo = true;
    api<ResumoVigilancia>(`/api/v1/vigilancia/resumo${cicloId ? `?ciclo=${cicloId}` : ""}`).then((x) => { if (vivo) { setR(x); setErro(""); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [cicloId]);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando as ovitrampas…</p></div>;
  const i = r.ciclos.findIndex((c) => c.id === r.ciclo.id), anterior = r.ciclos[i - 1], proximo = r.ciclos[i + 1];
  const nivelRanking = visual === "unidades" && !distrito ? "distrito" : "bairro";
  const recife = r.municipio[indicador] === null || r.municipio[indicador] === undefined ? null : Number(r.municipio[indicador]);
  const ind = INDICADORES[indicador];
  const escolher = (u: UnidadeSelecionada) => { setSel(u); if (u.nivel === "distrito" && visual === "unidades") setDistrito({ id: u.id, nome: u.nome }); };
  return (
    <div class="pagina vigilancia">
      <header class="vig-topo ovt-topo">
        <div><p class="vig-sobre">Ovitrampas em Recife · ciclo {r.ciclo.numero} de {r.ciclo.ano} · {num(r.municipio.examinadas, 0)} de {num(r.municipio.palhetas, 0)} palhetas examinadas</p><h1>Ovitrampas por território</h1></div>
        <div class="ovt-controles">
          <div class="janelas" role="group" aria-label="Indicador">{LISTA.map((k) => <button key={k} class={k === indicador ? "ativo" : ""} aria-pressed={k === indicador} title={INDICADORES[k].explica} onClick={() => setIndicador(k)}>{INDICADORES[k].nome}</button>)}</div>
          <div class="vig-ciclo" role="group" aria-label="Escolher ciclo">
            <button type="button" disabled={!anterior} aria-label="Ciclo anterior" onClick={() => setCicloId(anterior.id)}>‹</button>
            <select aria-label="Ciclo" value={r.ciclo.id} onChange={(e) => setCicloId(Number((e.target as HTMLSelectElement).value))}>{[...r.ciclos].reverse().map((c) => <option key={c.id} value={c.id}>Ciclo {c.numero} de {c.ano}</option>)}</select>
            <button type="button" disabled={!proximo} aria-label="Próximo ciclo" onClick={() => setCicloId(proximo.id)}>›</button>
          </div>
        </div>
      </header>
      {indicador === "ipo" && <p class="aviso-cobertura">O IPO é oficial, mas está saturado em Recife: 84% das unidades têm 100%. Para priorizar territórios, use o IDO.</p>}
      <div class="vig-corpo">
        <MapaOvt comPontos cicloId={r.ciclo.id} indicador={indicador} titulo={`${ind.nome}: ${ind.explica}`} foco={sel.nivel === "bairro" ? { id: sel.id } : null} onLimparFoco={() => setSel(RECIFE)} onSelecionar={escolher} />
        <Ranking indicador={indicador} ciclo={r.ciclo} nivel={nivelRanking} distrito={distrito} recife={recife} sel={sel} onEscolher={escolher} />
      </div>
      <div class="ovt-selecao">
        <SerieUnidade unidade={sel} indicador={indicador} cicloId={r.ciclo.id} />
        {sel.nivel !== "municipio" && <button type="button" class="vig-voltar" onClick={() => setSel(RECIFE)}>‹ Voltar para Recife na evolução</button>}
      </div>
      <MapaCalor indicador={indicador} cicloId={r.ciclo.id} distrito={distrito} sel={sel} onEscolher={escolher} />
      <p class="fonte">Fonte: planilhas da GEVACZ · ciclo na versão {r.ciclo.versao} · cada nível recalcula o indicador a partir das palhetas, sem média de médias. Palhetas recuperadas ficam fora do cálculo.</p>
    </div>
  );
}
