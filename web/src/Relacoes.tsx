import { AjudaLink } from "./Dica";

const TEMAS = [["Chuva", "Acumulado antes e durante cada ciclo"], ["Temperatura", "Média antes e durante cada ciclo"], ["Falta d'água", "Calendário programado da Compesa"]];

/** O modelo fica interno. A tela só informa o estágio do estudo. */
export default function Relacoes() {
  return <div class="pagina vigilancia relacoes">
    <header class="vig-topo"><div><p class="vig-sobre">Relações</p><h1>Ainda precisamos estudar mais se esses dados se conversam<AjudaLink /></h1><p class="vig-sub">Estamos avaliando se chuva, temperatura e falta d'água ajudam a entender a quantidade de ovos nas ovitrampas. Até lá, nenhum aviso do sistema usa essa relação.</p></div></header>
    <ul class="rel-estudo">{TEMAS.map(([n, d]) => <li class="cartao" key={n}><span>Em estudo</span><h2>{n}</h2><small>{d}</small></li>)}</ul>
  </div>;
}
