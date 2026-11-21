# Planejamento: PySpark nas quatro fontes e evolução para Pernambuco

> Registro histórico. O plano vigente está em [planejamento completo](planejamento-pernambuco-fila-redis.md). Para o funcionamento atual, consulte o [guia operacional](guia-operacional.md).


Situação em 21/11/2026. O escopo atual continua sendo **apenas Recife**. Pernambuco é a fase seguinte, e o Brasil é o horizonte de longo prazo.

## Objetivo

1. Deixar **chuva, clima, Compesa e InfoDengue** prontos para rodar em Postgres ou PySpark, com resultado idêntico em Recife.
2. Levar a plataforma para **Pernambuco inteiro** sem reescrever as etapas.

Em Recife, o PySpark continuará mais lento que o Postgres. O objetivo desta fase é comprovar o caminho antes de o volume exigir.

## O que já está pronto

- Contrato único em `pipelines/aedes/motores/`: `Escopo` (município ou UF), tabelas de carga, validação e publicação atômica por território.
- Registro de etapas em `motores.ETAPAS`, com `chuva_qc` e `chuva_superficie` nos dois motores.
- Retorno automático ao motor padrão quando o PySpark está parado ou falha.
- Tela de Processamento com progresso por etapa.
- Validação de 21/11/2026: 52.836 linhas de QC e 402.203 de superfície, idênticas nos dois motores.

## Decisão para Recife

Manter os 401 hexágonos de 500 m e seus IDs. Temperatura, EDLs e ovitrampas podem usar a mesma grade de referência. As previsões de chuva e temperatura também usam os mesmos IDs para consulta e visualização. Cada variável deve preservar a resolução da fonte e registrar o método de associação à grade. As previsões devem identificar a fonte, a rodada do modelo e o período de validade, separadamente dos dados observados. A resolução para Pernambuco será avaliada na Fase 6.

## Decisões pendentes

| # | Decisão | Recomendação | Bloqueia |
|---|---|---|---|
| 2 | Rede de referência do QC em PE | Rede regional, por microrregião ou vizinhança, porque um município com menos de 4 estações não forma referência | Fase 6 |
| 3 | Cobertura do Sertão | Definir raio ou resolução. Em PE, 81% das células têm estação a até 20 km, mas só 37% têm 4 estações | Fase 6 |
| 4 | Clima em PE | Avaliar o limite gratuito da Open-Meteo (10 mil chamadas por dia, uso não comercial) contra grades em lote | Fase 6 |
| 5 | CEMADEN no lugar da APAC | Adiado. Exige conta na PED e comparação estação por estação | Depois de PE |

## Fases

### Fase 1. Grade de chuva

- Parametrizar `ref.atualizar_grade_chuva(municipio_ibge)` por município e preservar os IDs e geometrias da grade de Recife.
- Validação local após a migração `021`: 401 células preservadas e 402.203 linhas de superfície com o mesmo hash nos dois motores. A comparação foi feita sem republicar a superfície.
- A validação leave-one-out com estações automáticas teve erro absoluto médio de 1,50 mm em 9.446 pares e de 6,44 mm nos 1.101 pares com chuva observada de pelo menos 10 mm.
- A API local confirmou os 401 hexágonos no histórico, no dia atual e na previsão, além da consistência entre o mapa e a série de uma célula. As janelas de 7, 15 e 30 dias terminam na data selecionada, inclusive.
- **Pronto quando:** mapa, série e popup funcionarem com os 401 hexágonos de Recife e os dois motores gerarem o mesmo resultado.

### Fase 2. InfoDengue

- A coleta grava as versões em Silver. A etapa `infodengue_gold` consolida as semanas em Python ou PySpark e publica por território após validar as chaves de município, doença e semana na tabela de carga da migração `022`.
- Validação local em Recife com dados já coletados: as 1.293 linhas de `gold.arbovirose_semana` tiveram o mesmo hash nos dois motores e coincidiram com a publicação anterior. O processamento levou 0,1 s em Python e 14,3 s em PySpark.

### Fase 3. Clima

- A migração `023` materializa `gold.clima_dia`. A etapa `clima_gold` preserva o corte no último dia observado de cada ponto e seleciona a captura mais recente para cada dia posterior.
- A API usa a mesma grade de 401 hexágonos para temperatura e chuva do modelo. Cada hexágono usa o ponto do Open-Meteo cuja região fica mais próxima de seu ponto interno, preservando o valor da fonte.
- A previsão registra o dia de validade e o instante de captura. O coletor atual não recebe a identificação da rodada nem a resolução nativa da previsão automática.
- Validação local em Recife: 9.639 linhas idênticas nos dois motores, incluindo 144 previsões. Postgres levou 0,3 s e PySpark 24,4 s.

### Fase 4. Compesa

- Concluída: `abastecimento_gold` seleciona Postgres ou PySpark para transformar o calendário em horas diárias.
- A regra de mês publicado, períodos, interrupções e horas foi portada; a conferência com o relatório continua fora do painel analítico.
- Paridade validada nas 514 áreas disponíveis, em uma janela de três dias. A Gold oficial permanece no Postgres.

### Fase 5. Operação

- Mostrar todas as etapas na tela de Processamento e permitir processar uma etapa ou todas.
- Incluir período por etapa, para atualizar só os dias recentes.
- Medir o tempo com volume sintético de PE e atualizar a tabela "Quando vale ligar?".

### Fase 6. Pernambuco

- Resolver as decisões 2, 3 e 4.
- Generalizar coletores e referências para UF: APAC, Open-Meteo, grade e áreas da Compesa.
- Importar o histórico em blocos, com PySpark, e guardar o detalhe em Parquet no RustFS.
- Manter no Postgres os agregados que o painel consulta, para evitar cerca de 125 milhões de linhas com a grade de 500 m ou cerca de 31 milhões com a de 1 km.

## Regras de cada etapa

- Coletas não usam Spark. O tempo delas é de espera pelas APIs.
- A leitura do painel continua no Postgres.
- Uma etapa só é concluída com comparação exata entre os motores, por hash ordenado das colunas de negócio.
- Publicar um território nunca altera outro.
- Falha no PySpark não pode interromper a atualização diária.
- `base/`, `.env` e segredos nunca entram no Git.
- Commits em branches semânticas, com merge `--no-ff` na `main` e exclusão da branch.
- Respeitar os limites de APAC, Compesa, Open-Meteo e InfoDengue. Não iniciar importação completa sem pedido.

## Pendências fora desta frente

- Importar o histórico completo de Recife desde 2020 pela tela Importar.
- Validar a tendência a estocar água com as ovitrampas.
- Corrigir o viés de temperatura com o INMET.
- Confirmar os zeros de novembro de 2026 quando o relatório da Compesa sair.
- O prefixo legado `gold/chuva_celula_dia/` foi removido do RustFS; o caminho por município permanece.
