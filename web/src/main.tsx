import { render } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, inicioSemana, type MetaAnalise } from "./api";
import { definirDia } from "./estado";
import LinhaTempo from "./LinhaTempo";
import SeletorTerritorio from "./SeletorTerritorio";
import { consultaTerritorio, useMunicipios, useTerritorio, type FonteCobertura } from "./territorio";
import { alternarTema, useTema } from "./tema";
import "./style.css";

const Mapa = lazy(() => import("./Mapa"));
const VisaoGeral = lazy(() => import("./VisaoGeral"));
const Ovitrampas = lazy(() => import("./Ovitrampas"));
const Operacao = lazy(() => import("./Operacao"));
const Edls = lazy(() => import("./Edls"));
const Arboviroses = lazy(() => import("./Arboviroses"));
const Administracao = lazy(() => import("./Administracao"));
const Importar = lazy(() => import("./Importar"));
const Dados = lazy(() => import("./Dados"));
const Arquivos = lazy(() => import("./Arquivos"));
const Processamento = lazy(() => import("./Processamento"));
const Qualidade = lazy(() => import("./Qualidade"));

const ANALISE = [["visao", "Visão geral"], ["ovitrampas", "Ovitrampas"], ["operacao", "Operação"], ["edls", "EDLs"], ["chuva", "Chuva"], ["temperatura", "Temperatura"], ["abastecimento", "Abastecimento"], ["infodengue", "InfoDengue"]] as const;
const PAINEIS = ANALISE.slice(1);
const ADMIN = [["importar", "Importar", Importar], ["dados", "Dados", Dados], ["arquivos", "Arquivos", Arquivos], ["processamento", "Processamento", Processamento], ["qualidade", "Qualidade", Qualidade]] as const;
const CAMADAS = ["chuva", "temperatura", "abastecimento"];
const VALIDAS: string[] = [...ANALISE.map((a) => a[0]), "administracao", ...ADMIN.map((a) => a[0])];
const lerAba = () => {
  const h = location.hash.slice(1) === "arboviroses" ? "infodengue" : location.hash.slice(1);
  return VALIDAS.includes(h) ? h : "visao";
};

function BotaoTema() {
  const tema = useTema();
  const proximo = tema === "escuro" ? "claro" : "escuro";
  return (
    <button class="botao-tema" aria-label={`Ativar modo ${proximo}`} title={`Ativar modo ${proximo}`} onClick={alternarTema}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        {tema === "escuro" ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}
      </svg>
    </button>
  );
}

const ICONES: Record<string, string> = {
  administracao: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  visao: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  ovitrampas: "M7 9h10l-1 11H8zM5 9h14M10 9V6a2 2 0 0 1 4 0v3M10 14h4",
  operacao: "M4 6h10M18 6h2M4 12h3M11 12h9M4 18h12M20 18h0M14 4v4M7 10v4M16 16v4",
  edls: "M12 3l9 9-9 9-9-9zM12 8v8M8 12h8",
  chuva: "M7 16a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.6 1.5A3.5 3.5 0 0 1 17 16M9 19l-1 2M13 18l-1 3M17 19l-1 2",
  temperatura: "M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z",
  abastecimento: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  infodengue: "M3 12h4l3-8 4 16 3-8h4",
  importar: "M12 4v11M7 10l5 5 5-5M4 20h16",
  dados: "M4 5h16v14H4zM4 10h16M10 10v9",
  arquivos: "M3 7h6l2 2h10v10H3z",
  processamento: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  qualidade: "M12 3l8 3v6c0 4.5-3.2 7.5-8 9-4.8-1.5-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5",
};
const CHAVE_MENU = "aedes.menu";
const CHAVE_PAINEIS = "aedes.menu.paineis";
const Icone = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>;

function App() {
  const [aba, setAba] = useState(lerAba);
  const [meta, setMeta] = useState<MetaAnalise | null>(null);
  const [erroMeta, setErroMeta] = useState("");
  const [recolhido, setRecolhido] = useState(() => { try { return localStorage.getItem(CHAVE_MENU) === "recolhido"; } catch { return false; } });
  const [gaveta, setGaveta] = useState(false);
  const [paineisAbertos, setPaineisAbertos] = useState(() => { try { return localStorage.getItem(CHAVE_PAINEIS) !== "fechado"; } catch { return true; } });
  const abrir = useRef<HTMLButtonElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const f = () => { setAba(lerAba()); setGaveta(false); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  useEffect(() => {
    if (!gaveta) return;
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setGaveta(false); abrir.current?.focus(); } };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, [gaveta]);
  const alternar = () => setRecolhido((r) => {
    try { localStorage.setItem(CHAVE_MENU, r ? "expandido" : "recolhido"); } catch { /* preferência opcional */ }
    return !r;
  });
  const alternarPaineis = () => setPaineisAbertos((v) => {
    try { localStorage.setItem(CHAVE_PAINEIS, v ? "fechado" : "aberto"); } catch { /* preferência opcional */ }
    return !v;
  });
  const secaoAdmin = ADMIN.find((a) => a[0] === aba);
  const emPainel = PAINEIS.some((a) => a[0] === aba);
  const comLinhaTempo = emPainel && aba !== "ovitrampas" && aba !== "operacao" && aba !== "edls";
  const infodengue = aba === "infodengue";
  const compesa = aba === "abastecimento";
  const [territorio, setTerritorio] = useTerritorio();
  const municipios = useMunicipios();
  const consulta = consultaTerritorio(territorio);
  const cobertura: Record<string, FonteCobertura> = { chuva: "chuvas", temperatura: "clima", abastecimento: "compesa", infodengue: "infodengue" };
  useEffect(() => {
    if (!comLinhaTempo) return;
    let vivo = true;
    api<MetaAnalise>(`/api/v1/meta?${consulta}`).then((dados) => {
      if (!vivo) return;
      setMeta(dados);
      setErroMeta("");
      definirDia((dia) => dia || dados.hoje);
    }).catch((e) => { if (vivo) setErroMeta(e.message); });
    return () => { vivo = false; };
  }, [comLinhaTempo, consulta]);
  const semanaAtiva = meta && (meta.infodengue_ultima_semana ?? inicioSemana(meta.hoje));
  const max = infodengue ? semanaAtiva : meta?.max;
  const min = infodengue ? meta?.infodengue_inicio ?? semanaAtiva : meta?.min;
  const atual = aba === "administracao" ? "Administração" : [...ANALISE, ...ADMIN].find((a) => a[0] === aba)?.[1] ?? "Visão geral";
  const item = (k: string, n: string, classe = "", ativo = k === aba) => (
    <a key={k} href={`#${k}`} class={`${classe}${ativo ? " ativa" : ""}`} title={recolhido ? n : undefined} aria-current={k === aba ? "page" : undefined}>
      <Icone d={ICONES[k]} /><span class="rotulo">{n}</span>
    </a>
  );
  const Tela = secaoAdmin?.[2] as any;
  return (
    <div class={`app${recolhido ? " recolhido" : ""}${gaveta ? " gaveta" : ""}`}>
      <aside class="lateral" aria-label="Menu principal">
        <div class="lateral-topo">
          <a class="marca" href="#visao" aria-label="Aedes BI, início"><img src="/logo-simbolo.png" alt="" width="30" height="38" /><strong class="rotulo">Aedes <span>BI</span></strong></a>
          <button ref={fechar} class="lateral-fechar" aria-label="Fechar menu" onClick={() => { setGaveta(false); abrir.current?.focus(); }}><Icone d="M6 6l12 12M18 6L6 18" /></button>
        </div>
        <nav class="lateral-itens" aria-label="Análises">
          <div class="menu-linha">
            {item("visao", "Visão geral", `menu-pai${emPainel && !paineisAbertos ? " indireto" : ""}`, aba === "visao" || (emPainel && !paineisAbertos))}
            <button class="menu-grupo" aria-expanded={paineisAbertos} aria-controls="menu-paineis" aria-label={paineisAbertos ? "Recolher painéis" : "Mostrar painéis"} title={paineisAbertos ? "Recolher painéis" : "Mostrar painéis"} onClick={alternarPaineis}><Icone d={paineisAbertos ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></button>
          </div>
          <div id="menu-paineis" class={`menu-sub${paineisAbertos ? "" : " fechado"}`} role="group" aria-label="Painéis da Visão geral">{PAINEIS.map(([k, n]) => item(k, n))}</div>
        </nav>
        <nav class="lateral-admin" aria-label="Administração">{item("administracao", "Administração", "", aba === "administracao" || !!secaoAdmin)}</nav>
        <div class="lateral-base">
          <BotaoTema />
          <span class="local rotulo">Pernambuco</span>
          <button class="lateral-alternar" aria-expanded={!recolhido} aria-label={recolhido ? "Expandir menu" : "Recolher menu"} title={recolhido ? "Expandir menu" : "Recolher menu"} onClick={alternar}><Icone d={recolhido ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} /></button>
        </div>
      </aside>
      {gaveta && <button class="lateral-fundo" aria-label="Fechar menu" tabIndex={-1} onClick={() => setGaveta(false)} />}
      <div class="principal">
        <header class="barra-celular">
          <button ref={abrir} class="menu-botao" aria-label="Abrir menu" aria-expanded={gaveta} onClick={() => setGaveta(true)}><Icone d="M4 7h16M4 12h16M4 17h16" /></button>
          <img src="/logo-simbolo.png" alt="" width="24" height="30" />
          <strong>{atual}</strong>
        </header>
        <main class={`conteudo${comLinhaTempo && meta ? " com-linha-tempo" : ""}`} tabIndex={0} aria-label="Conteúdo da aba">
          {secaoAdmin && <nav class="admin-abas" aria-label="Seções da Administração">
            <a class="admin-voltar" href="#administracao"><span aria-hidden="true">‹</span> Administração</a>
            {ADMIN.map(([k, n]) => <a key={k} href={`#${k}`} class={k === aba ? "ativa" : ""} aria-current={k === aba ? "page" : undefined}>{n}</a>)}
          </nav>}
          {comLinhaTempo && meta && min && max && <LinhaTempo min={min} hoje={infodengue ? max : meta.hoje} max={max}
            passo={infodengue ? 7 : 1} provisorioDesde={infodengue ? meta.infodengue_consolidacao_desde ?? undefined : undefined}
            previsaoDesde={infodengue || compesa ? null : meta.previsao_desde}
            pendencias={compesa ? meta.compesa_pendencias : undefined}
            rotulos={infodengue ? { consolidado: "semanas anteriores", provisorio: "em consolidação" } : compesa ? null : undefined}
            antes={<SeletorTerritorio valor={territorio} onChange={setTerritorio} municipios={municipios} cobertura={cobertura[aba]} />} />}
          {comLinhaTempo && !meta && erroMeta && <p class="alerta" role="alert">{erroMeta}</p>}
          <Suspense fallback={<p class="vazio">Carregando…</p>}>
            {CAMADAS.includes(aba) ? <Mapa camada={aba as any} meta={meta} /> : aba === "visao" ? <VisaoGeral /> : aba === "ovitrampas" ? <Ovitrampas /> : aba === "operacao" ? <Operacao /> : aba === "edls" ? <Edls /> : aba === "administracao" ? <Administracao /> : aba === "infodengue" ? <Arboviroses meta={meta} /> : <Tela />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
