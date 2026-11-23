/** Ajuda do app de campo. Fica no pacote do app para funcionar sem internet, e a página Ajuda reaproveita o mesmo texto. */
export const AJUDA_CAMPO: { titulo: string; passos: string[] }[] = [
  { titulo: "Ver minha rota", passos: ["O app abre com todas as OVTs da sua rota.", "Abra Filtros se quiser reduzir a lista por Distrito ou Bairro.", "Toque em Usar minha localização para ver primeiro o que está mais perto. A distância aparece em destaque em cada ponto."] },
  { titulo: "Registrar uma visita", passos: ["Toque na armadilha.", "Confira a data e escolha a situação.", "Salve. O registro fica no aparelho e é enviado sozinho quando houver sinal."] },
  { titulo: "Recuperar uma palheta", passos: ["Armadilha com o selo Recuperar abre a Ficha de Recuperação.", "Informe a data do recolhimento e o destino da palheta.", "Se não for recuperação, toque em Não é recuperação."] },
  { titulo: "OVT fora da minha rota", passos: ["No seletor de Bairro, escolha um bairro em Fora da minha rota.", "A OVT aparece com um aviso, e o registro continua permitido."] },
  { titulo: "Visitar uma EDL", passos: ["Abra a aba EDLs ou, em Filtros, ligue Exibir EDLs na rota.", "Toque no local, informe o resultado e a quantidade.", "Salve."] },
  { titulo: "Trabalhar sem internet", passos: ["Abra a rota uma vez enquanto houver sinal.", "Sem sinal, continue registrando normalmente.", "A aba Envio mostra o que ainda falta enviar.", "O topo mostra quando os dados foram atualizados."] },
];
