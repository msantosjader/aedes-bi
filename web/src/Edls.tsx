import { useEffect, useMemo, useState } from "preact/hooks";
import { api, num } from "./api";
import { CATEGORIA } from "./camadasPontos";
import { useVisual } from "./estado";
import Kpi from "./Kpi";
import MapaOvt, { type MapaExterno, type NivelOvt } from "./MapaOvt";
import { avisosEdl, subtituloEdl, tituloEdl, type ResumoEdl } from "./narrativa";
import { ESCALA_EDL } from "./visual";

// Quantidade anual informada na apresentação da GEVACZ de 2026.
const ANOS = [{ ano: 2024, edls: 223 }, { ano: 2025, edls: 628 }, { ano: 2026, edls: 1416 }];
const fx = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (a: number, b: number) => (b ? (a * 100) / b : 0);
const PLURAL: Record<string, string> = { ponto_estrategico: "Pontos estratégicos", outros_equipamentos: "Outros equipamentos", unidade_saude_apoio: "Unidades de saúde e apoio", demais_unidades_saude: "Demais unidades de saúde" };

function Prioridades({ r }: { r: ResumoEdl }) {
  const sem = r.prioridades.filter((p) => !Number(p.pontos)).length;
  return <section class="cartao edl-prioridades" aria-label="Bairros prioritários e EDLs">
    <h2>{!r.prioridades.length ? "Nenhum bairro prioritário neste ciclo" : sem ? `${sem} de ${r.prioridades.length} bairros prioritários não ${sem === 1 ? "tem" : "têm"} EDL` : `Os ${r.prioridades.length} bairros prioritários têm EDL`}</h2>
    <small>Prioridades do ciclo {r.ciclo.numero} de {r.ciclo.ano}. Proximidade não prova eficácia</small>
    <ol>{r.prioridades.map((p) => <li key={p.id} class={Number(p.pontos) ? "com-edl" : "sem-edl"}>
      <b>{p.nome}</b>
      <span class="dir"><b>{Number(p.edls) ? `${num(p.edls, 0)} ${Number(p.edls) === 1 ? "EDL" : "EDLs"}` : "Sem EDL"}</b><small>{num(p.ovt_perto, 0)} de {num(p.ovt, 0)} ovitrampas a 200 m</small></span>
      <small>{p.distrito} · {p.situacao === "sustentada" ? "▲▲ Elevação sustentada" : "▲ Alta neste ciclo"}</small>
    </li>)}</ol>
  </section>;
}

function Distritos({ r }: { r: ResumoEdl }) {
  const lista = r.distritos, max = Math.max(...lista.map((d) => Number(d.densidade)));
  return <section class="cartao edl-tabela" aria-label="EDLs por distrito">
    <h2>{lista[0].nome} tem cerca de {num(Number(lista[0].densidade) / Math.max(Number(lista[lista.length - 1].densidade), 0.1), 0)} vezes a densidade do {lista[lista.length - 1].nome}</h2>
    <small>Ordenado por EDLs por km². A área inclui morros, mangues e áreas verdes, então compare com cautela</small>
    <div class="rolavel" tabIndex={0} role="region" aria-label="Tabela de EDLs por distrito"><table><caption class="sr-only">Pontos, EDLs, densidade e ovitrampas próximas por distrito</caption>
      <thead><tr><th scope="col">Distrito</th><th scope="col" class="n">Pontos</th><th scope="col" class="n">EDLs</th><th scope="col" class="n">EDLs/km²</th><th scope="col" class="n">Ovitrampas a 200 m</th><th scope="col" class="n">Sem posição</th></tr></thead>
      <tbody>{lista.map((d) => <tr key={d.id}><th scope="row">{d.nome}</th><td class="n">{num(d.pontos, 0)}</td><td class="n">{num(d.edls, 0)}</td><td class={`n${Number(d.densidade) === max ? " max" : ""}`} style={{ background: `color-mix(in srgb, var(--destaque) ${Math.round((Number(d.densidade) * 32) / max)}%, transparent)` }}>{fx(Number(d.densidade))}</td><td class="n">{fx(pct(d.ovt_perto, d.ovt))}%</td><td class="n">{num(d.sem_posicao, 0)}</td></tr>)}</tbody>
    </table></div>
  </section>;
}

function Categorias({ r }: { r: ResumoEdl }) {
  const max = Math.max(...r.categorias.map((c) => Number(c.edls)), 1), a = r.categorias[0];
  return <section class="cartao" aria-label="EDLs por tipo de local">
    <h2>{a ? `${PLURAL[a.categoria]} concentram ${fx(pct(Number(a.edls), r.edls))}% das EDLs` : "Tipos de local"}</h2>
    <ol class="edl-barras">{r.categorias.map((c, i) => <li key={c.categoria} class={i === 0 ? "lider" : ""}><span>{CATEGORIA[c.categoria]}</span><strong>{num(c.edls, 0)} em {num(c.pontos, 0)} pontos</strong><span class="trilho" aria-hidden="true"><u style={{ width: `${(Number(c.edls) * 100) / max}%` }} /></span></li>)}</ol>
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

/** Painel tático: onde a estratégia está, onde falta e o que ainda não se pode afirmar. */
export default function Edls() {
  const [r, setR] = useState<ResumoEdl | null>(null);
  const [erro, setErro] = useState("");
  const [valores, setValores] = useState<MapaExterno["valores"] | null>(null);
  const { visual, distrito } = useVisual();
  const nivel: NivelOvt = visual === "hexagonos" ? "hexagono" : distrito ? "bairro" : "distrito";
  useEffect(() => { api<ResumoEdl>("/api/v1/edl/resumo").then(setR).catch((e) => setErro(e.message)); }, []);
  useEffect(() => {
    let vivo = true;
    api<{ valores: MapaExterno["valores"] }>(`/api/v1/edl/territorios?nivel=${nivel}`).then((j) => { if (vivo) setValores(j.valores); }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [nivel]);
  const externo = useMemo<MapaExterno | null>(() => (valores ? { nome: "EDLs por km²", sufixo: "EDLs por km²", escala: ESCALA_EDL, rotuloHachura: "sem EDL cadastrada", valores } : null), [valores]);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando as EDLs…</p></div>;
  const avisos = avisosEdl(r), sem = r.prioridades.filter((p) => !Number(p.pontos));
  const registrados = r.manutencao.em_dia + r.manutencao.atrasada;
  return (
    <div class="pagina vigilancia">
      <header class="vig-topo"><div>
        <p class="vig-sobre">Estações disseminadoras de larvicida em Recife · cadastro de 2026</p>
        <h1>{tituloEdl(r)}</h1><p class="vig-sub">{subtituloEdl(r)}</p>
      </div></header>
      {avisos.map((a) => <p class="op-alerta" role="status" key={a}><i aria-hidden="true">!</i><span>{a}</span></p>)}
      <div class="kpi-grade">
        <Kpi principal rotulo="EDLs cadastradas" valor={r.edls} casas={0} n={r.pontos} nome_n="pontos" nota={`${fx(r.edls / r.area_km2)} por km² em Recife`} />
        <Kpi rotulo="Ovitrampas a até 200 m de um ponto" valor={pct(r.ovt_perto, r.ovt)} unidade="%" n={r.ovt} nome_n="ovitrampas" />
        <Kpi rotulo="Bairros prioritários sem EDL" valor={sem.length} casas={0} unidade={`de ${r.prioridades.length}`} nota={`${num(r.bairros_sem_edl, 0)} dos ${num(r.bairros, 0)} bairros não têm EDL`} />
        <Kpi rotulo="Pontos com manutenção registrada" valor={registrados} casas={0} unidade={`de ${num(r.pontos, 0)}`} nota="Previsão: visita a cada 30 dias" />
      </div>
      <div class="vig-corpo">
        <MapaOvt cicloId={null} comPontos pontosIniciais={{ edl: true }} externo={externo} titulo="Onde as EDLs estão" />
        <Prioridades r={r} />
      </div>
      <div class="edl-tres"><Distritos r={r} /><div class="edl-lateral"><Expansao /><Categorias r={r} /></div></div>
      <section class="cartao" aria-label="O que fazer"><h2>O que fazer com isso</h2><ul class="vig-lista">
        {sem.length > 0 && <li><b>Avaliar:</b> {sem.map((p) => p.nome).join(", ")} {sem.length === 1 ? "está" : "estão"} entre os prioritários e sem EDL.</li>}
        {r.manutencao.sem_registro > 0 && <li><b>Registrar:</b> as visitas de manutenção. Sem elas, não se sabe se a estação segue ativa.</li>}
        {r.sem_posicao > 0 && <li><b>Completar:</b> a posição de {num(r.sem_posicao, 0)} pontos e conferir {num(r.baixa_confianca, 0)} de baixa confiança.</li>}
        <li><b>Não concluir:</b> este painel não mede eficácia. Sem datas de instalação, não há comparação de antes e depois, e estar perto de uma EDL não prova efeito.</li>
      </ul></section>
      <p class="fonte">Fonte: planilha e shapefiles de EDLs da GEVACZ. O raio de 200 m é a referência de ação da Nota Técnica nº 3/2025, e não uma área de eficácia.</p>
    </div>
  );
}
