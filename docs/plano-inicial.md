# Aedes BI: plano inicial (chuva, temperatura e Compesa)

> Registro histórico. Para o funcionamento e as decisões vigentes em 21/11/2026, consulte o [guia operacional](guia-operacional.md).


Versão de 21/11/2026. Baseado em `base/` e em consultas somente leitura às APIs públicas feitas nesta data.

## 1. Objetivo do primeiro ciclo

Capturar o histórico desde 01/01/2020, manter um pipeline de atualização e mostrar tudo em um mapa leve:

- mapa do Brasil, abrindo com foco em Recife;
- camadas de chuva, temperatura e abastecimento Compesa;
- InfoDengue semanal de Recife no painel (dengue, chikungunya e zika);
- slider de data do histórico até a previsão de 15 dias;
- indicação visível do que é consolidado, provisório, previsto ou desconhecido.

**Fora deste ciclo:** login, perfis, RBAC, Redis, WebSocket/SSE, PySpark, ovitrampas, ML e uso do pgvector (a extensão já fica instalada).

## 2. O que já existe em `base/`

| Item | Situação | Decisão |
|---|---|---|
| QC, preenchimento e validação da APAC | Pronto, com validação (erro mediano de 14% em blocos de 30 dias) | Reaproveitar |
| Correção de viés da temperatura | Pronta | Reaproveitar e recalibrar com mais anos do INMET |
| Cliente Compesa, horas com água e métricas de falta | Pronto | Reaproveitar a lógica |
| Versionamento e reconstrução "o que se sabia em X" | Pronto em Parquet local | Portar para Postgres |
| Fluxos Prefect | Usam `flow.serve()` e disco local | Reescrever com work pool e workers |
| Cliente InfoDengue e versionamento | Pronto, testado só com amostra | Reaproveitar e estender para 2020 |
| Download da APAC | Não existe, depende de xlsx manual | Caixa de entrada no RustFS + coletor da API de 24 h |
| Banco, API e frontend | Não existem | Construir |

## 3. O que as fontes realmente oferecem

| Fonte | Histórico desde 2020 | Futuro | Observação |
|---|---|---|---|
| Open-Meteo, histórico | Sim | Não | Modelo, não medição |
| Open-Meteo, previsão | Só a partir da 1ª captura | 16 dias, incluindo hoje | Guardar cada emissão |
| INMET A301 | 2020–2023 e 2026 (até out) | Não | **2024 e 2025 não têm a estação** nos arquivos anuais |
| APAC, histórico diário (xlsx) | Sim, 01/2020 até o dia corrente | Não | Escopo: só município de Recife. Exportação pública automatizável por `export_diario.php`, sem cookies |
| APAC/CEMADEN, API | **Não**, só as últimas 24 h | Não | 321 estações em PE, 16 de Recife na amostra, leituras irregulares (10 a 330 min) |
| InfoDengue | Sim, dengue e chikungunya até a SE 45/2026 | Não | **Zika termina na SE 7/2024** para Recife |
| Compesa, períodos (camada 5) | Sim, desde 05/2018 | Confiável por ~7 dias | Cerca de 417 mil períodos 2020–2026 no recorte de Recife |
| Compesa, serviços (camada 2) | **Não**, só 19/10 a 17/12/2026 | Até ~4 semanas | Parece ser janela móvel |

### Achados que mudam o plano

1. **A captura da Compesa vem primeiro.** Os serviços antigos não estão na API, então cada dia sem captura pode ser perda definitiva.
2. **A previsão da Compesa não chega a 15 dias.** Áreas com calendário no recorte: 425 hoje, 420 em +7 dias, 33 em +15 dias, 22 em +30 dias e 0 em +45 dias. Depois do horizonte, o mapa mostra "sem calendário publicado", nunca "sem água".
3. **Novembro de 2023 não tem nenhum período** no estado inteiro. Fica como lacuna explícita.
4. **O histórico da Compesa é o calendário como está hoje.** Não sabemos o que era previsto na época. A versão "o que se sabia" só vale a partir da primeira captura.
5. **A rede de chuva muda em 2024.** Em 2020–2023 a APAC tem só 3 estações em Recife (Várzea, Codecipe e Alto da Brasileira). As automáticas entram a partir de 02/2024. A média da cidade não pode trocar de estações sem aviso, senão cria um degrau falso em 2024. O cálculo terá um núcleo por era e uma série comparável só com as estações longas.
6. **O INMET melhora a temperatura.** O viés atual usa só 163 dias, sem verão. Os anos 2020–2023 podem preencher essa falta, após checar a completude dos arquivos.
7. **O servidor da Compesa tem WAF.** Uma consulta com `LIKE` foi bloqueada. O coletor usa só o padrão já aceito (IDs em lotes, com pausa) e baixa concorrência.
8. **A API da APAC precisa ser capturada desde já.** Ela guarda só 24 h, então o que não for coletado some da fonte. O xlsx local é a carga histórica (até 20/11/2026) e a API completa os dias seguintes. Para não abrir lacuna em 21/11, a coleta precisa começar ainda em 21/11.
9. **A soma da API ainda não equivale ao dia do xlsx.** Falta confirmar se `chuva` é o acumulado do intervalo e qual é o horário de corte do dia da APAC. Até comparar alguns dias, valores da API ficam como `provisorio`.
10. **O xlsx novo é compatível com o anterior.** As 15.843 células em comum de 2024–2026 são idênticas. Há um valor de 462,82 mm que precisa passar pelo QC.

## 4. Arquitetura

```text
Open-Meteo  Compesa  INMET  APAC (xlsx + API 24 h)  InfoDengue
     └─────────┬───────┴──────┴───────────────────────┘
               ▼
     Prefect server + workers
       │                 │
       ▼                 ▼
  RustFS (bronze)   Postgres/PostGIS
  respostas brutas  silver: dados versionados
  JSON/CSV/XLSX     gold: indicadores por dia
                         │
                         ▼
                 API Go (binário único)
                 JSON + vector tiles + estáticos
                         │
                         ▼
                 Frontend + MapLibre
```

### Containers

| Serviço | Imagem | Porta no host |
|---|---|---|
| `db` | Build sobre `postgis/postgis:17-3.5` com pgvector | 5433 |
| `rustfs` | `rustfs/rustfs`, com versão fixada | 9000 / 9001 |
| `prefect-server` | `prefecthq/prefect:3`, com banco próprio no `db` | 4200 |
| `worker-ingest` | Imagem Python do projeto | — |
| `worker-transform` | Imagem Python do projeto | — |
| `app` | Go com frontend embutido | 8080 |

A porta 5432 já está em uso nesta máquina por outro projeto, por isso o banco usa 5433.

Extensões do Postgres: `postgis`, `vector`, `pg_trgm` e `btree_gist`.

## 5. Modelo de dados

**Bronze (RustFS):** `bronze/<fonte>/<ano>/<mes>/<timestamp>_<janela>.json.gz`. Imutável e sem expiração. O ADR sugere reter 30–90 dias, mas aqui isso apagaria dados que a Compesa não devolve depois.

| Schema | Tabela | Conteúdo |
|---|---|---|
| `ref` | `limite`, `estacao`, `celula_modelo`, `area_compesa` | Geometrias e cadastros |
| `ops` | `ingestao`, `backfill_bloco`, `fonte_status` | Rastreio, checkpoint e frescor |
| `silver` | `clima_obs_versao` | Observado por fonte, ponto e dia, só acrescenta |
| `silver` | `clima_previsao` | Chave: ponto, `emitida_em` (timestamp), data alvo |
| `silver` | `chuva_estacao_qc` | Flag, valor aprovado, preenchido e método |
| `silver` | `apac_leitura` | Leituras subdiárias da API, chave: estação + data-hora |
| `silver` | `compesa_captura`, `compesa_evento` | Capturas por janela e períodos/serviços |
| `silver` | `infodengue_versao` | Doença + semana epidemiológica, só acrescenta |
| `gold` | `clima_dia` | Valor do dia por ponto, com fonte e status |
| `gold` | `compesa_area_dia` | Horas com água, maior intervalo, manutenção, status |
| `gold` | `cidade_dia` | Resumo de Recife para KPIs e gráficos |
| `gold` | `epi_semana` | Casos, estimativa, Rt e nível por doença e semana |

Todo registro em `gold` tem `status`: `consolidado`, `provisorio`, `previsto` ou `desconhecido`. Tem também `fonte` e `atualizado_em`.

## 6. Pipelines Prefect

### Importação histórica (iniciada pela tela, retomável)

Nenhuma carga histórica roda sozinha. Cada importação é criada no web app e vira um flow run no Prefect, dividido em etapas por fonte e período em `ops.importacao_etapa`. Se cair, retoma da primeira etapa não concluída. Reimportar um período é seguro, porque só grava o que mudou.

Ordem interna das etapas:

1. Referências: limites IBGE, áreas Compesa, estações e células.
2. Compesa de 2020 até hoje, com concorrência 1.
3. Open-Meteo até ontem, com o modelo fixo `ecmwf_ifs`. Nos testes, ele cobriu 2020, 2023 e 11/2026 nas 5 células de Recife, enquanto as opções ERA5 têm menos células e atraso de dias.
4. INMET A301 e xlsx da APAC 2020–2026 (só Recife).
5. InfoDengue desde a SE 1/2020.
6. QC, correção de viés e geração do `gold`.

### Regras de junção da chuva APAC (xlsx + API)

1. O xlsx é a referência. A API só preenche estação-dia que o xlsx ainda não tem.
2. Dia vindo da API tem `fonte = apac_api` e `status = provisorio`.
3. Um xlsx novo substitui o valor da API, e a versão anterior fica guardada.
4. Falta de leitura é `desconhecido`, nunca 0 mm. O dia só é somado com cobertura mínima de leituras, definida após comparar com o xlsx.
5. O horário de corte do dia é calibrado comparando a API acumulada com um xlsx posterior.
6. Estações que não aparecem na API, como Alto da Brasileira, ficam sem dado recente até o próximo xlsx. O cálculo da cidade precisa tolerar essa ausência sem criar degrau.

### Atualização contínua (horário de Recife)

| Fluxo | Frequência | Janela reprocessada |
|---|---|---|
| `compesa-calendario` | 06h e 18h | −45 a +21 dias |
| `previsao-clima` | A cada 6 h | Próximos 16 dias, nova emissão |
| `clima-observado` | Diário, 09h | Últimos 15 dias |
| `apac-api` | A cada hora | Últimas 24 h, grava só leituras novas |
| `apac-entrada` | A cada hora | Arquivos xlsx novos na caixa de entrada |
| `infodengue` | Diário, 10h | Últimas 12 semanas, grava só revisões |
| `inmet-mensal` | Mensal | Ano corrente |
| `gold-refresh` | Após cada ingestão | Só as datas afetadas |
| `qc-chuva` | Diário | Recalcula o QC completo, pois ele depende do contexto mensal |
| `saude-fontes` | Diário | Avisa sobre fonte atrasada ou mudança de schema |

Uma fonte fora do ar não bloqueia as outras. Se nada mudou, nada é regravado no `silver`.

## 7. API e frontend

### Endpoints

```text
GET /api/v1/meta                     datas, horizontes e frescor das fontes
GET /api/v1/mapa/{camada}/{data}     valores compactos do dia por id
GET /api/v1/serie/{tipo}/{id}        série de um ponto ou área
GET /api/v1/cidade?de=&ate=          KPIs e gráfico de Recife
GET /api/v1/epi?doenca=&de=&ate=     série semanal do InfoDengue
GET /tiles/{camada}/{z}/{x}/{y}.mvt  geometrias via ST_AsMVT
```

### Como o slider fica leve

- A geometria carrega uma vez como vector tile e não depende da data.
- Mudar a data baixa só `{id: valor}` e aplica com `setFeatureState`, sem recriar camadas.
- Dias consolidados têm cache longo com ETag. Dias provisórios e previstos têm cache curto.
- O cliente pré-carrega os dias vizinhos e limita as requisições durante o arraste.

### Tela

```text
┌───────────────────────────────────────────────┐
│ Aedes BI      [Chuva] [Temperatura] [Compesa] │
├──────────────────────────────┬────────────────┤
│                              │ Recife, 21/11  │
│            MAPA              │ chuva · temp   │
│                              │ % com água     │
│                              │ série 90 dias  │
├──────────────────────────────┴────────────────┤
│ 2020 ━━━━━━━━━━━━━━━━━▓▓▓│░░░ +15d  ◀ ▶ Hoje  │
│      consolidado  provisório  previsão        │
└───────────────────────────────────────────────┘
```

No celular, o painel vira uma gaveta inferior e o slider continua fixo.

### Seção "Importar dados"

- **Formulário:** município (por ora só Recife), fontes (Chuvas, Clima, Compesa, InfoDengue), data inicial e data final (padrão: hoje).
- **Aviso antes de iniciar:** o que cada fonte consegue entregar no período, como zika até 02/2024 e serviços Compesa só na janela atual.
- **Progresso:** barra geral, uma linha por fonte, etapa atual, linhas lidas e gravadas, tempo decorrido e log resumido.
- **Estados:** na fila, rodando, concluída, concluída com erros, falha e cancelada.
- **Ações:** cancelar, tentar novamente só o que falhou e consultar o histórico de importações.
- **Regra:** uma importação ativa por município. A tela acompanha o progresso mesmo se for recarregada.

```text
POST /api/v1/importacoes                 cria e dispara
GET  /api/v1/importacoes                 histórico
GET  /api/v1/importacoes/{id}            progresso por etapa e log
POST /api/v1/importacoes/{id}/cancelar
POST /api/v1/importacoes/{id}/retomar
```

**Meta de desempenho:** JS inicial abaixo de 350 KB gzip (o MapLibre é a maior parte), resposta de um dia abaixo de 20 KB gzip e troca de data abaixo de 100 ms com cache.

## 8. Fases e critérios de aceite

| Fase | Entrega | Pronto quando |
|---|---|---|
| **0. Fundação e captura urgente** | Compose, migrações, bronze e coletores agendados de Compesa, API APAC, previsão e InfoDengue | Duas capturas seguidas de cada fonte, a segunda sem duplicar dados |
| **1. Importação histórica** | Fluxo por fonte e período, com seção no web app e progresso visual | Interromper e retomar não duplica; a tela mostra cada etapa e a cobertura por fonte |
| **2. Transformações** | QC, viés, `gold` e status | Testes portados passam; totais batem com `base/saida` em 2024–2026 |
| **3. Atualização contínua** | Todos os agendamentos nos workers | 72 h rodando sem intervenção; falha simulada de uma fonte não afeta as outras |
| **4. API** | Endpoints e tiles | p95 abaixo de 100 ms em `/mapa` |
| **5. Frontend** | Mapa, camadas, slider e painel | Metas da seção 7 atingidas em desktop e celular |

## 9. Riscos

| Risco | Mitigação |
|---|---|
| Compesa altera ou remove dados | Bronze imutável, captura 2x ao dia, alerta de schema |
| WAF bloqueia o coletor | Baixa concorrência, pausa, backoff e nenhuma varredura agressiva |
| Áreas sem calendário lidas como falta d'água | Status `desconhecido` com cor neutra |
| Chuva de modelo lida como medição | Fonte exibida no mapa e no painel |
| Degrau falso na chuva em 2024 | Núcleo por era e série comparável com estações longas |
| API da APAC fora do ar por mais de 24 h | Alerta de atraso. A lacuna subdiária é permanente, e o xlsx cobre o total diário |
| Zika sem dados desde 2024 | Exibir "sem dados", nunca zero casos |
| Licença do Open-Meteo | O plano gratuito é para uso não comercial. Confirmar antes de uso institucional |
| RustFS ainda jovem | Versão fixada, acesso só via API S3, backup do bucket bronze |

## 10. Decisões em aberto

1. **Frontend:** recomendo **Preact + Vite + TypeScript + MapLibre + uPlot**, em vez do React + shadcn do ADR. Mantém a API do React com bem menos JS.
2. **Exportação do xlsx da APAC (decidido):** a exportação pública é baixada automaticamente todo dia. O dia corrente é provisório, e a API de 24 h guarda as leituras subdiárias.
3. **Recorte territorial (decidido):** apenas o município de Recife.
4. **Licença do Open-Meteo:** definir se o uso é não comercial ou se haverá plano pago.
5. **Áreas sem calendário:** cerca de 330 das 754 áreas do recorte não têm período hoje. Falta descobrir se têm abastecimento contínuo ou só não têm dado. Até lá, ficam como `desconhecido`.
