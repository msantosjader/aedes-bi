import { PALETAS } from "./paletas";
import maplibregl, { type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, difDias, inicioSemana, num, rotuloPeriodo, rotuloNumeroSemana, somaDias, type MetaAnalise } from "./api";
import BotaoExpandir from "./BotaoExpandir";
import Epi, { DOENCAS } from "./Epi";
import { useDia, useExpandida } from "./estado";
import { enquadrarTerritorio, sincronizarVista, vistaInicial } from "./mapaBase";
import { consultaTerritorio, idsTerritorio, limitesTerritorio, RECIFE, rotuloTerritorio, useMunicipios, useTerritorio } from "./territorio";
import { AjudaLink } from "./Dica";

const C = PALETAS.infodengue.cores;
const CLASSES: [number, string, string][] = [[0, C[0], "0"], [0.001, C[1], "até 10"], [10, C[2], "10 a 50"], [50, C[3], "50 a 100"], [100, C[4], "100 a 300"], [300, C[5], "300 ou mais"]];
const COR: any = ["case", ["==", ["feature-state", "v"], null], "#9aa6b5", ["step", ["to-number", ["feature-state", "v"]], CLASSES[0][1], ...CLASSES.slice(1).flatMap((c) => [c[0], c[1]])]];

function Multiplos({ dia, municipio }: { dia: string; municipio: string }) {
  const [series, setSeries] = useState<Record<string, any[]>>({});
  useEffect(() => {
    let vivo = true;
    Promise.all(["dengue", "chikungunya", "zika"].map((d) => api<any[]>(`/api/v1/epi?doenca=${d}&ate=${dia}&municipios=${municipio}`).then((l) => [d, l] as const)))
      .then((r) => vivo && setSeries(Object.fromEntries(r))).catch(() => {});
    return () => { vivo = false; };
  }, [dia, municipio]);
  const max = Math.max(1, ...Object.values(series).flat().map((x) => Number(x.casos_est ?? 0)));
  return (
    <section class="multiplos" aria-label="Comparação entre doenças na mesma escala">
      <h3>Por doença, na mesma escala (até {num(max, 0)} casos/semana)</h3>
      <div>{["dengue", "chikungunya", "zika"].map((d) => {
        const l = series[d] ?? [], u = l[l.length - 1];
        return <figure key={d}><figcaption>{DOENCAS.find(([k]) => k === d)?.[1]}<b>{u?.casos_est == null ? "sem dados" : num(u.casos_est, 0)}</b></figcaption>
          <svg viewBox="0 0 104 40" preserveAspectRatio="none" role="img" aria-label={`${d}: ${u?.casos_est == null ? "sem dados na semana" : `${num(u.casos_est, 0)} casos estimados na semana`}`}>
            {l.map((x, i) => x.casos_est == null ? null : <rect key={x.se} x={i} width="0.8" y={40 - (Number(x.casos_est) / max) * 40} height={(Number(x.casos_est) / max) * 40} />)}
          </svg></figure>;
      })}</div>
    </section>
  );
}

export default function Arboviroses({ meta }: { meta: MetaAnalise | null }) {
  const alvo = useRef<HTMLDivElement>(null);
  const mapa = useRef<MLMap | null>(null);
  const aplicados = useRef<string[]>([]);
  const selecionado = useRef<string | null>(null);
  const [territorio, setTerritorio] = useTerritorio();
  const listaMunicipios = useMunicipios();
  const consulta = consultaTerritorio(territorio);
  const ids = idsTerritorio(territorio, listaMunicipios);
  const nomeTerritorio = rotuloTerritorio(territorio, listaMunicipios);
  const [pronto, setPronto] = useState(false);
  const [diaSelecionado, setDia] = useDia();
  const semanaAtiva = meta && (meta.infodengue_ultima_semana ?? inicioSemana(meta.hoje));
  const semanaSelecionada = diaSelecionado && inicioSemana(diaSelecionado);
  let dia = semanaSelecionada;
  if (dia && semanaAtiva) {
    const primeira = meta?.infodengue_inicio ?? semanaAtiva;
    dia = dia < primeira ? primeira : dia > semanaAtiva ? semanaAtiva : dia;
  }
  const [expandida] = useExpandida();
  const [doenca, setDoenca] = useState("todas");
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [res, setRes] = useState<any>(null);
  const [erro, setErro] = useState("");
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const escolherRef = useRef(escolher);
  escolherRef.current = escolher;

  useEffect(() => {
    const m = new maplibregl.Map({ container: alvo.current!, style: "https://tiles.openfreemap.org/styles/positron", ...vistaInicial(alvo.current!), attributionControl: { compact: true } });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    sincronizarVista(m);
    const ajuste = new ResizeObserver(() => m.resize());
    ajuste.observe(alvo.current!);
    m.on("load", async () => {
      const geo = await api<any>("/geo/municipios.json?v=1");
      setNomes(Object.fromEntries(geo.features.map((f: any) => [f.id, f.properties.nome])));
      m.addSource("municipios", { type: "geojson", data: geo, promoteId: "id" });
      m.addLayer({ id: "municipios", type: "fill", source: "municipios", paint: { "fill-color": COR, "fill-opacity": ["case", ["boolean", ["feature-state", "f"], false], 0.88, 0.22] } });
      m.addLayer({ id: "municipios-linha", type: "line", source: "municipios", paint: { "line-color": "#ffffff", "line-width": 0.6 } });
      m.addLayer({ id: "territorio-destaque", type: "line", source: "municipios", filter: ["==", ["id"], RECIFE], paint: { "line-color": "#05234b", "line-width": 2 } });
      m.addLayer({ id: "municipio-ativo", type: "line", source: "municipios", paint: { "line-color": "#e8590c", "line-width": 2.5, "line-opacity": ["case", ["boolean", ["feature-state", "s"], false], 1, 0] } });
      m.on("mouseenter", "municipios", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "municipios", () => (m.getCanvas().style.cursor = ""));
      m.on("click", "municipios", (e) => { const id = e.features?.[0]?.id; if (id) escolherRef.current(String(id)); });
      setPronto(true);
    });
    return () => { ajuste.disconnect(); m.remove(); };
  }, []);

  function escolher(id: string) {
    // Com um único município, o clique troca o território. Em um conjunto, abre o detalhe.
    if (ids.length === 1) { if (id !== ids[0]) setTerritorio({ modo: "municipios", ids: [id] }); return; }
    const m = mapa.current;
    if (m?.getSource("municipios")) {
      if (selecionado.current) m.setFeatureState({ source: "municipios", id: selecionado.current }, { s: false });
      m.setFeatureState({ source: "municipios", id }, { s: true });
    }
    selecionado.current = id;
    setDetalhe(id);
  }

  function voltarConjunto() {
    const m = mapa.current;
    if (selecionado.current && m?.getSource("municipios")) m.setFeatureState({ source: "municipios", id: selecionado.current }, { s: false });
    selecionado.current = null;
    setDetalhe(null);
  }

  useEffect(() => { voltarConjunto(); }, [consulta]);
  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || !listaMunicipios.length) return;
    const marcados = new Set(ids);
    for (const x of listaMunicipios) m.setFeatureState({ source: "municipios", id: x.ibge }, { f: marcados.has(x.ibge) });
    m.setFilter("territorio-destaque", territorio.modo === "pe" ? ["==", ["id"], ""] : ["in", ["id"], ["literal", ids]]);
    enquadrarTerritorio(m, consulta, limitesTerritorio(territorio, listaMunicipios));
  }, [pronto, consulta, listaMunicipios]);

  useEffect(() => {
    if (!dia) return;
    let vivo = true;
    const t = setTimeout(() => api(`/api/v1/arboviroses/mapa?doenca=${doenca}&ate=${dia}&semanas=1&${consulta}`).then((r) => { if (vivo) { setRes(r); setErro(""); } }).catch((e) => vivo && setErro(e.message)), 120);
    return () => { vivo = false; clearTimeout(t); };
  }, [dia, doenca, consulta]);

  useEffect(() => {
    const m = mapa.current;
    if (!pronto || !m || !res) return;
    const atuais = Object.keys(res.valores);
    for (const id of aplicados.current) if (!res.valores[id]) m.setFeatureState({ source: "municipios", id }, { v: null });
    for (const id of atuais) m.setFeatureState({ source: "municipios", id }, { v: res.valores[id].inc });
    aplicados.current = atuais;
  }, [pronto, res]);

  const nomeDoenca = DOENCAS.find(([k]) => k === doenca)?.[1];
  const municipio = detalhe ?? ids.join(",");
  const unico = detalhe ?? (ids.length === 1 ? ids[0] : null);
  const m = unico ? res?.valores?.[unico] : null;
  const nomeMun = unico ? nomes[unico] ?? nomeTerritorio : nomeTerritorio;
  const foco = detalhe ? res?.valores?.[detalhe] : null;
  const incManchete = detalhe ? foco?.inc : res?.inc_estado, totalManchete = detalhe ? foco?.est : res?.total_est, nomeManchete = detalhe ? nomeMun : nomeTerritorio, qtdManchete = detalhe ? 1 : res?.municipios;
  const semDados = res?.com_dados ? ids.filter((x) => !res.com_dados.includes(x)).length : 0;
  const periodo = res?.data_ini ? rotuloPeriodo(res.se_ini, res.se_fim, res.data_ini, res.data_fim) : "—";
  const atras = res?.data_ini && res?.data_ultima ? Math.round(difDias(res.data_ini, res.data_ultima) / 7) : null;
  const posicao = atras === null ? "" : atras === 0 ? "Última semana" : atras === 1 ? "Penúltima semana" : `${atras} semanas antes da última`;
  const anterior = res?.data_ini ? somaDias(res.data_ini, -1) : "";

  return (
    <div class={`tela-arbo${expandida ? " expandida" : ""}`}>
      <section class="arbo-mapa">
        <div class="arbo-canvas">
          <div ref={alvo} class="mapa" role="application" aria-label={`Mapa de Pernambuco com destaque para ${nomeTerritorio}: ${nomeDoenca}, incidência por 100 mil habitantes, ${periodo}`} />
          <BotaoExpandir />
          <div class="mapa-controles">
            <div class="janelas" role="group" aria-label="Doença">{DOENCAS.map(([k, n]) => <button key={k} class={k === doenca ? "ativo" : ""} aria-pressed={k === doenca} onClick={() => setDoenca(k)}>{n}</button>)}</div>
            <div class="semana-nav" role="group" aria-label="Semana epidemiológica">
              <button aria-label="Semana anterior" disabled={!anterior || (!!meta && anterior < (meta.infodengue_inicio ?? meta.min))} onClick={() => setDia(anterior)}>◀</button>
              <span aria-live="polite"><b>{posicao}</b><small>{periodo}</small></span>
              <button aria-label="Próxima semana" disabled={atras === null || atras === 0} onClick={() => setDia(somaDias(res.data_ini, 7))}>▶</button>
            </div>
          </div>
          <div class="legenda">
            <span>Casos por 100 mil hab.</span>
            <ul class="classes">{CLASSES.map(([, cor, nome]) => <li key={nome}><i style={{ background: cor }} />{nome}</li>)}<li><i style={{ background: "#9aa6b5" }} />sem dados</li></ul>
            <small class="linha-legenda">classes fixas · {periodo}</small>
          </div>
        </div>
      </section>
      <aside class="painel" tabIndex={0} aria-label="Detalhes do InfoDengue">
        <div class="painel-topo">
          <h1>{dia ? rotuloNumeroSemana(dia) : "InfoDengue"}<AjudaLink /></h1>
        </div>
        {erro && <p class="alerta" role="alert">{erro}</p>}
        <section class="manchete" aria-live="polite">
          <strong>{incManchete == null ? "—" : num(incManchete)}</strong><span>casos por 100 mil em {nomeManchete}</span>
          <small>{nomeDoenca} · {num(totalManchete, 0)} {res?.em_consolidacao ? "casos estimados" : "casos"} · {periodo}{res ? ` · ${qtdManchete} ${qtdManchete === 1 ? "município" : "municípios"}` : ""}</small>
        </section>
        {semDados > 0 && <p class="aviso-cobertura">{semDados} {semDados === 1 ? "município selecionado não tem" : "municípios selecionados não têm"} dados nesta semana.</p>}
        <p class="sub"><strong>Em consolidação.</strong> Destacamos as oito semanas mais recentes da base porque ainda podem receber notificações atrasadas e ter as estimativas revisadas. O InfoDengue também pode atualizar semanas anteriores.</p>
        <section class="arbo-mun">
          <div class="cab"><h2>{nomeMun}</h2>{detalhe && ids.length > 1 && <button onClick={voltarConjunto}>Ver {nomeTerritorio}</button>}</div>
          <p class="sub">{!unico ? `${num(res?.total_est, 0)} ${res?.em_consolidacao ? "estimados" : "casos"} no conjunto selecionado` : m ? (res.em_consolidacao ? `${num(m.inc)} por 100 mil · ${num(m.est, 0)} estimados · ${num(m.casos, 0)} notificados até agora · ${num(m.pop, 0)} habitantes` : `${num(m.inc)} por 100 mil · ${num(m.est, 0)} casos · ${num(m.pop, 0)} habitantes`) : "Sem dados neste período."}</p>
        </section>
        {dia && municipio && <Epi dia={dia} expandida={expandida} municipio={municipio} doenca={doenca} nome={nomeMun} />}
        {doenca === "todas" && dia && municipio && <Multiplos dia={dia} municipio={municipio} />}
        {ids.length > 1 && <details class="ranking" open><summary>Maiores incidências (20 mil habitantes ou mais)</summary>
          <ol>{(res?.ranking ?? []).map((r: any) => <li key={r.id}><button class={r.id === municipio ? "ativo" : ""} onClick={() => escolher(r.id)}><span>{r.nome}</span><b>{num(r.inc)}</b><small>{num(r.est, 0)} casos</small></button></li>)}</ol>
        </details>}
      </aside>
    </div>
  );
}
