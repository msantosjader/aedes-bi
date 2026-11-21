import { render } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useState } from "preact/hooks";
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

function App() {
  const [aba, setAba] = useState(lerAba);
  useEffect(() => {
    const f = () => setAba(lerAba());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  useEffect(() => {
    const fechar = (e: Event) => document.querySelectorAll<HTMLDetailsElement>(".menu-admin[open]").forEach((m) => {
      if (e.type === "keydown" ? (e as KeyboardEvent).key === "Escape" : !m.contains(e.target as Node)) m.open = false;
    });
    addEventListener("click", fechar);
    addEventListener("keydown", fechar);
    return () => { removeEventListener("click", fechar); removeEventListener("keydown", fechar); };
  }, []);
  const admin = ADMIN.find((a) => a[0] === aba);
  const painel = PAINEIS.find((a) => a[0] === aba);
  const Tela = admin?.[2] as any;
  return (
    <div class="app">
      <header class="topo">
        <a class="marca" href="#visao" aria-label="Aedes BI, início"><img src="/logo-simbolo.png" alt="" width="30" height="38" /><strong>Aedes <span>BI</span></strong></a>
        <span class="local">Recife, PE</span>
        <nav aria-label="Análises">
          <details class={`menu-admin menu-analise${admin ? "" : " ativa"}`} key={aba}>
            <summary>{painel ? <span class="trilha"><small>Visão geral ›</small> {painel[1]}</span> : "Visão geral"}</summary>
            <div>
              <a class={`menu-pai${aba === "visao" ? " ativa" : ""}`} href="#visao" aria-current={aba === "visao" ? "page" : undefined}>Visão geral</a>
              <div class="menu-sub" role="group" aria-label="Painéis da Visão geral">
                {PAINEIS.map(([k, n]) => <a key={k} href={`#${k}`} class={k === aba ? "ativa" : ""} aria-current={k === aba ? "page" : undefined}>{n}</a>)}
              </div>
            </div>
          </details>
        </nav>
        <BotaoTema />
        <details class={`menu-admin${admin ? " ativa" : ""}`} key={aba}>
          <summary>{admin ? admin[1] : "Administração"}</summary>
          <div>{ADMIN.map(([k, n]) => <a key={k} href={`#${k}`} class={k === aba ? "ativa" : ""} aria-current={k === aba ? "page" : undefined}>{n}</a>)}</div>
        </details>
      </header>
      <main class="conteudo" tabIndex={0} aria-label="Conteúdo da aba">
        <Suspense fallback={<p class="vazio">Carregando…</p>}>
          {CAMADAS.includes(aba) ? <Mapa camada={aba as any} /> : aba === "visao" ? <VisaoGeral /> : aba === "infodengue" ? <Arboviroses /> : <Tela />}
        </Suspense>
      </main>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
