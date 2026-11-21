import { useEffect, useRef, useState } from "preact/hooks";

const paraBR = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "");
const mascara = (t: string) => {
  const d = t.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
};
const paraISO = (br: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
};

type Props = { valor: string; min?: string; max?: string; rotulo: string; classe?: string; normalizar?: (iso: string) => string; onChange: (iso: string) => void };

/** Data sempre em dd/mm/aaaa, independentemente do idioma do navegador. */
export default function CampoData({ valor, min, max, rotulo, classe = "", normalizar, onChange }: Props) {
  const [texto, setTexto] = useState(paraBR(valor));
  const [invalido, setInvalido] = useState(false);
  const nativo = useRef<HTMLInputElement>(null);
  useEffect(() => { setTexto(paraBR(valor)); setInvalido(false); }, [valor]);
  const valida = (iso: string | null) => !!iso && (!min || iso >= min) && (!max || iso <= max);
  const confirmar = () => {
    const iso = paraISO(texto);
    if (iso && valida(iso)) {
      const data = normalizar?.(iso) ?? iso;
      setTexto(paraBR(data));
      setInvalido(false);
      if (data !== valor) onChange(data);
      return;
    }
    setTexto(paraBR(valor));
    setInvalido(false);
  };
  const abrir = () => {
    try { nativo.current?.showPicker(); } catch { nativo.current?.focus(); }
  };
  return (
    <span class={`campo-data ${classe}`}>
      <input type="text" inputMode="numeric" placeholder="dd/mm/aaaa" maxLength={10} aria-label={rotulo} aria-invalid={invalido} value={texto}
        onInput={(e) => { const t = mascara((e.target as HTMLInputElement).value); setTexto(t); setInvalido(t.length === 10 && !valida(paraISO(t))); }}
        onBlur={confirmar} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmar(); } }} />
      <button type="button" aria-label={`Abrir calendário: ${rotulo}`} onClick={abrir}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M2 3.5h12v10.5H2zM2 7h12M5 1.5v3M11 1.5v3" /></svg>
      </button>
      <input ref={nativo} class="nativo" type="date" tabIndex={-1} aria-hidden="true" value={valor} min={min} max={max}
        onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v) onChange(normalizar?.(v) ?? v); }} />
    </span>
  );
}
