import { createPortal } from "preact/compat";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import { TERMOS, type ChaveTermo, type Termo } from "./ajudaTermos";

const LARGURA = 300, MARGEM = 12;

/** Explica um termo. Abre por clique, toque ou teclado, porque celular não tem "passar o mouse". */
export default function Dica({ termo }: { termo: ChaveTermo }) {
  const t: Termo = TERMOS[termo];
  const botao = useRef<HTMLButtonElement>(null), caixa = useRef<HTMLDivElement>(null), id = useId();
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; destino: Element } | null>(null);
  const fechar = (devolver = false) => { setPos(null); if (devolver) botao.current?.focus(); };
  const abrir = () => {
    const r = botao.current!.getBoundingClientRect(), largura = Math.min(LARGURA, innerWidth - MARGEM * 2);
    const left = Math.max(MARGEM, Math.min(r.left - 12, innerWidth - largura - MARGEM)), acima = innerHeight - r.bottom < 190 && r.top > 190;
    setPos({ left, ...(acima ? { bottom: innerHeight - r.top + 6 } : { top: r.bottom + 6 }), destino: botao.current!.closest("dialog") ?? document.body });
  };
  useEffect(() => {
    if (!pos) return;
    caixa.current?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); fechar(true); } };
    const fora = (e: Event) => { const n = e.target as Node; if (!caixa.current?.contains(n) && !botao.current?.contains(n)) fechar(); };
    const mudou = (e: Event) => { if (!caixa.current?.contains(e.target as Node)) fechar(); };
    document.addEventListener("keydown", tecla, true);
    document.addEventListener("pointerdown", fora, true);
    addEventListener("scroll", mudou, true);
    addEventListener("resize", mudou);
    return () => {
      document.removeEventListener("keydown", tecla, true);
      document.removeEventListener("pointerdown", fora, true);
      removeEventListener("scroll", mudou, true);
      removeEventListener("resize", mudou);
    };
  }, [!!pos]);
  return <>
    <button ref={botao} type="button" class="dica-botao" aria-label={`O que é ${t.nome}?`} aria-expanded={!!pos} aria-controls={pos ? id : undefined} onClick={(e) => { e.preventDefault(); e.stopPropagation(); pos ? fechar() : abrir(); }}><span aria-hidden="true">?</span></button>
    {pos && createPortal(<div ref={caixa} id={id} class="dica-caixa" role="dialog" aria-label={t.nome} tabIndex={-1} style={{ left: `${pos.left}px`, top: pos.top === undefined ? undefined : `${pos.top}px`, bottom: pos.bottom === undefined ? undefined : `${pos.bottom}px` }} onFocusOut={(e) => { const n = (e as FocusEvent).relatedTarget as Node | null; if (n && !caixa.current?.contains(n) && !botao.current?.contains(n)) fechar(); }}>
      <b>{t.nome}</b><p>{t.texto}</p>
      {t.artigo && <a href={`#ajuda/${t.artigo}`} onClick={() => fechar()}>Saiba mais na Ajuda</a>}
    </div>, pos.destino)}
  </>;
}

/** Abre na Ajuda o artigo da tela atual. */
export function AjudaLink() {
  return <a class="ajuda-link" href="#ajuda" aria-label="Ajuda sobre esta página" title="Ajuda sobre esta página" onClick={(e) => { e.preventDefault(); location.hash = `ajuda/${location.hash.slice(1).split("/")[0] || "visao"}`; }}><span aria-hidden="true">?</span></a>;
}
