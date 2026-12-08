# Decisões de dados

> Registro histórico. Para o funcionamento e as decisões vigentes em 21/11/2026, consulte o [guia operacional](guia-operacional.md). O porquê da arquitetura está no [racional de engenharia de dados](racional-engenharia-dados.md).


Registro das escolhas que mudam os números exibidos no Aedes BI. Medições feitas em 21/11/2026.

## D01. Superfície de chuva usa somente estações automáticas

**Decisão:** a interpolação e a chuva da cidade usam apenas estações automáticas da APAC e do CEMADEN (18 das 21 de Recife). As 3 convencionais continuam guardadas, passam pelo QC e aparecem como pontos clicáveis no mapa, mas não entram no cálculo.

**Por quê:**

- **Continuidade:** das 3 convencionais, só Alto da Brasileira segue ativa. Várzea parou em 04/06/2024 e Codecipe em 21/05/2025.
- **Atualização:** a API de 24 h da APAC traz as automáticas. As convencionais só chegam pelo histórico diário.
- **Sem perda de qualidade:** escondendo cada estação automática e estimando pelas demais, o resultado não piorou.

| Rede usada na interpolação | Correlação diária | Erro médio | Erro em dias com 10 mm ou mais |
|---|---:|---:|---:|
| Automáticas + convencionais | 0,87 | 1,55 mm | 6,53 mm |
| Somente automáticas | 0,87 | 1,50 mm | 6,44 mm |
| Open-Meteo, para comparação | 0,40 | 4,72 mm | 20,2 mm |

**Consequências:**

- A primeira automática válida é de 01/02/2024. Antes disso não há superfície da APAC, e o mapa e a chuva da cidade usam o Open-Meteo, com a fonte indicada.
- Alto da Brasileira mede 40% acima da mediana da rede. Sem ela, o noroeste da cidade depende de Guabiraba e Nova Descoberta.

## D02. Como a chuva vira área

1. O QC da base marca cada dia de cada estação (`FALTANTE_APAC`, `MES_AUSENTE`, `PICO_ESPURIO`, `ZERO_FALSO` etc.). Só dias `OK` são usados.
2. Estações com alerta de viés ficam fora. Hoje é o caso de Imbiribeira.
3. Recife é dividido em 401 hexágonos de 500 m de lado.
4. Cada hexágono recebe a média das até 4 estações mais próximas, dentro de 20 km, com peso 1/distância². O raio cobre a cidade inteira nos meses em que a rede está reduzida. Nesses casos, parte do norte e do oeste fica a mais de 10 km da estação mais próxima, e o painel mostra a distância média usada.
5. A superfície só é gerada com pelo menos 5 estações automáticas aprovadas no dia. Foram 335 dias em 2024, 355 em 2025 e 313 em 2026.
6. Para cada hexágono e dia sem superfície APAC, incluindo o dia corrente ainda incompleto, usa-se o Open-Meteo quando disponível. Os acumulados combinam os dias de ambas as fontes quando necessário e informam a origem. Se faltar dado das duas fontes em algum dia, o acumulado não é exibido.

O raio de 20 km foi mantido após a [comparação exploratória em Recife e em amostra regional](analise-metodo-chuva.md). A amostra do Sertão é limitada e não houve estação elegível em São Francisco; validar novamente com mais dados estaduais.

A superfície é uma estimativa. Ela não representa medição por bairro e pode suavizar chuvas muito localizadas.

## D03. Calendário e relatório da Compesa

| | `compesa_calendario` | `compesa_relatorio` |
|---|---|---|
| Fonte na API | Tabelas `ID_DIAS` (5) e `ID_SIC` (2) | Tabela `Abast_Relatorio` (7) |
| Conteúdo | Períodos com água e serviços programados | Resumo mensal por área: dias e horas com e sem água |
| Granularidade | Início e fim de cada período | Um registro por área e mês, com regime por dia |
| Quando existe | Antes e durante o mês | Só depois que o mês fecha |
| Uso no Aedes BI | **Fonte do mapa** | **Descartado** em 25/11/2026 |

Em outubro de 2026, os dois coincidiram em 7.125 de 7.125 dias-área comparados. Em 25/11/2026 o relatório foi **descartado**: o calendário é atualizado todo dia e é a fonte do painel, enquanto o relatório só existe depois que o mês fecha e gerava divergências sem uso. A coleta diária, a importação histórica, a conferência e a regra de qualidade "Áreas-mês em que calendário e relatório divergem" foram removidas. As tabelas `silver.abastecimento_relatorio_versao` e `gold.abastecimento_conferencia_mes` ficam no banco, sem atualização, com o que já foi coletado.

Ambos descrevem o abastecimento **programado**. Nenhum mede a água que chegou à torneira.

## D04. Leitura do calendário da Compesa

A API só lista períodos **com água**. Não existe registro de "sem água" nem de "não publicado".

- **Mês publicado:** pelo menos metade das áreas tem período iniciado no mês.
- **Mês publicado, área com período:** horas programadas.
- **Mês publicado, área sem período no dia:** sem água (0 h), inclusive em dias futuros do mês.
- **Mês não publicado:** vale o período que existir. O restante aparece como "calendário não publicado".
- **Dia não consultado:** sem dados.
- **Manutenções:** são sinalizadas e não descontam horas.

## D05. Motor de transformação plugável

**Decisão:** a superfície de chuva é gerada por um motor escolhido no interruptor da aba **Processamento**, salvo em `ops.configuracao`. O padrão é `postgres`, e `spark` é opcional. Os dois gravam no mesmo contrato, e a API lê sempre `gold.chuva_celula_dia`.

**Por quê:**

- O volume atual não justifica Spark: com 402.203 linhas, o Postgres levou 3,9 s e o Spark 9,0 s.
- O projeto precisa estar pronto para escalar. Em cerca de 4 milhões de linhas, os dois empataram neste ambiente.
- O Spark exige Java e uma imagem de 3,68 GB, então não deve ser obrigatório para rodar a solução.

**Regras:**

- Motores são intercambiáveis somente se produzirem o mesmo resultado. Na validação, as 402.203 linhas foram idênticas.
- O Spark roda em worker e fila próprios, ativados pelo perfil `spark` do Compose.
- Se o Spark estiver indisponível ou falhar, o fluxo avisa e conclui em Postgres.
- A publicação valida a carga e troca os dados em uma única transação.

Medições e comandos estão em [evolucao-aulas.md](evolucao-aulas.md#3-pyspark-como-motor-plugável).

## D06. Qualidade como etapa do pipeline

**Decisão:** o fluxo `qualidade-dados` roda diariamente e registra 15 verificações de atualidade, validade, completude e consistência em `ops.qualidade_resultado`. O painel mostra o resumo e lista o que não passou.

Alertas não bloqueiam a coleta, porque um dado bruto perdido não volta. O bloqueio acontece só na publicação de gold, quando a carga viola o contrato.

## D07. Modelo canônico por território e fonte

**Decisão:** as tabelas passam a ter nome de assunto, não de fornecedor. Estações, células e áreas guardam `municipio_ibge` e `fonte_id`, e os fatos herdam esse contexto pela chave da dimensão.

| Camada | Tabelas principais |
|---|---|
| Referência | `ref.municipio`, `ref.fonte`, `ref.fonte_municipio`, `ref.estacao`, `ref.ponto_clima`, `ref.area_abastecimento`, `ref.grade_chuva` |
| Silver | `chuva_estacao_dia_versao`, `chuva_estacao_leitura`, `chuva_estacao_qc`, `clima_celula_dia_versao`, `clima_celula_previsao`, `abastecimento_captura`, `abastecimento_evento`, `abastecimento_relatorio_versao`, `arbovirose_semana_versao` |
| Gold | `chuva_celula_dia`, `abastecimento_area_dia`, `abastecimento_conferencia_mes`, `estacao_qc`, `v_clima_dia` |

**Para incluir uma fonte:**

1. Cadastrar em `ref.fonte` e os municípios atendidos em `ref.fonte_municipio`, com os parâmetros próprios.
2. Criar um adaptador que grave a resposta original no bronze e traduza os campos para a silver canônica.
3. Usar um id interno estável e guardar o id do fornecedor em `codigo_externo` ou `id_externo`.
4. Manter campos exclusivos da fonte em JSON até que mais de uma fonte precise deles.

**Limite atual:** APAC e InfoDengue já leem os parâmetros por município. Compesa, Open-Meteo e a grade de chuva ainda assumem Recife e precisam ser generalizados ao incluir outro município.

## D08. Abastecimento vem do calendário diário da API

O mapa usa os períodos do calendário (`ID_DIAS`), convertidos em horas por dia. Essa granularidade permite agregar por semana epidemiológica, mesmo atravessando meses. O relatório mensal serve só para conferência.

As classes de horas são: **0 h**, **até 6 h**, **6 a 12 h**, **12 a 24 h** e **24 h**. Períodos publicados até 23:59 contam como 24 h. Entre 23/10 e 21/11/2026, só 0,5% dos dias-área ficaram entre 0 e 3 h, e 12 h foi o regime parcial mais comum, por isso 12 h fica na classe de 6 a 12 h.

## D09. Navegação por assunto

**Decisão:** o painel separa as análises em **Visão geral, Chuva, Temperatura, Abastecimento e Arboviroses**. Importar, Dados, Arquivos e Processamento ficam em **Administração**. A data selecionada é compartilhada entre as abas.

**Por quê:** cada tela responde a uma pergunta e mantém uma mensagem dominante, como recomenda o material de AVD. "Abastecimento" descreve o assunto, e a Compesa aparece como fonte.

## D10. Arboviroses por município

- O mapa cobre os 185 municípios de Pernambuco e mostra **casos por 100 mil habitantes**, não contagem absoluta.
- As classes são fixas: 0, até 10, 10 a 50, 50 a 100, 100 a 300 e 300 ou mais. Assim, períodos diferentes continuam comparáveis.
- O período padrão acumula 4 semanas, porque a taxa semanal oscila muito em municípios pequenos.
- O ranking considera municípios com 20 mil habitantes ou mais.
- O **consolidado** soma casos e estimativas. Rt e intervalos não são somados, e o alerta exibido é o maior entre as doenças.
- Estimativa, mínimo e máximo aparecem só nas **8 semanas mais recentes**. Nas semanas fechadas, eles coincidem com os casos notificados.
- Cada semana é exibida com número e período, por exemplo `SE 45/2026 · 08/11 a 14/11/2026`. A semana epidemiológica vai de domingo a sábado, e o ano tem 52 ou 53 semanas.

## D11. Alcance atual do PySpark

O interruptor de `ops.configuracao.motor_transformacao` vale para as etapas registradas em `pipelines/aedes/motores.ETAPAS`: QC e superfície de chuva, clima diário, consolidado InfoDengue e horas diárias de abastecimento Compesa. As coletas continuam em Python. O Postgres permanece como motor padrão e fonte lida pela API; quando solicitado, o PySpark calcula a etapa e publica o mesmo contrato Gold no Postgres. A superfície de chuva também grava seu resultado intermediário particionado por município no RustFS, em `gold/chuva_celula_dia_municipio/`; esse Parquet não é fonte de dados nem substitui as tabelas Postgres.

## D12. Tema claro e escuro

O painel segue o tema do sistema até a pessoa escolher outro, e a escolha fica salva no navegador. O tema é aplicado antes da primeira pintura para não piscar. O mapa-base continua claro nos dois temas, para as escalas de cor terem a mesma leitura. A verificação usa as regras WCAG 2 A e AA do axe-core.

## D13. Abastecimento como tendência a estocar água

**Pergunta:** quais áreas têm pouca água por dia ou passam dias sem água e, por isso, podem armazenar água em recipientes que viram criadouros?

O mapa mostra **um único indicador**, a tendência a estocar água, em uma janela de **7, 15 ou 30 dias** encerrada na data selecionada. Horas médias, dias sem água e sequências ficam no detalhe da área. A janela de 1 dia foi removida porque não consegue identificar sequências de 3 dias.

| Nível | Regra |
|---|---|
| Contínuo | 24 h todos os dias |
| Regular | Água todo dia, com mais de 12 h em média |
| Pouca água | Água todo dia, com até 12 h em média |
| Intermitente | 1 ou 2 dias seguidos sem água |
| Crítico | 3 ou mais dias seguidos sem água |

- A cor vai de azul (mais água) a laranja e vermelho (falta). Áreas críticas também têm contorno, para não depender só de cor.
- A regra olha primeiro a sequência sem água e usa as horas só para quem teve água todos os dias. Elevar para Crítico as áreas com 1 ou 2 dias sem água e média de até 6 h foi descartado: em 21/11/2026 (7 dias), isso levaria Crítico de 56 para 120 áreas, e a média baixa dessas áreas já é efeito dos próprios dias sem água.
- O detalhe da área reproduz o calendário mensal da Compesa e informa há quantos dias a área está com ou sem água na data selecionada. Quando a sequência alcança um dia sem calendário, o painel diz "pelo menos".
- A área só entra se tiver calendário em pelo menos 70% dos dias da janela.
- Sequências são interrompidas por dias sem calendário conhecido.
- A manchete do mapa mostra a **porcentagem dos imóveis** (economias) em áreas Intermitentes ou Críticas, e a contagem de áreas fica como apoio. Pouca água fica fora da soma porque recebe água todo dia. Em 25/11/2026 (7 dias), a contagem antiga dava 195 de 286 áreas, mas as áreas com água contínua são grandes, e o número de imóveis com dias sem água é 20,3%.
- Os limites e a relação com criadouros são **hipóteses**. Devem ser validados com o índice das ovitrampas antes de virar indicador de risco.

## D14. Período único de 7, 15 ou 30 dias

Chuva, Temperatura e Abastecimento usam o mesmo seletor de período, sempre encerrado na data do controle deslizante. O InfoDengue não usa esse seletor porque seus dados já são semanais.

| Aba | O mapa mostra | Dados incompletos |
|---|---|---|
| Chuva | Acumulado em mm, com escala própria para cada período | Exige todos os dias, pois um dia ausente reduziria o total |
| Temperatura | Média do período | Exige pelo menos 70% dos dias |
| Abastecimento | Tendência a estocar água | Exige pelo menos 70% dos dias |

O InfoDengue mostra a última semana epidemiológica disponível até a data do controle deslizante. As setas de semana movem essa mesma data, então todas as abas continuam sincronizadas. Na chuva, o acumulado pode combinar APAC e Open-Meteo em dias diferentes, com a origem indicada.

## D15. Contrato único das etapas de processamento

Toda etapa recebe um **território** (município ou UF), calcula em tabelas de carga, passa por validação e publica em uma transação. Publicar um território não altera os dados de outro. O interruptor de PySpark vale para todas as etapas registradas em `motores.ETAPAS`. Se o PySpark falhar ou estiver parado, a etapa termina no motor padrão.

| Etapa | Motor padrão | PySpark |
|---|---|---|
| QC da chuva | Python (pandas) | Mesma regra, distribuída por rede |
| Superfície de chuva | Postgres | Interpolação distribuída |
| Horas diárias de abastecimento | Postgres | Mesmo contrato Gold; paridade testada nas 514 áreas por três dias |

- O QC usa uma única implementação da regra nos dois motores. Isso evita que os resultados divirjam.
- Hoje cada rede de referência do QC é um município. **Antes de Pernambuco**, é preciso definir a rede regional, porque um município com menos de 4 estações não forma referência.
- O QC recalcula sempre o histórico do território, porque o teste de zero falso depende do mês e da rede.

**Quando o processamento acontece:** a coleta agendada e a importação histórica já processam os dados ao final, sem ação manual. O botão **Processar agora** serve para recalcular depois de mudar uma regra ou o motor.

## D16. Seleção territorial

A importação e os painéis aceitam Recife, um ou vários municípios ou Pernambuco inteiro. As duas escolhas são independentes. Recife é o padrão e continua destacado.

- Uma importação processa só os municípios escolhidos e roda uma por vez.
- Ao terminar sem falha em uma fonte, os municípios passam a receber a atualização recorrente dessa fonte.
- A APAC usa uma exportação estadual e separa as estações pelos seis primeiros dígitos do código, iguais aos do IBGE.
- Fora de Recife, o clima usa um ponto do Open-Meteo por município.
- Uma área da Compesa que cruza municípios tem uma parte em cada um. O mês publicado é avaliado no município dono da área. A coleta dessa área fica com o município dono.
- Até 25 municípios, chuva e temperatura aparecem em hexágonos. Acima disso, aparecem por município.

**Regra provisória de chuva fora de Recife:** um município com menos de 5 automáticas usa vizinhas a até 20 km. Ela deve ser substituída por um método que combine estações e Open-Meteo, porque chuvas localizadas tornam 20 km um raio grande demais.

## D17. Clima diário e fila do histórico

A Open-Meteo é consultada **uma vez por dia**, às 9h, para observado e previsão dos municípios ativos. O histórico pedido na importação entra em uma fila durável no Postgres.

- A fila só roda depois da atualização diária do dia.
- Ela usa até 9 mil chamadas por dia e 4,5 mil por hora, com margem de 10% sobre o limite gratuito.
- Os períodos mais recentes vão primeiro. Uma execução por hora continua de onde parou.
- Cada 14 dias de um ponto contam como uma chamada. A documentação não define como conta vários pontos na mesma requisição, então cada ponto é contado separadamente.

## D18. Ovitrampas, EDLs e indicadores entomológicos

As regras completas estão no [plano de ovitrampas](planejamento-ovitrampas-ciclos.md).

- `QT` é quarteirão, `REC-*` é recuperada e `E` é ovitrampa extraviada.
- Quando a ovitrampa se relaciona ao shapefile, vale o shapefile. Correções posteriores preservam a posição anterior.
- Sem calendário oficial de 2024 e 2025, as datas são ajustadas pela referência de cada ciclo, sempre guardando o valor original.
- **IPO** = positivas × 100 / examinadas. **IDO** = ovos / positivas. **IDV** = ovos / examinadas. As fórmulas seguem as Diretrizes Nacionais de 2025 e a Nota Técnica nº 3/2025 do Ministério da Saúde.
- Contagem zero é negativa e entra como examinada. Registro sem contagem não entra no denominador e aparece em cobertura e perdas. Essa última regra é uma decisão do projeto, porque as fontes não a definem.
- Palheta recuperada **não entra nos indicadores** (D20).
- Data incompatível com o ciclo recebe a data das vizinhas ou do calendário, com confiança baixa e original preservado. Recuperada mantém a data digitada.
- Fechado ou extraviado com ovos mantém a contagem, com alerta. Registro sem contagem fica como sem leitura.
- O resumo da planilha informa 1.431 EDLs distribuídas por 379 pontos; a quantidade é informação agregada do ponto, sem exigir um cadastro por armadilha.
- Sem histórico confirmado, não se estima a data de ativação do ponto nem datas de instalação ou retirada.
- Aprovação de leituras e fechamento de ciclo serão definidos junto com perfis e login.

## D19. Racional dos dashboards

As decisões de visualização, seus motivos e fontes ficam em [racional de análise e visualização](racional-dashboards.md), com registro próprio de V01 a V15.

- O usuário escolhe entre dois visuais: hexágonos, ou distritos e bairros.
- Pontos de ovitrampas e EDLs são camadas opcionais, sem dados pessoais.
- O IDO é o indicador principal, porque o IPO está saturado em Recife.
- Não há meta inventada. A comparação usa períodos anteriores.

## D20. Palhetas recuperadas fora dos indicadores

**Decisão de Jader Santos, em 21/11/2026.** Palhetas recuperadas não entram em IPO, IDO e IDV, porque ficaram fora do período correto de coleta e sem manutenção, o que pode distorcer a contagem para qualquer lado.

- As 4.700 leituras ficam guardadas com a marca `recuperada`, e os indicadores podem ser recalculados se a decisão mudar.
- O resultado pode diferir dos resumos da GEVACZ, que em geral incluem essas palhetas. Por bairro e ciclo, 1.159 das 3.035 células diferem só por isso.
- A regra está em `stg.regra` como `indicador_examinada`, versão 4, e na visão `vig.palheta_indicador`.
- **Exibição (22/11/2026):** sem escolha salva, a aba Ovitrampas abre com “Incluir recuperadas” ligado, por pedido do responsável. A escolha fica em `ops.configuracao` e, nesta data, está **desligada** no ambiente local. Isso muda só a exibição dessa aba. O indicador oficial, a classificação de prioridade e a Visão geral continuam sem recuperadas.

## D21. Nomes diferentes na mesma matrícula

**Decisão de Jader Santos, em 21/11/2026.** A pessoa é registrada pela matrícula e pelo nome da primeira ocorrência cronológica. As demais grafias ficam em `org.pessoa_alias` e podem ser ajustadas depois.

## D22. Operação das EDLs por ponto estratégico

**Decisão de Jader Santos, em 22/11/2026.** O ponto estratégico é a unidade de cadastro e acompanhamento. A quantidade de EDLs é agregada e informativa; não é necessário cadastrar ou identificar cada armadilha individualmente.

- Cada visita registra data, resultado, observações, quantidade total encontrada e quantidade ativa. Visitas não realizadas por imóvel fechado, falta de acesso ou recusa não recebem contagens.
- A quantidade observada em cada visita preserva o retrato daquele dia. A visita realizada mais recente atualiza a quantidade atual do ponto; visitas antigas inseridas depois não substituem um retrato mais recente.
- Reparos, trocas, aumentos, reduções, perdas e extravios são eventos vinculados à visita, com quantidade e detalhe. A quantidade ativa observada permite acompanhar se itens com problema voltaram à operação.
- A variação entre visitas é calculada na consulta (`vig.edl_visita_variacao`), para continuar correta quando uma visita antiga é inserida depois.
- Eventos com quantidade só podem ser ligados a visitas realizadas.
- A data de ativação pertence ao ponto estratégico e só é preenchida com fonte confirmada.
- O prazo de manutenção é opcional e começa desligado (decisão de 22/11/2026). Quando ligado na tela Manutenção EDL, é calculado por ponto a partir da última visita de manutenção realizada. Visita sem acesso não conta como manutenção. A regra fixa de 30 dias saiu de `vig.edl_ponto_operacao` na migração 070. Ela só permanece na estrutura legada `vig.edl_manutencao_situacao`, que os painéis não usam.
- Na carga, a aba distrital define identidade, categoria e quantidade. A posição vem do shapefile quando há ligação, e da aba quando não há. Linhas abaixo de `RETIRADO` não são pontos ativos.
- `vig.edl_unidade` e `vig.edl_manutencao` ficam como estrutura legada por unidade; o fluxo operacional por ponto usa `vig.edl_visita` e `vig.edl_evento`.

## D23. Agregação territorial das ovitrampas

Cada nível soma as palhetas e recalcula IPO, IDO e IDV, sem média de médias. O distrito e o bairro vêm do cadastro, e o hexágono vem da posição vigente.

- Ponto até 250 m fora da grade usa o hexágono mais próximo, porque a grade é recortada pelo limite municipal e pontos de borda são válidos.
- Ponto além desse limite fica sem hexágono, mas continua em bairro, distrito e município.
- A publicação é recusada se bairro, distrito e hexágono não fecharem com o município em cada ciclo.
- Feição de shapefile fora de Recife não vale como posição, e o ETL usa o Excel validado no bairro. Assim foram corrigidas `VAR4219` e `VAR4220`, com autorização de Jader Santos em 22/11/2026.

## D24. Contexto das ovitrampas

O contexto é a média do que as palhetas examinadas viveram na janela de exposição. Ele não é a média de área do território, usada nos painéis gerais de clima, porque a pergunta aqui é a que condições as armadilhas ficaram expostas.

- Lacunas ficam vazias e identificadas, sem estimativa.
- Abastecimento exige 70% dos dias e 70% das economias do hexágono, como a classificação de abastecimento.
- EDL sem data confirmada não conta como ativa no ciclo.

## D25. Reprocessamento por correção ou mudança de local

- **Correção:** o ponto estava errado, então todo o histórico daquele local passa para a posição corrigida.
- **Mudança:** a armadilha foi movida. A palheta fica no local onde estava ao ser instalada, de acordo com o início do ciclo. Uma mudança registrada com atraso leva para o novo local só as palhetas instaladas a partir da data informada.
- `vig.ciclo.versao_publicada` sobe apenas quando o conteúdo publicado das palhetas do ciclo muda. Atualizações de chuva, clima ou abastecimento republicam o contexto, mas não mudam essa versão.

## D26. Critério de elevação por território

Um bairro está em **elevação sustentada** quando o IDO fica pelo menos 25% acima da média dos 6 ciclos anteriores no ciclo atual e no anterior, com ao menos 10 palhetas examinadas. Só o ciclo atual acima desse limite é **alta neste ciclo**.

- A regra está em `gold.v_ovt_situacao`.
- Foi escolhida por teste no histórico, porque a variação mediana do IDO entre ciclos é de 29% nos bairros.
- É um critério de priorização do projeto, não uma meta oficial, e deve ser validado com a GEVACZ.

## Categorias de EDL (22/11/2026)

Os nomes seguem a apresentação “Estações Disseminadoras 2026” da GEVACZ: **Pontos Estratégicos, Unidades de Saúde (PA), demais Unidades de Saúde e Outros Equipamentos**. O nome “Unidades de saúde e apoio”, criado no painel, foi corrigido. O resumo da GEVACZ continua com pequenas diferenças de contagem, registradas no planejamento.

### Tipos de EDL (22/11/2026)

Os tipos seguem a legenda do mapa “Recife, Estações Disseminadoras” da GEVACZ, com os mesmos símbolos. A soma das duas categorias de saúde, feita antes de ver essa legenda, foi desfeita.

| Legenda da GEVACZ | Símbolo | Mapa GEVACZ | Planilha detalhada | Com posição |
|---|---|---:|---:|---:|
| Ponto Estratégico | Quadrado verde | 152 | 148 | 144 |
| Unidade de Saúde com Ponto de Apoio | Triângulo azul | 71 | 71 | 71 |
| Unidade de Saúde | Círculo vermelho | 71 | 72 | 68 |
| Outros | Losango amarelo | 69 | 88 | 84 |
| **Total** | | **363** | **379** | **367** |

A categoria vem dos títulos das seções de `TOTAL DE EDL POR DS.xlsx`. “Demais Unidades de Saúde” na planilha corresponde a “Unidade de Saúde” no mapa. A diferença de 19 pontos em Outros e de 4 em Ponto Estratégico ainda precisa ser conferida com a GEVACZ. A planilha é mantida como fonte, porque tem o detalhe por local.

### EDLs longe do bairro cadastrado (22/11/2026, a conferir)

Cinco pontos estão a mais de 300 m do bairro informado: Estrada dos Macacos, 74 (Guabiraba, 4.778 m), Av. Correia de Brito, 1230 (Peixinhos, 1.880 m), Av. da Recuperação, 6526 (Guabiraba, 1.277 m), Rua Lagoa Nova, 12 (Cohab, 620 m) e Av. Dezessete de Agosto, 2388 (Casa Forte, 404 m). Nada foi corrigido. O erro pode estar no bairro ou na coordenada.

## IDO não é percentual (22/11/2026, a confirmar com a GEVACZ)

O slide de treinamento escreve IPO e IDO com “× 100”. O **IPO é percentual**. O **IDO é uma média de ovos por armadilha positiva**, como o próprio slide define, então o sistema não multiplica por 100 nem usa “%”. O mesmo vale para o IDV. Sem o “× 100”, o IDO recalculado fica igual ao consolidado da GEVACZ em 93,28% das células de bairro e ciclo, o que indica que o “× 100” do IDO é um erro do slide.

## Cadastro sem tipo de imóvel (22/11/2026)

A coluna “Tipo do imóvel” da Ficha OVT está vazia nas versões atuais de local. A ficha impressa sai com esse campo em branco até a fonte ser localizada.

## D27. Início da linha do tempo por cidade (22/11/2026)

A linha do tempo e o botão **Tudo** começam onde os dados da cidade selecionada são úteis, e o mesmo início vale para Chuva, Temperatura, Abastecimento e InfoDengue.

- **Cidade com ovitrampas:** 30 dias antes da instalação do primeiro ciclo, para cobrir as janelas de contexto. Em Recife, **01/12/2023**.
- **Cidade sem ovitrampas:** primeiro dado de clima, chuva em grade ou abastecimento daquela cidade.
- **InfoDengue:** começa na semana que contém essa data.

O cálculo é dinâmico: novos dados ou novas cidades ajustam o início sem mudar código. Dados anteriores, como as leituras de chuva de 2020 a 2023, continuam guardados e só deixam de aparecer na linha do tempo.

## D28. Registros da operação são eventos (22/11/2026)

Visita, etapa, leitura, devolução e conferência entram em `demo.evento`, e as visitas de EDL em `demo.edl_visita`. As duas tabelas só aceitam inserção, com bloqueio no banco. A situação atual é calculada por visão, e uma correção é um novo evento. Cada registro guarda o usuário, o perfil e a pessoa em nome de quem atuou.

## D29. Rota fixa e substituição por ciclo (22/11/2026)

- A **rota fixa** (`demo.rota`) continua valendo entre ciclos até ser alterada.
- A **substituição** (`demo.rota_substituicao`) vale só para um ciclo e não altera a rota fixa.
- Toda mudança entra em `demo.rota_historico`.
- Só as 2.871 armadilhas do cadastro entram nas rotas. As 30 de teste da demonstração ficam de fora.
- A rota inicial da demonstração usa agentes fictícios nos DS I, II e III. Os demais distritos ficam para atribuir.
- Registrar OVT fora da rota é permitido, com aviso.

## D30. Escopo territorial por perfil (22/11/2026)

- O **Supervisor** guarda distritos no cadastro. A API limita leitura e registro a eles em Painel, Pendências, Ocorrências, Apoio, Manutenção EDL, Rotas e app de campo.
- O distrito do **Agente** vem da rota, para as duas informações não divergirem.
- Os painéis analíticos seguem com a cidade toda.
- **Limite:** o recorte usa a pessoa de exemplo ativa na demonstração. No staging, deve usar o cadastro da própria conta.

## D31. Validade da rota no aparelho (22/11/2026)

A rota guardada tem endereços, por isso expira **45 dias após o último download**. Antes, o prazo contava da coleta do ciclo e podia apagar a rota de um ciclo aberto ao abrir o app, inclusive sem internet. Registro pendente de envio impede a remoção.

## D32. Aprovação temporária de acesso (23/11/2026)

Quem pede para entrar fica **pendente** em Administração → Acessos e só recebe link e código depois de aprovado. A aprovação é avisada por email e fica registrada com data, autor e auditoria. Recusar ou revogar encerra as sessões da pessoa. O administrador definido no ambiente sempre entra. É uma medida para a demonstração online e deve ser revista quando houver cadastro real de usuários.

## D33. Prefect e Spark dentro da Administração (23/11/2026)

As interfaces do Prefect e do histórico do Spark abrem pelo próprio app, em `/sistema/`, e só para o **administrador real**. Assim, não precisam de subdomínio, porta pública ou login próprio. O cookie da sessão não é repassado a essas ferramentas. Ações feitas no Prefect valem de verdade. O histórico do Spark guarda 30 dias e mostra trabalhos concluídos.

## D34. Auditoria de segurança (23/11/2026)

A auditoria registra **logins e saídas, logins recusados, acessos negados, uso de dados sensíveis, exportações e alterações**, e fica em Administração → Auditoria, só para o administrador real. A navegação comum, filtros e consultas de painel **não** são registrados, porque são métrica de uso e ampliariam o monitoramento das pessoas sem necessidade de segurança. Não são guardados IP, valores alterados nem texto digitado. Eventos repetidos iguais contam uma vez a cada 10 minutos. Os registros ficam por 180 dias.

## D35. Reprodutibilidade da importação da GEVACZ (23/11/2026)

A importação tem um **pipeline único** (`aedes.gevacz_completo`), que ensaia por padrão e só reconstrói em base sem palhetas. Em 23/11/2026 ele foi executado em banco e lake vazios e isolados, com as 79 migrações e os 961 arquivos originais, em **124 segundos**.

A comparação linha a linha com a base publicada cobriu **810.649 registros** de territórios, ciclos, pessoas, OVTs, palhetas, visitas, leituras, EDLs, indicadores, correções e destinos. Houve **6 diferenças, todas de procedência** de `VAR4219` e `VAR4220`: a base publicada guarda a coordenada invertida e sua correção posterior, e a reconstrução já aplica a regra atual. A posição final é igual.

O teste final partiu de uma cópia limpa do código, buscando no IBGE só os municípios e o limite de Recife. Depois, uma importação curta confirmou chuva, clima, Compesa e InfoDengue pelas APIs. O passo a passo está no `README.md`.

Os ensaios revelaram e corrigiram quatro falhas: os nomes acentuados dos bairros dependiam de uma migração aplicada com dados já carregados; os indicadores podiam não terminar sem `ANALYZE` após a carga; a malha intermediária do IBGE gerava 396 hexágonos em vez de 401; e o registro das rotinas no Prefect podia falhar na primeira subida. **Não foi comparado** o contexto de chuva, clima e abastecimento (`gold.ovt_contexto_ciclo`), porque essas fontes ficam fora da GEVACZ.

## D36. Endereços das OVTs e EDLs ficam como vieram (24/11/2026)

O endereço de cada local é o **texto livre da planilha da GEVACZ**, com rua e número juntos, como "RUA SETUBAL, 1228" ou "Rua: Mearim n° 55". Na base, o campo `numero` está vazio nos 3.250 locais vigentes, e não há CEP. O número aparece dentro do texto em 2.732 OVTs e 288 EDLs, e 136 locais dizem "s/n". A grafia varia ("RUA", "R.", "AV.", "Rua:", maiúsculas ou não). A posição (`geom`) existe em todas as OVTs e em 367 das 379 EDLs.

**Decisão: não padronizar nem corrigir endereços em massa.** O texto original continua sendo o endereço do local, e a posição continua sendo a do cadastro. Os ajustes acontecem só na ficha, um local por vez, quando alguém o edita:

- **Número separado ao abrir a ficha.** Se o campo de número está vazio, a ficha propõe separar o número do texto ("RUA TINHORÃO, 160" vira "RUA TINHORÃO" e "160"), com aviso e botão para desfazer. Pela regra atual, 2.984 dos 3.239 endereços teriam o número separado, 88 viram "s/n" e 167 ficam como estão, por terem complemento depois do número (como "- EDIFÍCIO ALMARE") ou nenhum número. A separação só é gravada se a pessoa salvar, como correção no histórico, e não conta como mudança de endereço.
- **Rua sugerida ao marcar uma posição nova.** Em um ponto novo, ou movido 50 m ou mais, o servidor consulta o OpenStreetMap para aquela posição (no máximo uma consulta por segundo, só para quem pode editar o cadastro) e a ficha mostra a rua em maiúsculas, como no cadastro, com o botão **Usar este endereço**. Nada muda sozinho, o número fica em branco para a pessoa informar e a ficha lembra que a rua mais próxima pode ser a dos fundos do imóvel. Essa posição é enviada ao OpenStreetMap; os endereços digitados não são.
- Acima de 50 m, a ficha continua perguntando se o local mudou de lugar ou se o cadastro estava errado.

**Teste com o OpenStreetMap (24/11/2026).** Uma amostra de 160 locais (120 OVTs e 40 EDLs) foi consultada no serviço público Nominatim, uma posição por segundo, sem gravar nada na base:

| Rua do ponto no OpenStreetMap × rua do cadastro | Locais |
|---|---|
| Mesma rua | 92 (58%) |
| Mesmo nome, grafia diferente | 5 |
| Rua diferente | 61 |
| Sem rua no OpenStreetMap | 2 |

Nos 61 casos diferentes, a rua do cadastro estava a até 50 m do ponto em 19, entre 50 e 150 m em 9, entre 150 e 500 m em 2 e a mais de 500 m em 8. A busca não encontrou a rua em 23 casos, inclusive vias conhecidas como Cais José Estelita e Av. Guararapes. Parte das distâncias grandes é falha do teste: ruas homônimas em outro bairro e avenidas longas devolvidas só em um trecho.

**Por que uma rua diferente não indica erro.** A armadilha fica num ponto do imóvel, que pode ser o quintal ou os fundos da casa, mais perto de outra rua. Também há esquinas, vilas e travessas sem nome no mapa. Por isso a rua mais próxima não substitui o endereço, e só uma distância grande, acima de algumas centenas de metros, sugere revisão.

**Número e CEP.** O OpenStreetMap tinha número para 67 dos 160 locais e coincidiu com o do cadastro em 17; o número deve vir do próprio texto. O CEP voltou em todos, mas vários são genéricos (como 54000-000) e não servem como dado oficial, cuja base é dos Correios.

**Ideia para o futuro, sem previsão:** separar o número de todos os endereços de uma vez, com a mesma regra da ficha. É o único ajuste em massa considerado válido, mas fica só como ideia. Se for feito, deve entrar como correção no histórico de cada local, preservando o texto original. Padronizar nomes de rua ou trocar endereços pela rua mais próxima no mapa **não** está previsto. Consultas em massa ao Nominatim público também não são adequadas: o serviço limita o uso e a busca falhou em muitos casos.

## Análise: abastecimento crítico e ovitrampas (22/11/2026)

Hipótese: períodos críticos, com dias seguidos sem água ou pouquíssimo abastecimento, acompanham IPO e IDV maiores no mesmo local.

**Método:** calendário da Compesa de 12/2023 a 11/2026, levado a 73 bairros e a 204 hexágonos pelo peso de economias e área. Janelas de 14 e 30 dias antes da instalação e de exposição. Indicadores: maior sequência sem água, parcela de economias com 7 ou 14 dias seguidos, dias sem água, dias com menos de 2 h e horas por dia. A comparação retira o padrão fixo de cada território e o efeito de cada ciclo. Correlação de Spearman, com intervalo por reamostragem de territórios.

**Resultado:** nos 42 testes por hexágono (10.768 hexágono-ciclos com ao menos 5 palhetas), nenhuma correlação passou de 0,05 em valor absoluto. Quatro tiveram intervalo fora do zero, o que é compatível com acaso em tantos testes. Por bairro, o resultado foi igual. A correlação de 0,54 na média da cidade não se repete no local, por isso não deve virar aviso.

**Limites:** o dado é o calendário programado, e não a falta real de água. Eventos críticos são raros (cerca de 1% a 2% dos hexágono-ciclos com a maioria das economias em 7 dias ou mais). O IPO é saturado, perto de 98%. A chuva, usada como controle, também não mostrou sinal local, porque varia pouco entre hexágonos no mesmo ciclo. A análise não prova ausência de efeito.

## D37. Entrada direta como Gestor (30/11/2026)

A escolha de perfil saiu do login. **Toda conta aprovada entra como Gestor**, e o perfil é decidido no servidor, inclusive para sessões já abertas. A conta administradora definida no ambiente entra como Administrador e pode alternar para a **visão de Gestor** em Configurações. Nessa visão ela perde administração, cadastros, exportação e endereços reais, como as outras contas.

O app de campo envia o cabeçalho `X-Aedes-App: campo` e atua **sempre como Agente**. Nele só se troca entre os agentes de exemplo. Como o cabeçalho vem do cliente, ele só pode reduzir o acesso: tudo que o Agente pode, Gestor e Administrador também podem. A troca exige internet e nenhum registro a enviar, porque o envio usa o agente da sessão.

É uma medida provisória. A matriz de perfis continua no código para quando houver perfis fixos.

## D38. Modo de demonstração com visitante (30/11/2026)

A conta administradora, na visão de administrador, pode ligar o **modo de demonstração** em Configurações. Com ele ligado, a tela de login mostra **Acessar como visitante**, que entra sem email.

- O visitante vê **painéis e operação só para leitura**, por decisão do responsável. O servidor recusa qualquer gravação, e não só a tela.
- Aparecem nomes de rua e a posição aproximada das armadilhas, com a mesma máscara das demais contas. Número do imóvel, complemento e mudança de endereço não aparecem.
- Nomes de quem registrou, conferiu ou atendeu são removidos, e as listas de pessoas trazem só as de exemplo.
- Ficam fechados cadastros, tabelas, arquivos, Prefect, Spark, acessos, auditoria e o app de campo, porque têm dados pessoais, executam ações ou guardam registros no aparelho.
- O **Gestor** vê quem registrou, quem conferiu e a mudança de endereço informada, porque decide sobre ela. O visitante não.
- O modo **desliga sozinho em 7 dias** (eram 8 horas até 04/12/2026). Desligar corta na hora quem já entrou, porque o estado é conferido a cada requisição.
- O acesso é um cookie assinado, sem usuário nem sessão no banco. Conta com login tem precedência.
- Ligar, desligar e entradas ficam na auditoria. Entradas repetidas contam uma vez a cada 10 minutos, e não se guarda IP.

## D39. Página da apresentação (30/11/2026)

A apresentação abre em `/apresentacao-ed-2026`, **sem login e sem link no sistema**, com bloqueio a buscadores. A página é pública para quem tem o endereço. Ela mostra os nomes e os e-mails dos integrantes, por decisão do responsável.

## D40. Página de telas e decisões para AVD (04/12/2026)

As telas do sistema e as decisões de visualização (V01 a V64) ficam numa página única em `apresentacao/aedes-bi-analise-visualizacao-dados.html`, servida **sem login e sem link no sistema**, com bloqueio a buscadores, como a D39. O endereço é um caminho difícil de adivinhar, definido em `app/main.go`; como o repositório é público, ele não é secreto, apenas não é divulgado. Os prints são do modo visitante, com dados fictícios.

Em 04/12/2026 a página saiu do site. O arquivo continua em `apresentacao/` e é enviado diretamente ao professor; o endereço passa a cair na página inicial.

## D41. Apresentações internas no site (08/12/2026)

As apresentações de Engenharia de Dados e de Análise e Visualização voltam ao site em `/apresentacoes/engenharia-5f20606c` e `/apresentacoes/visualizacao-f1a5653f`, **sem login e sem link público**, com bloqueio a buscadores. O único lugar que lista os endereços é a Administração, no grupo Apresentações. Como o repositório é público, os endereços não são secretos, apenas não são divulgados. Os arquivos continuam em `apresentacao/` e entram na imagem pelo `app/Dockerfile`; pelo nome do arquivo eles não abrem.

As duas seguem o padrão de `docs/padrao-apresentacoes.md`: visual do sistema e botão claro/escuro que guarda a escolha como o sistema. Cada uma mantém o seu formato: Engenharia em slides, para apresentar, e Visualização em rolagem, para ler sozinho. A D39 e a D40 ficam substituídas por esta.
