import { useEffect, useState } from "preact/hooks";
import { entrarComoVisitante, estadoVisitante } from "./acesso";

const CONTATO = "jms2@cesar.school";
const SITE = "https://sites.google.com/cesar.school/aedes-bi";

const PASSOS = [
  { img: "cel-rota", t: "Campo", x: "O agente registra a visita no celular, mesmo sem internet.", cel: true },
  { img: "laboratorio", t: "Laboratório", x: "O técnico lança a contagem de ovos direto na fila de palhetas." },
  { img: "barra", t: "Painel do ciclo", x: "O gestor acompanha cada registro na hora, por distrito ou por agente." },
  { img: "ficha", t: "Decisão", x: "Ao encerrar o ciclo, indicadores e mapas mostram onde agir primeiro." },
];

const VISOES = [
  { img: "malha", t: "Malha de 500 m", x: "Onde está o foco." },
  { img: "distritos", t: "Distritos sanitários", x: "Qual gestão responde." },
  { img: "bairros", t: "Bairros", x: "Os 94 bairros da cidade." },
];

const FONTES = [
  { t: "Ovitrampas e EDLs da GEVACZ", c: "#0f8a6a" },
  { t: "Chuva da APAC", c: "#2f7fd6" },
  { t: "Previsão do tempo", c: "#7a5bd6" },
  { t: "Calendário de abastecimento da Compesa", c: "#e08a1e" },
  { t: "Casos do InfoDengue", c: "#c8433c" },
];

const Img = ({ n, alt, cls }: { n: string; alt: string; cls?: string }) => <img class={cls} src={`/inicio/${n}.webp`} alt={alt} loading="lazy" />;

/** Página de quem chega sem login: o que é o Aedes BI e como entrar. Quem já tem sessão vai direto ao sistema. */
export function Inicio({ onEntrou }: { onEntrou: () => void }) {
  const [visitante, setVisitante] = useState(false), [ocupado, setOcupado] = useState(false), [erro, setErro] = useState("");
  useEffect(() => { estadoVisitante().then((x) => setVisitante(x.ativo)).catch(() => setVisitante(false)); }, []);
  const visitar = async () => { setErro(""); setOcupado(true); try { await entrarComoVisitante(); onEntrou(); } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); } };
  const botoes = <div class="inicio-botoes">
    <a class="botao primario" href="/entrar">Entrar</a>
    {visitante && <button type="button" disabled={ocupado} onClick={visitar}>{ocupado ? "Abrindo…" : "Acessar como visitante"}</button>}
    {erro && <p class="alerta" role="alert">{erro}</p>}
  </div>;
  return <div class="inicio">
    <header class="inicio-topo">
      <div class="login-marca"><img src="/logo-simbolo.png" alt="" width="34" height="43" /><strong>Aedes <span>BI</span></strong></div>
      <nav aria-label="Seções"><a href="#como-funciona">Como funciona</a><a href="#visoes">Visões</a><a href="#contato">Contato</a><a class="botao primario" href="/entrar">Entrar</a></nav>
    </header>
    <section class="inicio-hero">
      <div>
        <h1>Inteligência de dados para a vigilância do <em>Aedes aegypti</em>.</h1>
        <p>Da coleta das ovitrampas à decisão de onde agir, em um só sistema: campo, laboratório, painel do ciclo e resultado oficial, sem planilhas soltas.</p>
        {botoes}
        {visitante && <small class="inicio-nota">Visitante: dados fictícios no ciclo em andamento, só para visualização no painel.</small>}
      </div>
      <Img n="inicio-topo" alt="Tela inicial do Aedes BI: ciclo em andamento, IDO do último ciclo e bairros onde agir primeiro." cls="inicio-print" />
    </section>
    <section class="inicio-secao" id="como-funciona">
      <h2>Do campo à decisão</h2>
      <ol class="inicio-passos">{PASSOS.map((p, i) => <li key={p.t}><Img n={p.img} alt={`${p.t}: ${p.x}`} cls={p.cel ? "cel" : ""} /><b>{i + 1}. {p.t}</b><span>{p.x}</span></li>)}</ol>
    </section>
    <section class="inicio-secao" id="visoes">
      <h2>O mesmo índice em três recortes</h2>
      <p class="inicio-sub">IDO, ovos por armadilha positiva, com classes fixas entre ciclos para comparar com segurança.</p>
      <div class="inicio-visoes">{VISOES.map((v) => <figure key={v.t}><Img n={v.img} alt={`Mapa de IDO por ${v.t.toLowerCase()}.`} /><figcaption><b>{v.t}</b> {v.x}</figcaption></figure>)}</div>
    </section>
    <section class="inicio-secao inicio-dupla">
      <div>
        <h2>Contexto que entra sozinho</h2>
        <p class="inicio-sub">Todo dia o sistema busca as fontes externas e as coloca no mesmo mapa das armadilhas.</p>
        <ul class="login-fontes">{FONTES.map((f) => <li key={f.t}><i style={{ background: f.c }} />{f.t}</li>)}</ul>
      </div>
      <Img n="clima" alt="Clima e água no período: chuva acumulada, temperatura média e água programada." cls="inicio-print" />
    </section>
    <section class="inicio-secao inicio-dupla">
      <Img n="painel-mapa" alt="Painel do ciclo: mapa com a fase de cada palheta e andamento por distrito sanitário." cls="inicio-print" />
      <div>
        <h2>O ciclo acontecendo, não só o resultado</h2>
        <p class="inicio-sub">Cada palheta aparece no mapa pela fase em que está. Ao encerrar o ciclo, o resultado oficial é publicado e pode ser exportado no modelo de planilha que a equipe já usa.</p>
        {botoes}
      </div>
    </section>
    <footer class="inicio-rodape" id="contato">
      <div><b>Aedes BI</b><span>Projeto do Grupo 2, CESAR School, validado com dados da GEVACZ, Prefeitura do Recife.</span></div>
      <div><b>Contato</b><a href={`mailto:${CONTATO}`}>{CONTATO}</a></div>
      <div><b>Site do projeto</b><a href={SITE} target="_blank" rel="noopener">sites.google.com/cesar.school/aedes-bi</a></div>
    </footer>
  </div>;
}
