import { useVisual, type Visual } from "./estado";

const OPCOES: [Visual, string][] = [["hexagonos", "Malha hexagonal"], ["distritos", "Distritos"], ["bairros", "Bairros"]];

/** Malha mostra onde está o foco, Distritos quem gere e Bairros compara a cidade inteira. */
export default function SeletorVisual() {
  const { visual, setVisual } = useVisual();
  return (
    <div class="janelas" role="group" aria-label="Visual do território">
      {OPCOES.map(([v, nome]) => <button key={v} class={v === visual ? "ativo" : ""} aria-pressed={v === visual} onClick={() => setVisual(v)}>{nome}</button>)}
    </div>
  );
}
