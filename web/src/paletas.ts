// Valores medidos por web/scripts/medir-paletas.mjs. Ao mudar uma cor, rode a medição de novo.
export const PALETAS = {
  // Quebras naturais (Fisher-Jenks), 5 classes, sobre IDO de hexágonos e bairros de 2024 a 2026 com n >= 3.
  ido: {
    quebras: [160, 240, 340, 540],
    cores: ["#d9f0ea", "#8fd4c6", "#3fa698", "#10716d", "#06393f"],
  },
  // Mesmo método e mesmas cores do IDO, com as quebras do próprio indicador.
  idv: { quebras: [150, 240, 340, 530], cores: ["#d9f0ea", "#8fd4c6", "#3fa698", "#10716d", "#06393f"] },
  // O IPO está saturado: 84% das unidades têm 100%. As classes mostram justamente as exceções.
  ipo: { quebras: [70, 80, 90, 97], cores: ["#d9f0ea", "#8fd4c6", "#3fa698", "#10716d", "#06393f"] },
  // Azul separa a qualidade da coleta dos indicadores de infestação. Mais escuro é mais cobertura.
  cobertura: { quebras: [70, 80, 90, 97], cores: ["#dcebf8", "#a3cbee", "#5a9edb", "#1f6bb5", "#0b3d73"] },
  // EDLs por km², quebras naturais em bairros e hexágonos com EDL. Azul: presença da estratégia.
  edl: { quebras: [8, 15, 26, 46], cores: ["#dcebf8", "#a3cbee", "#5a9edb", "#1f6bb5", "#0b3d73"] },
  // Classes de leitura, não são meta. O centro cobre oscilação comum entre ciclos.
  variacao: {
    quebras: [-50, -15, 15, 50],
    cores: ["#1b5fa8", "#8dbbe6", "#e7e7e3", "#f0a468", "#b13f0c"],
  },
  // Casos: uma só matiz, com passos medidos também em daltonismo.
  infodengue: { cores: ["#edf5fd", "#bcdaf5", "#7fb9ea", "#3b8bd3", "#125a9e", "#05234b"] },
  // Horas de água: laranja para pouca água e azul para abastecimento contínuo.
  abastecimento: { cores: ["#d9701f", "#f0d48e", "#6fb1e6", "#0b4f8f"] },
  semDado: "#acb0b6",
  contorno: "#40505f",
  superficies: { claro: "#ffffff", escuro: "#0e2038", mapa: "#f4f5f2" },
  textos: {
    claro: { texto: "#05234b", texto2: "#4a5f7a", fundo: "#f2f5f9", superficie: "#ffffff" },
    escuro: { texto: "#eaf2fb", texto2: "#a6b7cc", fundo: "#071427", superficie: "#0e2038" },
  },
} as const;
