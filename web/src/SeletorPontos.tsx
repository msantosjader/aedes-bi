import { num } from "./api";

export type EstadoPontos = { ovt: boolean; edl: boolean; acao: boolean };
type Props = { valor: EstadoPontos; onChange: (v: EstadoPontos) => void; total: { ovt: number | null; edl: number | null }; rotuloAcao?: string; descricaoAcao?: string };

/** Pontos ficam desligados ao abrir, para o mapa temático ser lido primeiro. */
export default function SeletorPontos({ valor, onChange, total, rotuloAcao = "Área de ação, 200 m", descricaoAcao = "Ao selecionar um ponto, mostra o raio de 200 m da Nota Técnica nº 3/2025" }: Props) {
  const marcar = (k: keyof EstadoPontos) => (e: Event) => onChange({ ...valor, [k]: (e.target as HTMLInputElement).checked });
  return (
    <details class="seletor-pontos" open={typeof matchMedia === "undefined" || matchMedia("(min-width: 861px)").matches}>
      <summary>Pontos{valor.ovt || valor.edl ? " ligados" : ""}</summary>
      <fieldset>
      <legend class="sr-only">Pontos no mapa</legend>
      <label><input type="checkbox" checked={valor.ovt} onChange={marcar("ovt")} /><i class="forma-ovt" aria-hidden="true" />Ovitrampas{valor.ovt && total.ovt !== null ? ` (${num(total.ovt, 0)})` : ""}</label>
      <label><input type="checkbox" checked={valor.edl} onChange={marcar("edl")} /><i class="forma-edl" aria-hidden="true" />EDLs{valor.edl && total.edl !== null ? ` (${num(total.edl, 0)})` : ""}</label>
      <label title={descricaoAcao}><input type="checkbox" checked={valor.acao} disabled={!valor.ovt && !valor.edl} onChange={marcar("acao")} />{rotuloAcao}</label>
      </fieldset>
    </details>
  );
}
