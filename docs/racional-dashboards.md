# Racional de análise e visualização de dados

Criado em 21/11/2026 e atualizado em 22/11/2026. Ele registra **o que cada painel mostra, por que mostra e de onde vem cada decisão**. As tarefas estão no [plano de ovitrampas](planejamento-ovitrampas-ciclos.md), as regras de dados em [decisões de dados](decisoes-dados.md) e a arquitetura no [racional de engenharia de dados](racional-engenharia-dados.md).

**Fontes do racional:**

- Disciplina de Análise e Visualização de Dados (AVD): apostila, aulas, estudos dirigidos e checklists, em `base/analise-visualizacao-dados/`.
- [Diretrizes Nacionais de 2025](https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_nacionais_arboviroses_urbanas.pdf) e [Nota Técnica nº 3/2025](https://www.saude.mg.gov.br/wp-content/uploads/2025/07/21-NOTA-TECNICA-No-3_2025-CGARBDEDTSVSAMS-Vigilancia-Entomologica-por-ovitrampas.pdf) do Ministério da Saúde.
- Treinamentos e planilhas da GEVACZ.
- Medições feitas nos dados do projeto.

## 1. Pergunta que orienta tudo

A AVD pede três respostas antes de desenhar: **quem olha, que decisão toma e o que faz de diferente se o número piorar** (apostila, 5.2).

No Aedes BI, a decisão central vem da Nota Técnica nº 3/2025, item 4.29: quando os indicadores das ovitrampas sobem em relação ao último monitoramento, a área deve ser inspecionada e as ações intensificadas em um raio de 200 m.

> **Pergunta principal: onde a infestação está subindo e onde a equipe deve agir neste ciclo?**

| Público provável | Tempo de uso | Decisão | Tipo de painel |
|---|---|---|---|
| Gestão da GEVACZ | Minutos, a cada ciclo | Quais distritos priorizar | Estratégico |
| Gestão do distrito | Minutos, a cada ciclo | Quais bairros e áreas acionar | Tático |
| Supervisão e operação | Durante o ciclo | O que falta coletar, ler ou corrigir | Operacional |
| Análise técnica | Sessões longas | O que se relaciona com a infestação | Analítico |

Esses públicos são uma hipótese de trabalho. Devem ser confirmados quando os perfis forem definidos e testados com quem usa o painel.

## 2. Estrutura das páginas

A AVD alerta contra misturar tipos de painel na mesma página (ED2, aula 1). Por isso, cada público tem um lugar:

```text
Visão geral (estratégico)      situação do ciclo e prioridades

Vigilância
├── Ovitrampas (tático)        mapa, ranking, histórico e ocorrências
├── EDLs (tático)              locais, cobertura e proximidade
└── Fluxo (analítico)          tempos e perdas dos ciclos passados

Contexto
├── Clima, Abastecimento e InfoDengue
└── Relações (analítico)       estudo em andamento

Operação (trabalho do ciclo atual)
├── Painel                     Andamento, Pendências, Ciclos e Rotas
├── Apoio                      Digitar fichas e Recebimento
├── Laboratório                Recebimento, Contagem e Conferência
├── Manutenção EDL             visitas e prazo opcional
└── App de campo               Minha rota, inclusive sem internet

Administração                  Pessoas, Importar, Dados, Arquivos, Processamento e Qualidade
```

**Fluxo** olha para trás e mede o processo. **Painel** olha para o ciclo aberto e diz o que fazer agora. Cada perfil vê só as telas que usa.

A Visão Geral deixa de ser uma central de links e passa a responder à pergunta principal. Os links para os painéis continuam disponíveis no menu.

## 3. Dois visuais territoriais

O usuário escolhe como quer ver o território. A escolha vale para todos os mapas e fica guardada ao recarregar.

| Visual | Unidade | Melhor para | Limitação |
|---|---|---|---|
| **Hexágonos** | 500 m | Ver padrões finos sem depender de limites administrativos | Não corresponde a uma responsabilidade da gestão |
| **Distritos e bairros** | DS, com detalhe por bairro | Decidir, cobrar e organizar equipes | Limites podem esconder variação interna |

**Por que ter os dois:** a mesma informação muda conforme a unidade usada. O hexágono mostra onde está o foco, e o distrito ou bairro mostra quem deve agir. Manter os dois lado a lado como opção evita que uma única divisão pareça a verdade.

No visual administrativo, o distrito é a visão inicial. Selecionar um distrito abre seus bairros, com caminho de volta visível.

### Como cada dado é agregado

| Dado | Hexágono | Distrito e bairro |
|---|---|---|
| Ovitrampas | Palhetas no hexágono | Distrito e bairro do cadastro |
| EDLs | Pontos no hexágono | Distrito e bairro do local |
| Chuva e temperatura | Valor do hexágono | Média ponderada pela área |
| Abastecimento | Área da Compesa no hexágono | Ponderado por economias e fração da área |
| InfoDengue | Sem dado | Valor municipal, identificado como tal |

O distrito **não é a soma dos hexágonos**: 101 dos 401 hexágonos cruzam limites de distrito.

Indicadores como o IDO são recalculados a partir das palhetas em cada nível. **Nunca se faz média de médias**, porque isso daria o mesmo peso a unidades com poucas e muitas armadilhas.

## 4. Pontos de ovitrampas e EDLs

Os pontos são camadas independentes, que podem ser ligadas ou desligadas sobre qualquer visual:

- **Desligados ao abrir**, para o mapa temático ser lido primeiro.
- **Forma diferente:** círculo para ovitrampa e losango para EDL, porque a identidade não pode depender só da cor (WCAG 1.4.1).
- **Sem tamanho proporcional por padrão:** área é um canal impreciso para comparar valores (Cleveland e McGill; lei de Stevens, apostila 2.3).
- **Agrupados em zoom baixo**, para evitar sobreposição de cerca de 2.900 pontos.
- **Detalhe ao selecionar:** código, bairro, último ciclo e situação.
- **Raio de 200 m opcional**, por ser a referência de ação da Nota Técnica nº 3/2025. Ele é chamado de área de ação, nunca de área de eficácia.

**Implementado na O47:** as camadas valem nos dois visuais, só para Recife. O detalhe da ovitrampa traz código, bairro, distrito, último ciclo e situação. O da EDL traz categoria, bairro, distrito e quantidade de referência. A área de ação aparece ao selecionar um ponto, para não cobrir o mapa. No celular, o controle de pontos abre recolhido. Pontos sem posição não aparecem no mapa.

**Privacidade:** muitas ovitrampas ficam em residências. O painel não mostra endereço, morador, agente ou matrícula. Antes de qualquer publicação aberta, a posição exata dos pontos deve ficar restrita à área com login (O26).

## 5. Indicadores e hierarquia

A regra da AVD é **um número dominante, até três de apoio e o resto sob demanda** (apostila, 5.2).

| Posição | Indicador | Por quê |
|---|---|---|
| Principal | **IDO do ciclo** | Indicador oficial de densidade, com variação entre territórios |
| Apoio | Áreas em elevação | Liga o número à decisão da Nota Técnica |
| Apoio | Cobertura do ciclo | Mostra se o resultado é confiável |
| Apoio | Variação contra o ciclo anterior | Diz se a situação melhora ou piora |
| Sob demanda | IPO, IDV, perdas, tempo de laboratório | Detalhe para análise e operação |

**Por que o IPO não é o principal:** ele é oficial, mas está saturado em Recife. Em 2026, 98,3% das leituras com contagem foram positivas, então ele quase não distingue territórios.

Todo KPI traz valor, comparação, variação com sinal e tendência (checklist de painel, item 4).

**Sem meta inventada:** não existe meta oficial nos materiais recebidos, e “um número redondo bonito não é meta” (apostila, 5.2.1). A comparação usa o ciclo anterior e o mesmo ciclo do ano anterior. Os limites de IPO de outros estados não são adotados. Por isso, também não usamos semáforo de “bom” ou “ruim” no IDO.

## 6. Escolha dos visuais

A tarefa do leitor define o gráfico (Munzner; AVD, aula 5).

| Pergunta | Visual | Por quê |
|---|---|---|
| Onde está mais alto? | Mapa coroplético | Mostra padrão espacial de uma taxa |
| Quais unidades priorizar? | Barras horizontais ordenadas | Comprimento é lido com precisão |
| Como evoluiu? | Linha por ciclo | Posição no tempo |
| Os distritos seguem o mesmo padrão? | Pequenos múltiplos com a mesma escala | Compara sem sobrepor 8 linhas |
| Em qual ciclo e local houve pico? | Mapa de calor bairro × ciclo | Muitos valores em pouco espaço |
| Como os valores se distribuem? | Boxplot ou pontos | Média sozinha pode esconder extremos |
| O contexto acompanha a infestação? | Dispersão e defasagem | Explora associação |
| Qual o valor exato? | Tabela | Melhor para consulta precisa |

**Não usar:** velocímetro, pizza com mais de 3 fatias, rosca, 3D e dois eixos Y (checklist de painel, item 5). Barras começam em zero.

## 7. Cores, escalas e legendas

| Tipo de dado | Escala | Regra |
|---|---|---|
| IDO, IDV, chuva | Sequencial, um matiz | Mais escuro significa mais |
| Variação | Divergente, com zero neutro | Sempre com sinal + ou − |
| Abastecimento | Ordinal por nível | Sempre com rótulo do nível |
| Identidade | Categórica fixa | A mesma entidade mantém a mesma cor |
| Sem dado, sem armadilha | Cinza ou hachura | Nunca parecer zero |

- **Sem arco-íris**, pois não é perceptualmente uniforme (apostila, 2.5.2).
- **Classes fixas entre ciclos.** Se a escala mudasse a cada ciclo, a mesma cor significaria valores diferentes.
- **Método declarado na legenda**, como “quebras naturais, 5 classes”. Quantis criam contraste mesmo quando os valores são próximos (apostila, 6.3.1).
- **Mesma escala em hexágono, bairro e distrito** para o mesmo indicador.
- **Toda paleta passa por três testes:** contraste, daltonismo e escala de cinza. Dizer que é acessível sem medir não vale (apostila, 2.5.3).
- **Mapa em Mercator:** é mantido porque o mapa é interativo e, na escala de um município, a distorção de área entre unidades é desprezível. Uma visão nacional deve reavaliar isso.

### Sistema visual medido (O46)

As cores e classes estão em `web/src/paletas.ts`. Qualquer mudança deve passar por `node web/scripts/medir-paletas.mjs`, que hoje aprova as 101 regras.

| Escala | Classes | Como foi definida |
|---|---|---|
| **IDO** | até 160, 160 a 240, 240 a 340, 340 a 540, 540 ou mais | Quebras naturais (Fisher-Jenks), 5 classes, em 15.998 valores de hexágonos e bairros com n ≥ 3. Explicam 90% da variância |
| **Variação** | queda ≥ 50%, queda de 15% a 50%, oscilação comum até 15%, alta de 15% a 50%, alta ≥ 50% | Classes de leitura. **Não são meta** |
| **IDV** | até 150, 150 a 240, 240 a 340, 340 a 530, 530 ou mais | Quebras naturais, explicam 90% da variância |
| **IPO** | até 70%, 70% a 80%, 80% a 90%, 90% a 97%, 97% ou mais | Quebras naturais arredondadas. A última classe reúne 86% dos valores |
| **Cobertura** | até 70%, 70% a 80%, 80% a 90%, 90% a 97%, 97% ou mais | Quebras naturais arredondadas, em azul |
| **EDLs por km²** | até 8, 8 a 15, 15 a 26, 26 a 46, 46 ou mais | Quebras naturais em 260 bairros e hexágonos com EDL, explicam 94% da variância |
| **Sem dado** | Cinza com hachura | Separado de todas as classes, também em daltonismo |

- **Medições:** vizinhas separadas em visão normal, protanopia, deuteranopia e tritanopia; claridade sempre crescente no IDO; passos visíveis em cinza; textos com pelo menos 4,5:1 nos dois temas.
- **Alta e queda têm claridade parecida em cinza por definição.** Por isso, a variação sempre leva sinal e seta.
- **Cor dos textos:** valores usam a cor de texto. A cor só aparece na seta, para o número continuar legível.

**O IDO oscila muito de um ciclo para outro.** A variação mediana é de 11,6% no município, 14,7% no distrito, 29,0% no bairro e 31,7% no hexágono. Metade das unidades sobe a cada ciclo só por oscilação. Portanto, **uma alta isolada em bairro ou hexágono não basta para declarar piora**. A Visão Geral deve usar critério mais forte, como alta em ciclos seguidos, e dizer qual é.

**Componente de KPI:** `web/src/Kpi.tsx` mostra valor, comparação com sinal, n e tendência, com descrição para leitor de tela. A tendência interrompe a linha nos ciclos sem dado, em vez de ligar os pontos.

**Narrativa (apostila, 5.3):** cada painel segue o protocolo do gráfico anotado. O título é a conclusão, a anotação aponta o que a sustenta, o resto fica em cinza, e fonte e recorte ficam declarados. A frase de abertura traz número e ação, e diz como saberemos se funcionou. Como o sistema não conhece a causa, **a frase gerada não afirma causa**: a interpretação e a recomendação são da gestão.

## 8. Tempo

- Ovitrampas são lidas por **ciclo**. Os demais dados são diários ou semanais.
- No painel de ovitrampas, chuva, temperatura e abastecimento usam a **janela real de exposição**, da instalação à coleta.
- O painel mostra a data de corte e identifica ciclos parciais.
- O ciclo mais recente pode estar incompleto. A coleta leva, em mediana, 18 dias até chegar ao distrito. Ele não é comparado como se estivesse fechado.

## 9. Integridade da leitura

- **Taxa com amostra visível:** o número de armadilhas (n) aparece junto do valor.
- **Amostra baixa:** unidades com menos de 3 armadilhas recebem hachura, sem serem escondidas.
- **Sem armadilha não é zero.** Na medição atual, cerca de 158 dos 401 hexágonos não têm ovitrampa, e 8 bairros do DS IV estão sem cobertura em 2026. O DS IV deve ser lido com esse aviso.
- **Recuperadas fora do cálculo (D20):** o painel informa quantas ficaram de fora em cada ciclo, porque o IDO pode diferir dos resumos da GEVACZ.
- **Correlação não é causa.** Relações com chuva, água ou EDLs são chamadas de associação, e proximidade de EDL não prova eficácia.
- **Paradoxo de Simpson:** toda relação no painel analítico pode ser estratificada por distrito (apostila, 2.7.2).
- **Procedência visível:** cada painel informa fonte, atualização e versão do ciclo.
- **Correções explícitas:** um ciclo reprocessado mostra que foi atualizado.

## 10. Painéis

### Visão Geral

**Quem olha:** gestão da GEVACZ e dos distritos, a cada ciclo. **Decisão:** quais bairros inspecionar primeiro. **Se piorar:** inspecionar e intensificar as ações em raio de 200 m (Nota Técnica nº 3/2025, item 4.29).

A página segue a estrutura de narrativa da apostila (5.3.1):

| Ato | Na tela |
|---|---|
| **Conclusão** | Título com número e posição, como “O IDO caiu 15,1% no ciclo 12 de 2026, mas 3 bairros seguem em elevação sustentada” |
| **Evidência** | IDO dominante, três KPIs de apoio, mapa, lista de prioridades, evolução e distritos |
| **Objeção** | “Antes de concluir”: perdas, queda de cobertura, bairros sem classificação, sem armadilha e idade do dado |
| **Ação** | “O que fazer com isso”: o que fazer e como saber se funcionou |

**Critério de prioridade.** Testei quatro regras em 3.179 combinações de bairro e ciclo, medindo quantas continuavam acima do padrão no ciclo seguinte. Sem filtro, isso acontece em 29,4%.

| Regra | Bairros marcados | Continuam altos |
|---|---:|---:|
| Alta de 15% no ciclo | 35,1% | 37,1% |
| Duas altas seguidas de 15% | 6,6% | 43,1% |
| 25% acima da média dos 6 ciclos anteriores | 21,5% | 51,0% |
| **Dois ciclos seguidos 25% acima dessa média** | **6,7%** | **51,9%** |

- **Elevação sustentada** é a última regra e define a prioridade. **Alta neste ciclo** é só o ciclo atual e pede acompanhamento.
- Exige pelo menos 10 palhetas examinadas e 6 ciclos de histórico. Fora disso, o bairro não é classificado.
- **É critério de priorização, não meta nem previsão:** cerca de metade dos bairros marcados segue alta no ciclo seguinte. O limite deve ser validado com a GEVACZ.
- Os títulos são gerados por regras testadas em `web/scripts/testar-narrativa.mjs` e não afirmam causa.
- A chuva e a temperatura da janela aparecem como contexto, sem explicar a variação.
- Se o mapa de fundo não carregar, os dados continuam visíveis sobre um fundo neutro.

### Seletor de visual (O21)

Chuva, Temperatura e Abastecimento têm o seletor **Hexágonos | Distritos e bairros**, só para Recife. A escolha e o distrito aberto ficam guardados ao recarregar e valem nas três abas. O InfoDengue continua municipal.

- **Caminho:** Recife por distrito, depois os bairros do distrito, com volta visível. Selecionar um bairro o destaca no mapa.
- **Título com a conclusão:** diz qual unidade se destaca, com número e diferença para Recife. Não afirma causa.
- **Previsão não é fato:** se a janela inclui dias previstos, o título começa por “Com previsão”.
- **Empate não tem vencedor:** valores iguais na precisão exibida aparecem juntos no título, e nenhuma barra recebe destaque se todas forem iguais.
- **Gráfico anotado:** barras ordenadas a partir de zero, a líder em cor, as demais em cinza e uma marca com o valor de Recife.
- **Abastecimento:** começa por quem tem menos água. A unidade tem média de horas, então usa classes de horas, e não os níveis de regularidade das áreas.
- **Acessível:** cada linha é um botão com nome e valor, e o ranking é a alternativa em texto ao mapa.

### Ovitrampas

**Quem olha:** gestão dos distritos e análise técnica. **Decisão:** quais bairros acionar e se o problema é pontual ou repetido.

| Pergunta | Visual |
|---|---|
| Onde está mais alto? | Mapa nos dois visuais, com classes fixas e pontos opcionais |
| Quem priorizar? | Ranking com barras a partir de zero, marca de Recife e n |
| Como evoluiu? | Linha da unidade contra Recife, sem dois eixos, com rótulo direto e pico anotado |
| É pontual ou se repete? | Mapa de calor bairro × ciclo, nos últimos 24 ciclos |

- **Indicadores:** IDO, IDV, IPO e Cobertura. Cada um tem classes fixas por quebras naturais. Cobertura usa azul, para não ser confundida com infestação.
- **IPO saturado:** 84% das unidades têm 100%. O painel avisa isso, e o título destaca as exceções abaixo de 90%, e não quem chegou a 100%.
- **Amostra pequena não lidera:** só unidade com 10 ou mais palhetas recebe destaque. Com menos de 3, vai para o fim e aparece com hachura.
- **Ciclo sem dado interrompe a linha**, em vez de ligar os pontos vizinhos.
- **Alternativas em texto:** o ranking, a tabela da série e os valores das células ficam disponíveis para leitor de tela.

### EDLs

**Quem olha:** gestão da GEVACZ e dos distritos. **Decisão:** onde expandir ou revisar a estratégia. **Se piorar:** avaliar EDLs nos bairros prioritários sem cobertura.

| Pergunta | Visual |
|---|---|
| Onde estão? | Mapa de EDLs por km² nos dois visuais, com os pontos já ligados |
| Falta onde mais importa? | Bairros prioritários do ciclo, começando pelos sem EDL |
| Como se distribuem? | Tabela por distrito, com densidade e ovitrampas a até 200 m |
| Em que tipo de local? | Barras por categoria |
| A rede cresceu? | Quantidade anual informada pela GEVACZ |

- **Não mede eficácia.** Sem datas de instalação, não há antes e depois, e estar perto de uma EDL não prova efeito.
- **“A até 200 m” é proximidade.** O raio é a referência de ação da Nota Técnica nº 3/2025, e não uma área de eficácia. Ele substitui o antigo número de 37,7% a 400 m, que não deve ser reutilizado.
- **Manutenção sem registro não é atraso.** Com zero visitas registradas, o painel diz que ainda não pode avaliar.
- **Sem EDL é zero conhecido,** diferente de “sem dado”. Aparece com hachura leve.
- **Densidade por km² é uma comparação limitada,** porque a área inclui morros, mangues e áreas verdes.
- Aqui os pontos de EDL abrem ligados, por serem o próprio assunto do painel. Nos demais mapas, continuam desligados.

### Chuva, Temperatura e Abastecimento

Mantêm a base atual e ganham o seletor de visual, título com conclusão e comparação com o período anterior.

### InfoDengue

Continua municipal. A base aberta de casos com bairro existe no archive, mas tem campos pessoais, como nascimento e logradouro. Seu uso exige avaliação própria e **somente em forma agregada** (O51, adiada em 22/11/2026 porque a base demora a ser atualizada).

### Relações

Dispersão, defasagem e pequenos múltiplos por distrito, com aviso de que mostram associação.

### Fluxo

**Quem olha:** supervisão e coordenação. **Decisão:** o que cobrar, em qual distrito e em qual etapa. **Se piorar:** verificar o fluxo no distrito e a causa das perdas.

| Pergunta | Visual |
|---|---|
| O que ainda não chegou? | Alerta com os ciclos vencidos sem leitura no sistema |
| Quanto demora? | Mediana da coleta ao envio, com comparação, P90 e tendência |
| Em qual etapa? | Barras por etapa, com a mais lenta em destaque |
| Em qual distrito? | Tabela distrito × etapa, com intensidade por coluna |
| Onde se perde? | Barras de perda por distrito, com sem acesso, extravio e recuperadas |
| Está melhorando? | Linhas de tempo até a leitura e até o envio, por ciclo |

- **Só 2026 tem datas de fluxo.** O envio ao distrito só aparece a partir do ciclo 8. Em ciclos anteriores, o painel mostra só as perdas e diz por quê.
- **Falta de data é falta de registro,** e nunca é apresentada como etapa não realizada.
- **Medianas não se somam.** Cada etapa usa as palhetas com as duas datas válidas, então não há barra empilhada.
- Intervalo negativo ou com coleta de baixa confiança fica fora da mediana.
- Não há meta oficial de prazo. A referência é o próprio histórico.

### Painel do ciclo

**Quem olha:** gestão e supervisão. **Decisão:** o que falta no ciclo aberto, com quem e onde. **Se piorar:** redistribuir a rota ou resolver a pendência.

| Pergunta | Visual |
|---|---|
| Em que fase está cada palheta? | Mapa de fases, com as EDLs como camada opcional |
| Onde está atrasado? | Andamento por território, com barra de fases |
| Quem está atrasado? | Mesmo andamento agrupado por agente |
| O que exige decisão? | Aba Pendências |
| Quem cuida de cada OVT? | Aba Rotas, com a carga de cada agente |

### App de campo

**Quem usa:** agente na rua, com uma mão, sol e sinal instável. **Decisão:** qual a próxima armadilha.

- Abre na **rota inteira**, e Distrito e Bairro são filtros opcionais.
- **Um controle por linha** e área de toque de pelo menos 44 px.
- Distância em m até 999 e em km a partir daí, com vírgula decimal.
- O topo informa quando os dados foram atualizados, o que importa mais sem sinal do que "tudo enviado".
- OVT fora da rota recebe aviso, mas o registro continua permitido, porque a realidade de campo pode exigir.

## 11. Acessibilidade

- Todo gráfico tem nome e descrição que **começam pela conclusão e trazem números**.
- Todo mapa e gráfico tem tabela alternativa com os mesmos dados.
- Controles nativos, navegação por teclado e foco visível.
- Nenhuma informação só no passar do mouse (WCAG 1.4.13).
- Contraste de 4,5:1 para texto e 3:1 para elementos gráficos.
- Validação com axe e conferência manual em tema claro, escuro e celular.

## 12. Auditoria do que já existe

| Item atual | Avaliação | Ação |
|---|---|---|
| Mapa, zoom compartilhado e tema | Base sólida | Manter |
| Tabela alternativa e descrição nos gráficos principais | Bom começo | Estender a todos e iniciar pela conclusão |
| Classe `.sr-only` | Correta | Manter |
| Escalas de chuva e temperatura | Contínuas e declaradas | Medir contraste e daltonismo |
| Níveis do abastecimento | “Regular” (2,05:1) e “Pouca água” ficam abaixo de 3:1 sobre o fundo claro | Manter rótulos e adicionar contorno |
| Visão Geral como central de links | Não responde a uma pergunta | Substituir |
| Títulos descritivos | Não dizem a conclusão | Revisar |
| KPIs | Parte sem comparação | Incluir comparação e variação |

## 13. Critério de pronto de cada painel

Um painel só é concluído quando:

1. Responde quem olha, que decisão toma e qual a mensagem.
2. Passa no **teste dos 5 segundos** com alguém que não participou da construção.
3. Tem um elemento dominante e no máximo três de apoio.
4. Todo KPI tem comparação, sinal, unidade e n.
5. Mapas usam taxa, classificação declarada e estado “sem dado”.
6. Valores conferem com a fonte e com os totais de outro nível.
7. Passa no axe, no teclado e em tema claro, escuro e celular.

## 14. Registro de decisões

| ID | Decisão | Motivo |
|---|---|---|
| V01 | A pergunta principal é onde a infestação sobe e onde agir | Nota Técnica nº 3/2025, item 4.29 |
| V02 | Uma página por tipo de painel | AVD, ED2 aula 1 |
| V03 | Dois visuais: hexágonos, ou distritos e bairros | Padrão fino e responsabilidade de gestão |
| V04 | Distrito não é soma de hexágonos, e não há média de médias | 101 hexágonos cruzam limites |
| V05 | Pontos opcionais, desligados ao abrir | Mapa temático primeiro |
| V06 | Ovitrampa e EDL diferem por forma | WCAG 1.4.1 |
| V07 | IDO é o indicador principal | IPO saturado em 98,3% |
| V08 | Comparar com períodos, sem meta inventada | Não há meta oficial |
| V09 | Classes fixas entre ciclos e método na legenda | Comparabilidade |
| V10 | Mostrar n e tratar amostra baixa | Taxas com n pequeno são instáveis |
| V11 | Sem armadilha é diferente de zero | Evita falsa ausência |
| V12 | Exposição real entre instalação e coleta | Ciclo oficial e fluxo de campo |
| V13 | Relações são associação e podem ser estratificadas | Simpson e limitação dos dados |
| V14 | Sem dados pessoais nos painéis | LGPD e residências |
| V15 | Acessibilidade é critério de pronto | AVD, Unidade V |
| V16 | Palhetas recuperadas ficam fora de IPO, IDO e IDV, e o painel informa quantas são | Decisão D20: fora do período de coleta e sem manutenção |
| V17 | Classes do IDO por quebras naturais e fixas entre ciclos | Comparabilidade, AVD 6.3.1 |
| V18 | Alta isolada não declara piora em bairro ou hexágono | Oscilação mediana de 29% a 32% entre ciclos |
| V19 | Título com a conclusão, anotação e resto em cinza, sem afirmar causa | Protocolo do gráfico anotado, apostila 5.3.2 |
| V20 | Título distingue previsão de fato e não elege vencedor em empate | Integridade da leitura |
| V28 | O corte do mapa de calor (como IDO ≥ 340) é o início das classes altas da escala por quebras naturais, sem valor de meta ou risco oficial, e isso aparece no painel | Não inventar metas |
| V30 | A malha se chama "Malha hexagonal", pois é uma grade própria de 500 m de lado e não H3. Cada célula é "Hexágono 402 · Várzea": código fixo e bairro de maior área, com o segundo bairro quando cobre ao menos 30% | Identificação estável, sem nomes inventados |
| V31 | Três visões territoriais: Malha hexagonal (onde está o foco), Distritos (qual gestão, abrindo seus bairros) e Bairros (os 94 da cidade, sem filtro). A preferência antiga abre em Distritos | Cada visão responde a uma pergunta |
| V32 | Com distrito aberto, o mapa de calor avisa quantos bairros têm leitura no ciclo, sem explicar a causa | Recorte declarado (apostila 5.3.2) |
| V33 | InfoDengue e Abastecimento têm cores centralizadas e medidas, com ΔE ≥ 8 entre classes vizinhas em visão normal e nos três tipos de daltonismo. As quebras não mudaram | O48, teste em `medir-paletas` |
| V34 | EDLs filtram o mapa por tipo de local, sem alterar os números da página. Operação mostra palhetas examinadas e fora do cálculo por ciclo, para perda de amostra não parecer queda de ovos | O57 e O58 |
| V35 | Contexto em três janelas lado a lado (15 a 28 dias antes, 14 dias antes e exposição), calculadas sob demanda pela média da área. Por isso a exposição pode diferir um pouco do contexto por palheta do gold (102 mm contra 99 mm no ciclo 12) | Chuva de hoje não explica o ciclo atual |
| V36 | EDLs comparam a mediana de ovos perto e longe no raio escolhido, sempre com o aviso de que não mede eficácia, pois o cadastro é o atual e as EDLs podem estar onde já havia mais ovos | Herdado do `cesar-aedes-bi` |
| V37 | Relações usa Spearman com intervalo de 95%, depois de comparar cada ciclo com o mesmo número de ciclo nos outros anos. Janelas fixas, contexto municipal e aviso de associação. Abastecimento fica de fora até haver mais ciclos | O49, apostila e ED2 aula 2 |
| V38 | Visão geral mostra sinais de chuva e temperatura na janela anterior ao ciclo com associação mais clara com o IDO, comparados ao mesmo ciclo dos outros anos. É aviso de contexto: não prevê nem afirma causa. Abastecimento entra quando houver mais de um ano | Análise de 22/11/2026: chuva r = 0,48 em 14 e 30 dias, temperatura r = −0,48 em 30 dias, sem sinal de 31 a 60 dias |
| V39 | Visão geral traz o preparo da equipe: previsão de 7 dias e onde está sem água programada hoje. Substitui os sinais da V38. Relações mostra só “em estudo”, substituindo a tela da V37, e o método fica em `metodologia-relacoes.md` | Decisão de 22/11/2026 |
| V40 | O seletor se chama **Malha, Distritos e Bairros**, porque a malha depende da fonte: hexágonos em chuva e ovitrampas, áreas da Compesa em abastecimento. Substitui o nome “Malha hexagonal” da V30 | Decisão de 22/11/2026 |
| V41 | Manutenção EDL não classifica atraso enquanto não houver prazo definido | Sem visitas oficiais, “0 atrasados” sugeria que tudo estava em dia |
| V42 | Ocorrências repetidas ficam em uma visão da aba Ovitrampas, com padrão de 3 ou mais em 12 ciclos | 13% das OVTs somam 70% das ocorrências. Traz endereço, por isso só existe no modo local até haver login |
| V43 | Ovitrampas explica IPO, IDO, IDV e Cobertura com fórmula e exemplo do ciclo, e a Visão geral leva até essa explicação por um link. Ovitrampas compara oficial e com recuperadas em um resumo de 6 ciclos | Siglas e efeito das recuperadas precisam ser legíveis sem consultar documentação |
| V44 | Um único seletor de ciclo em barra fixa no topo | Dois seletores na mesma página geravam dúvida sobre qual valia |
| V45 | Ocorrências por malha, distrito e bairro, com filtros de situação em ordem alfabética. Substitui a restrição ao modo local da V42, pois agora há login e mascaramento | Mostrar onde melhorar o trabalho |
| V46 | Painel do ciclo com colunas classificáveis, EDLs no mapa e atualização automática | Quem acompanha o ciclo precisa ver o que mudou sem recarregar |
| V47 | Menu reduzido: Ciclos, Rotas e Pendências viram abas do Painel, e Recebimento e Conferência ficam nas áreas que os executam | Menos itens e cada tarefa junto de quem a faz |
| V48 | Telas e ações variam por perfil, e o bloqueio real fica no servidor | Interface mais simples sem depender de esconder botões |
| V49 | Rotas em árvore Distrito, Bairro e OVT, com herança, carga por agente e filtro por agente | A atribuição acontece em blocos, e a exceção é por OVT |
| V50 | Rota fixa por padrão, com substituição só no ciclo | Agentes costumam manter a rota, e não se deve recadastrar a cada ciclo |
| V51 | App de campo abre na rota inteira, com filtros opcionais e um controle por linha | Boa prática móvel e pedido do responsável |
| V52 | Supervisor vê aviso do distrito em que está limitado. Painéis analíticos seguem com a cidade toda | Recorte declarado, e comparar territórios continua útil |
| V54 | Ficha da OVT no mapa de Ovitrampas, com todos os ciclos, comparação com o bairro e busca por código. Sem leitura nunca aparece como zero | O indicador do território esconde a armadilha que precisa de ação |
| V55 | Em Ocorrências, a cor mede a parcela das coletas com ocorrência, com verde para nenhuma, e os bairros têm nome no mapa | A parcela de OVTs reincidentes mudava com o mínimo escolhido e misturava zero com valores baixos |
| V56 | Ao selecionar um território, gráfico e contexto ficam ao lado do mapa, e o ranking fica abaixo. Hexágono selecionado recebe contorno e permite voltar | A resposta ao clique precisa aparecer onde a pessoa está olhando |
| V57 | Menu segue a jornada da palheta: Início, Operação (Painel do ciclo, Digitar fichas, Recebimento, Laboratório, Manutenção de EDLs), Vigilância, Contexto, e Cadastro e Administração no rodapé. Cada perfil abre na própria tarefa, e o menu mostra contadores do que pede ação | Nomes de perfil no menu escondiam a tarefa, Recebimento aparecia duas vezes e o trabalho diário ficava abaixo das análises (revisão de produto de 25/11/2026) |
| V58 | Início substitui a Visão Geral: faixa do ciclo aberto, último ciclo publicado (KPIs, mapa e prioridades) e preparação da equipe. Evolução e distritos ficam só em Ovitrampas, e os quatro atos da V22 viram um bloco recolhível de próximos passos e limites | A Visão Geral repetia a página Ovitrampas e não mostrava o ciclo em andamento |
| V59 | Progresso do ciclo numa barra única: a barra inteira são as palhetas previstas e cada uma aparece num só pedaço (contadas, em andamento, a visitar, sem contagem). A mesma barra serve ao Painel, à aba Ciclos e ao Início | O funil acumulado e as três barras da aba Ciclos não fechavam a mesma conta |
| V60 | "Contagem" substitui "leitura" e "lida" nos textos, porque o laboratório conta ovos. Os nomes no banco não mudam. Fluxo vira a aba Histórico do Painel do ciclo, Abastecimento vira aba de Clima e água, Relações sai do menu, e Ovitrampas e EDLs ganham abas | "Lida" podia ser confundida com a leitura da ficha, e as páginas longas pediam rolagem para achar cada visual |
| V61 | "Elevação sustentada" vira "Alta há 2 ciclos", e cada bairro da lista mostra IDO, média dos 6 ciclos anteriores e diferença, com a regra no subtítulo e no glossário | O termo e o "+X% sobre Y" não diziam o que era comparado nem por quanto tempo (D26 não muda) |
| V62 | Abastecimento: manchete em % dos imóveis com dias sem água programada (Intermitente e Crítico), com as áreas como apoio. Em Ocorrências, ciclo sem ocorrência fica verde suave, com legenda | Contar áreas pesava igual áreas pequenas e grandes, e a célula vazia não dizia que estava tudo certo |
| V63 | Reincidente passa a ser 3 ou mais ocorrências nos últimos 6 ciclos, no Painel, na aba Ocorrências (padrão) e no app de campo. O app mostra o selo na rota e o motivo ao abrir a OVT, sem filtrar nem reordenar a rota. O encerramento do ciclo vira seção com lista de conferência e botão no Andamento | 3 em 12 marcava OVTs com problema antigo. O agente é quem pode agir antes da falha. Fechar o ciclo não era encontrado (revisão de 25/11/2026; substitui o padrão de 12 ciclos da V42) |
| V64 | Pendências mostram só o que pede decisão. Mudança de endereço ganha Abrir no cadastro, Cadastro atualizado e Descartar, registrados como evento `endereco` e contados no menu. Palhetas sem visita saem da aba. O quadro de chuva, temperatura e água antes e durante o ciclo sai de Ovitrampas até haver relação estabelecida. O aviso de EDLs sem posição leva ao Cadastro filtrado | Informação sem ação possível só ocupa espaço (revisão de 25/11/2026) |
| V53 | Ajuda por tarefa no menu, com ? no título de cada página e tooltips só em termos e controles pouco óbvios. Tooltips abrem por clique, toque e teclado, e manual e tooltips leem a mesma fonte | Celular não tem hover (WCAG 1.4.13), e textos duplicados acabariam divergindo |
| V29 | Título afirma o achado sem causa não comprovada. A ação fica em recomendação separada, pois a Big Idea completa exige uma causa que os dados não sustentam | Knaflic (2015), apostila 5.3 e ED2 aula 2 |
| V21 | Prioridade por dois ciclos 25% acima da própria média recente | Marca 6,7% dos bairros, e 51,9% seguem altos, contra 29,4% sem filtro |
| V22 | Visão Geral em quatro atos: conclusão, evidência, objeção e ação | Apostila 5.3.1 |
| V23 | Amostra menor que 10 não recebe destaque no ranking | Taxa instável não deve definir a mensagem |
| V24 | No IPO saturado, destacar exceções abaixo de 90% | 84% das unidades têm 100% |
| V25 | Tempos por mediana, sem empilhar etapas | Medianas não se somam |
| V26 | Data ausente é falta de registro, e não etapa não realizada | Só 2026 tem datas de fluxo |
| V27 | Painel de EDLs mostra presença e proximidade, sem medir eficácia | Sem histórico de instalação |

## Revisão dos títulos (22/11/2026, O56)

Critério: apostila 5.3, estudo dirigido ED2 aula 2 e Knaflic (2015). O título afirma um achado, com número e posição. A Big Idea completa também pede causa e ação, mas os dados não comprovam causa, por isso a ação fica em “O que fazer”.

| Painel | Resultado |
|---|---|
| Visão geral | Títulos passam. O contexto agora declara o período e que as semanas anteriores ainda não entram |
| Ovitrampas | Ranking e mapa de calor passam, com empate sem vencedor. “Ovitrampas por território” segue como nome da página |
| Operação | Título principal reescrito como achado. Tempos e perdas passam |
| EDLs | Passam. Nenhum título afirma eficácia, e a expansão cita a fonte |
| Contexto | Títulos por unidade passam: previsão é identificada e empate não elege vencedor |
| Administração | Títulos descritivos mantidos, pois são telas de trabalho e não de análise |

A revisão foi feita sem validação humana. O teste dos 5 segundos continua pendente na O50.
