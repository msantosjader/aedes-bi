# Planejamento: Pernambuco, fila de histórico, chuva e Redis

Situação em 21/11/2026. Este documento **não representa código pronto**. Cada implementação abaixo só começa depois de aprovada.

## 1. Objetivo

- Atualizar **Pernambuco inteiro uma vez por dia** nas quatro fontes.
- Colocar o **histórico em fila** nas quatro fontes, sempre depois da execução diária.
- Preencher a chuva de todos os hexágonos com estações, interpolação e Open-Meteo.
- Manter o painel rápido com o volume estadual.

## 2. Ponto de partida

| Tema | Situação |
|---|---|
| Seleção territorial | Pronta na `main` |
| Municípios com histórico de teste | Recife, Olinda e Petrolina |
| InfoDengue | 185 municípios |
| Estações automáticas ativas em PE | 319, em outubro de 2026 |
| Hexágonos de 500 m em PE | 152.156 |
| Redis | Não instalado no projeto |
| Clima 1x por dia e fila | Aplicado no ambiente local, **sem commit e sem validação final** |

## 3. Fluxo-alvo

```text
ATUALIZAÇÃO DIÁRIA (prioridade)
APAC -> QC -> superfície de chuva
Open-Meteo -> clima diário
Compesa -> abastecimento
InfoDengue -> consolidado
Qualidade -> limpar e aquecer cache

DEPOIS DA DIÁRIA
Fila de histórico -> usa o saldo de cada API -> publica no Postgres -> continua na próxima execução
```

## 4. Implementações

### I1. Clima uma vez por dia e fila inicial

- **O que faz:** consulta observado e previsão às 9h. O histórico pedido entra em fila, com limite de 9 mil chamadas por dia e 4,5 mil por hora.
- **Falta:** testar a espera pela diária, a retomada, o limite 429, o cancelamento e a tela.
- **Pronto quando:** a fila terminar um lote pequeno sem repetir blocos e sem alterar os dados de Recife.

### I2. Fila única de histórico para as quatro fontes

- **O que faz:** troca `ops.fila_clima` por uma fila genérica por fonte, município e período.
- **Regras:** mais recente primeiro, limite próprio por fonte, retomada após reinício e falha isolada por bloco.
- **Tela:** progresso por fonte, chamadas usadas, previsão de término, cancelar e tentar novamente.
- **Pronto quando:** derrubar um worker no meio da carga não perder nem duplicar dados.

| Fonte | Unidade do bloco | Cuidado |
|---|---|---|
| APAC | Exportação estadual por período | Uma chamada atende todos os municípios |
| Open-Meteo | Grupo de pontos por período | Limite diário e por hora |
| Compesa | Lote de áreas por período | Ritmo baixo para não acionar o bloqueio do servidor |
| InfoDengue | Município, doença e período | 555 consultas por rodada completa |

### I3. Atualização diária de Pernambuco

- **O que faz:** ativa os 185 municípios e cria um fluxo diário na ordem da seção 3.
- **Volume por dia:** 1 exportação APAC, cerca de 410 chamadas Open-Meteo com 1 ponto por município, 555 consultas InfoDengue e a Compesa ainda a medir.
- **Pronto quando:** a rodada terminar antes do início do expediente e uma fonte com falha não bloquear as outras.

### I4. Método da chuva

**O que precisa ser decidido:** a APAC mede a chuva só no ponto de cada estação. O mapa tem 152 mil hexágonos, então é preciso definir o valor de quem não tem estação.

| Distância até a estação mais próxima | Hexágonos de PE |
|---|---:|
| Até 3 km | 6,9% |
| Até 6 km | 22,7% |
| Até 10 km | 45,3% |
| Até 20 km | 81,4% |

Validação em Recife, escondendo cada estação:

| Estação mais próxima | Erro da interpolação | Erro do Open-Meteo |
|---|---:|---:|
| Até 2 km | 1,11 mm | 4,39 mm |
| 2 a 4 km | 1,94 mm | 5,46 mm |
| 4 a 6 km | 1,57 mm | 4,02 mm |
| 6 a 10 km | 5,61 mm | 4,59 mm |

**Proposta:**

1. O hexágono usa as estações aprovadas a até **6 km**.
2. Sem estação nesse raio, usa o **Open-Meteo**.
3. O painel mostra a origem de cada hexágono.

- A exigência de 5 estações por município deixa de existir.
- Com todo o estado carregado, a validação deve ser repetida por região, principalmente no Sertão. Acima de 6 km, a amostra de Recife tem só 213 comparações.
- **Impacto:** muda os valores de Recife apenas nos hexágonos a mais de 6 km de uma estação.
- **Pronto quando:** Postgres e PySpark gerarem o mesmo resultado e o erro por região estiver documentado.

### I5. Resolução do clima

- **Etapa 1:** 347 pontos, cerca de 1 a cada 20 km. Histórico de 62 mil chamadas, cerca de 7 dias.
- **Etapa 2:** 1.304 pontos, grade de 9 km. Histórico de 234 mil chamadas, cerca de 33 dias no total.
- Recife mantém os 9 pontos atuais.
- **Pronto quando:** cada hexágono estiver ligado ao ponto mais próximo, sem mudar Recife.

### I6. Mapas estaduais leves

- **Problema medido:** a grade de PE já gera 2,3 MB em GeoJSON com só três municípios de dados.
- **O que faz:** entrega hexágonos por vector tiles e usa agregado por município em zoom baixo.
- **Pronto quando:** o mapa de PE abrir e trocar de data sem travar em computador e celular.

### I7. Compesa nos dois motores

- **O que faz:** separa o cálculo de abastecimento da coleta e cria a etapa em Postgres e PySpark.
- **Pronto quando:** `gold.abastecimento_area_dia` for idêntica nos dois motores.

### I8. Redis como cache do painel

Ver a seção 5.

### I9. Redis para limites e avisos

- **Limites:** contador compartilhado de chamadas por API entre os workers.
- **Avisos:** progresso e "dados atualizados" por SSE, sem a tela consultar a cada poucos segundos.
- **Pronto quando:** desligar o Redis não interromper coleta nem fila.

## 5. Onde o Redis se encaixa

```text
Navegador
  | 1. cache do próprio navegador
API Go
  | 2. Redis: resposta pronta
Postgres/PostGIS
  | 3. fonte oficial dos dados
```

Quando alguém abre o mapa:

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

**Cache já pronto:** depois da rodada diária, o sistema pode calcular antes as combinações mais usadas: Recife e Pernambuco, data atual, 7, 15 e 30 dias. O primeiro usuário do dia já recebe a resposta pronta.

**Atualização:** cada publicação incrementa a versão da fonte. As chaves antigas deixam de ser usadas e expiram sozinhas.

**O que não vai para o Redis:** dados oficiais, histórico, estado da fila, importações e arquivos brutos.

**Quando vale a pena:** hoje, com poucos dados, a maioria das respostas leva de 2 a 400 ms, então o ganho seria pequeno. O Redis deve entrar depois de medir o painel com o volume de Pernambuco. O problema dos 2,3 MB se resolve primeiro com a I6.

**Pronto quando:** a segunda abertura for mais rápida que a primeira, uma nova publicação nunca mostrar dado antigo e o painel continuar funcionando sem o Redis.

## 6. Ordem recomendada

1. **I1:** validar clima diário e fila.
2. **I4:** aprovar o método da chuva.
3. **I2:** fila única.
4. **I3:** diária de Pernambuco.
5. **I5:** primeira etapa do clima.
6. **I6:** mapas leves.
7. Carga histórica pela fila, começando por um período curto.
8. **I8:** Redis como cache, com medição antes e depois.
9. **I7 e I9:** Compesa nos dois motores, limites e avisos.

## 7. Decisões pendentes

| Decisão | Recomendação |
|---|---|
| Manter ou desfazer a I1 já aplicada localmente | Manter e validar |
| Método da chuva | Estações até 6 km e Open-Meteo além |
| Resolução do clima | 20 km primeiro, depois 9 km |
| Horário da rodada diária | Definir depois de medir a duração |
| Limite adotado para a Open-Meteo | 9 mil por dia, com margem sobre os 10 mil oficiais |
| Momento do Redis | Depois da medição com o volume estadual |
