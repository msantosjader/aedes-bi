import type { ComponentChildren } from "preact";
import { BotaoTema } from "./BotaoTema";

const CONTATO = "jms2@cesar.school";

/** Rodapé comum da página inicial e da tela de entrada. */
export function Rodape() {
  return <footer class="rodape-pub" id="contato">
    <div><b>Aedes BI</b><span>Vigilância do <em>Aedes aegypti</em> com ovitrampas, EDLs e contexto do território.</span><span class="fase">MVP em validação · Recife</span></div>
    <div><b>Projeto</b><span>Projeto acadêmico da CESAR School, desenvolvido com a Vigilância Ambiental do Recife.</span></div>
    <div><b>Contato</b><a href={`mailto:${CONTATO}`}>{CONTATO}</a></div>
    <small>© 2026 Aedes BI · Grupo 2, Projetos 2, CESAR School</small>
  </footer>;
}

/** Barra do topo das páginas públicas: marca leva ao Início, links da página e tema. */
export function TopoPublico({ children }: { children?: ComponentChildren }) {
  return <header class="inicio-topo">
    <a class="login-marca" href="/" aria-label="Aedes BI, início"><img src="/logo-simbolo.png" alt="" width="34" height="43" /><strong>Aedes <span>BI</span></strong></a>
    <nav aria-label="Seções">{children}<BotaoTema /></nav>
  </header>;
}
