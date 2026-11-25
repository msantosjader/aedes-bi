/** Fonte única das explicações curtas. Os tooltips e o glossário da Ajuda leem daqui. */
export type Termo = { nome: string; texto: string; artigo?: string };

export const TERMOS = {
  ipo: { nome: "IPO", texto: "Índice de Positividade de Ovitrampas. Porcentagem das armadilhas examinadas com ao menos um ovo: positivas ÷ examinadas × 100.", artigo: "ovitrampas" },
  ido: { nome: "IDO", texto: "Índice de Densidade de Ovos. Média de ovos nas armadilhas positivas: total de ovos ÷ positivas. Não é porcentagem.", artigo: "ovitrampas" },
  idv: { nome: "IDV", texto: "Índice de Densidade Vetorial. Média de ovos por armadilha examinada, com ou sem ovos: total de ovos ÷ examinadas.", artigo: "ovitrampas" },
  elevacao: { nome: "Alta há 2 ciclos", texto: "O bairro teve IDO pelo menos 25% acima da média dos seus 6 ciclos anteriores neste ciclo e no anterior, com ao menos 10 palhetas examinadas. Só neste ciclo é \"alta neste ciclo\". Exemplo: IDO 324 contra média 202 é +60%. É critério do projeto, não meta oficial.", artigo: "visao" },
  cobertura: { nome: "Cobertura", texto: "Porcentagem das palhetas previstas no ciclo que foram examinadas. Cobertura baixa deixa os índices menos confiáveis.", artigo: "ovitrampas" },
  ciclo: { nome: "Ciclo", texto: "Período de instalação, exposição e coleta das palhetas. Início e fim são o planejado. Abrir e Fechar registram as datas reais.", artigo: "ciclos" },
  ovt: { nome: "OVT", texto: "Ovitrampa: armadilha com uma palheta onde o mosquito deposita ovos.", artigo: "campo-0" },
  palheta: { nome: "Palheta", texto: "Peça da ovitrampa recolhida a cada ciclo e levada ao laboratório para a contagem de ovos.", artigo: "laboratorio" },
  edl: { nome: "EDL", texto: "Estação Disseminadora de Larvicida. O cadastro e as visitas são por local, e a quantidade de EDLs é informada por local.", artigo: "manutencao" },
  ds: { nome: "DS", texto: "Distrito Sanitário: divisão territorial da gestão de saúde do município. Recife tem 8.", artigo: "visao" },
  recuperada: { nome: "Recuperada", texto: "Palheta recolhida depois do período correto, por exemplo porque o imóvel estava fechado. Fica fora dos índices oficiais, porque a exposição foi diferente. Marcar “Incluir recuperadas” muda só a exibição desta página.", artigo: "ovitrampas" },
  reincidente: { nome: "OVT reincidente", texto: "Armadilha com ocorrências repetidas, como imóvel fechado, recusa ou extravio, na janela de ciclos escolhida.", artigo: "ovitrampas" },
  fases: { nome: "Fases da palheta", texto: "A visitar, visitada, no ponto de apoio, no laboratório e contada. Fechado, recusado e extraviado indicam que não houve contagem pelo caminho normal.", artigo: "painel" },
  conflito: { nome: "Registro divergente", texto: "A mesma palheta recebeu situações diferentes. Nada é sobrescrito: a decisão entra como um novo registro.", artigo: "pendencias" },
  atipica: { nome: "Contagem atípica", texto: "Contagem muito diferente do esperado. Confira a palheta e marque como conferida, ou devolva com o motivo para nova contagem.", artigo: "conferencia" },
  rota: { nome: "Rota fixa e substituição", texto: "A rota fixa continua valendo nos próximos ciclos até ser alterada. A substituição troca o agente só no ciclo aberto, para férias ou faltas, e não muda a rota fixa.", artigo: "rotas" },
  situacao_ficha: { nome: "Situação na ficha", texto: "O que aconteceu na visita. Quando a armadilha tem palheta pendente do ciclo anterior, o sistema identifica a recuperação.", artigo: "digitar" },
  prazo_edl: { nome: "Prazo de manutenção", texto: "Dias aceitos desde a última manutenção realizada. Com 0 não há prazo, e nenhum local é classificado como atrasado.", artigo: "manutencao" },
  atuando: { nome: "Atuando como", texto: "Na demonstração, você vê o sistema como uma pessoa de exemplo. Seu login real continua registrado em cada ação.", artigo: "primeiros-passos" },
  distritos: { nome: "Distritos do Supervisor", texto: "O Supervisor vê e altera na operação só os distritos marcados aqui. Os distritos do Agente vêm da rota.", artigo: "pessoas" },
  consolidacao: { nome: "Em consolidação", texto: "Semanas recentes do InfoDengue, cujos casos e estimativas ainda podem mudar com novas notificações.", artigo: "infodengue" },
  qc: { nome: "QC da chuva", texto: "Controle de qualidade. Compara cada estação com as outras e retira do cálculo picos falsos, zeros de sensor com defeito e estações com viés.", artigo: "qc-chuva" },
  programado: { nome: "Abastecimento programado", texto: "Calendário divulgado pela Compesa. Mostra o que foi programado, e não a falta real de água em cada imóvel.", artigo: "abastecimento" },
} satisfies Record<string, Termo>;

export type ChaveTermo = keyof typeof TERMOS;
