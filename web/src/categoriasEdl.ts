// Nomes, formas e cores da legenda do mapa oficial de Estações Disseminadoras da GEVACZ.
export const TIPOS_EDL = [
  { chave: "ponto_estrategico", nome: "Ponto Estratégico", plural: "Pontos Estratégicos", cor: "#22c62b", caminho: "M4 4h16v16H4z" },
  { chave: "unidade_saude_apoio", nome: "Unidade de Saúde com Ponto de Apoio", plural: "Unidades de Saúde com Ponto de Apoio", cor: "#1f6fe0", caminho: "M12 3l10 18H2z" },
  { chave: "demais_unidades_saude", nome: "Unidade de Saúde", plural: "Unidades de Saúde", cor: "#e5201e", caminho: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z" },
  { chave: "outros_equipamentos", nome: "Outros", plural: "Outros", cor: "#ffe14d", caminho: "M12 2l8 10-8 10-8-10z" },
] as const;

export const NOME_EDL: Record<string, string> = Object.fromEntries(TIPOS_EDL.map((t) => [t.chave, t.nome]));
export const PLURAL_EDL: Record<string, string> = Object.fromEntries(TIPOS_EDL.map((t) => [t.chave, t.plural]));

/** Desenha o símbolo para o mapa. O contorno pode indicar a situação da visita no app de campo. */
export function imagemEdl(caminho: string, cor: string, contorno = "#05234b", linha = 1.6, tamanho = 48) {
  const tela = document.createElement("canvas");
  tela.width = tela.height = tamanho;
  const c = tela.getContext("2d")!;
  c.scale(tamanho / 24, tamanho / 24);
  c.lineJoin = "round";
  const p = new Path2D(caminho);
  c.fillStyle = cor; c.fill(p);
  c.lineWidth = linha; c.strokeStyle = contorno; c.stroke(p);
  return c.getImageData(0, 0, tamanho, tamanho);
}

export const svgEdl = (t: (typeof TIPOS_EDL)[number]) => `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="${t.caminho}" fill="${t.cor}" stroke="#05234b" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
