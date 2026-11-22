// A planilha separa dois grupos de saúde sem definir a diferença. Os painéis somam os dois, e o banco guarda a origem.
export const UNIDADES_SAUDE = "unidades_saude";
export const grupoEdl = (c: string) => (c === "unidade_saude_apoio" || c === "demais_unidades_saude" ? UNIDADES_SAUDE : c);

export function agruparCategorias<T extends { categoria: string; pontos: number; edls: number }>(lista: T[]) {
  const m = new Map<string, { categoria: string; pontos: number; edls: number }>();
  for (const c of lista) {
    const k = grupoEdl(c.categoria), a = m.get(k) ?? { categoria: k, pontos: 0, edls: 0 };
    a.pontos += Number(c.pontos); a.edls += Number(c.edls);
    m.set(k, a);
  }
  return [...m.values()].sort((a, b) => b.edls - a.edls);
}
