# Planejamento completo: Pernambuco, fila de histórico, chuva e Redis

Situação em 21/11/2026. Este é o plano vigente da expansão. Cada tarefa tem uma branch própria, com commits semânticos, merge `--no-ff` na `main` e exclusão da branch ao final.

## 1. Objetivo

- Atualizar **Pernambuco inteiro uma vez por dia** nas quatro fontes.
- Colocar o **histórico em fila** nas quatro fontes, sempre depois da execução diária.
- Preencher a chuva de todos os hexágonos com estações, interpolação e Open-Meteo.
- Manter o painel rápido com o volume estadual, usando Redis quando a medição justificar.

## 2. Regras de trabalho

- Uma tarefa por branch. Só iniciar a seguinte depois de cumprir o critério de pronto.
- Recife é a referência: toda tarefa compara os dados de Recife antes e depois. Uma mudança só é aceita se for intencional e documentada.
- Etapas com dois motores precisam gerar resultado idêntico em Postgres e PySpark.
- Publicar um território nunca altera outro.
- Falha em uma fonte não interrompe as demais.
- Na fila histórica, criar e processar os blocos do período mais recente para o mais antigo, após a atualização diária, respeitando os limites de cada fonte. Em empate, preservar ordem estável de chegada.
- `base/`, `.env` e segredos nunca entram no Git.
- A carga completa de Pernambuco só começa com autorização explícita.

## 3. Situação atual

| Tema | Situação |
|---|---|
| Seleção territorial | Concluída |
| Clima 1x por dia e fila de histórico | Concluído e validado |
| Municípios com dados de teste | Recife, Olinda e Petrolina |
| InfoDengue | 185 municípios, até a SE 45/2026 |
| Estações automáticas ativas em PE | 319, em outubro de 2026 |
| Hexágonos de 500 m em PE | 152.156 |
| Método da chuva | Decidido e implementado: IDW até 20 km e modelo onde não há superfície |
| Resolução climática | 20 km; 9 km não adotado |
| Motores e guias (T30 a T32) | Concluídos |
| Diária de Pernambuco (T13) | Falta confirmar uma rodada completa nos 185 municípios |
| Carga histórica de PE | Não iniciada. Começa pelo piloto T18, quando solicitada |
| Redis | Planejado, não instalado |
| Ovitrampas, EDLs e ciclos | Planejado em [plano próprio](planejamento-ovitrampas-ciclos.md), tarefas O01 a O43. Leituras não carregadas |

**InfoDengue:** a API não devolve estimativa de semanas futuras. A consulta de Recife até a SE 52/2026 retornou só até a SE 45, e a de 2027 veio vazia. O painel já mostra a última semana disponível.

## 4. Fluxo-alvo

```text
ATUALIZAÇÃO DIÁRIA (prioridade)
APAC -> QC -> superfície de chuva
Open-Meteo -> clima diário
Compesa -> abastecimento
InfoDengue -> consolidado
Qualidade -> versão dos dados -> aquecimento do cache

DEPOIS DA DIÁRIA
Fila de histórico -> saldo de cada API -> publicação no Postgres -> continua na execução seguinte
```

## 5. Tarefas

### Fase 0. Base (concluída)

| ID | Tarefa | Branch | Estado |
|---|---|---|---|
| T01 | Seleção territorial em importação, API e painéis | `feat/selecao-territorial` | Concluída |
| T02 | Clima 1x por dia e fila com limite de chamadas | `feat/fila-historico-clima` | Concluída |

A T02 foi validada com espera pela diária, falta de saldo, erro 429, API fora do ar, erro repetido, retomada após queda, não repetição de bloco, cancelamento e execução real pelo Prefect.

### Fase 1. Método da chuva

**A decisão:** a APAC mede a chuva só no ponto de cada estação. É preciso definir o valor dos hexágonos sem estação próxima.

| Distância até a estação mais próxima | Hexágonos de PE |
|---|---:|
| Até 3 km | 6,9% |
| Até 6 km | 22,7% |
| Até 10 km | 45,3% |
| Até 20 km | 81,4% |

Teste em Recife, escondendo cada estação:

| Estação mais próxima | Erro da interpolação | Erro do Open-Meteo |
|---|---:|---:|
| Até 2 km | 1,11 mm | 4,39 mm |
| 2 a 4 km | 1,94 mm | 5,46 mm |
| 4 a 6 km | 1,57 mm | 4,02 mm |
| 6 a 10 km | 5,61 mm | 4,59 mm |

Simulação de um corte fixo em 6 km, sem alterar a superfície publicada:

| Medida em Recife | Resultado |
|---|---:|
| Hexágono-dia com estação | 76,9% |
| Hexágono-dia com Open-Meteo | 23,1% |
| Hexágonos que usariam o modelo em algum dia | 237 de 401 |
| Hexágono-dia com valor diferente do atual | 43,3% |
| Diferença média onde entra o modelo | 4,45 mm |
| Maior diferença em um dia | 143,3 mm |

**Conclusão:** o corte fixo muda mais do que o esperado, porque as estações aprovadas variam a cada dia. Ele não deve ser publicado antes da T03.

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T03 | Comparar 6, 8 e 10 km, corte fixo e transição gradual | `analise/metodo-chuva` | Concluída: manter IDW até 20 km e usar modelo sem estação; limitações regionais em [análise](analise-metodo-chuva.md) |
| T04 | Implementar o método aprovado nos dois motores | `feat/chuva-estacoes-modelo` | Concluída: superfície dos motores preservada, fallback comum por hexágono-dia; paridade testada |
| T05 | Mostrar a origem de cada hexágono no mapa e no popup | `feat/chuva-estacoes-modelo` | Concluída junto com T04: estação, modelo ou combinação identificados |

### Fase 2. Fila única de histórico

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T06 | Generalizar a fila por fonte, município e período | `feat/fila-carga-generica` | Concluída: blocos do clima preservados, operações isoladas por fonte e prioridade ao período recente |
| T07 | Levar a APAC para a fila | `feat/fila-apac` | Concluída: uma exportação estadual por bloco, seguida de QC e superfície; retomada sem reexportar |
| T08 | Levar a Compesa para a fila | `feat/fila-compesa` | Concluída: lotes de até 20 áreas, uma execução por hora, publicação após todos os lotes e isolamento por área |
| T09 | Levar o InfoDengue para a fila | `feat/fila-infodengue` | Concluída: blocos por município, doença e ano; retomada somente dos pendentes |
| T10 | Tela de fila por fonte | `feat/tela-fila-carga` | Concluída: progresso, consumo, estimativa, cancelamento e retomada por fonte |

| Fonte | Unidade do bloco | Cuidado |
|---|---|---|
| APAC | Exportação estadual por período | Uma chamada atende todos os municípios |
| Open-Meteo | Grupo de pontos por período | Limite diário e por hora |
| Compesa | Lote de áreas por período | Evitar o bloqueio do servidor |
| InfoDengue | Município, doença e período | 555 consultas por rodada completa |

### Fase 3. Atualização diária de Pernambuco

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T11 | Medir volume e duração da Compesa em PE | `analise/volume-compesa-pe` | Concluída com amostra limitada: [contagens, chamadas e tempos](medicao-compesa-pe.md); duração estadual depende do piloto |
| T12 | Criar um fluxo diário único, com falha isolada por fonte | `feat/fluxo-diario-unico` | Concluída: 10h30, falhas isoladas, filas bloqueadas durante a diária e agendamentos antigos removidos |
| T13 | Ativar os 185 municípios na rotina diária | `feat/diaria-pernambuco` | Primeira rodada completa dentro da janela definida |

### Fase 4. Clima e mapas estaduais

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T14 | Pontos de clima a cada 20 km (347) | `feat/clima-pontos-20km` | Decisão final: 20 km. Migrações 032–033 criam a grade e garantem ponto representativo onde necessário |
| T15 | Hexágonos em vector tiles | `feat/tiles-grade` | MVT por viewport e território; sem baixar o GeoJSON completo de 2,3 MB |
| T16 | Agregado por município em zoom baixo | `feat/mapa-agregado-zoom` | Concluída: agregado estadual e hexágonos por bbox a partir do zoom 11; [medição](medicao-mapa-pe.md) |
| T17 | Densificar até 9 km (1.304 pontos) | `feat/clima-pontos-9km` | Não adotada: 20 km permanece como resolução ativa; 9 km exigiria nova decisão de custo |

| Cobertura | Pontos | Histórico | Por dia | Tempo com 10 mil/dia |
|---|---:|---:|---:|---:|
| 1 por município | 185 | 33 mil | 410 | 3,5 dias |
| A cada 20 km | 347 | 62 mil | 768 | 7 dias |
| Grade de 9 km | 1.304 | 234 mil | 2.887 | 33 dias |

A Open-Meteo não documenta como conta vários pontos em uma requisição. Por isso, o cálculo considera cada ponto separadamente.

Os 347 pontos da grade são os recortes municipais de pelo menos 100 km². Municípios sem recorte desse tamanho mantêm o ponto representativo anterior para continuar cobertos; Recife mantém seus nove pontos. Portanto, o total efetivamente consultado pode superar as estimativas acima.

A linha de 9 km é apenas uma estimativa comparativa; não faz parte da resolução escolhida nem da rotina diária.

### Fase 5. Carga histórica

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T18 | Piloto com poucos municípios e período curto | `chore/piloto-carga-pe` | Tempo, chamadas e qualidade medidos |
| T19 | Carga completa de PE pela fila, **com autorização** | `chore/carga-historica-pe` | Quatro fontes concluídas e falhas listadas |
| T20 | Repetir a validação da chuva por região | `analise/validacao-chuva-pe` | Erro por região publicado no documento |

### Fase 6. Redis

**Onde ele entra:**

```text
Navegador
  | 1. cache do próprio navegador
API Go
  | 2. Redis: resposta pronta
Postgres/PostGIS
  | 3. fonte oficial dos dados
```

1. O navegador reaproveita o que já baixou.
2. Se não tiver, a API procura a resposta pronta no Redis.
3. Se o Redis não tiver, a API calcula no Postgres e guarda o resultado.
4. Se o Redis estiver fora do ar, a API continua respondendo pelo Postgres.

| Conteúdo | Chave do cache | Validade |
|---|---|---|
| Tiles de áreas e hexágonos | camada, z, x, y, versão | Até nova publicação |
| Mapa por período | camada, data, período, território, versão | Até nova publicação |
| Séries do painel | indicador, datas, território, versão | Até nova publicação |
| Limites e geometrias | território, versão | Longa |
| Lista de municípios e metadados | versão | Curta |

**O que não vai para o Redis:** dados oficiais, histórico, estado da fila, importações e arquivos brutos.

**Cache pronto:** depois da rodada diária, o sistema calcula antes as combinações mais usadas: Recife e Pernambuco, data atual, 7, 15 e 30 dias.

**Medição atual:** com poucos dados, a maioria das respostas leva de 2 a 400 ms. A T21 deve repetir a medição com o volume de PE.

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T21 | Medir tempos e tamanhos com volume de PE | `analise/desempenho-painel` | Linha de base por tela e endpoint |
| T22 | Adicionar Redis ao Compose, sem persistência obrigatória | `chore/redis-compose` | Serviço privado, com limite de memória e descarte LRU |
| T23 | Cliente na API com fallback para Postgres | `feat/redis-cliente-api` | Desligar o Redis não gera erro para o usuário |
| T24 | Cache de mapas e séries | `feat/redis-cache-api` | Segunda abertura mais rápida, com resultado idêntico |
| T25 | Cache de tiles | `feat/redis-cache-tiles` | Menor carga no PostGIS ao navegar |
| T26 | Versão por fonte a cada publicação | `feat/redis-versao-dados` | Nova publicação nunca mostra dado antigo |
| T27 | Aquecimento após a rodada diária | `feat/redis-aquecimento` | Primeiro acesso do dia usa cache |
| T28 | Contador compartilhado de limite das APIs | `feat/redis-limite-apis` | Workers respeitam o limite, e o Postgres mantém o registro oficial |
| T29 | Avisos por SSE | `feat/sse-progresso` | Importação e dados novos atualizam a tela sem consultas repetidas |

### Fase 7. Fechamento

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| T30 | Compesa nos dois motores | `feat/abastecimento-motores` | Concluída: contrato idêntico em Postgres e PySpark; paridade validada nas 514 áreas por três dias |
| T31 | Remover o Parquet antigo da chuva | `chore/limpa-parquet-chuva` | Concluída: prefixo legado removido após inventário; prefixo por município preservado |
| T32 | Atualizar guia operacional e decisões | `docs/operacao-pernambuco` | Concluída: guias, decisões e tela Processamento refletem as cinco etapas e o Parquet intermediário da chuva |

## 6. Ordem de execução

1. **T03**, para fechar o método da chuva.
2. **T06 a T10**, fila única.
3. **T11 a T13**, diária de Pernambuco.
4. **T14 a T16**, clima e mapas.
5. **T04 e T05**, concluídas antecipadamente com o método aprovado.
6. **T18**, piloto.
7. **T21 a T27**, Redis, se a medição justificar.
8. **T19 e T20**, carga completa e validação regional.
9. **T28 a T32**, fechamento e melhorias posteriores.

## 7. Decisões pendentes

| Decisão | Recomendação | Bloqueia |
|---|---|---|
| Resolução climática | Decidido: grade de 20 km; 9 km não adotado | T17 |
| Método da chuva | Decidido: IDW até 20 km; modelo na ausência de superfície | T04 |
| Horário da rodada diária | 10h30 proposto após T11; confirmar duração no piloto e evitar duplicar os agendamentos | T12 |
| Autorização da carga completa | Depois do piloto | T19 |
| Entrada do Redis | Depois da medição da T21 | T22 |
