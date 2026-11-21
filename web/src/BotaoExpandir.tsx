import { useExpandida } from "./estado";

/** Alça na divisa entre mapa e painel: o painel cresce para a esquerda e recolhe para a direita. */
export default function BotaoExpandir() {
  const [expandida, setExpandida] = useExpandida();
  const rotulo = expandida ? "Recolher painel lateral" : "Expandir painel lateral";
  return (
    <button class="alca-painel" aria-expanded={expandida} aria-label={rotulo} title={rotulo} onClick={() => setExpandida((x) => !x)}>
      <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d={expandida ? "M2 2l6 6-6 6" : "M8 2L2 8l6 6"} />
      </svg>
    </button>
  );
}
