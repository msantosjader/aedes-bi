import { useEffect, useMemo, useState } from "preact/hooks";
import { pode } from "./acesso";
import { api, num } from "./api";
import { CATEGORIA } from "./camadasPontos";
import { useRaioProximidade, useVisual } from "./estado";
import { PLURAL_EDL } from "./categoriasEdl";
import { SimboloEdl } from "./LegendaEdl";
import GraficoLinhas from "./GraficoLinhas";
import Kpi from "./Kpi";
import MapaOvt, { type MapaExterno, type NivelOvt } from "./MapaOvt";
import { avisosEdl, subtituloEdl, tituloEdl, tituloProximidade, type ResumoEdl } from "./narrativa";
import { ESCALA_EDL } from "./visual";
import { AjudaLink } from "./Dica";

// Quantidade anual informada na apresentação da GEVACZ de 2026.
const ANOS = [{ ano: 2024, edls: 223 }, { ano: 2025, edls: 628 }, { ano: 2026, edls: 1416 }];
const fx = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (a: number, b: number) => (b ? (a * 100) / b : 0);
const PLURAL = PLURAL_EDL;

function Prioridades({ r }: { r: ResumoEdl }) {
  const pior = r.prioridades.find((p) => Number(p.ovt) > 0);
  return <section class="cartao edl-prioridades" aria-label="Bairros prioritários e EDLs">
    <h2>{!pior ? "Nenhum bairro prioritário neste ciclo" : `${pior.nome} tem a menor proporção de ovitrampas perto de EDL entre os bairros prioritários`}</h2>
    <small>Ciclo {r.ciclo.numero} de {r.ciclo.ano} · raio de {num(r.raio, 0)} m. Prioritários são bairros com IDO pelo menos 25% acima da média dos seis ciclos anteriores, com pelo menos 10 palhetas examinadas. Dois ciclos seguidos nessa condição indicam elevação sustentada; apenas o atual indica alta neste ciclo.</small>
    <small>A lista considera todas as EDLs e está ordenada pela proporção de ovitrampas no raio. Proximidade não prova eficácia.</small>
    <ol tabIndex={0} aria-label="Bairros prioritários">{r.prioridades.map((p) => <li key={p.id} class={Number(p.ovt_perto) * 2 >= Number(p.ovt) ? "com-edl" : "sem-edl"}>
      <b>{p.nome}</b>
      <span class="dir"><b>{num(p.ovt_perto, 0)} de {num(p.ovt, 0)}</b><small>ovitrampas no raio · {num(p.edls, 0)} EDLs no bairro</small></span>
      <small>{p.distrito} · {p.situacao === "sustentada" ? "▲▲ Alta há 2 ciclos" : "▲ Alta neste ciclo"}</small>
    </li>)}</ol>
  </section>;
}

function Distritos({ r }: { r: ResumoEdl }) {
  const lista = r.distritos, max = Math.max(...lista.map((d) => Number(d.densidade)));
  return <section class="cartao edl-tabela" aria-label="EDLs por distrito">
    <h2>{lista[0].nome} tem cerca de {num(Number(lista[0].densidade) / Math.max(Number(lista[lista.length - 1].densidade), 0.1), 0)} vezes a densidade do {lista[lista.length - 1].nome}</h2>
    <small>Ordenado por EDLs por km². A área inclui morros, mangues e áreas verdes, então compare com cautela</small>
    <div class="rolavel" tabIndex={0} role="region" aria-label="Tabela de EDLs por distrito"><table><caption class="sr-only">Pontos, EDLs, densidade e ovitrampas próximas por distrito</caption>
      <thead><tr><th scope="col">Distrito Sanitário</th><th scope="col" class="n">Pontos</th><th scope="col" class="n">EDLs</th><th scope="col" class="n">EDLs/km²</th><th scope="col" class="n">Ovitrampas a {num(r.raio, 0)} m</th><th scope="col" class="n">Sem posição</th></tr></thead>
      <tbody>{lista.map((d) => <tr key={d.id}><th scope="row">{d.nome}</th><td class="n">{num(d.pontos, 0)}</td><td class="n">{num(d.edls, 0)}</td><td class={`n${Number(d.densidade) === max ? " max" : ""}`} style={{ background: `color-mix(in srgb, var(--destaque) ${Math.round((Number(d.densidade) * 32) / max)}%, transparent)` }}>{fx(Number(d.densidade))}</td><td class="n">{fx(pct(d.ovt_perto, d.ovt))}%</td><td class="n">{num(d.sem_posicao, 0)}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

function Categorias({ r }: { r: ResumoEdl }) {
  const max = Math.max(...r.categorias.map((c) => Number(c.edls)), 1), a = r.categorias[0];
  return <section class="cartao" aria-label="EDLs por tipo de local">
    <h2>{a ? `${PLURAL[a.categoria]} concentram ${fx(pct(Number(a.edls), r.edls))}% das EDLs` : "Tipos de local"}</h2>
    <ol class="edl-barras">{r.categorias.map((c, i) => <li key={c.categoria} class={i === 0 ? "lider" : ""}><span class="edl-tipo"><SimboloEdl chave={c.categoria} />{CATEGORIA[c.categoria]}</span><strong>{num(c.edls, 0)} em {num(c.pontos, 0)} pontos</strong><span class="trilho" aria-hidden="true"><u style={{ width: `${(Number(c.edls) * 100) / max}%` }} /></span></li>)}</ol>
  </section>;
}

function Expansao() {
  const max = ANOS[ANOS.length - 1].edls, razao = ANOS[2].edls / ANOS[0].edls;
  return <section class="cartao" aria-label="Expansão das EDLs">
    <h2>A rede cresceu {num(razao, 1)} vezes entre 2024 e 2026</h2>
    <small>Apresentação da GEVACZ. Em 2026 ela informa 1.416, e a planilha detalhada soma {num(1430, 0)}</small>
    <ol class="edl-barras">{ANOS.map((a, i) => <li key={a.ano} class={i === ANOS.length - 1 ? "lider" : ""}><span>{a.ano}</span><strong>{num(a.edls, 0)}</strong><span class="trilho" aria-hidden="true"><u style={{ width: `${(a.edls * 100) / max}%` }} /></span></li>)}</ol>
  </section>;
}

type LinhaProx = { ano: number; ciclo: number; perto: boolean; n: number; p25: number; mediana: number; p75: number };

/** Perto e longe no mesmo raio do mapa, sempre como associação. */
function Proximidade({ raio }: { raio: number }) {
  // O rótulo usa o raio da resposta, para nunca mostrar dados antigos com o raio novo.
  const [dados, setDados] = useState<{ raio: number; serie: LinhaProx[] } | null>(null);
  useEffect(() => { let vivo = true; api<{ raio: number; serie: LinhaProx[] }>(`/api/v1/edl/proximidade?raio=${raio}`).then((x) => { if (vivo) setDados(x); }).catch(() => { if (vivo) setDados(null); }); return () => { vivo = false; }; }, [raio]);
  const s = dados?.serie ?? [];
  const ciclos = [...new Map(s.map((x) => [`${x.ano}-${x.ciclo}`, { ano: x.ano, ciclo: x.ciclo }])).values()];
  if (!ciclos.length) return null;
  const de = (c: { ano: number; ciclo: number }, perto: boolean) => s.find((x) => x.ano === c.ano && x.ciclo === c.ciclo && x.perto === perto);
  const u = ciclos[ciclos.length - 1], titulo = tituloProximidade(u.ciclo, u.ano, dados!.raio, de(u, true)?.mediana ?? null, de(u, false)?.mediana ?? null);
  return <section class="cartao" aria-label="Ovos perto e longe das EDLs">
    <h2>{titulo}</h2><small>Mediana de ovos por palheta examinada. Usa o cadastro atual de EDLs, então <b>não mede eficácia</b>: elas podem ter sido instaladas onde já havia mais ovos</small>
    <GraficoLinhas descricao={titulo} altura={210} formato={(v) => num(v, 0)} pontos={ciclos.map((c, i) => ({ id: c.ano * 100 + c.ciclo, rotulo: `Ciclo ${c.ciclo} de ${c.ano}`, marca: c.ciclo === 1 || i === 0 ? String(c.ano) : undefined }))}
      series={[{ nome: "Perto", classe: "principal", valores: ciclos.map((c) => de(c, true)?.mediana ?? null) }, { nome: "Longe", classe: "referencia", valores: ciclos.map((c) => de(c, false)?.mediana ?? null) }]}
      detalhe={(i) => `n = ${num(de(ciclos[i], true)?.n ?? 0, 0)} perto, ${num(de(ciclos[i], false)?.n ?? 0, 0)} longe`} />
    <details class="tabela-alt"><summary>Ver dados em tabela</summary><div class="rolavel" tabIndex={0} role="region" aria-label="Perto e longe por ciclo"><table><caption class="sr-only">Mediana e quartis de ovos perto e longe das EDLs</caption><thead><tr><th scope="col">Ciclo</th><th scope="col" class="n">Perto: mediana (P25 a P75)</th><th scope="col" class="n">n</th><th scope="col" class="n">Longe: mediana (P25 a P75)</th><th scope="col" class="n">n</th></tr></thead><tbody>{[...ciclos].reverse().map((c) => { const a = de(c, true), b = de(c, false); const f = (x?: LinhaProx) => (x ? `${num(x.mediana, 0)} (${num(x.p25, 0)} a ${num(x.p75, 0)})` : "—"); return <tr key={`${c.ano}-${c.ciclo}`}><td>{c.ciclo}/{c.ano}</td><td class="n">{f(a)}</td><td class="n">{num(a?.n ?? 0, 0)}</td><td class="n">{f(b)}</td><td class="n">{num(b?.n ?? 0, 0)}</td></tr>; })}</tbody></table></div></details>
  </section>;
}

/** Painel tático: onde a estratégia está, onde falta e o que ainda não se pode afirmar. */
export default function Edls() {
  const [aba, setAba] = useState<"cobertura" | "rede">("cobertura");
  const [r, setR] = useState<ResumoEdl | null>(null);
  const [erro, setErro] = useState("");
  const [raio, setRaio] = useRaioProximidade();
  const [categoria, setCategoria] = useState<string | null>(null);
  const [raioPedido, setRaioPedido] = useState(raio);
  const [valores, setValores] = useState<MapaExterno["valores"] | null>(null);
  const { visual, distrito } = useVisual();
  const nivel: NivelOvt = visual === "hexagonos" ? "hexagono" : visual === "bairros" || distrito ? "bairro" : "distrito";
  useEffect(() => { const t = setTimeout(() => setRaioPedido(raio), 180); return () => clearTimeout(t); }, [raio]);
  useEffect(() => {
    let vivo = true;
    api<ResumoEdl>(`/api/v1/edl/resumo?raio=${raioPedido}`).then((x) => { if (vivo) setR(x); }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [raioPedido]);
  useEffect(() => {
    let vivo = true;
    api<{ valores: MapaExterno["valores"] }>(`/api/v1/edl/territorios?nivel=${nivel}`).then((j) => { if (vivo) setValores(j.valores); }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [nivel]);
  const externo = useMemo<MapaExterno | null>(() => (valores ? { nome: "EDLs por km²", sufixo: "EDLs por km²", escala: ESCALA_EDL, rotuloHachura: "sem EDL cadastrada", valores } : null), [valores]);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando as EDLs…</p></div>;
  const avisos = avisosEdl(r), ovtPri = r.prioridades.reduce((t, p) => t + Number(p.ovt), 0), pertoPri = r.prioridades.reduce((t, p) => t + Number(p.ovt_perto), 0), pior = r.prioridades.find((p) => Number(p.ovt) > 0);
  const registrados = r.manutencao.com_registro;
  return (
    <div class="pagina vigilancia">
      <header class="vig-topo"><div>
        <p class="vig-sobre">Estações disseminadoras de larvicida em Recife · cadastro de 2026</p>
        <h1>{tituloEdl(r)}<AjudaLink /></h1><p class="vig-sub">{subtituloEdl(r)}</p>
      </div></header>
      {avisos.map((a) => <p class="op-alerta" role="status" key={a}><i aria-hidden="true">!</i><span>{a}{a.includes("não têm posição") && pode("sistema_real") && <> <a href="#cadastro-edl/sem-posicao">Abrir os pontos sem posição →</a></>}</span></p>)}
      <nav class="ovt-visoes" aria-label="Visões de EDLs">{([["cobertura", "Cobertura"], ["rede", "Rede"]] as const).map(([k, n]) => <button type="button" key={k} class={aba === k ? "ativa" : ""} aria-pressed={aba === k} onClick={() => setAba(k)}>{n}</button>)}</nav>
      <div class="kpi-grade">
        <Kpi principal rotulo="EDLs cadastradas" valor={r.edls} casas={0} n={r.pontos} nome_n="pontos" nota={`${fx(r.edls / r.area_km2)} por km² em Recife`} />
        <Kpi rotulo={`Ovitrampas a até ${num(r.raio, 0)} m de um ponto`} valor={pct(r.ovt_perto, r.ovt)} unidade="%" n={r.ovt} nome_n="ovitrampas" />
        <Kpi rotulo="Ovitrampas de bairros prioritários no raio" valor={pct(pertoPri, ovtPri)} unidade="%" n={ovtPri} nome_n="ovitrampas" nota={`${r.prioridades.length} bairros prioritários`} />
        <Kpi rotulo="Pontos com manutenção registrada" valor={registrados} casas={0} unidade={`de ${num(r.pontos, 0)}`} nota={r.manutencao.prazo_dias === null ? "Registrada quando a visita ocorre" : `${num(r.manutencao.atrasada ?? 0, 0)} acima do prazo de ${r.manutencao.prazo_dias} dias`} />
      </div>
      {aba === "cobertura" ? <>
      <div class="vig-corpo">
        <div class="edl-mapa-coluna">
          <section class="cartao edl-raio" aria-label="Raio de proximidade">
            <label><span>Raio de proximidade</span><strong>{num(raio, 0)} m</strong><input type="range" min={50} max={1000} step={50} value={raio} onInput={(e) => setRaio(Number((e.target as HTMLInputElement).value))} /></label>
            <p>200 m é a referência de ação da Nota Técnica nº 3/2025 para ovitrampas. Não há alcance oficial de EDL nos materiais, então ajuste para testar cenários.</p>
          </section>
          <section class="cartao edl-filtro-mapa" aria-label="Filtro de locais do mapa"><label><span>Locais exibidos no mapa</span><select value={categoria ?? ""} onChange={(e) => setCategoria((e.target as HTMLSelectElement).value || null)}><option value="">Todos os tipos</option>{r.categorias.map((c) => <option key={c.categoria} value={c.categoria}>{PLURAL[c.categoria] ?? c.categoria} ({num(c.pontos, 0)})</option>)}</select></label><p>O tipo filtra os pontos e os raios do mapa. Os indicadores e a lista de prioridades consideram todas as EDLs.</p></section>
          <MapaOvt cicloId={null} comPontos={pode("pontos")} categoriaEdl={categoria} raio={raio} pontosIniciais={{ edl: true, ovt: true }} externo={externo} titulo="Alcance das EDLs sobre as ovitrampas" />
        </div>
        <Prioridades r={r} />
      </div>
      <Proximidade raio={raioPedido} />
      </> : <div class="edl-tres"><Distritos r={r} /><div class="edl-lateral"><Expansao /><Categorias r={r} /></div></div>}
      <section class="cartao" aria-label="O que fazer"><h2>O que fazer com isso</h2><ul class="vig-lista">
        {pior && <li><b>Avaliar:</b> o alcance das EDLs em {pior.nome}, onde {num(pior.ovt_perto, 0)} de {num(pior.ovt, 0)} ovitrampas estão no raio de {num(r.raio, 0)} m.</li>}
        {r.manutencao.sem_registro > 0 && <li><b>Registrar:</b> as visitas de manutenção. Sem elas, não se sabe se a estação segue ativa.</li>}
        {r.sem_posicao > 0 && <li><b>Completar:</b> a posição de {num(r.sem_posicao, 0)} pontos e conferir {num(r.baixa_confianca, 0)} de baixa confiança.</li>}
        <li><b>Não concluir:</b> este painel não mede eficácia. Sem datas de instalação, não há comparação de antes e depois, e estar perto de uma EDL não prova efeito.</li>
      </ul></section>
      <p class="fonte">Fonte: planilha e shapefiles de EDLs da GEVACZ. O raio é um cenário de proximidade, e não uma área de eficácia.</p>
    </div>
  );
}
