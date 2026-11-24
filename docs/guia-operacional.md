# Decisões e operação do Aedes BI

Referência do código em 22/11/2026. O estado efetivo dos serviços, dos dados e do motor selecionado pode mudar. Consulte também o [planejamento completo](planejamento-pernambuco-fila-redis.md) e o [histórico das decisões de dados](decisoes-dados.md). O porquê das escolhas está nos racionais de [engenharia de dados](racional-engenharia-dados.md) e de [análise e visualização](racional-dashboards.md).

Na Visão geral, a condição diária da previsão vem de `weather_code` da Open-Meteo. Para Recife, usa-se o código mais frequente entre os pontos disponíveis na coleta mais recente de cada ponto; em empate, prevalece o maior código. O código representa a condição mais intensa prevista no dia, não necessariamente o dia inteiro. Condições com mais de 48 horas não são exibidas. A coleta registra os códigos em `silver.clima_previsao_condicao`.

## Escopo e arquitetura

Os painéis e a importação aceitam Recife, um ou vários municípios ou Pernambuco inteiro, com Recife como padrão e sempre destacado. A carga completa do estado ainda não foi executada. Veja a decisão D16 em [decisões de dados](decisoes-dados.md). A grade de referência de Recife tem 401 hexágonos de 500 m de lado, compartilhados por chuva e temperatura e escolhidos para futuros cruzamentos com EDLs e ovitrampas. A grade não aumenta a resolução original das medições nem das previsões.

As fontes são APAC, Open-Meteo, Compesa e InfoDengue. Respostas originais são armazenadas em Bronze no RustFS. Dados tratados e versões ficam em Silver no Postgres. Tabelas e visões Gold alimentam a API e os painéis. O Prefect orquestra tarefas e agendamentos.

O Compose define Postgres/PostGIS, RustFS, servidor Prefect, aplicação e workers. Os serviços locais são expostos em loopback. O banco atende em 5433, RustFS em 9000 e 9001, Prefect em 4200 e aplicação em 8080. As variáveis necessárias estão em [../.env.example](../.env.example). O arquivo .env contém credenciais e não deve entrar no Git.

## Processamento e PySpark

O interruptor em Administração → Processamento grava o motor em ops.configuracao, na chave motor_transformacao. O padrão do código é postgres. Em 22/11/2026, o ambiente local está em spark, com o worker ativo. Os indicadores de ovitrampas rodam só em Postgres. A escolha do motor e a disponibilidade da fila Spark são estados distintos. A opção Spark exige o worker do perfil spark.

| Etapa | Motor padrão | Alternativa |
|---|---|---|
| Coleta das fontes | Python e Prefect | A coleta continua em Python |
| QC de chuva | Python | PySpark por rede |
| Superfície de chuva | SQL no Postgres | PySpark |
| Horas diárias de abastecimento Compesa | SQL no Postgres | PySpark |
| Clima diário | Postgres | PySpark |
| Consolidado InfoDengue | Python | PySpark |

O worker Spark tem limite de quatro CPUs e 5 GB no Compose. Os padrões da sessão são local[4], 3 GB para o driver e oito partições de shuffle, configuráveis por SPARK_MASTER, SPARK_DRIVER_MEMORY e SPARK_SHUFFLE_PARTITIONS. O prazo padrão de espera é 1.800 segundos, ajustável por SPARK_TIMEOUT_S. Os workers de ingestão, transformação e Spark têm limites de concorrência de 3, 1 e 1.

Quando a fila Spark está indisponível ou a execução retorna falha ou expira, o fluxo tenta o motor padrão e registra o motivo. Uma exceção ao iniciar a chamada ao Prefect pode falhar a etapa. A publicação usa tabelas de carga e validações próprias de cada etapa. A comparação entre motores foi realizada em testes e não acontece automaticamente em toda execução.

As validações registradas encontraram resultados idênticos entre motores para a superfície de chuva, clima e InfoDengue em Recife e para o abastecimento nas 514 áreas disponíveis, numa janela de três dias. Essa última comparação não mede o tempo da carga histórica completa. Os detalhes estão no [planejamento](planejamento-pyspark-pe.md).

Na superfície de chuva, o PySpark também grava um intermediário Parquet no RustFS, particionado por município em `gold/chuva_celula_dia_municipio/`. O prefixo global legado `gold/chuva_celula_dia/` foi removido. Esse arquivo intermediário não é uma fonte de chuva: APAC fornece as medições das estações, Open-Meteo fornece os dados do modelo e o Postgres mantém as tabelas oficiais lidas pela API.
A tela Processamento mostra a escolha, a disponibilidade do serviço, o progresso e o histórico. O botão Processar agora aciona o fluxo da superfície de chuva. O seletor também vale para as etapas diárias de clima e abastecimento e para o consolidado do InfoDengue.

## Importação

Em Administração → Importar, escolha o território, as fontes e o período. Roda uma importação por vez. O sistema cria etapas em ordem e registra progresso, contagens, tentativas e mensagens. Uma etapa com erro não impede a tentativa das seguintes. O resultado pode ser concluída, concluída com erros, falha ou cancelada. Retomar considera etapas pendentes, em execução, com falha ou canceladas. Cancelamento depende dos pontos de verificação de cada tarefa.

| Fonte | Etapas planejadas |
|---|---|
| Chuva | Blocos anuais entram na fila APAC, do mais recente para o mais antigo. Após cada coleta estadual, QC e superfície recalculam o histórico disponível dos municípios do bloco. |
| Clima | Histórico Open-Meteo até ontem, em blocos anuais, seguido da previsão de 16 dias. Cada coleta chama a publicação de clima. |
| Compesa | Atualiza áreas e enfileira calendário por ano com margem de 14 dias e limite de 21 dias à frente, além do relatório mensal por ano. A publicação calcula as horas diárias no motor configurado e atualiza a conferência das áreas do lote completo. |
| InfoDengue | Histórico enfileirado por município, doença e ano, com publicação por município após cada bloco. Na abrangência estadual, atualiza a referência de municípios de PE. |

O período escolhido controla as coletas, com as exceções de previsão e margens acima. Confira mensagens e contagens por etapa. Coletas sem linhas podem terminar com aviso. Uma coleta InfoDengue pode registrar falhas parciais por município no resultado do adaptador.

A fila histórica usa blocos por fonte, municípios e período. As filas criam e consomem primeiro os períodos mais recentes; em caso de empate, respeitam a ordem de entrada. A fila de clima aguarda a atualização diária e o saldo disponível da API. A da APAC aguarda a diária de chuva concluída, usa uma exportação estadual por bloco e processa no máximo um bloco por execução horária; uma falha depois da coleta retoma no QC sem baixar o bloco novamente. A da Compesa aguarda a diária, processa no máximo um lote de 20 áreas por hora e publica o período após concluir seus lotes. Áreas compartilhadas só entram pela fila do município dono. A do InfoDengue aguarda a diária sem falhas parciais e processa até dez municípios por hora, um por bloco; uma falha não repete municípios já concluídos. As diárias e as filas de APAC, Compesa e InfoDengue compartilham travas por fonte. Após a implantação, cada fila nova aguarda sua primeira diária concluída.

Uma importação de histórico termina de ser registrada ao criar os lotes da fila. Por isso, ela e suas etapas aparecem como **Na fila** ou **Processando fila** até o último lote, com a contagem de lotes processados. Só depois os dados entram nos painéis. Se sobrarem lotes com erro ou cancelados, o status mostra **Fila com falhas** ou **Fila cancelada**.

Em Importar, cada fonte mostra blocos concluídos, pendentes, em execução, com falha e cancelados, além dos concluídos hoje e de uma estimativa baseada no ritmo máximo. A estimativa não inclui falhas ou esperas pela diária. Cancelar afeta somente os blocos pendentes da fonte; o bloco em execução termina. Tentar novamente devolve os blocos cancelados ou com falha à fila, preservando a fase já coletada; eles seguem no próximo agendamento, depois da diária.

## Chuva e controle de qualidade

A explicação completa, com regras, resultados e limites, está na [metodologia do QC da chuva](metodologia-qc-chuva.md).

A superfície usa leituras OK de estações automáticas sem alerta de viés. Em cada dia são exigidas pelo menos cinco automáticas aprovadas na rede. Para cada hexágono usa até quatro estações em um raio de 20 km, com peso inversamente proporcional ao quadrado da distância e distância mínima de 50 m. Convencionais continuam acessíveis como pontos. Na ausência de superfície em um hexágono e dia, a camada usa o Open-Meteo quando disponível; os acumulados podem combinar as fontes em dias diferentes, identificados no mapa. O dia corrente da APAC é excluído do QC diário por estar incompleto.

O QC compara cada estação com a mediana de pelo menos três outras estações. Exige 180 dias válidos para avaliar uma estação. Marca pico quando ultrapassa 80 mm e a mediana da rede fica abaixo de 5 mm. Detecta meses de possível zero falso quando o total da estação fica abaixo de 15% da referência, com pelo menos 40 mm na rede. Há duas iterações e uma regra de ponte de até quatro meses. A razão acumulada em relação à rede fora de 0,70 a 1,60 gera alerta de viés quando há base suficiente. As flags e limiares estão em [../pipelines/aedes/qc_chuva.py](../pipelines/aedes/qc_chuva.py).

O teste que oculta cada estação automática encontrou erro absoluto médio de 1,50 mm em 9.446 pares e de 6,44 mm em 1.101 pares com pelo menos 10 mm observados. Os números descrevem a validação registrada.

## Clima

O histórico observado e as previsões Open-Meteo são versionados por ponto. Na tabela diária, observações têm prioridade até a última data observada de cada ponto. Para datas posteriores, usa-se a previsão de captura mais recente para cada dia.

Cada hexágono é associado ao ponto cuja região fica mais próxima de seu ponto interno. Hexágonos associados ao mesmo ponto compartilham o valor do modelo. São preservados fonte, coordenadas de grade e instante de captura. O coletor atual não registra a identificação da rodada nem a resolução nativa da previsão automática. Temperatura ainda não tem correção de viés com INMET.

## Compesa

O mapa usa períodos programados de abastecimento e serviços obtidos da Compesa. O calendário representa a programação. A API lista períodos com água. Se o mês é considerado publicado, um dia sem período da área é tratado como zero hora. Em mês não publicado, dias sem período são marcados como calendário não publicado. Manutenções são sinalizadas.

A classificação em contínuo, regular, pouca água, intermitente ou crítico resume a janela de 7, 15 ou 30 dias encerrada na data escolhida. Ela exige cobertura de pelo menos 70% dos dias. Se a data selecionada não tem calendário publicado, a área aparece em lilás e não entra nas classes do resumo. A faixa lilás no slider indica datas em que pelo menos uma área tem calendário não publicado. A tendência a estocar água é uma hipótese que ainda precisa ser validada com ovitrampas.

O relatório mensal é usado para conferência. Diferença superior a uma hora em qualquer dia comparado marca a área e o mês como contraditórios. A coleta programada consulta de 45 dias antes até 21 dias depois da data atual, duas vezes ao dia.

## InfoDengue

O sistema coleta dengue, chikungunya e zika por município e semana epidemiológica. A Gold mantém também o consolidado todas. Casos e estimativas são somados. Rt e intervalos ficam nulos no consolidado. A doença associada ao maior nível e à maior estimativa determina o destaque.

O painel destaca as oito semanas mais recentes como em consolidação. Esse corte é uma convenção do Aedes BI. A API do InfoDengue informa que casos e estimativas podem ser atualizados retrospectivamente toda semana, e seus boletins explicam que a série pode ser recalculada. Semanas anteriores também podem mudar. [Documentação da API InfoDengue](https://info.dengue.mat.br/services/api).

O slider avança por semana epidemiológica, de domingo a sábado, e termina na última semana disponível na base. A seleção por data encontra a semana correspondente. O painel permite selecionar município e doença e visualizar incidência, série e ranking.

## Telas da Visão geral

- Chuva mostra a superfície por hexágono, estações, séries e valores acumulados de 7, 15 ou 30 dias. O intervalo inclui a data selecionada e é exibido no painel e no popup.
- Temperatura usa os mesmos hexágonos e apresenta a média da janela, a série e os valores do ponto Open-Meteo associado.
- Abastecimento mostra áreas da Compesa, classificação da janela, detalhes e calendário mensal. A rolagem é preservada ao trocar de área.
- InfoDengue mostra municípios, incidência, casos por doença, séries semanais e semanas recentes em consolidação.

As abas de análise compartilham o slider e a data selecionada. Chuva, temperatura e abastecimento compartilham o limite final. Os dias de previsão são identificados para chuva e temperatura. O InfoDengue tem limite e passo próprios, por semana.

Na Administração, Importar inicia e acompanha cargas, Dados oferece acesso às tabelas, Arquivos consulta objetos, Processamento controla o motor e mostra execuções, e Qualidade apresenta as verificações registradas.

## Qualidade operacional

A rodada única começa às 10h30 e tenta APAC, clima, calendário e relatório Compesa e InfoDengue, isolando falhas por tarefa. As filas de histórico só avançam depois das tentativas diárias e não rodam em paralelo com a rodada. A verificação de qualidade permanece às 11h e registra resultados em ops.qualidade_resultado. Atualidade passa a alerta depois dos seguintes limites em horas: APAC API 3, APAC diário 30, calendário Compesa 14, relatório Compesa 30, clima observado 30, previsão 30 e InfoDengue 30. Sem sucesso registrado ou com idade superior ao dobro do limite, o resultado é falha.

As demais verificações contam chuva fora de 0–500 mm, temperatura mínima abaixo de 10 °C, máxima acima de 45 °C ou mínima superior à máxima, horas de água fora de 0–24, dias sem todos os hexágonos, pontos climáticos sem área ou peso, divergências com relatório, estações com alerta de viés e importações presas. Até um alerta de viés é aceito pela regra atual. O detector de importações presas também altera o status daquelas cujo flow run já terminou. Os limites estão em [../pipelines/aedes/qualidade.py](../pipelines/aedes/qualidade.py).

## Do Prefect ao mapa

O Prefect agenda e acompanha fluxos. O servidor mantém os agendamentos e o estado das execuções. Os workers retiram trabalho das filas e executam as tarefas. Cada fluxo chama os coletores e transformações definidos no projeto, registra o resultado e pode repetir tarefas após uma falha conforme a configuração. O Prefect e os workers precisam estar ativos para os horários serem cumpridos.

O caminho até o painel depende da fonte:

1. A coleta em Python consulta a fonte, guarda a resposta original no RustFS e grava os registros tratados ou versionados em Silver no Postgres.
2. A transformação prepara os dados para consumo. Quando a etapa está entre as cinco etapas com motor selecionável, usa Postgres/Python ou pede ao Prefect uma execução na fila Spark. Para a Compesa, a coleta permanece em Python e a transformação das horas diárias usa o motor configurado.
3. A etapa valida e publica o resultado na camada Gold. A execução diária de Qualidade verifica os dados e registra alertas separadamente. Ela não é uma aprovação obrigatória anterior à publicação.
4. A API da aplicação consulta o Postgres e devolve valores, fonte e estado para a data ou período solicitado. O navegador combina esses valores com as geometrias das áreas ou dos hexágonos para colorir o mapa e montar séries e detalhes.

A API não consulta o Spark para desenhar o mapa. O Spark é um motor de transformação opcional acionado pelo Prefect, e seus resultados publicados também vão para o Postgres. Ativar o interruptor não inicia o worker Spark. A coleta continua em Python. As etapas configuradas para usar Spark podem recorrer ao motor padrão nas condições descritas na seção Processamento e PySpark.

O caminho específico de cada fonte é o seguinte:

| Fonte | Ação agendada | Resultado usado no painel |
|---|---|---|
| APAC API | Coleta leituras recentes de estações a cada hora e grava em Silver. Esse fluxo, isoladamente, não recalcula QC ou superfície. | As séries e a superfície diária dependem do fluxo diário e de suas etapas de QC e superfície. |
| APAC diário | Coleta os últimos 62 dias, executa QC e depois superfície. | A API consulta a superfície Gold para chuva interpolada. Quando ela falta, o mapa usa o clima Open-Meteo. |
| Open-Meteo | Coleta histórico recente ou previsão e chama a etapa de clima diário. | A API consulta clima Gold e associa cada ponto aos hexágonos para chuva e temperatura. |
| Compesa | Coleta calendário ou relatório. O calendário atualiza abastecimento Gold no motor configurado e a conferência. | A API calcula os resumos por área e a aplicação colore as geometrias. O relatório serve à conferência. |
| InfoDengue | Coleta as últimas 12 semanas de cada doença e publica o consolidado após cada coleta. | A API consulta arboviroses Gold para incidência, séries e ranking. |

A publicação torna os dados disponíveis à API. O navegador atualiza a visualização ao consultar novamente a data ou o período. Algumas respostas usam cache, e uma tela aberta pode exigir nova consulta ou atualização para refletir uma execução recém-concluída.

## Agendamentos

Os horários usam America/Recife e dependem do Prefect e dos workers estarem ativos.

| Fluxo | Frequência |
|---|---|
| APAC API | minuto 05 de cada hora |
| APAC diário, QC e superfície | diariamente às 08h15 |
| Rodada única | diariamente às 10h30; inclui calendário Compesa |
| Relatório Compesa | incluído na rodada única, janela padrão de três meses |
| Qualidade | diariamente às 11h |
| Clima Open-Meteo (observado e previsão) | diariamente às 09h |
| Fila do histórico de clima | a cada hora, no minuto 40, depois da execução diária |
| Fila do histórico APAC | a cada hora, no minuto 50, depois da execução diária |
| Fila do histórico Compesa | a cada hora, no minuto 55, depois da execução diária |
| Fila do histórico InfoDengue | a cada hora, no minuto 35, depois da execução diária |
| InfoDengue | diariamente às 10h |
| Importação histórica e etapas sob demanda | sem horário fixo |

Os horários e filas estão em [../pipelines/prefect.yaml](../pipelines/prefect.yaml). A execução real pode atrasar ou falhar. Consulte Prefect, Importar e Qualidade para conferir resultados.

## Trabalho pendente

A expansão para Pernambuco ainda exige validar a rede de referência do QC e a cobertura no Sertão. Permanecem a validação da hipótese de armazenamento com ovitrampas, a avaliação da temperatura com INMET e a identificação de rodada e resolução da previsão quando a fonte as fornecer. EDLs e ovitrampas ainda não têm integração implementada neste plano.

## Ovitrampas e EDLs (GEVACZ)

O plano, as regras e as tarefas estão em [planejamento de ovitrampas](planejamento-ovitrampas-ciclos.md). As decisões de visualização estão no [racional de análise e visualização](racional-dashboards.md).

| Etapa | Comando dentro do worker | Grava |
|---|---|---|
| Distritos e bairros | `python -m aedes.territorio /dados` | Referências territoriais |
| Calendário | `python -m aedes.ciclos` | `vig.ciclo` |
| Originais | `python -m aedes.gevacz_bronze /dados --enviar` | Object storage e catálogo |
| Cadastro simulado | `python -m aedes.gevacz_cadastro` | Só o registro da execução |
| Simulação completa | `python -m aedes.gevacz_simulacao --saida <pasta>` | Relatórios locais |
| Conciliação | `python -m aedes.gevacz_conciliacao --saida <pasta>` | Relatórios locais |
| Ensaio do ETL | `python -m aedes.gevacz_etl` | Grava e desfaz |
| Ensaio das EDLs, após a migração 048 | `python -m aedes.gevacz_edl --saida <pasta>` | Grava, desfaz e gera a lista de conferência |
| Ensaio dos indicadores | `python -m aedes.ovt_gold` | Calcula, valida e desfaz |
| Ensaio do contexto | `python -m aedes.ovt_contexto` | Calcula, valida e desfaz |
| Publicar o contexto manualmente | `python -m aedes.ovt_contexto --modo reprocessamento` | `gold.ovt_contexto_ciclo` |
| Publicar indicadores | `python -m aedes.ovt_gold --modo reprocessamento` | `gold.ovt_palheta_ciclo` e `gold.ovt_territorio_ciclo`, depois de validar |

### Pipeline único

O módulo `aedes.gevacz_completo` executa as etapas na ordem correta. No Prefect, o deployment é `gevacz-completo/manual-completo`, sem agendamento.

```bash
# Ensaio: valida tudo e não altera os dados
python -m aedes.gevacz_completo

# Reconstrução: só em base sem palhetas, com os originais montados em /dados
docker compose run --rm -T --no-deps -v "$PWD/base/gevacz:/dados:ro" --entrypoint python worker-transform \
  -m aedes.gevacz_completo --modo reconstrucao --pasta /dados --autorizacao AUTORIZO-RECONSTRUCAO-GEVACZ
```

A ordem é: territórios, calendário, originais, ensaio e carga das OVTs, estatísticas, ensaio e carga das EDLs, estatísticas, indicadores e contexto. Em base vazia, a primeira etapa busca municípios e limites no IBGE e cria os hexágonos de Recife. O contexto é pulado se chuva, clima ou abastecimento ainda não tiverem sido carregados. A comparação com a base publicada está na decisão D35.

- Os deployments `gevacz-etl/manual` e `gevacz-edl/manual-edl` não têm agendamento e executam o ensaio por padrão.
- `ovitrampas-gold/horaria-ovitrampas` roda no minuto 20 e republica indicadores e contexto só quando os dados mudam.
- A carga real exige autorização explícita e todas as verificações aprovadas.
- A versão do código fica gravada na imagem dos workers. Um `docker compose up -d` comum não a perde. Ao construir com `AEDES_VERSAO=$(git rev-parse --short HEAD) docker compose build`, ela registra o commit. Sem a variável, registra um identificador do conteúdo do código, no formato `codigo-…`.
- Faça backup completo do banco antes da primeira carga, porque leituras e histórico não podem ser apagados.
- Relatórios com dados operacionais ficam em `base/ovitrampas/`, fora do Git.
- Os schemas `stg`, `org` e `vig` podem conter dados pessoais e não devem ser expostos em painéis abertos.

## Operação do ciclo em demonstração

A operação usa o **cadastro real** das 2.871 armadilhas, só para leitura, e abre o próximo ciclo do calendário oficial. O app de campo mostra mapa do bairro, posição exata, distância pelo GPS e as 6 últimas contagens. **Os registros ficam no schema `demo` e não entram em `vig`, `gold` nem nos painéis.** A publicação oficial continua desligada até o staging. O ciclo fictício de teste ficou guardado como “descartado”.

Datas são sempre dd/mm/aaaa. O app de campo usa campo próprio, porque o seletor nativo do navegador segue o idioma do aparelho.

```bash
OPERACAO_DEMO=1 docker compose up -d --no-deps app
```

Sem essa variável, a API responde 404 e a seção Operação some do menu. **Fora da máquina local, use sempre `AUTH_ATIVO=1`.** Com ele, o acesso exige login por link e código no domínio autorizado. Na demonstração, cada pessoa escolhe o perfil e a pessoa de exemplo em **Atuando como**. O número do imóvel é removido e a posição é aproximada para quem não é o administrador real.

**Calendário de ciclos:** a tela Ciclos mostra o calendário completo, conferido com o papel da GEVACZ de 2026. **Início e fim são o planejado.** Abrir e Fechar registram as datas reais. Um novo ciclo aceita qualquer número livre, desde que as datas não se sobreponham; o fim pode coincidir com o início do seguinte. Ciclo planejado pode ser editado, aberto ou excluído. Ciclo aberto pode ser editado, fechado ou cancelado. Fechar com pendências exige motivo, e as palhetas pendentes ficam fora dos índices. Cancelar sem registros volta ao planejado, e com registros exige motivo e preserva tudo. Vários ciclos podem ser cadastrados colando as datas em dd/mm/aaaa. Essas edições não alteram `vig.ciclo`.

Ciclos importados mostram examinadas, IPO, IDO e IDV publicados no gold. As planilhas não informam data real de abertura e fechamento, por isso esses campos ficam vazios.

**Manutenção EDL:** o prazo começa desligado e é definido na própria tela. Desligado, nenhum local é classificado como atrasado. A visita é registrada quando ocorrer, no app de campo, e cada local mostra a última visita. Locais há mais tempo sem visita aparecem primeiro.

**Painel do ciclo e auditoria:** cada palheta passa por visita, ponto de apoio, laboratório e leitura. O painel mostra o funil, as perdas, o mapa e o andamento por DS e bairro. Clicar em uma palheta abre todo o histórico, com o momento em que ocorreu e em que foi registrado. Nada é sobrescrito.

**Recuperação:** não há aba própria. A Rota marca a armadilha com recuperação, e ao tocar nela o app abre a **Ficha de Recuperação**, com a data do recolhimento e o destino da palheta. O botão “Não é recuperação” volta para a visita comum. A recuperação continua a visita anterior e não gera conflito. A palheta pode seguir para apoio, laboratório e contagem, mas fica fora de IPO, IDO e IDV (D20).

**Resgate no ciclo seguinte:** palheta fechada, recusada ou sem registro no último ciclo fechado aparece marcada na Rota enquanto outro ciclo está aberto. O registro volta para o **ciclo de origem**, guarda em qual ciclo foi resgatada e pode seguir para apoio, laboratório e contagem. O resultado já fechado não muda, porque recuperada fica fora dos índices (D20). Só o último ciclo fechado aceita novo resgate. Ainda falta a GEVACZ confirmar como fica a palheta do ciclo atual dessa armadilha.

**Contagens:** cada palheta aceita até 3 contagens, com técnico, data e hora. A última é a que vale, e as anteriores ficam no histórico. O material da GEVACZ cita conferências das palhetas, mas não descreve recontagem nem qual valor prevalece. Essa regra precisa ser confirmada.

**Rotas:** em **Painel, Rotas**, atribua agentes por distrito, bairro ou OVT. A **rota fixa** continua valendo nos próximos ciclos. **Substituição neste ciclo** cobre férias e faltas sem alterar a rota fixa. O Gestor altera tudo, o Supervisor só o próprio distrito e o Analista apenas consulta.

**Roteiro:**

1. Em **Painel, Ciclos**, abra um ciclo. As palhetas são geradas e as fichas podem ser impressas.
2. Em **Painel, Rotas**, confira os agentes.
3. Em `/campo`, o agente abre em **Minha rota**, com filtros opcionais de Distrito e Bairro, e registra as visitas. O app funciona sem internet e envia quando houver conexão. Fichas em papel são digitadas em **Apoio**.
4. Em **Apoio** e **Laboratório**, registre o recebimento das palhetas.
5. Em **Laboratório, Contagem**, digite os ovos. Enter vai para a próxima palheta.
6. Em **Laboratório, Conferência**, marque como conferido ou devolva com motivo.
7. Em **Painel, Pendências**, resolva registros divergentes. A decisão entra como novo registro.
8. Em **Painel, Ciclos**, feche o ciclo. IPO, IDO e IDV são calculados com as funções oficiais, e recuperadas ficam fora (D20).
9. Para corrigir, reabra com motivo. A versão anterior do resultado é preservada.

**App de campo, medido em 22/11/2026:** cerca de 12 KB sem compressão, abertura em 2,3 s na primeira vez e 0,2 s nas seguintes em 3G lento simulado (400 ms de latência e 50 KB/s). Com o servidor desligado, o app abriu, guardou 3 registros, manteve-os após recarregar e os enviou ao reconectar, sem duplicar. **Ainda não foi testado em celular físico.**

**Limite importante:** em celular, instalação e offline exigem **HTTPS**. Pelo endereço `http://IP-da-máquina:8080` o navegador não ativa o service worker. Para demonstrar em um aparelho, é preciso um acesso HTTPS, e isso exige decidir como proteger a demonstração.

### Campos das fichas no modelo real (O62)

| Campo da ficha | Destino em `vig` |
|---|---|
| Ciclo, bairro, DS | `palheta.ciclo_id`, `local_versao.bairro_id`, distrito do bairro |
| Supervisor e matrícula | `armadilha_responsavel.supervisor_id` |
| Agente e matrícula | `armadilha_responsavel.pessoa_id`, `visita.agente_id` |
| Data da visita ou do recolhimento | `visita.data` |
| Armadilha | `armadilha.codigo` |
| QT, logradouro, número, tipo do imóvel | `local_versao` |
| Visitado, fechado, recusado | `visita.resultado` |
| Observações 1 a 4 | `palheta.situacao`, `palheta.recuperada`, `visita.observacao` |
| Ciclo recuperado | `palheta.ciclo_recuperacao_id` |
| Nº de ovos, data da leitura, laboratorista | `leitura.n_ovos`, `leitura.lida_em`, `leitura.tecnico_id` |
| Alterações de endereço | Nova versão em `local_versao` |
| Total | Calculado |
| **Nº de ordem** | **Sem campo. Precisa ser criado antes da operação real** |

As tabelas de remessa e aprovação (O30, O31) também só existem na demonstração, de forma simplificada.

## Ajuda dentro do sistema

A página **Ajuda** fica no menu, e o **?** ao lado do título abre o guia da tela. Ao mudar uma regra ou tela, atualize o texto em `web/src/ajudaTermos.ts` (termos e tooltips), `web/src/ajudaConteudo.ts` (guias) ou `web/src/ajudaCampo.ts` (app de campo, disponível sem internet).

## Como acompanhar as filas de histórico

Em Administração, Importar, cada fonte tem **Ver o que já foi processado**, com etapa, período, situação, linhas e horário de cada bloco. Na tabela da importação, **Coletadas** soma as linhas dos blocos concluídos. **Novas** aparece vazia em etapas de fila, porque a coleta não informa quantas linhas eram inéditas.

Os painéis usam só o **calendário** da Compesa. Os 15 blocos históricos do relatório mensal da importação #15 foram cancelados em 22/11/2026. Não use “Tentar novamente” na fila da Compesa sem necessidade, porque ele reativa blocos cancelados. A rotina diária do relatório não mudou.

A Compesa publica só quando todos os blocos da mesma etapa terminam, para o painel não mostrar uma área parcial. Desde 22/11/2026 a fila roda **4 blocos por hora**, nos minutos 10, 25, 40 e 55, um de cada vez. Na importação #15, cada bloco levou cerca de 3 segundos. Se uma coleta falhar depois das novas tentativas, a fila **para sozinha**, para não insistir contra o WAF. A tela mostra “Pausada” e o motivo, e o botão **Retomar** libera a fila.

