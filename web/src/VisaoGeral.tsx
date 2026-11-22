import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";
import { useVisual } from "./estado";
import Kpi from "./Kpi";
import { ressalvas, subtitulo, titulo, type Prioridade, type ResumoVigilancia } from "./narrativa";
import SeletorVisual from "./SeletorVisual";
import { AMOSTRA_MINIMA, COR_SEM_DADO, ESCALA_IDO, expressaoClasses, formatarVariacao, rotulosIdo } from "./visual";

const fx = (v: number | string | null) => (v === null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const LIMITES: [[number, number], [number, number]] = [[-35.0167, -8.1551], [-34.859, -7.9292]];
const CONSULTA = "municipios=2611606";
const CAMADAS = ["vig-grade", "vig-distritos", "vig-bairros"];
type Valores = Record<string, { ido: number | null; n: number; situacao: string; variacao_pct: number | null }>;
const SITUACAO: Record<string, string> = { sustentada: "Elevação sustentada", atencao: "Alta neste ciclo", dentro_do_padrao: "Dentro do padrão", amostra_baixa: "Amostra baixa", sem_base: "Histórico curto" };

// A folga evita que a legenda e a atribuição cubram o território.
const enquadramento = (el: HTMLElement) => (el.clientWidth < 560 ? { top: 16, bottom: 36, left: 16, right: 16 } : { top: 20, bottom: 42, left: 170, right: 56 });

function limitesDe(features: any[]): [[number, number], [number, number]] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const ver = (x: any) => { if (typeof x[0] === "number") { a = Math.min(a, x[0]); b = Math.min(b, x[1]); c = Math.max(c, x[0]); d = Math.max(d, x[1]); } else x.forEach(ver); };
  features.forEach((f) => ver(f.geometry.coordinates));
  return Number.isFinite(a) ? [[a, b], [c, d]] : null;
}

function MapaVigilancia({ r, foco, onFoco }: { r: ResumoVigilancia; foco: Prioridade | null; onFoco: (p: Prioridade | null) => void }) {
  const alvo = useRef<HTMLDivElement>(null);
  const mapa = useRef<MLMap | null>(null);
  const geo = useRef<{ distritos: any[]; bairros: any[] }>({ distritos: [], bairros: [] });
  const valores = useRef<Valores>({});
  const [pronto, setPronto] = useState(false);
  const { visual, distrito, setDistrito } = useVisual();
  const nivel = visual === "hexagonos" ? "hexagono" : distrito ? "bairro" : "distrito";
  const nivelAtual = useRef(nivel);
  nivelAtual.current = nivel;
  const popup = useRef<maplibregl.Popup | null>(null);

  useEffect(() => {
    const m = new maplibregl.Map({ container: alvo.current!, style: "https://tiles.openfreemap.org/styles/positron", bounds: LIMITES, fitBoundsOptions: { padding: enquadramento(alvo.current!) }, attributionControl: { compact: true } });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    // Sem o mapa de fundo, os dados continuam legíveis sobre um fundo neutro.
    let reserva = false;
    m.on("error", () => { if (!reserva && !m.loaded() && !m.getStyle()?.layers?.length) { reserva = true; m.setStyle({ version: 8, sources: {}, layers: [{ id: "fundo", type: "background", paint: { "background-color": "#eef1f4" } }] }); } });
    m.on("load", async () => {
      const [d, b] = await Promise.all([api<any>("/geo/distritos.json"), api<any>("/geo/bairros.json")]);
      geo.current = { distritos: d.features, bairros: b.features };
      m.addSource("distritos", { type: "geojson", data: d, promoteId: "id" });
      m.addSource("bairros", { type: "geojson", data: b, promoteId: "id" });
      m.addSource("grade", { type: "vector", tiles: [`${location.origin}/tiles/grade/{z}/{x}/{y}.mvt?${CONSULTA}`], minzoom: 7, maxzoom: 15, promoteId: { grade: "id" } });
      const tela = document.createElement("canvas"); tela.width = tela.height = 8;
      const c = tela.getContext("2d")!; c.strokeStyle = "#40505f"; c.lineWidth = 1.1; c.beginPath(); c.moveTo(0, 8); c.lineTo(8, 0); c.moveTo(-2, 2); c.lineTo(2, -2); c.moveTo(6, 10); c.lineTo(10, 6); c.stroke();
      m.addImage("amostra", c.getImageData(0, 0, 8, 8));
      const fill = { "fill-color": expressaoClasses(ESCALA_IDO), "fill-opacity": 0.88 } as any;
      const hachura = { "fill-pattern": "amostra", "fill-opacity": ["case", ["boolean", ["feature-state", "b"], false], 0.8, 0] } as any;
      m.addLayer({ id: "vig-grade", type: "fill", source: "grade", "source-layer": "grade", layout: { visibility: "none" }, paint: { ...fill, "fill-outline-color": "rgba(255,255,255,.35)" } });
      m.addLayer({ id: "vig-grade-h", type: "fill", source: "grade", "source-layer": "grade", layout: { visibility: "none" }, paint: hachura });
      m.addLayer({ id: "vig-distritos", type: "fill", source: "distritos", layout: { visibility: "none" }, paint: fill });
      m.addLayer({ id: "vig-bairros", type: "fill", source: "bairros", layout: { visibility: "none" }, paint: fill });
      m.addLayer({ id: "vig-bairros-h", type: "fill", source: "bairros", layout: { visibility: "none" }, paint: hachura });
      m.addLayer({ id: "vig-bairros-l", type: "line", source: "bairros", layout: { visibility: "none" }, paint: { "line-color": ["case", ["boolean", ["feature-state", "s"], false], "#05234b", "#ffffff"], "line-width": ["case", ["boolean", ["feature-state", "s"], false], 3, 0.8] } });
      m.addLayer({ id: "vig-distritos-l", type: "line", source: "distritos", paint: { "line-color": "#05234b", "line-width": 1.3 } });
      for (const l of CAMADAS) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
        m.on("click", l, (e) => {
          const f = e.features?.[0];
          if (!f) return;
          if (l === "vig-distritos") { setDistrito({ id: Number(f.id), nome: String((f.properties as any).nome) }); return; }
          const v = valores.current[String(f.id)], el = document.createElement("div");
          const t = document.createElement("strong"); t.textContent = l === "vig-grade" ? "Hexágono de 500 m" : String((f.properties as any).nome);
          const a = document.createElement("div"); a.textContent = v?.ido == null ? "Sem armadilha ou sem leitura" : `IDO ${num(v.ido)}`;
          el.append(t, a);
          if (v) { const s = document.createElement("small"); s.textContent = `n = ${num(v.n, 0)} examinadas · ${SITUACAO[v.situacao] ?? ""}`; el.append(s); }
          popup.current?.remove();
          popup.current = new maplibregl.Popup({ maxWidth: "230px" }).setLngLat(e.lngLat).setDOMContent(el).addTo(m);
        });
      }
      setPronto(true);
    });
    const ajuste = new ResizeObserver(() => m.resize());
    ajuste.observe(alvo.current!);
    return () => { ajuste.disconnect(); m.remove(); };
  }, []);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    const ver = (l: string, v: boolean) => m.setLayoutProperty(l, "visibility", v ? "visible" : "none");
    ver("vig-grade", nivel === "hexagono"); ver("vig-grade-h", nivel === "hexagono"); ver("vig-distritos", nivel === "distrito");
    ver("vig-bairros", nivel === "bairro"); ver("vig-bairros-h", nivel === "bairro"); ver("vig-bairros-l", nivel === "bairro");
    const filtro: any = distrito ? ["==", ["get", "distrito_id"], distrito.id] : null;
    for (const l of ["vig-bairros", "vig-bairros-h", "vig-bairros-l"]) m.setFilter(l, filtro);
    popup.current?.remove();
    const limites = nivel === "bairro" && distrito ? limitesDe(geo.current.bairros.filter((f) => f.properties.distrito_id === distrito.id)) : LIMITES;
    if (limites) m.fitBounds(limites, { padding: enquadramento(m.getContainer()), duration: 400, maxZoom: 14 });
    let vivo = true;
    api<{ valores: Valores }>(`/api/v1/vigilancia/territorios?ciclo=${r.ciclo.id}&nivel=${nivel}`).then((j) => {
      if (!vivo) return;
      valores.current = j.valores;
      const estado = (source: string, sourceLayer: string | undefined, id: any) => {
        const v = j.valores[String(id)];
        m.setFeatureState({ source, sourceLayer, id }, { v: v?.ido ?? null, b: !!v && v.n < AMOSTRA_MINIMA });
      };
      if (nivel === "hexagono") {
        for (const id of Object.keys(j.valores)) estado("grade", "grade", id);
      } else for (const f of geo.current[nivel === "bairro" ? "bairros" : "distritos"]) estado(nivel === "bairro" ? "bairros" : "distritos", undefined, f.id);
    }).catch(() => {});
    return () => { vivo = false; };
  }, [pronto, nivel, distrito?.id, r.ciclo.id]);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m) return;
    for (const f of geo.current.bairros) m.setFeatureState({ source: "bairros", id: f.id }, { s: String(f.id) === String(foco?.id) });
    if (!foco || nivelAtual.current !== "bairro") return;
    const f = geo.current.bairros.find((x) => String(x.id) === String(foco.id));
    const l = f ? limitesDe([f]) : null;
    if (l) m.fitBounds(l, { padding: 70, duration: 450, maxZoom: 15 });
  }, [pronto, foco?.id, nivel]);

  return <section class="cartao vig-mapa" aria-label="Mapa do IDO no ciclo">
    <div class="cab"><div><h2>Onde o IDO está mais alto</h2><small>{nivel === "hexagono" ? "Hexágonos de 500 m" : distrito ? `Bairros do ${distrito.nome}` : "Distritos. Selecione um para abrir os bairros"}</small></div><SeletorVisual /></div>
    {visual === "unidades" && distrito && <button type="button" class="vig-voltar" onClick={() => { onFoco(null); setDistrito(null); }}>‹ Voltar para os distritos</button>}
    <div class="vig-mapa-corpo">
      <div ref={alvo} class="mapa" role="application" aria-label={`Mapa do IDO no ciclo ${r.ciclo.numero} de ${r.ciclo.ano}. Os valores estão nas listas de bairros prioritários e de distritos.`} />
      <div class="vig-legenda"><b>IDO</b><ul class="legenda-classes">{[...rotulosIdo()].reverse().map((c) => <li key={c.nome}><i style={{ background: c.cor }} />{c.nome}</li>)}<li><i style={{ background: COR_SEM_DADO }} />sem armadilha ou leitura</li>{nivel !== "distrito" && <li><i class="sem-dado" />menos de {AMOSTRA_MINIMA} palhetas</li>}</ul><small>Quebras naturais, classes fixas</small></div>
    </div>
  </section>;
}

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
        <MapaVigilancia r={r} foco={foco} onFoco={setFoco} />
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
