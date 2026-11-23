import { AjudaLink } from "./Dica";

function Ferramenta({ titulo, texto, src }: { titulo: string; texto: string; src: string }) {
  return (
    <div class="ferramenta">
      <header><div><h1>{titulo}<AjudaLink /></h1><p class="sub">{texto}</p></div>
        <a class="botao" href={src} target="_blank" rel="noopener">Abrir em tela cheia</a>
      </header>
      <iframe title={`Interface do ${titulo}`} src={src} />
    </div>
  );
}

export const Prefect = () => <Ferramenta titulo="Prefect" texto="Agendas, filas e execuções das rotinas de dados." src="/sistema/prefect/" />;
export const PySpark = () => <Ferramenta titulo="PySpark" texto="Histórico dos trabalhos do Spark, com etapas, tarefas e tempos." src="/sistema/spark/" />;
