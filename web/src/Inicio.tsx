import { Rodape, TopoPublico } from "./Rodape";

const CONTATO = "mailto:jms2@cesar.school";

const PROBLEMAS = [
  { t: "Planilhas por ciclo", x: "A contagem é consolidada em planilhas, ciclo a ciclo, e um erro de digitação pode entrar na soma." },
  { t: "Andamento difícil de ver", x: "Durante as semanas de campo e laboratório, é difícil saber o que já foi feito, e onde." },
  { t: "Contexto espalhado", x: "Chuva, falta de água e casos ficam em outros sistemas, fora do mapa das armadilhas." },
];

const CELULAR = [
  { img: "cel-rota", t: "A rota do dia", x: "O que falta visitar, com a distância de onde o agente está." },
  { img: "cel-ovt", t: "O registro", x: "Histórico de ovos da armadilha e a situação da visita na mesma tela." },
  { img: "cel-mapa", t: "O mapa", x: "Os pontos da rota no mapa, com o que já foi feito." },
];

const LABORATORIO = [
  { img: "lab-recebimento", t: "Recebe", x: "A palheta chega do campo e entra na fila do laboratório." },
  { img: "laboratorio", t: "Conta", x: "O técnico lança a contagem de ovos direto na fila." },
  { img: "lab-conferencia", t: "Confere", x: "A contagem é revisada. Devolver exige motivo." },
];

const VISOES = [
  { img: "malha", t: "Malha de 500 m", x: "Onde está o foco." },
  { img: "distritos", t: "Distritos sanitários", x: "Qual gestão responde." },
  { img: "bairros", t: "Bairros", x: "Os 94 bairros da cidade." },
];

const FONTES = [
  { t: "Chuva e temperatura", c: "#2f7fd6" },
  { t: "Previsão do tempo", c: "#7a5bd6" },
  { t: "Abastecimento de água", c: "#e08a1e" },
  { t: "Casos notificados", c: "#c8433c" },
];

const MUDA = [
  ["O resultado aparece quando o ciclo termina.", "O andamento aparece durante o ciclo, a cada registro."],
  ["A planilha é montada à mão depois do campo.", "O campo e o laboratório registram direto no sistema."],
  ["Chuva, água e casos ficam em outros lugares.", "O contexto entra sozinho, no mesmo mapa."],
  ["O resultado fica em planilhas.", "A planilha continua: a exportação segue o modelo da equipe."],
];

const Img = ({ n, alt, cls }: { n: string; alt: string; cls?: string }) => <img class={cls} src={`/inicio/${n}.webp`} alt={alt} loading="lazy" />;

/** Página de quem chega sem login: o pitch do Aedes BI para a vigilância do Recife e o caminho para entrar. */
export function Inicio() {
  const botoes = <div class="inicio-botoes">
    <a class="botao primario" href="/entrar">Acessar a plataforma</a>
    <a class="botao" href="#como-funciona">Como funciona</a>
  </div>;
  return <div class="inicio">
    <TopoPublico><a href="#problema">O problema</a><a href="#como-funciona">Como funciona</a><a href="#o-que-muda">A proposta</a><a href={CONTATO}>Contato</a><a class="botao primario" href="/entrar">Entrar</a></TopoPublico>
    <section class="inicio-hero">
      <div>
        <p class="fase">MVP em validação · Recife</p>
        <h1>Inteligência de dados para a vigilância do <em>Aedes aegypti</em>.</h1>
        <p>Do celular do agente ao mapa do gestor: a vigilância do mosquito acompanhada durante o ciclo, e não só depois dele.</p>
        {botoes}
      </div>
      <Img n="inicio-topo" alt="Tela inicial do Aedes BI: ciclo em andamento, IDO do último ciclo e bairros onde agir primeiro." cls="inicio-print" />
    </section>

    <section class="inicio-secao" id="problema">
      <p class="inicio-kicker">O problema</p>
      <h2>O resultado do ciclo só fica claro depois que ele termina.</h2>
      <p class="inicio-sub">Cada ciclo de ovitrampas passa pelo campo, pelo laboratório e pela gestão, e cada etapa fica num lugar diferente.</p>
      <div class="inicio-cartoes">{PROBLEMAS.map((p) => <div key={p.t}><b>{p.t}</b><span>{p.x}</span></div>)}</div>
    </section>

    <section class="inicio-secao" id="como-funciona">
      <div class="inicio-dupla">
        <div>
          <p class="inicio-kicker">1 · No campo</p>
          <h2>O agente registra a visita no celular, mesmo sem internet.</h2>
          <p class="inicio-sub">O app de campo abre na rota do agente. Sem sinal, o registro fica guardado no aparelho e é enviado sozinho quando a conexão volta.</p>
          <ul class="inicio-lista">
            <li>Selos para a palheta a recuperar e para o ponto reincidente.</li>
            <li>Visita fora da rota permitida, com aviso.</li>
            <li>Estações disseminadoras na mesma rota.</li>
          </ul>
        </div>
        <div class="inicio-cels">{CELULAR.map((c) => <figure key={c.img}><Img n={c.img} alt={`${c.t}: ${c.x}`} /><figcaption><b>{c.t}.</b> {c.x}</figcaption></figure>)}</div>
      </div>
    </section>

    <section class="inicio-secao">
      <p class="inicio-kicker">2 · No laboratório</p>
      <h2>Cada palheta é recebida, contada e conferida.</h2>
      <p class="inicio-sub">Cada etapa fica registrada: quem recebeu, quem contou, quem conferiu e quando.</p>
      <ol class="inicio-lab">{LABORATORIO.map((l, i) => <li key={l.img}><Img n={l.img} alt={`${l.t}: ${l.x}`} /><b>{i + 1}. {l.t}</b><span>{l.x}</span></li>)}</ol>
    </section>

    <section class="inicio-secao inicio-dupla">
      <Img n="painel-mapa" alt="Painel do ciclo: mapa com a fase de cada palheta e andamento por distrito sanitário." cls="inicio-print" />
      <div>
        <p class="inicio-kicker">3 · Na gestão</p>
        <h2>O gestor vê o ciclo acontecendo.</h2>
        <p class="inicio-sub">Cada palheta aparece no mapa pela fase em que está, por distrito ou por agente. O painel atualiza a cada registro do campo e do laboratório.</p>
      </div>
    </section>

    <section class="inicio-secao" id="visoes">
      <p class="inicio-kicker">4 · Na decisão</p>
      <h2>Ao fechar o ciclo, onde agir primeiro.</h2>
      <p class="inicio-sub">O IDO, ovos por armadilha positiva, em três recortes e com classes fixas entre ciclos para comparar com segurança.</p>
      <div class="inicio-visoes">{VISOES.map((v) => <figure key={v.t}><Img n={v.img} alt={`Mapa de IDO por ${v.t.toLowerCase()}.`} /><figcaption><b>{v.t}</b> {v.x}</figcaption></figure>)}</div>
    </section>

    <section class="inicio-secao inicio-dupla">
      <div>
        <p class="inicio-kicker">Contexto</p>
        <h2>Chuva, água e casos no mesmo mapa.</h2>
        <p class="inicio-sub">Todo dia o sistema atualiza o contexto e o coloca ao lado das armadilhas.</p>
        <ul class="login-fontes">{FONTES.map((f) => <li key={f.t}><i style={{ background: f.c }} />{f.t}</li>)}</ul>
      </div>
      <Img n="clima" alt="Clima e água no período: chuva acumulada, temperatura média e água programada." cls="inicio-print" />
    </section>

    <section class="inicio-secao" id="o-que-muda">
      <p class="inicio-kicker">A proposta</p>
      <h2>Da planilha no fim do ciclo para uma visão única, durante ele.</h2>
      <div class="inicio-muda" role="table" aria-label="Hoje e com o Aedes BI">
        <div role="row" class="muda-cab"><span role="columnheader">Hoje</span><span role="columnheader">Com o Aedes BI</span></div>
        {MUDA.map(([a, d]) => <div role="row" key={a}><span role="cell">{a}</span><span role="cell">{d}</span></div>)}
      </div>
      <div class="inicio-botoes inicio-fim">
        <a class="botao primario" href="/entrar">Acessar a plataforma</a>
        <a class="botao" href={CONTATO}>Falar com o projeto</a>
      </div>
    </section>
    <Rodape />
  </div>;
}
