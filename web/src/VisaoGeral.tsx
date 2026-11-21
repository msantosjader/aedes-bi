const PAINEIS = [
  { href: "#chuva", nome: "Chuva", texto: "Quanto choveu em cada parte da cidade. A chuva enche recipientes expostos e pode formar novos criadouros.", fonte: "APAC e Open-Meteo" },
  { href: "#temperatura", nome: "Temperatura", texto: "Como a temperatura variou em Recife. O calor acelera o ciclo de vida do mosquito e a replicação do vírus.", fonte: "Open-Meteo" },
  { href: "#abastecimento", nome: "Abastecimento", texto: "Quais áreas têm poucas horas de água ou passam dias sem água e, por isso, podem precisar estocá-la.", fonte: "Calendário da Compesa" },
  { href: "#infodengue", nome: "InfoDengue", texto: "Casos de dengue, chikungunya e zika por semana epidemiológica e município, com a estimativa das semanas recentes.", fonte: "InfoDengue" },
];

/** Central de acesso aos painéis de análise. */
export default function VisaoGeral() {
  return (
    <div class="pagina visao">
      <header class="visao-topo"><div><h1>Visão geral</h1><p class="sub">Escolha um painel para analisar Recife.</p></div></header>
      <div class="central">
        {PAINEIS.map((p) => <a key={p.href} class="cartao" href={p.href}>
          <h2>{p.nome}</h2>
          <p>{p.texto}</p>
          <small>Fonte: {p.fonte}</small>
          <span>Abrir painel <i aria-hidden="true">→</i></span>
        </a>)}
      </div>
    </div>
  );
}
