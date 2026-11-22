import { useVisual, type Visual } from "./estado";

const OPCOES: [Visual, string][] = [["hexagonos", "Malha hexagonal"], ["unidades", "Distritos e bairros"]];

/** Hexágono mostra onde está o padrão. Distrito e bairro mostram quem deve agir. */
export default function SeletorVisual() {
  const { visual, setVisual } = useVisual();
  return (
    <div class="janelas" role="group" aria-label="Visual do território">
      {OPCOES.map(([v, nome]) => <button key={v} class={v === visual ? "ativo" : ""} aria-pressed={v === visual} onClick={() => setVisual(v)}>{nome}</button>)}
    </div>
  );
}
