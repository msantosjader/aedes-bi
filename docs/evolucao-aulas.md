# Evolução a partir das aulas

> Registro histórico. Para o funcionamento e as decisões vigentes em 21/11/2026, consulte o [guia operacional](guia-operacional.md), o [racional de engenharia de dados](racional-engenharia-dados.md) e o [racional de análise e visualização](racional-dashboards.md).


Análise de 21/11/2026 do material de Engenharia de Dados e de Análise e Visualização de Dados (AVD), aplicada ao Aedes BI.

## 1. Resumo

| Tema | Situação antes | O que mudou | O que falta |
|---|---|---|---|
| Orquestração | Prefect com workers, agenda e retentativas | Fluxo diário de qualidade | Alertas externos |
| Qualidade de dados | QC só na chuva | 15 verificações em 4 dimensões, visíveis no painel | Testes automatizados de código |
| Escala | Tudo em Postgres | Motor plugável: Postgres ou PySpark | Levar mais transformações ao contrato |
| Lakehouse | Só bronze no RustFS | Gold de chuva em Parquet quando o Spark roda | Silver em Parquet |
| Hierarquia do painel | Três cartões iguais | Uma mensagem dominante por camada | Teste dos 5 segundos com usuários |
| KPI | Número sem contexto | Variação em 7 dias, com sinal e unidade | Metas definidas com a gestão |
| Cor e acessibilidade | Escala vermelho-verde | Classes declaradas, contorno em 0 h, texto alternativo e tabela | Auditoria com leitor de tela |

## 2. Engenharia de Dados

### Aderência

- **Pipeline ETL e responsabilidade única (aulas 02 e 05):** coletores, transformações e carga ficam em módulos separados.
- **Bronze e Silver (aula 09):** a resposta original fica no RustFS e os dados tratados no Postgres.
- **Idempotência (aula 09):** reimportar só grava o que mudou, e a publicação de gold é atômica.
- **Orquestração (aula 09):** tasks, flows, retentativas, agendas em `America/Recife` e reexecução parcial.
- **Segredos (aula 04):** ficam no `.env`, fora do Git.
- **Spark (aula 10):** o job evita `toPandas()` e grava com os conectores do próprio Spark, como a aula recomenda para volumes maiores.

### Melhorias aplicadas

- **`qualidade-dados`:** roda às 11h e verifica atualidade, validade, completude e consistência. O resultado fica em `ops.qualidade_resultado` e no painel.
- **Importação presa:** se o flow terminou e a importação ficou como "rodando", ela vira falha e pode ser retomada.
- **Contrato de saída:** toda carga de gold passa por validação antes de publicar. Duplicidade, faixa inválida ou queda acima de 10% nas linhas bloqueiam a troca.

### Próximos passos

1. Criar testes automatizados para QC, regras da Compesa e motores.
2. Enviar alertas de falha por e-mail ou mensageria.
3. Exportar a silver para Parquet particionado.
4. Registrar linhagem por execução: fonte, objeto bronze, regra e motor.
5. Transformar as etapas do CRISP-DM em critérios de aceite por indicador.

## 3. PySpark como motor plugável

### Decisão

O **Postgres continua como padrão**. O **PySpark fica pronto e desligado**, para ser ativado quando o volume justificar. O detalhe está em [D05](decisoes-dados.md#d05-motor-de-transformação-plugável).

```text
QC da chuva
    │
    ▼
Interruptor da aba Processamento
    ├── postgres (padrão, sem dependências)
    └── spark (perfil opcional, com Parquet no RustFS)
    │
    ▼
Contrato: gold.chuva_celula_dia_carga → validação → publicação atômica
    │
    ▼
API e painel, sem saber qual motor rodou
```

### Como ligar e desligar

```bash
# Ligar o worker Spark
docker compose --profile spark up -d worker-spark

# Rodar uma vez com Spark, sem mudar o padrão
docker compose exec worker-ingest prefect deployment run 'gold-chuva/padrao' -p motor=spark

# Remover o serviço, se quiser liberar a memória
docker compose --profile spark stop worker-spark
```

No dia a dia, use o interruptor **Usar PySpark** na aba **Processamento**. A escolha fica em `ops.configuracao` e vale para as próximas execuções, sem reiniciar nada.

Se o Spark for solicitado com o worker desligado, ou se a execução falhar, o fluxo avisa e conclui em Postgres.

### Medições

Ambiente: 12 núcleos no host. Spark local limitado a 4 CPUs e 3 GB de driver. Postgres com a configuração padrão do container (`work_mem` de 4 MB). O fator multiplica a grade de hexágonos.

| Fator | Linhas geradas | Spark | Postgres |
|---:|---:|---:|---:|
| 1 (real) | 402.203 | 9,0 s | 3,9 s |
| 5 | 2.011.015 | 35,0 s | 21,2 s |
| 10 | 4.022.030 | 40,6 s | 41,9 s |
| 20 | 8.044.060 | 77,4 s | 85,5 s |

- **Equivalência:** nas 402.203 linhas reais, os dois motores deram resultado idêntico, com diferença máxima de 0 mm.
- **Ponto de virada neste ambiente:** cerca de 4 milhões de linhas. O Postgres não foi otimizado, então esse número tende a subir.
- **Custo:** a imagem com Spark tem 3,68 GB, contra 1,41 GB da imagem padrão.

### Quando ativar

Ative o Spark se ocorrer pelo menos um destes casos:

- a transformação passar de cerca de 4 milhões de linhas, por exemplo com vários municípios;
- o processamento concorrer com as consultas do painel;
- houver transformação direta de Parquet no lake ou treino com MLlib;
- houver um cluster real. Hoje o `local[4]` simula paralelismo em uma única máquina.

Para usar cluster, basta apontar `SPARK_MASTER` para o endereço dele, depois de validar acesso ao RustFS e ao Postgres.

## 4. Análise e Visualização

### Definição do painel

- **Quem olha:** equipes de vigilância e gestão municipal.
- **Tempo de leitura:** poucos minutos, com retorno frequente.
- **Decisão:** onde priorizar ações contra o Aedes, considerando chuva, calor, falta d'água e casos.
- **Tipo:** operacional-analítico. A tela inicial mostra a situação do dia, e o clique abre a exploração.
- **Mensagem por camada:** por exemplo, "98 de 286 áreas sem água programada".

### Melhorias aplicadas

- **Hierarquia:** um número dominante por camada e dois indicadores de apoio.
- **Comparação:** variação em 7 dias, com sinal, valor e unidade.
- **Títulos:** o gráfico principal informa a conclusão, não só a variável.
- **Cor:** a Compesa saiu do vermelho-verde para classes em uma só família, com vermelho reservado a 0 h.
- **Sem depender de cor:** áreas sem água têm contorno próprio e o popup escreve o estado.
- **Mapa:** a Compesa declara suas classes, e as demais camadas informam "escala contínua".
- **Acessibilidade:** gráficos com texto alternativo e tabela dos últimos 14 dias.
- **Incerteza:** InfoDengue mostra intervalo da estimativa e semanas em consolidação.
- **Integridade:** escala fixa de 0 a 24 h na Compesa e barras a partir de zero.

### Próximos passos

1. Fazer o teste dos 5 segundos com pessoas da vigilância.
2. Definir metas para os KPIs. Sem meta, a comparação é só temporal.
3. Trocar a contagem de áreas por **taxa por economias** como padrão em análises entre regiões.
4. Criar visão por distrito sanitário e bairro, com o `n` ao lado de cada taxa.
5. Auditar com axe e leitor de tela, incluindo navegação do mapa por teclado.
6. Adicionar anotações de eventos, como início de rodízio e chuvas extremas.

## 5. Limitações

- A importação completa da Compesa e do clima desde 2020 ainda não foi executada.
- A temperatura ainda não tem correção de viés com o INMET.
- Os zeros da Compesa em novembro aguardam o relatório mensal.
- Os ganhos de leitura do painel ainda não foram testados com usuários.
- O Spark foi validado em modo local, não em cluster.
