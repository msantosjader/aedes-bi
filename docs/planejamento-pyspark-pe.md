# Planejamento: PySpark nas quatro fontes e evolução para Pernambuco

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

## Decisões pendentes

| # | Decisão | Recomendação | Bloqueia |
|---|---|---|---|
| 1 | Lado do hexágono de chuva | **1 km**: 115 células em Recife e cerca de 38 mil em PE. Com 500 m, a estação mais próxima fica em média a 2,8 km, então o detalhe é aparente | Fase 1 |
| 2 | Rede de referência do QC em PE | Rede regional, por microrregião ou vizinhança, porque um município com menos de 4 estações não forma referência | Fase 6 |
| 3 | Cobertura do Sertão | Definir raio ou resolução. Em PE, 81% das células têm estação a até 20 km, mas só 37% têm 4 estações | Fase 6 |
| 4 | Clima em PE | Avaliar o limite gratuito da Open-Meteo (10 mil chamadas por dia, uso não comercial) contra grades em lote | Fase 6 |
| 5 | CEMADEN no lugar da APAC | Adiado. Exige conta na PED e comparação estação por estação | Depois de PE |

## Fases

### Fase 1. Grade de chuva

- Aplicar a decisão 1 e tornar `ref.atualizar_grade_chuva()` parametrizável por município, sem o código de Recife fixo.
- Recalcular a superfície nos dois motores e refazer a validação leave-one-out.
- **Pronto quando:** mapa, série e popup funcionarem na nova grade e os dois motores gerarem o mesmo resultado.

### Fase 2. InfoDengue

- Separar `gold.atualizar_arboviroses()` da coleta e registrar a etapa `infodengue_gold`.
- Criar tabela de carga, validação por município, doença e semana, e publicação por território.
- **Pronto quando:** as linhas de `gold.arbovirose_semana` forem idênticas nos dois motores.

### Fase 3. Clima

- Hoje `gold.v_clima_dia` é uma view. Definir a tabela gold materializada e a etapa `clima_gold`.
- **Pronto quando:** painel e API lerem a nova tabela com os mesmos valores.

### Fase 4. Compesa

- Separar `gold.atualizar_abastecimento()` da coleta e registrar a etapa `abastecimento_gold`.
- Portar a regra de mês publicado, períodos e horas diárias. É a regra de negócio mais sensível.
- A conferência com o relatório continua fora do painel analítico.
- **Pronto quando:** `gold.abastecimento_area_dia` for idêntica nos dois motores.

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
- Remover o Parquet antigo em `gold/chuva_celula_dia`, substituído por `gold/chuva_celula_dia_municipio`.
