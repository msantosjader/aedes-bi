// Azul indica mais água; laranja e vermelho indicam falta. A paleta evita o par vermelho-verde.
export const NIVEIS: { nome: string; regra: string; cor: string }[] = [
  { nome: "Contínuo", regra: "24 h todos os dias", cor: "#0b5ea8" },
  { nome: "Regular", regra: "água todo dia, mais de 12 h", cor: "#7db9e8" },
  { nome: "Pouca água", regra: "água todo dia, até 12 h", cor: "#f2e6c2" },
  { nome: "Intermitente", regra: "1 ou 2 dias seguidos sem água", cor: "#ee8a3c" },
  { nome: "Crítico", regra: "3 ou mais dias seguidos sem água", cor: "#a61e1e" },
];

export const JANELAS_ABAST = [[7, "7 dias"], [15, "15 dias"], [30, "30 dias"]] as const;

export const expressaoCor = (): any => {
  const [primeira, ...demais] = NIVEIS;
  return ["step", ["to-number", ["feature-state", "v"]], primeira.cor, ...demais.flatMap((n, i) => [i + 1, n.cor])];
};
