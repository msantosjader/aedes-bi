import { Fragment } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { pode } from "./acesso";
import { api, enviar, num } from "./api";
import BarraCiclo from "./BarraCiclo";
import { useCiclo, useExpandida, useRaioProximidade, useVisual } from "./estado";
import ComparacaoRecuperadas from "./ComparacaoRecuperadas";
import ContextoJanelas from "./ContextoJanelas";
import GuiaIndicadores from "./GuiaIndicadores";
import GraficoLinhas from "./GraficoLinhas";
import { carregarNomesHexagono, nomeHexagono } from "./hexagonos";
import FichaOvt, { BuscaOvt } from "./FichaOvt";
import Ocorrencias from "./Ocorrencias";
import MapaOvt, { SITUACAO, useValoresOvt, type UnidadeSelecionada } from "./MapaOvt";
import { avisoCoberturaDistrito, tituloCalor, tituloRanking, type ResumoVigilancia } from "./narrativa";
import { AMOSTRA_MINIMA, COR_SEM_DADO, corDe, INDICADORES, rotulosEscala, type Indicador } from "./visual";
import Dica, { AjudaLink } from "./Dica";

type PontoSerie = { id: number; ano: number; ciclo: number; n: number | null } & Record<string, number | null>;
type LinhaCalor = { id: number; nome: string; distrito_id: number; distrito: string; n: (number | null)[] } & Record<Indicador, (number | null)[]>;
type Calor = { ciclos: { id: number; ano: number; numero: number }[]; bairros: LinhaCalor[] };

const LISTA: Indicador[] = ["ido", "idv", "ipo", "cobertura"];
const fx = (v: number | string | null | undefined) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const RECIFE: UnidadeSelecionada = { nivel: "municipio", id: 2611606, nome: "Recife" };

/** Amostra suficiente primeiro; depois pequena, mínima e sem dado. */
const grupoAmostra = (valor: number | null, n: number) => (valor === null ? 3 : n < AMOSTRA_MINIMA ? 2 : n < 10 ? 1 : 0);

function Ranking({ recuperadas, indicador, ciclo, nivel, distrito, recife, sel, onEscolher }: { indicador: Indicador; ciclo: ResumoVigilancia["ciclo"]; nivel: "hexagono" | "bairro" | "distrito"; distrito: { id: number; nome: string } | null; recuperadas: boolean; recife: number | null; sel: UnidadeSelecionada; onEscolher: (u: UnidadeSelecionada) => void }) {
  const valores = useValoresOvt(ciclo.id, nivel, recuperadas);
  const [nomesProntos, setNomesProntos] = useState(false);
  useEffect(() => { carregarNomesHexagono().then(() => setNomesProntos(true)); }, []);
  const ind = INDICADORES[indicador], menorPrimeiro = indicador === "cobertura";
  const linhas = useMemo(() => Object.entries(valores ?? {}).filter(([, v]) => !distrito || nivel !== "bairro" || v.distrito_id === distrito.id).map(([id, v]) => ({ id, nome: nivel === "hexagono" ? nomeHexagono(id) : v.nome ?? id, valor: v[indicador] === null ? null : Number(v[indicador]), n: v.n, situacao: v.situacao }))
    .sort((a, b) => {
      const ga = grupoAmostra(a.valor, a.n), gb = grupoAmostra(b.valor, b.n);
      if (ga !== gb) return ga - gb;
      return (menorPrimeiro ? Number(a.valor) - Number(b.valor) : Number(b.valor) - Number(a.valor)) || a.nome.localeCompare(b.nome);
    }), [valores, indicador, distrito?.id, nivel, nomesProntos]);
  const maximo = indicador === "ipo" || indicador === "cobertura" ? 100 : Math.max(...linhas.map((l) => l.valor ?? 0), recife ?? 0, 1);
  const titulo = tituloRanking(indicador, ind.nome, `ciclo ${ciclo.numero}`, linhas, recife, nivel === "hexagono" ? "hexágono" : nivel);
  // O destaque acompanha o título: amostra pequena não vira líder.
  const lider = indicador === "ipo" ? null : linhas.find((l) => l.valor !== null && l.n >= 10)?.id;
  return <section class={`cartao ovt-ranking${nivel === "hexagono" ? " por-hexagono" : ""}`} aria-label={`Ranking de ${ind.nome}`}>
    <h2 aria-live="polite">{titulo}</h2>
    {recife !== null && <p class="ref-unidades"><i aria-hidden="true" /> Recife: {fx(recife)}{ind.sufixo}</p>}
    <ol class="ranking">{linhas.map((l, i) => {
      const g = grupoAmostra(l.valor, l.n), abreGrupo = g > 0 && (i === 0 || grupoAmostra(linhas[i - 1].valor, linhas[i - 1].n) === 0);
      return <li key={l.id} class={`${abreGrupo ? "abre-grupo " : ""}${l.id === lider ? "lider " : ""}${String(sel.id) === l.id && sel.nivel === nivel ? "selecionado " : ""}${g === 1 ? "pequena" : g === 2 ? "minima" : ""}`}>
        <button type="button" aria-pressed={String(sel.id) === l.id && sel.nivel === nivel} aria-label={`${l.nome}: ${l.valor === null ? "sem dado" : `${fx(l.valor)}${ind.sufixo}`}, n = ${l.n}${g === 1 || g === 2 ? ", amostra pequena" : ""}. ${SITUACAO[l.situacao] ?? ""}. Ver evolução.`} onClick={() => onEscolher({ nivel, id: Number(l.id), nome: l.nome })}>
          <span class="nome" title={l.nome}>{l.nome}</span>
          <span class="trilho" aria-hidden="true">{l.valor !== null && <u style={{ width: `${(l.valor * 100) / maximo}%` }} />}{recife !== null && <em style={{ left: `${(recife * 100) / maximo}%` }} />}</span>
          <strong>{l.valor === null ? "sem dado" : fx(l.valor)}</strong><small class="n-linha">n {num(l.n, 0)}</small>
        </button></li>;
    })}</ol>
    <ul class="legenda-ranking" aria-label="Legenda das barras">
      {lider && <li><i class="lider" />{menorPrimeiro ? "menor cobertura" : `maior ${ind.nome}`}</li>}
      <li><i class="comum" />{lider ? "demais" : "n ≥ 10"}</li>
      <li><i class="pequena" />n de {AMOSTRA_MINIMA} a 9</li>
      <li><i class="minima" />n &lt; {AMOSTRA_MINIMA}</li>
      {recife !== null && <li><i class="traco" />Recife</li>}
    </ul>
  </section>;
}

function SerieUnidade({ recuperadas = false, unidade, indicador, cicloId }: { recuperadas?: boolean; unidade: UnidadeSelecionada; indicador: Indicador; cicloId: number }) {
  const [dados, setDados] = useState<PontoSerie[]>([]);
  useEffect(() => {
    let vivo = true;
    api<PontoSerie[]>(`/api/v1/ovitrampas/serie?nivel=${unidade.nivel}&id=${unidade.id}${recuperadas ? "&recuperadas=1" : ""}`).then((d) => { if (vivo) setDados(d); }).catch(() => { if (vivo) setDados([]); });
    return () => { vivo = false; };
  }, [unidade.nivel, unidade.id, recuperadas]);
  const fim = dados.findIndex((p) => p.id === cicloId);
  const s = fim >= 0 ? dados.slice(0, fim + 1) : dados;
  if (!s.length) return <section class="cartao ovt-serie"><p class="vazio" role="status">Carregando a evolução…</p></section>;
  const ind = INDICADORES[indicador], proprio = unidade.nivel === "municipio", u = s.length - 1;
  const serie = (k: string) => s.map((p) => (p[k] === null || p[k] === undefined ? null : Number(p[k])));
  const atual = s[u][indicador], ref = s[u][`m_${indicador}`], vazios = s.filter((p) => p[indicador] === null).length;
  const validos = serie(indicador).filter((v): v is number => v !== null);
  const pico = validos.length ? Math.max(...validos) : null, iPico = pico === null ? -1 : s.findIndex((p) => p[indicador] !== null && Number(p[indicador]) === pico);
  const mensagem = atual === null ? `${unidade.nome} não tem ${ind.nome} no ciclo ${s[u].ciclo} de ${s[u].ano}.`
    : proprio || ref === null ? `${unidade.nome}: ${ind.nome} de ${fx(atual)}${ind.sufixo} no ciclo ${s[u].ciclo} de ${s[u].ano}.`
    : `${unidade.nome} está ${Number(atual) >= Number(ref) ? "acima" : "abaixo"} de Recife: ${fx(atual)}${ind.sufixo} contra ${fx(ref)}${ind.sufixo}.`;
  return <section class="cartao ovt-serie" aria-label={`Evolução de ${unidade.nome}`}>
    <h2>{mensagem}</h2><small>{ind.nome}, {ind.explica}, por ciclo. Passe o mouse para ler os valores{vazios ? `. ${vazios} ciclos sem dado interrompem a linha` : ""}</small>
    <GraficoLinhas compacto altura={250} descricao={mensagem} maximo={indicador === "ipo" || indicador === "cobertura" ? 100 : undefined} formato={(v) => `${fx(v)}${ind.sufixo}`}
      pontos={s.map((p, i) => ({ id: p.id, rotulo: `Ciclo ${p.ciclo} de ${p.ano}`, marca: p.ciclo === 1 || i === 0 ? String(p.ano) : undefined }))}
      series={proprio ? [{ nome: "Recife", classe: "principal", valores: serie(indicador) }] : [{ nome: unidade.nome, classe: "principal", valores: serie(indicador) }, { nome: "Recife", classe: "referencia", valores: serie(`m_${indicador}`) }]}
      detalhe={(i) => (s[i].n === null ? null : `n = ${num(s[i].n, 0)} examinadas`)} nota={iPico >= 0 && iPico !== u ? { i: iPico, texto: `pico ${fx(pico)}` } : null} />
    {!proprio && <p class="ovt-serie-leg"><span><i class="principal" />{unidade.nome}</span><span><i class="referencia" />Recife</span></p>}
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="Valores por ciclo"><table><caption class="sr-only">{ind.nome} de {unidade.nome} por ciclo</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">{unidade.nome}</th><th scope="col" class="n">Recife</th><th scope="col" class="n">n</th></tr></thead><tbody>{[...s].reverse().map((p) => <tr key={p.id}><td>{p.ciclo}/{p.ano}</td><td class="n">{fx(p[indicador])}</td><td class="n">{fx(p[`m_${indicador}`])}</td><td class="n">{num(p.n, 0)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

function MapaCalor({ recuperadas, indicador, cicloId, distrito, naMalha }: { recuperadas: boolean; naMalha: boolean; indicador: Indicador; cicloId: number; distrito: { id: number; nome: string } | null }) {
  const [c, setC] = useState<Calor | null>(null);
  const [janela, setJanela] = useState<12 | 24>(12);
  const [ordem, setOrdem] = useState<"nome" | "ciclos">("nome");
  const [aberto, setAberto] = useState<number | null>(null);
  useEffect(() => setAberto(null), [distrito?.id]);
  const [dica, setDica] = useState<{ x: number; y: number; texto: string } | null>(null);
  useEffect(() => {
    let vivo = true;
    api<Calor>(`/api/v1/ovitrampas/calor?ciclo=${cicloId}${distrito ? `&distrito=${distrito.id}` : ""}${recuperadas ? "&recuperadas=1" : ""}`).then((x) => { if (vivo) setC(x); }).catch(() => { if (vivo) setC(null); });
    return () => { vivo = false; };
  }, [cicloId, distrito?.id, recuperadas]);
  const ind = INDICADORES[indicador], menor = indicador === "cobertura" || indicador === "ipo";
  const limite = indicador === "cobertura" ? ind.escala.quebras[1] : ind.escala.quebras[2];
  const critico = (v: number | null, n: number | null) => v !== null && Number(n ?? 0) >= AMOSTRA_MINIMA && (menor ? Number(v) < limite : Number(v) >= limite);
  const inicio = c ? Math.max(0, c.ciclos.length - janela) : 0;
  const linhas = useMemo(() => {
    if (!c) return [];
    return c.bairros.map((l) => ({ l, total: l[indicador].slice(inicio).filter((v, i) => critico(v, l.n[inicio + i])).length })).sort((a, b) => (ordem === "ciclos" ? b.total - a.total : 0) || a.l.nome.localeCompare(b.l.nome, "pt-BR"));
  }, [c, indicador, inicio, ordem]);
  if (!c) return <section class="cartao ovt-calor"><p class="vazio" role="status">Carregando o padrão por ciclo…</p></section>;
  const ciclos = c.ciclos.slice(inicio);
  const moverDica = (e: PointerEvent) => { const td = (e.target as HTMLElement).closest?.("td[data-dica]") as HTMLElement | null; setDica(td ? { x: e.clientX, y: e.clientY, texto: td.dataset.dica! } : null); };
  const anos = ciclos.reduce<{ ano: number; n: number }[]>((a, x) => { const f = a[a.length - 1]; if (f?.ano === x.ano) f.n++; else a.push({ ano: x.ano, n: 1 }); return a; }, []);
  const ultimo = c.ciclos.length - 1;
  const avisoParcial = distrito ? avisoCoberturaDistrito(distrito.nome, c.bairros.filter((l) => l[indicador][ultimo] !== null).length, c.bairros.length) : null;
  const titulo = tituloCalor(indicador, ind.nome, ind.escala.quebras, linhas.map(({ l }) => ({ nome: l.nome, valores: l[indicador].slice(inicio), n: l.n.slice(inicio) })));
  const corte = menor ? `< ${num(limite, 0)}%` : `≥ ${num(limite, 0)}${ind.sufixo}`;
  return <section class="cartao ovt-calor" aria-label={`Bairros que repetem ${ind.nome} crítico`}>
    <div class="cab"><div><h2>{titulo}</h2><small>{distrito ? `Bairros do ${distrito.nome}` : naMalha ? "Esta tabela é sempre por bairro" : "Bairros de Recife"}, em ordem {ordem === "nome" ? "alfabética" : `de ciclos com ${ind.nome} ${corte}`}. O corte vem das classes da escala e não é meta oficial</small></div>
      <div class="ovt-calor-opcoes"><div class="janelas pequena" role="group" aria-label="Ciclos">{([12, 24] as const).map((n) => <button key={n} class={janela === n ? "ativo" : ""} aria-pressed={janela === n} onClick={() => setJanela(n)}>{n} ciclos</button>)}</div></div></div>
    <ul class="legenda-classes em-linha">{rotulosEscala(ind.escala, ind.sufixo).map((x) => <li key={x.nome}><i style={{ background: x.cor }} />{x.nome}</li>)}<li><i style={{ background: COR_SEM_DADO }} />sem dado</li><li><i class="sem-dado" />n &lt; {AMOSTRA_MINIMA}</li></ul>
    {avisoParcial && <p class="aviso-cobertura">{avisoParcial}</p>}
    <div class="calor-rolagem" tabIndex={0} role="region" aria-label="Tabela por bairro e ciclo">
      <table class="calor" style={{ "--ciclos": ciclos.length } as any}><caption class="sr-only">{ind.nome} por bairro nas colunas de ciclo</caption>
        <thead><tr><th scope="col" rowSpan={2} class="canto" aria-sort={ordem === "nome" ? "ascending" : "none"}><button type="button" class="ordenar" onClick={() => setOrdem("nome")}>Bairro{ordem === "nome" ? " ↑" : ""}</button></th>{anos.map((a) => <th key={a.ano} scope="colgroup" colSpan={a.n}>{a.ano}</th>)}<th scope="col" rowSpan={2} class="total" aria-sort={ordem === "ciclos" ? "descending" : "none"}><button type="button" class="ordenar" onClick={() => setOrdem("ciclos")}>Ciclos{ordem === "ciclos" ? " ↓" : ""}<br />({ind.nome} {corte})</button></th></tr><tr>{ciclos.map((x) => <th key={x.id} scope="col" title={`Ciclo ${x.numero} de ${x.ano}`}>{x.numero}</th>)}</tr></thead>
        <tbody onPointerMove={moverDica} onPointerLeave={() => setDica(null)}>{linhas.map(({ l, total }) => <Fragment key={l.id}><tr class={aberto === l.id ? "selecionado" : ""}>
          <th scope="row"><button type="button" aria-expanded={aberto === l.id} aria-label={`${aberto === l.id ? "Fechar" : "Abrir"} evolução de ${l.nome}`} onClick={() => setAberto((a) => (a === l.id ? null : l.id))}><span aria-hidden="true">{aberto === l.id ? "▾" : "▸"}</span> {l.nome}</button></th>
          {l[indicador].slice(inicio).map((v, k) => { const i = inicio + k, n = l.n[i] ?? 0, texto = v === null ? "sem dado" : `${fx(v)}${ind.sufixo}, n ${n}`, fundo = v === null ? COR_SEM_DADO : corDe(Number(v), ind.escala); return <td key={i} class={v !== null && n < AMOSTRA_MINIMA ? "baixa" : ""} style={{ background: fundo }} data-dica={`${l.nome}, ciclo ${c.ciclos[i].numero} de ${c.ciclos[i].ano}: ${v === null ? "sem dado" : `${ind.nome} ${fx(v)}${ind.sufixo}, n ${n}`}`}><span class="sr-only">{texto}</span></td>; })}
          <td class="total">{total}</td>
        </tr>
        {aberto === l.id && <tr class="calor-detalhe"><td colSpan={ciclos.length + 2}><div>
          <button type="button" class="fechar" aria-label={`Fechar evolução de ${l.nome}`} onClick={() => setAberto(null)}>×</button>
          <SerieUnidade recuperadas={recuperadas} unidade={{ nivel: "bairro", id: l.id, nome: l.nome }} indicador={indicador} cicloId={cicloId} />
        </div></td></tr>}</Fragment>)}</tbody>
      </table>
    </div>
    {dica && <div class="dica-calor" role="status" style={{ left: `${Math.min(dica.x + 12, innerWidth - 300)}px`, top: `${dica.y + 14}px` }}>{dica.texto}</div>}
  </section>;
}

/** Painel tático: onde está mais alto, como evoluiu e quais bairros repetem o padrão. */
export default function Ovitrampas() {
  const [raioAcao] = useRaioProximidade();
  const [expandida] = useExpandida();
  const [cicloId, setCicloId] = useCiclo();
  const [r, setR] = useState<ResumoVigilancia | null>(null);
  const [erro, setErro] = useState("");
  const [indicador, setIndicador] = useState<Indicador>("ido");
  const [sel, setSel] = useState<UnidadeSelecionada>(RECIFE), [ovt, setOvt] = useState<string | null>(null);
  const [recuperadas, setRecuperadas] = useState(true), [podeSalvar, setPodeSalvar] = useState(false), [erroPreferencia, setErroPreferencia] = useState(""), [comparando, setComparando] = useState(false);
  useEffect(() => { let vivo = true; api<{ ovt_incluir_recuperadas: boolean; editavel: boolean }>("/api/v1/configuracoes").then((x) => { if (vivo) { setRecuperadas(x.ovt_incluir_recuperadas); setPodeSalvar(x.editavel && pode("config")); } }).catch(() => {}); return () => { vivo = false; }; }, []);
  const mudarRecuperadas = (v: boolean) => { setRecuperadas(v); setErroPreferencia(""); if (podeSalvar) enviar("/api/v1/configuracoes/ovt-recuperadas", "PUT", { incluir: v }).catch(() => setErroPreferencia("Não foi possível salvar esta preferência.")); };
  const [cenario, setCenario] = useState<PontoSerie[]>([]);
  const [visao, setVisao] = useState<"indicadores" | "ocorrencias">("indicadores"), [temDemo, setTemDemo] = useState(false);
  useEffect(() => { let vivo = true; fetch("/api/v1/demo/estado").then((x) => { if (vivo) setTemDemo(x.ok); }).catch(() => { if (vivo) setTemDemo(false); }); return () => { vivo = false; }; }, []);
  useEffect(() => { if (!recuperadas) return; let vivo = true; api<PontoSerie[]>("/api/v1/ovitrampas/serie?recuperadas=1").then((x) => { if (vivo) setCenario(x); }).catch(() => { if (vivo) setCenario([]); }); return () => { vivo = false; }; }, [recuperadas]);
  const { visual, distrito: distritoAberto, setDistrito } = useVisual();
  const distrito = visual === "distritos" ? distritoAberto : null;
  useEffect(() => { setSel(RECIFE); setOvt(null); }, [visual]);
  useEffect(() => { if (!distrito) setSel((s) => (s.nivel === "distrito" ? RECIFE : s)); }, [distrito?.id]);
  useEffect(() => {
    let vivo = true;
    api<ResumoVigilancia>(`/api/v1/vigilancia/resumo${cicloId ? `?ciclo=${cicloId}` : ""}`).then((x) => { if (vivo) { setR(x); setErro(""); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [cicloId]);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando as ovitrampas…</p></div>;
  const nivelRanking = visual === "hexagonos" ? "hexagono" : visual === "bairros" || distrito ? "bairro" : "distrito";
  const oficial = r.municipio[indicador] === null || r.municipio[indicador] === undefined ? null : Number(r.municipio[indicador]);
  const noCenario = recuperadas ? cenario.find((p) => p.id === r.ciclo.id) : undefined;
  const recife = noCenario && noCenario[indicador] !== null ? Number(noCenario[indicador]) : oficial;
  const ind = INDICADORES[indicador];
  const escolher = (u: UnidadeSelecionada) => { setOvt(null); setSel(u); if (u.nivel === "distrito" && visual === "distritos") setDistrito({ id: u.id, nome: u.nome }); };
  const limparSel = () => setSel(distrito ? { nivel: "distrito", id: distrito.id, nome: distrito.nome } : RECIFE);
  const voltarDetalhe = () => { if (sel.nivel === "distrito") { setSel(RECIFE); setDistrito(null); } else limparSel(); };
  const verNoMapa = () => document.querySelector(".ovt-corpo")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  return (
    <>
    <BarraCiclo ciclo={r.ciclo} ciclos={r.ciclos} onMudar={setCicloId} />
    <div class="pagina vigilancia">
      <header class="vig-topo ovt-topo">
        <div><p class="vig-sobre">Ovitrampas em Recife · ciclo {r.ciclo.numero} de {r.ciclo.ano} · {num(noCenario ? Number(noCenario.n) : r.municipio.examinadas, 0)} de {num(r.municipio.palhetas, 0)} palhetas examinadas{noCenario && Number(r.municipio.recuperadas_com_contagem) > 0 ? `, incluindo ${num(r.municipio.recuperadas_com_contagem, 0)} recuperadas` : ""}</p><h1>Ovitrampas por território<AjudaLink /></h1>
        </div>
        {visao === "indicadores" && <div class="ovt-controles">
          <div class="janelas" role="group" aria-label="Indicador">{LISTA.map((k) => <button key={k} class={k === indicador ? "ativo" : ""} aria-pressed={k === indicador} title={INDICADORES[k].explica} onClick={() => setIndicador(k)}>{INDICADORES[k].nome}</button>)}</div><Dica termo={indicador} />
          <div class="ovt-rec-grupo" role="group" aria-label="Palhetas recuperadas"><label class="check-recuperadas"><input type="checkbox" checked={recuperadas} onChange={(e) => mudarRecuperadas((e.target as HTMLInputElement).checked)} />Incluir recuperadas</label><Dica termo="recuperada" />
          <button type="button" class="ovt-comparar" title="Comparar os ciclos com e sem palhetas recuperadas" aria-label="Comparar ciclos com e sem recuperadas" onClick={() => setComparando(true)}>Comparar ciclos</button></div>
        </div>}
      </header>
      {temDemo && pode("ocorrencias") && <nav class="ovt-visoes" aria-label="Visões de ovitrampas">{([["indicadores", "Indicadores"], ["ocorrencias", "Ocorrências"]] as const).map(([k, n]) => <button type="button" key={k} class={visao === k ? "ativa" : ""} aria-pressed={visao === k} onClick={() => setVisao(k)}>{n}</button>)}</nav>}
      {temDemo && pode("ocorrencias") && visao === "ocorrencias" ? <Ocorrencias cicloId={r.ciclo.id} /> : <>
      <GuiaIndicadores ciclo={r.ciclo} recuperadasContadas={noCenario ? Number(r.municipio.recuperadas_com_contagem) : null} m={noCenario ? { palhetas: Number(noCenario.palhetas), examinadas: Number(noCenario.n), positivas: Number(noCenario.positivas), ovos: Number(noCenario.ovos), ipo: noCenario.ipo, ido: noCenario.ido, idv: noCenario.idv, cobertura: Number(noCenario.cobertura) } : r.municipio} />
      {erroPreferencia && <p class="alerta" role="alert">{erroPreferencia}</p>}
      {comparando && <ComparacaoRecuperadas unidade={sel} indicador={indicador} cicloId={r.ciclo.id} onFechar={() => setComparando(false)} />}
      {indicador === "ipo" && <p class="aviso-cobertura">O IPO é oficial, mas está saturado em Recife: 84% das unidades têm 100%. Para priorizar territórios, use o IDO.</p>}
      <div class={`vig-corpo ovt-corpo${expandida ? " expandida" : ""}`}>
        <MapaOvt recuperadas={recuperadas} raioAcao={raioAcao} comPontos={pode("pontos")} cicloId={r.ciclo.id} indicador={indicador} titulo={`${ind.nome}: ${ind.explica}`} foco={sel.nivel === "bairro" || sel.nivel === "hexagono" ? { id: sel.id, nivel: sel.nivel } : null} onLimparFoco={limparSel} onSelecionar={escolher} pontoFoco={ovt} onPonto={setOvt} comExpandir />
        <div class="ovt-lateral">
          {pode("pontos") && <BuscaOvt onEscolher={setOvt} />}
          {ovt ? <FichaOvt key={ovt} codigo={ovt} cicloId={r.ciclo.id} rotuloVoltar={sel.nome} onFechar={() => setOvt(null)} /> : <div class="ovt-detalhe">
            {sel.nivel !== "municipio" && <button type="button" class="vig-voltar" onClick={voltarDetalhe}>‹ {distrito && sel.nivel !== "distrito" ? `Voltar para ${distrito.nome}` : "Voltar para Recife"}</button>}
            <SerieUnidade recuperadas={recuperadas} unidade={sel} indicador={indicador} cicloId={r.ciclo.id} />
            <ContextoJanelas instalacao={r.ciclo.instalacao} coleta={r.ciclo.coleta} unidade={sel} />
          </div>}
        </div>
      </div>
      <Ranking recuperadas={recuperadas} indicador={indicador} ciclo={r.ciclo} nivel={nivelRanking} distrito={distrito} recife={recife} sel={sel} onEscolher={(u) => { escolher(u); verNoMapa(); }} />
      <MapaCalor recuperadas={recuperadas} indicador={indicador} cicloId={r.ciclo.id} distrito={distrito} naMalha={visual === "hexagonos"} />
      <p class="fonte">Fonte: planilhas da GEVACZ · ciclo na versão {r.ciclo.versao} · cada nível recalcula o indicador a partir das palhetas, sem média de médias. Palhetas recuperadas ficam fora do cálculo.</p>
      </>}
    </div>
    </>
  );
}
