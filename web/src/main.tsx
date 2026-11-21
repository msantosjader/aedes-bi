import { render } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useRef, useState } from "preact/hooks";
import { alternarTema, useTema } from "./tema";
import "./style.css";

const Mapa = lazy(() => import("./Mapa"));
const VisaoGeral = lazy(() => import("./VisaoGeral"));
const Arboviroses = lazy(() => import("./Arboviroses"));
const Importar = lazy(() => import("./Importar"));
const Dados = lazy(() => import("./Dados"));
const Arquivos = lazy(() => import("./Arquivos"));
const Processamento = lazy(() => import("./Processamento"));
const Qualidade = lazy(() => import("./Qualidade"));

const ANALISE = [["visao", "Visão geral"], ["chuva", "Chuva"], ["temperatura", "Temperatura"], ["abastecimento", "Abastecimento"], ["infodengue", "InfoDengue"]] as const;
const PAINEIS = ANALISE.slice(1);
const ADMIN = [["importar", "Importar", Importar], ["dados", "Dados", Dados], ["arquivos", "Arquivos", Arquivos], ["processamento", "Processamento", Processamento], ["qualidade", "Qualidade", Qualidade]] as const;
const CAMADAS = ["chuva", "temperatura", "abastecimento"];
const VALIDAS: string[] = [...ANALISE.map((a) => a[0]), ...ADMIN.map((a) => a[0])];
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
  visao: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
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
const Icone = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>;

function App() {
  const [aba, setAba] = useState(lerAba);
  const [recolhido, setRecolhido] = useState(() => { try { return localStorage.getItem(CHAVE_MENU) === "recolhido"; } catch { return false; } });
  const [gaveta, setGaveta] = useState(false);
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
  const atual = [...ANALISE, ...ADMIN].find((a) => a[0] === aba)?.[1] ?? "Visão geral";
  const Item = ({ k, n, classe = "" }: { k: string; n: string; classe?: string }) => (
    <a href={`#${k}`} class={`${classe}${k === aba ? " ativa" : ""}`} title={recolhido ? n : undefined} aria-current={k === aba ? "page" : undefined}>
      <Icone d={ICONES[k]} /><span class="rotulo">{n}</span>
    </a>
  );
  const Tela = ADMIN.find((a) => a[0] === aba)?.[2] as any;
  return (
    <div class={`app${recolhido ? " recolhido" : ""}${gaveta ? " gaveta" : ""}`}>
      <aside class="lateral" aria-label="Menu principal">
        <div class="lateral-topo">
          <a class="marca" href="#visao" aria-label="Aedes BI, início"><img src="/logo-simbolo.png" alt="" width="30" height="38" /><strong class="rotulo">Aedes <span>BI</span></strong></a>
          <button ref={fechar} class="lateral-fechar" aria-label="Fechar menu" onClick={() => { setGaveta(false); abrir.current?.focus(); }}><Icone d="M6 6l12 12M18 6L6 18" /></button>
        </div>
        <div class="lateral-itens">
          <nav aria-label="Análises">
            <Item k="visao" n="Visão geral" classe="menu-pai" />
            <div class="menu-sub" role="group" aria-label="Painéis da Visão geral">{PAINEIS.map(([k, n]) => <Item key={k} k={k} n={n} />)}</div>
          </nav>
          <nav aria-label="Administração">
            <h2 class="lateral-secao"><span class="rotulo">Administração</span></h2>
            {ADMIN.map(([k, n]) => <Item key={k} k={k} n={n} />)}
          </nav>
        </div>
        <div class="lateral-base">
          <BotaoTema />
          <span class="local rotulo">Recife, PE</span>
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
        <main class="conteudo" tabIndex={0} aria-label="Conteúdo da aba">
          <Suspense fallback={<p class="vazio">Carregando…</p>}>
            {CAMADAS.includes(aba) ? <Mapa camada={aba as any} /> : aba === "visao" ? <VisaoGeral /> : aba === "infodengue" ? <Arboviroses /> : <Tela />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
