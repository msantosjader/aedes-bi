import type { IControl, Map as MLMap } from "maplibre-gl";

const CHAVE = "aedes.mapa.vista";
type Limites = [[number, number], [number, number]];
const LIMITES_RECIFE: Limites = [[-35.0167, -8.1551], [-34.859, -7.9292]];
let limitesAtuais: Limites = LIMITES_RECIFE;
let chaveAtual: string | null = null;

// A folga evita que legenda e controles cubram o município.
const folga = (el: HTMLElement) => (el.clientWidth < 640 ? 16 : { top: 72, bottom: 28, left: 230, right: 70 });

function vistaSalva(): { center: [number, number]; zoom: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? "null");
    return Array.isArray(v?.center) && v.center.every(Number.isFinite) && Number.isFinite(v.zoom) ? v : null;
  } catch { return null; }
}

/** Usa a última posição do usuário ou enquadra Recife inteiro. */
export function vistaInicial(el: HTMLElement) {
  const salva = vistaSalva();
  return salva ? { ...salva, minZoom: 3 } : { bounds: limitesAtuais, fitBoundsOptions: { padding: folga(el) }, minZoom: 3 };
}

class ControleRecife implements IControl {
  private el?: HTMLElement;
  onAdd(m: MLMap) {
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group";
    const b = document.createElement("button");
    b.type = "button"; b.className = "ctrl-recife"; b.title = "Ver toda a seleção"; b.setAttribute("aria-label", "Ver toda a seleção");
    b.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    b.onclick = () => {
      try { localStorage.removeItem(CHAVE); } catch { /* preferência opcional */ }
      m.fitBounds(limitesAtuais, { padding: folga(m.getContainer()), duration: 400 });
    };
    el.append(b);
    this.el = el;
    return el;
  }
  onRemove() { this.el?.remove(); }
}

/** Mesmo botão das telas de Contexto, para mapas que calculam o próprio enquadramento. */
export class ControleEnquadrar implements IControl {
  private el?: HTMLElement;
  constructor(private readonly enquadrar: () => void) {}
  onAdd() {
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group";
    const b = document.createElement("button");
    b.type = "button";
    b.title = "Centralizar o mapa";
    b.setAttribute("aria-label", "Centralizar o mapa");
    b.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin:auto;display:block"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    b.onclick = this.enquadrar;
    el.append(b);
    this.el = el;
    return el;
  }
  onRemove() { this.el?.remove(); }
}

/** Ao trocar o território, descarta a posição salva e enquadra a nova seleção. */
export function enquadrarTerritorio(m: MLMap, chave: string, limites: Limites | null) {
  if (!limites) return;
  limitesAtuais = limites;
  const trocou = chaveAtual !== null && chaveAtual !== chave;
  chaveAtual = chave;
  if (trocou) {
    try { localStorage.removeItem(CHAVE); } catch { /* preferência opcional */ }
  }
  if (trocou || !vistaSalva()) m.fitBounds(limites, { padding: folga(m.getContainer()), duration: trocou ? 450 : 0, maxZoom: 13 });
}

/** Guarda só movimentos do usuário, para que redimensionar a tela não fixe um enquadramento. */
export function sincronizarVista(m: MLMap) {
  m.addControl(new ControleRecife(), "top-right");
  let usuario = false;
  const enquadrar = () => { if (!vistaSalva()) m.fitBounds(limitesAtuais, { padding: folga(m.getContainer()), duration: 0 }); };
  m.once("load", enquadrar);
  m.on("resize", enquadrar);
  m.on("wheel", () => { usuario = true; });
  m.on("moveend", (e: any) => {
    if (!e.originalEvent && !usuario) return;
    usuario = false;
    const c = m.getCenter();
    try { localStorage.setItem(CHAVE, JSON.stringify({ center: [c.lng, c.lat], zoom: m.getZoom() })); } catch { /* preferência opcional */ }
  });
}
