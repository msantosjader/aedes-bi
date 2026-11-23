import { useEffect, useState } from "preact/hooks";
import { api } from "./api";
import { pode } from "./acesso";
import { AjudaLink } from "./Dica";

const SECOES = [
  { href: "#importar", nome: "Importar", texto: "Traga dados históricos por município, fonte e período, acompanhando o progresso." },
  { href: "#dados", nome: "Dados", texto: "Consulte as tabelas do banco e faça correções pontuais nos registros." },
  { href: "#arquivos", nome: "Arquivos", texto: "Veja os arquivos brutos recebidos das fontes e guardados no RustFS." },
  { href: "#processamento", nome: "Processamento", texto: "Escolha entre Postgres e PySpark e acompanhe cada etapa do cálculo." },
  { href: "#prefect", nome: "Prefect", texto: "Veja as agendas, filas e execuções das rotinas de dados." },
  { href: "#pyspark", nome: "PySpark", texto: "Veja os trabalhos do Spark, com etapas, tarefas e tempos." },
  { href: "#qualidade", nome: "Qualidade", texto: "Confira as verificações automáticas e os pontos que precisam de atenção." },
  { href: "#acessos", nome: "Acessos", texto: "Aprove quem pediu para entrar. A pessoa é avisada por email." },
  { href: "#auditoria", nome: "Auditoria", texto: "Veja logins, bloqueios, uso de dados sensíveis e alterações." },
];

/** Central das tarefas de operação, separadas dos painéis de análise. */
export default function Administracao() {
  const [pendentes, setPendentes] = useState(0);
  useEffect(() => { if (pode("sistema_real")) api<{ situacao: string }[]>("/api/v1/acessos").then((l) => setPendentes(l.filter((s) => s.situacao === "pendente").length)).catch(() => {}); }, []);
  return (
    <div class="pagina visao">
      <header class="visao-topo"><div><h1>Administração<AjudaLink /></h1><p class="sub">Gerencie os dados e o funcionamento do Aedes BI.</p></div></header>
      <div class="central tres">
        {SECOES.filter((s) => pode(["#dados", "#arquivos", "#prefect", "#pyspark", "#acessos", "#auditoria"].includes(s.href) ? "sistema_real" : "sistema_ver")).map((s) => <a key={s.href} class="cartao" href={s.href}>
          <h2>{s.nome}{s.href === "#acessos" && pendentes > 0 ? ` (${pendentes} ${pendentes === 1 ? "pendente" : "pendentes"})` : ""}</h2>
          <p>{s.texto}</p>
          <span>Abrir <i aria-hidden="true">→</i></span>
        </a>)}
      </div>
    </div>
  );
}
