import { render } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useState } from "preact/hooks";
import "./style.css";

const Mapa = lazy(() => import("./Mapa"));
const Importar = lazy(() => import("./Importar"));
const Dados = lazy(() => import("./Dados"));
const Arquivos = lazy(() => import("./Arquivos"));
const Processamento = lazy(() => import("./Processamento"));

const ABAS = { mapa: ["Mapa", Mapa], importar: ["Importar", Importar], dados: ["Dados", Dados], arquivos: ["Arquivos", Arquivos], processamento: ["Processamento", Processamento] } as const;
type Aba = keyof typeof ABAS;
const lerAba = (): Aba => {
  const h = location.hash.slice(1);
  return h in ABAS ? (h as Aba) : "mapa";
};

function App() {
  const [aba, setAba] = useState<Aba>(lerAba);
  useEffect(() => {
    const f = () => setAba(lerAba());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const Tela = ABAS[aba][1] as any;
  return (
    <div class="app">
      <header class="topo">
        <a class="marca" href="#mapa" aria-label="Aedes BI, início"><img src="/logo-simbolo.png" alt="" width="30" height="38" /><strong>Aedes <span>BI</span></strong></a>
        <span class="local">Recife, PE</span>
        <nav aria-label="Seções">
          {(Object.keys(ABAS) as Aba[]).map((k) => (
            <a key={k} href={`#${k}`} class={k === aba ? "ativa" : ""} aria-current={k === aba ? "page" : undefined}>{ABAS[k][0]}</a>
          ))}
        </nav>
      </header>
      <main class="conteudo">
        <Suspense fallback={<p class="vazio">Carregando…</p>}><Tela /></Suspense>
      </main>
    </div>
  );
}

render(<App />, document.getElementById("app")!);
