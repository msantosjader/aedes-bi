import { AjudaLink } from "./Dica";

const TEMAS = [
  ["Chuva", "Acumulado antes e durante cada ciclo"],
  ["Temperatura", "Média antes e durante cada ciclo"],
  ["Falta d'água", "Calendário programado da Compesa"],
  ["Estações disseminadoras de larvicida", "Proximidade das ovitrampas em raios de 100 a 500 m"],
];

// Resultado da execução de 23/11/2026 em docs/metodologia-relacoes.md.
const RESULTADOS_EDL = [
  [100, "+13,7", "−5,4 a +32,7"],
  [200, "+10,4", "−6,0 a +27,0"],
  [300, "+14,1", "−5,1 a +32,2"],
  [400, "+12,8", "−9,5 a +30,9"],
  [500, "+20,2", "−6,4 a +40,2"],
];

export default function Relacoes() {
  return <div class="pagina vigilancia relacoes">
    <header class="vig-topo"><div><h1>Relações com a contagem de ovos<AjudaLink /></h1><p class="vig-sub">Estudos exploratórios de Recife.</p></div></header>
    <ul class="rel-estudo">{TEMAS.map(([n, d]) => <li class="cartao" key={n}><span>Em estudo</span><h2>{n}</h2><small>{d}</small></li>)}</ul>
    <section class="cartao rel-resultado" aria-labelledby="rel-edl-titulo">
      <h2 id="rel-edl-titulo">Proximidade de EDLs e ovos nas ovitrampas</h2>
      <p><strong>Em nenhum dos cinco raios ficou claro se as ovitrampas perto das EDLs tinham mais ou menos ovos.</strong></p>
      <p class="vig-sub">Recife · 138.675 palhetas examinadas · 60 ciclos de 2024 a 2026. Comparamos ovitrampas do mesmo bairro e ciclo, dentro e fora de cada raio.</p>
      <div class="rolavel" tabIndex={0} role="region" aria-label="Resultados por raio">
        <table>
          <caption class="sr-only">Diferença ajustada em ovos por palheta por raio</caption>
          <thead><tr><th scope="col">Raio</th><th scope="col" class="n">Diferença em ovos por palheta</th><th scope="col" class="n">Faixa de incerteza</th></tr></thead>
          <tbody>{RESULTADOS_EDL.map(([raio, diferenca, intervalo]) => <tr key={raio}>
            <th scope="row">{raio} m</th><td class="n">{diferenca}</td><td class="n">{intervalo}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>A 100 m, a melhor estimativa foi de 13,7 ovos a mais por palheta perto dos pontos cadastrados. A faixa vai de cerca de 5 ovos a menos a 33 a mais. Em todos os raios, os dados também são compatíveis com nenhuma diferença.</p>
      <p>Mais ovos indicariam maior postura. As EDLs podem ter sido instaladas em áreas que já tinham mais ovos, e a contagem por palheta não diz quantos mosquitos chegaram à fase adulta.</p>
      <p>O cadastro tinha 379 pontos, dos quais 16 tinham data de instalação. Para avaliar a eficácia em Recife, precisamos saber quais estações estavam em operação em cada ciclo e acompanhar quantos mosquitos chegam à fase adulta.</p>
      <p>Em um ensaio de campo no Centro-Oeste, a intervenção reduziu a densidade de <i>Aedes aegypti</i> adultos em 60%, sem diferença mensurável na contagem de ovos. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7362459/">Ver o estudo</a></p>
    </section>
  </div>;
}
