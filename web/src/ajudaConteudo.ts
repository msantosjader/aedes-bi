import { AJUDA_CAMPO } from "./ajudaCampo";

export type Artigo = {
  id: string;
  grupo: string;
  titulo: string;
  resumo: string;
  /** Telas que abrem este artigo pelo botão de ajuda. */
  telas: string[];
  /** Sem capacidades, o artigo serve a todos os perfis. */
  caps?: string[];
  passos?: string[];
  notas?: string[];
};

export const GRUPOS = ["Começar", "Análise", "Operação do ciclo", "App de campo", "Administração"];

export const ARTIGOS: Artigo[] = [
  { id: "primeiros-passos", grupo: "Começar", titulo: "Primeiros passos", resumo: "Como entrar, escolher o perfil e navegar.", telas: [], passos: ["Entre com seu email autorizado e abra o link, ou digite o código recebido.", "Escolha um perfil. Na demonstração, escolha também a pessoa de exemplo.", "Use o menu lateral para navegar. Cada perfil vê só as telas que usa.", "Para trocar de perfil ou pessoa, use os seletores no fim do menu."], notas: ["O botão ? ao lado do título de cada página abre a ajuda daquela tela.", "Os botões ? menores explicam um termo específico."] },

  { id: "visao", grupo: "Análise", titulo: "Visão geral", resumo: "Situação do último ciclo e onde priorizar.", telas: ["visao"], caps: ["paineis"], passos: ["Leia o título, que resume a situação do ciclo.", "Compare IDO e Cobertura com o ciclo anterior.", "Use a lista de prioridades para localizar os bairros no mapa.", "Veja Antes de concluir e O que fazer com isso."], notas: ["A prioridade é um critério do projeto, e não uma meta oficial."] },
  { id: "ovitrampas", grupo: "Análise", titulo: "Ovitrampas", resumo: "Indicadores por território, histórico e ocorrências.", telas: ["ovitrampas"], caps: ["paineis"], passos: ["Escolha o ciclo na barra superior e o indicador: IDO, IPO, IDV ou Cobertura.", "Alterne entre Malha, Distritos e Bairros.", "Clique em um território para detalhar.", "Use Incluir recuperadas e Comparar ciclos para ver o efeito das palhetas recuperadas.", "Veja as armadilhas com problemas repetidos em Ocorrências."], notas: ["Para priorizar territórios em Recife, prefira o IDO, porque o IPO está saturado perto de 100%."] },
  { id: "edls", grupo: "Análise", titulo: "EDLs", resumo: "Onde estão as estações e como se distribuem.", telas: ["edls"], caps: ["paineis"], passos: ["Filtre o mapa por tipo de local.", "Veja a distribuição por território.", "Compare os ovos perto e longe das EDLs no raio escolhido."], notas: ["Essa comparação não mede eficácia, porque as EDLs podem ter sido instaladas onde já havia mais ovos."] },
  { id: "fluxo", grupo: "Análise", titulo: "Fluxo", resumo: "Tempos e perdas dos ciclos já registrados.", telas: ["operacao"], caps: ["paineis"], passos: ["Veja quanto tempo a palheta leva da coleta até a leitura.", "Identifique a etapa mais lenta e os distritos envolvidos.", "Confira as perdas por distrito."], notas: ["Datas de fluxo só existem a partir de 2026. Data ausente é falta de registro, e não etapa não realizada."] },
  { id: "clima", grupo: "Análise", titulo: "Clima, chuva e temperatura", resumo: "Condições do período no território.", telas: ["clima", "chuva", "temperatura"], caps: ["paineis"], passos: ["Escolha o território e a data na linha do tempo.", "Escolha a janela de 7, 15 ou 30 dias.", "Clique em uma área para ver a série."], notas: ["Dias de previsão aparecem identificados."] },
  { id: "abastecimento", grupo: "Análise", titulo: "Abastecimento", resumo: "Calendário de água programado pela Compesa.", telas: ["abastecimento"], caps: ["paineis"], passos: ["Escolha a data e a janela.", "Clique em uma área para ver o calendário mensal."], notas: ["O dado é a programação, e não a falta real de água."] },
  { id: "infodengue", grupo: "Análise", titulo: "InfoDengue", resumo: "Casos e incidência por município e semana.", telas: ["infodengue"], caps: ["paineis"], passos: ["Escolha o município, a doença e a semana.", "Compare a incidência no mapa e na série."], notas: ["As semanas recentes ainda podem mudar."] },
  { id: "relacoes", grupo: "Análise", titulo: "Relações", resumo: "Estudo entre ovitrampas e contexto.", telas: ["relacoes"], caps: ["paineis"], notas: ["A tela está em estudo. Associação não prova causa."] },

  { id: "painel", grupo: "Operação do ciclo", titulo: "Painel: Andamento", resumo: "O que falta no ciclo aberto, onde e com quem.", telas: ["painel"], caps: ["operacao_ver"], passos: ["Veja quantas palhetas foram lidas e quantas faltam.", "Filtre por fase e clique em um território no mapa ou na tabela.", "Alterne o andamento entre Território e Agente.", "Clique em uma armadilha para ver todo o histórico."] },
  { id: "pendencias", grupo: "Operação do ciclo", titulo: "Painel: Pendências", resumo: "Registros que exigem decisão.", telas: ["pendencias"], caps: ["pendencias", "pendencias_ver"], passos: ["Resolva as palhetas com registros divergentes.", "Veja o que pode ser recuperado do ciclo anterior.", "Confira as alterações de endereço e as palhetas sem visita."] },
  { id: "ciclos", grupo: "Operação do ciclo", titulo: "Painel: Ciclos", resumo: "Abrir, acompanhar e fechar ciclos.", telas: ["ciclos"], caps: ["ciclos"], passos: ["No calendário, clique em Abrir no ciclo planejado.", "Imprima as fichas, se a equipe usar papel.", "Ao terminar, clique em Fechar. Pendências exigem um motivo.", "Para corrigir, reabra com motivo. A versão anterior é preservada."] },
  { id: "rotas", grupo: "Operação do ciclo", titulo: "Painel: Rotas", resumo: "Quem cuida de cada OVT.", telas: ["rotas"], caps: ["rotas", "rotas_ver"], passos: ["Escolha o agente em um distrito, bairro ou OVT.", "Para várias OVTs, marque as caixas e use Atribuir.", "Clique no nome de um agente para filtrar a rota dele.", "Para férias ou faltas, use Substituição neste ciclo."], notas: ["Não é preciso cadastrar de novo a cada ciclo.", "Com um filtro ativo, trocar o agente de um distrito ou bairro altera só as OVTs visíveis.", "Gestor altera tudo, Supervisor altera o próprio distrito e Analista só consulta."] },
  { id: "digitar", grupo: "Operação do ciclo", titulo: "Apoio: Digitar fichas", resumo: "Lançar as fichas preenchidas em papel.", telas: ["digitar"], caps: ["digitar"], passos: ["Escolha o bairro ou busque pelo código da OVT.", "Confira o agente sugerido pela rota e a data.", "Escolha a situação de cada linha.", "Salve a ficha."], notas: ["A quantidade de ovos é lançada só no Laboratório."] },
  { id: "recebimento", grupo: "Operação do ciclo", titulo: "Recebimento", resumo: "Registrar a chegada das palhetas.", telas: ["apoio", "recebimento"], caps: ["apoio", "laboratorio"], passos: ["Abra Recebimento em Apoio ou em Laboratório.", "Marque as palhetas que chegaram.", "Salve. Seu login fica registrado."] },
  { id: "laboratorio", grupo: "Operação do ciclo", titulo: "Laboratório: Contagem", resumo: "Digitar os ovos de cada palheta.", telas: ["laboratorio"], caps: ["laboratorio"], passos: ["Busque pelo código ou siga a lista.", "Digite a quantidade e pressione Enter para ir à próxima.", "Salve as contagens."], notas: ["Cada palheta aceita até 3 contagens, e a última é a que vale."] },
  { id: "conferencia", grupo: "Operação do ciclo", titulo: "Laboratório: Conferência", resumo: "Revisar as leituras antes do fechamento.", telas: ["conferencia"], caps: ["conferencia", "conferencia_ver"], passos: ["Comece pelas leituras atípicas.", "Marque como conferida, ou devolva com o motivo."] },
  { id: "manutencao", grupo: "Operação do ciclo", titulo: "Manutenção EDL", resumo: "Visitas e prazo das EDLs.", telas: ["manutencao"], caps: ["edl", "edl_ver"], passos: ["Veja primeiro os locais há mais tempo sem visita.", "Para lançar uma ficha, abra o local e preencha a visita.", "Se a gestão definir um prazo, informe os dias e salve."], notas: ["Com prazo 0, nenhum local é classificado como atrasado."] },

  ...AJUDA_CAMPO.map((a, i): Artigo => ({ id: `campo-${i}`, grupo: "App de campo", titulo: a.titulo, resumo: "App de campo", telas: [], caps: ["campo"], passos: a.passos })),

  { id: "pessoas", grupo: "Administração", titulo: "Pessoas", resumo: "Cadastro usado nos seletores e nas rotas.", telas: ["pessoas"], caps: ["pessoas"], passos: ["Busque, filtre ou classifique a tabela.", "Clique em Editar ou cadastre uma nova pessoa.", "Para Supervisor, marque ao menos um distrito."], notas: ["Os distritos do Agente vêm da rota."] },
  { id: "sistema", grupo: "Administração", titulo: "Dados e processamento", resumo: "Importar, consultar e acompanhar a qualidade.", telas: ["administracao", "importar", "dados", "arquivos", "processamento", "qualidade"], caps: ["sistema_ver"], passos: ["Importar: escolha território, fontes e período e acompanhe a fila.", "Dados e Arquivos: consulte tabelas e originais, conforme a permissão.", "Processamento: escolha o motor e acompanhe as execuções.", "Qualidade: veja as verificações diárias e o que precisa de atenção."] },
];

export const artigoDaTela = (tela: string) => ARTIGOS.find((a) => a.telas.includes(tela) || a.id === tela);
