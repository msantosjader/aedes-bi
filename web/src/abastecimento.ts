export type Indicador = "nivel" | "h" | "dias_sem" | "seq_sem" | "seq_com";
export type Classe = [limite: number, cor: string, rotulo: string];

// Azul indica mais água; laranja e vermelho indicam falta. A paleta evita o par vermelho-verde.
const AZUL = "#0b5ea8", AZUL_CLARO = "#7db9e8", AREIA = "#f2e6c2", LARANJA = "#ee8a3c", VERMELHO = "#a61e1e";

export const NIVEIS: { nome: string; regra: string; cor: string }[] = [
  { nome: "Contínuo", regra: "24 h todos os dias", cor: AZUL },
  { nome: "Regular", regra: "água todo dia, mais de 12 h", cor: AZUL_CLARO },
  { nome: "Pouca água", regra: "água todo dia, até 12 h", cor: AREIA },
  { nome: "Intermitente", regra: "1 ou 2 dias seguidos sem água", cor: LARANJA },
  { nome: "Crítico", regra: "3 ou mais dias seguidos sem água", cor: VERMELHO },
];

export const INDICADORES: Record<Indicador, { nome: string; legenda: string; classes: Classe[] }> = {
  nivel: { nome: "Tendência a estocar água", legenda: "Regularidade da água", classes: NIVEIS.map((n, i) => [i, n.cor, n.nome]) },
  h: { nome: "Horas de água por dia", legenda: "Média de horas por dia", classes: [[0, VERMELHO, "0 h"], [0.001, LARANJA, "até 6 h"], [6.001, AREIA, "6 a 12 h"], [12.001, AZUL_CLARO, "12 a 24 h"], [23.9, AZUL, "24 h"]] },
  dias_sem: { nome: "Dias sem água", legenda: "Dias sem água no período", classes: [[0, AZUL, "nenhum"], [1, AREIA, "1 ou 2"], [3, LARANJA, "3 a 6"], [7, "#cf5a22", "7 a 14"], [15, VERMELHO, "15 ou mais"]] },
  seq_sem: { nome: "Dias seguidos sem água", legenda: "Maior sequência sem água", classes: [[0, AZUL, "nenhum"], [1, AREIA, "1 dia"], [2, LARANJA, "2 dias"], [3, "#cf5a22", "3 a 6 dias"], [7, VERMELHO, "7 ou mais"]] },
  seq_com: { nome: "Dias seguidos com água", legenda: "Maior sequência com água", classes: [[0, VERMELHO, "nenhum"], [1, LARANJA, "1 ou 2"], [3, AREIA, "3 a 6"], [7, AZUL_CLARO, "7 a 14"], [15, AZUL, "15 ou mais"]] },
};

export const JANELAS_ABAST = [[1, "Dia"], [7, "7 dias"], [15, "15 dias"], [30, "30 dias"]] as const;

export const expressaoCor = (ind: Indicador): any => {
  const [primeira, ...demais] = INDICADORES[ind].classes;
  return ["step", ["to-number", ["feature-state", "v"]], primeira[1], ...demais.flatMap((c) => [c[0], c[1]])];
};
