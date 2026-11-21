import { PERIODOS, usePeriodo } from "./estado";

/** Período de análise compartilhado por todas as abas com mapa. */
export default function SeletorPeriodo() {
  const [periodo, setPeriodo] = usePeriodo();
  return (
    <div class="janelas" role="group" aria-label="Período de análise">
      {PERIODOS.map((p) => <button key={p} class={p === periodo ? "ativo" : ""} aria-pressed={p === periodo} onClick={() => setPeriodo(p)}>{p} dias</button>)}
    </div>
  );
}
