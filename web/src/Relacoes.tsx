import { useEffect, useMemo, useState } from "preact/hooks";
import { api, num } from "./api";
import { forca, semSazonalidade, spearman, temSinal, tituloRelacao, type Associacao, type Ponto } from "./relacoes";

type Janela = "anterior" | "recente" | "trinta" | "exposicao";
type Dados = {
  ciclos: { id: number; ano: number; ciclo: number; janelas: Record<Janela, { chuva: number | null; tmed: number | null }> }[];
  territorios: { id: number; nome: string; valores: Record<string, { ido: number | null; idv: number | null; n: number }> }[];
};
const JANELAS: [Janela, string][] = [["anterior", "15 a 28 dias antes"], ["recente", "14 dias antes"], ["trinta", "30 dias antes"], ["exposicao", "na exposição"]];
const r2 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Grupo<T extends string>({ nome, opcoes, valor, onChange }: { nome: string; opcoes: [T, string][]; valor: T; onChange: (v: T) => void }) {
  return <div class="rel-filtro"><span>{nome}</span><div class="janelas" role="group" aria-label={nome}>{opcoes.map(([k, n]) => <button key={k} class={k === valor ? "ativo" : ""} aria-pressed={k === valor} onClick={() => onChange(k)}>{n}</button>)}</div></div>;
}

function Dispersao({ pontos, rotuloX, rotuloY, descricao }: { pontos: { x: number; y: number }[]; rotuloX: string; rotuloY: string; descricao: string }) {
  const L = 620, A = 330, E = 58, D = 14, T = 14, B = 44;
  const xs = pontos.map((p) => p.x), ys = pontos.map((p) => p.y), mx = Math.max(...xs.map(Math.abs), 1), my = Math.max(...ys.map(Math.abs), 1);
  const x = (v: number) => E + ((v + mx) * (L - E - D)) / (2 * mx), y = (v: number) => A - B - ((v + my) * (A - T - B)) / (2 * my);
  return <svg class="rel-dispersao" viewBox={`0 0 ${L} ${A}`} role="img" aria-label={descricao}>
    <line x1={x(0)} x2={x(0)} y1={T} y2={A - B} class="zero" /><line x1={E} x2={L - D} y1={y(0)} y2={y(0)} class="zero" />
    {[-my, 0, my].map((v) => <text key={v} x={E - 6} y={y(v) + 4} text-anchor="end">{v > 0 ? "+" : ""}{num(v, 0)}</text>)}
    {[-mx, 0, mx].map((v) => <text key={v} x={x(v)} y={A - B + 16} text-anchor="middle">{v > 0 ? "+" : ""}{num(v, mx < 10 ? 1 : 0)}</text>)}
    <text x={(E + L - D) / 2} y={A - 6} text-anchor="middle">{rotuloX}</text>
    <text transform={`translate(13 ${(T + A - B) / 2}) rotate(-90)`} text-anchor="middle">{rotuloY}</text>
    {pontos.map((p, i) => <circle key={i} cx={x(p.x)} cy={y(p.y)} r="4.5"><title>{`${rotuloX}: ${num(p.x, 1)}. ${rotuloY}: ${num(p.y, 1)}`}</title></circle>)}
  </svg>;
}

function Intervalos({ linhas }: { linhas: { nome: string; a: Associacao; ativa: boolean }[] }) {
  const p = (v: number) => `${((v + 1) * 100) / 2}%`;
  return <ul class="rel-int">{linhas.map((l) => <li key={l.nome} class={l.ativa ? "ativa" : ""}><span>{l.nome}</span><div class="eixo" aria-hidden="true"><i class="zero" />{l.a && <><u style={{ left: p(l.a.inf), width: `${((l.a.sup - l.a.inf) * 100) / 2}%` }} class={temSinal(l.a) ? "sinal" : ""} /><b style={{ left: p(l.a.r) }} class={temSinal(l.a) ? "sinal" : ""} /></>}</div><strong>{l.a ? r2(l.a.r) : "—"}</strong><small>{l.a ? `${temSinal(l.a) ? forca(l.a.r) : "sem sinal claro"} · n ${l.a.n}` : "dados insuficientes"}</small></li>)}</ul>;
}

/** Explora se o contexto anda junto com os ovos, sempre descontando a estação do ano. */
export default function Relacoes() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [indicador, setIndicador] = useState<"ido" | "idv">("ido");
  const [contexto, setContexto] = useState<"chuva" | "tmed">("chuva");
  const [janela, setJanela] = useState<Janela>("recente");
  const [territorio, setTerritorio] = useState(0);
  useEffect(() => { let vivo = true; api<Dados>("/api/v1/relacoes").then((x) => { if (vivo) setD(x); }).catch((e) => { if (vivo) setErro(e.message); }); return () => { vivo = false; }; }, []);
  const calc = useMemo(() => {
    if (!d) return null;
    const pontos = (t: Dados["territorios"][0], j: Janela): Ponto[] => d.ciclos.map((c) => { const v = t.valores[c.id], x = c.janelas?.[j]?.[contexto], y = v?.[indicador]; return { numero: c.ciclo, x: x === null || x === undefined ? null : Number(x), y: y === null || y === undefined || Number(v.n) < 10 ? null : Number(y) }; });
    const assoc = (t: Dados["territorios"][0], j: Janela) => { const s = semSazonalidade(pontos(t, j)); return spearman(s.map((p) => p.x), s.map((p) => p.y)); };
    const sel = d.territorios.find((t) => t.id === territorio) ?? d.territorios[0];
    return { sel, por: JANELAS.map(([k, n]) => ({ chave: k, nome: n, a: assoc(sel, k) })), pontos: semSazonalidade(pontos(sel, janela)), distritos: d.territorios.filter((t) => t.id !== 0).map((t) => ({ t, v: JANELAS.map(([k]) => assoc(t, k)) })) };
  }, [d, indicador, contexto, janela, territorio]);
  if (erro) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!d || !calc) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando as relações…</p></div>;
  const nomeCtx = contexto === "chuva" ? "chuva" : "temperatura", nomeInd = indicador.toUpperCase(), unidade = contexto === "chuva" ? "mm" : "°C";
  const titulo = tituloRelacao(calc.sel.nome, nomeInd, nomeCtx, calc.por);
  const atual = JANELAS.find((j) => j[0] === janela)![1];
  return <div class="pagina vigilancia relacoes">
    <header class="vig-topo"><div><p class="vig-sobre">Relações · {d.ciclos.length} ciclos de ovitrampas</p><h1 aria-live="polite">{titulo}</h1><p class="vig-sub">Compara cada ciclo com o mesmo ciclo dos outros anos, para a estação do ano não parecer relação.</p></div></header>
    <section class="cartao rel-filtros" aria-label="Filtros">
      <Grupo nome="Indicador" valor={indicador} onChange={setIndicador} opcoes={[["ido", "IDO"], ["idv", "IDV"]]} />
      <Grupo nome="Contexto" valor={contexto} onChange={setContexto} opcoes={[["chuva", "Chuva"], ["tmed", "Temperatura"]]} />
      <Grupo nome="Janela" valor={janela} onChange={setJanela} opcoes={JANELAS.map(([k, n]) => [k, n[0].toUpperCase() + n.slice(1)] as [Janela, string])} />
      <label class="rel-filtro"><span>Território</span><select value={territorio} onChange={(e) => setTerritorio(Number((e.target as HTMLSelectElement).value))}>{d.territorios.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}</select></label>
    </section>
    <div class="rel-corpo">
      <section class="cartao" aria-label="Dispersão"><h2>{nomeCtx[0].toUpperCase() + nomeCtx.slice(1)} {atual} × {nomeInd}</h2><small>Cada ponto é um ciclo. Os eixos mostram a diferença para o esperado naquele ciclo do ano</small>
        {calc.pontos.length ? <Dispersao pontos={calc.pontos} rotuloX={`${nomeCtx} acima ou abaixo do esperado (${unidade})`} rotuloY={`${nomeInd} acima ou abaixo`} descricao={`Dispersão de ${nomeCtx} e ${nomeInd} em ${calc.sel.nome}`} /> : <p class="vazio">Sem ciclos suficientes.</p>}</section>
      <section class="cartao" aria-label="Comparação das janelas"><h2>Qual janela anda mais junto?</h2><small>Correlação de Spearman (r), de −1 a +1, com intervalo de 95%. Intervalo que cruza o zero não mostra sinal claro</small><Intervalos linhas={calc.por.map((p) => ({ nome: p.nome, a: p.a, ativa: p.chave === janela }))} />
        <p class="fonte">Foram testadas 4 janelas por contexto, então um sinal isolado pode surgir por acaso. Ciclos vizinhos também se parecem, o que torna o intervalo otimista.</p></section>
    </div>
    <section class="cartao" aria-label="Por distrito"><h2>O padrão se repete nos distritos?</h2><small>r de {nomeCtx} e {nomeInd}, sem sazonalidade. Em negrito, intervalo sem cruzar o zero. O contexto usado é o de Recife em todos os distritos</small>
      <div class="rolavel" tabIndex={0} role="region" aria-label="Associação por distrito"><table><caption class="sr-only">Correlação por distrito e janela</caption><thead><tr><th scope="col">Distrito</th>{JANELAS.map(([k, n]) => <th scope="col" class="n" key={k}>{n}</th>)}</tr></thead><tbody>{calc.distritos.map(({ t, v }) => <tr key={t.id}><th scope="row">{t.nome}</th>{v.map((a, i) => <td class="n" key={i}>{!a ? "—" : temSinal(a) ? <b>{r2(a.r)}</b> : r2(a.r)}</td>)}</tr>)}</tbody></table></div></section>
    <p class="op-demo-aviso" role="note"><b>Associação não é causa.</b> Abastecimento fica de fora até haver mais ciclos: hoje seriam no máximo 12. Os prazos das janelas ainda precisam de validação da GEVACZ.</p>
    <p class="fonte">Fontes: planilhas da GEVACZ, APAC e Open-Meteo. Ciclo com menos de 10 palhetas examinadas fica fora.</p>
  </div>;
}
