import { pode } from "./acesso";
import { AjudaLink } from "./Dica";

const SECOES = [
  { href: "#importar", nome: "Importar", texto: "Traga dados históricos por município, fonte e período, acompanhando o progresso." },
  { href: "#dados", nome: "Dados", texto: "Consulte as tabelas do banco e faça correções pontuais nos registros." },
  { href: "#arquivos", nome: "Arquivos", texto: "Veja os arquivos brutos recebidos das fontes e guardados no RustFS." },
  { href: "#processamento", nome: "Processamento", texto: "Escolha entre Postgres e PySpark e acompanhe cada etapa do cálculo." },
  { href: "#qualidade", nome: "Qualidade", texto: "Confira as verificações automáticas e os pontos que precisam de atenção." },
];

/** Central das tarefas de operação, separadas dos painéis de análise. */
export default function Administracao() {
  return (
    <div class="pagina visao">
      <header class="visao-topo"><div><h1>Administração<AjudaLink /></h1><p class="sub">Gerencie os dados e o funcionamento do Aedes BI.</p></div></header>
      <div class="central tres">
        {SECOES.filter((s) => pode(["#dados", "#arquivos"].includes(s.href) ? "sistema_real" : "sistema_ver")).map((s) => <a key={s.href} class="cartao" href={s.href}>
          <h2>{s.nome}</h2>
          <p>{s.texto}</p>
          <span>Abrir <i aria-hidden="true">→</i></span>
        </a>)}
      </div>
    </div>
  );
}
