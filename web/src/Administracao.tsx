import { useEffect, useState } from "preact/hooks";
import { api } from "./api";
import { pode } from "./acesso";
import { AjudaLink } from "./Dica";

const GRUPOS_ADMIN = [
  { nome: "Dados", texto: "O que entra no sistema e se está correto.", itens: [
    { href: "#importar", nome: "Importar", texto: "Traga dados históricos por município, fonte e período, acompanhando o progresso." },
    { href: "#arquivos", nome: "Arquivos", texto: "Veja os arquivos brutos recebidos das fontes e guardados no RustFS." },
    { href: "#dados", nome: "Dados", texto: "Consulte as tabelas do banco e faça correções pontuais nos registros." },
    { href: "#qualidade", nome: "Qualidade", texto: "Confira as verificações automáticas e os pontos que precisam de atenção." },
  ] },
  { nome: "Processamento", texto: "Como e quando os cálculos rodam.", itens: [
    { href: "#processamento", nome: "Processamento", texto: "Escolha entre Postgres e PySpark e acompanhe cada etapa do cálculo." },
    { href: "#prefect", nome: "Prefect", texto: "Veja as agendas, filas e execuções das rotinas de dados." },
    { href: "#pyspark", nome: "PySpark", texto: "Veja os trabalhos do Spark, com etapas, tarefas e tempos." },
  ] },
  { nome: "Acesso", texto: "Quem entra e o que foi feito.", itens: [
    { href: "#acessos", nome: "Acessos", texto: "Aprove quem pediu para entrar. A pessoa é avisada por email." },
    { href: "#auditoria", nome: "Auditoria", texto: "Veja logins, bloqueios, uso de dados sensíveis e alterações." },
  ] },
  // Endereços sem link público: só aparecem aqui (D41).
  { nome: "Apresentações", texto: "Internas, para as disciplinas. Abrem sem login para quem tiver o endereço.", itens: [
    { href: "/apresentacoes/engenharia-5f20606c", nome: "Engenharia de Dados", texto: "Slides da apresentação final: dados da GEVACZ, APIs, medalhão, processamento e entrega.", externo: true },
    { href: "/apresentacoes/visualizacao-f1a5653f", nome: "Análise e Visualização de Dados", texto: "Cada tela do sistema e as decisões de visualização que a explicam (V01 a V64).", externo: true },
  ] },
];
const SO_ADMIN_REAL = ["#dados", "#arquivos", "#prefect", "#pyspark", "#acessos", "#auditoria"];

/** Central das tarefas de operação, separadas dos painéis de análise. */
export default function Administracao() {
  const [pendentes, setPendentes] = useState(0);
  useEffect(() => { if (pode("sistema_real")) api<{ situacao: string }[]>("/api/v1/acessos").then((l) => setPendentes(l.filter((s) => s.situacao === "pendente").length)).catch(() => {}); }, []);
  return (
    <div class="pagina visao">
      <header class="visao-topo"><div><h1>Administração<AjudaLink /></h1><p class="sub">Gerencie os dados e o funcionamento do Aedes BI.</p></div></header>
      {GRUPOS_ADMIN.map((g) => { const itens = g.itens.filter((s) => pode(SO_ADMIN_REAL.includes(s.href) ? "sistema_real" : "sistema_ver")); return itens.length ? <section class="admin-grupo" key={g.nome} aria-labelledby={`admin-${g.nome}`}>
        <h2 id={`admin-${g.nome}`}>{g.nome} <small>{g.texto}</small></h2>
        <div class="central tres">{itens.map((s) => <a key={s.href} class="cartao" href={s.href} {...("externo" in s ? { target: "_blank", rel: "noopener" } : {})}>
          <h3>{s.nome}{s.href === "#acessos" && pendentes > 0 ? ` (${pendentes} ${pendentes === 1 ? "pendente" : "pendentes"})` : ""}</h3>
          <p>{s.texto}</p>
          <span>{"externo" in s ? "Abrir em nova aba" : "Abrir"} <i aria-hidden="true">{"externo" in s ? "↗" : "→"}</i></span>
        </a>)}</div>
      </section> : null; })}
    </div>
  );
}
