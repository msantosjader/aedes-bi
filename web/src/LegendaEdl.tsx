import { TIPOS_EDL } from "./categoriasEdl";

export const SimboloEdl = ({ chave }: { chave: string }) => {
  const t = TIPOS_EDL.find((x) => x.chave === chave);
  return t ? <svg class="simbolo-edl" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d={t.caminho} fill={t.cor} stroke="#05234b" stroke-width="1.6" stroke-linejoin="round" /></svg> : null;
};

/** Mesmos símbolos do mapa oficial da GEVACZ. A forma diferencia o tipo mesmo sem enxergar a cor. */
export default function LegendaEdl() {
  return <ul class="legenda-edl" aria-label="Tipos de EDL">{TIPOS_EDL.map((t) => <li key={t.chave}><SimboloEdl chave={t.chave} />{t.nome}</li>)}</ul>;
}
