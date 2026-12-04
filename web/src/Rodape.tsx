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
