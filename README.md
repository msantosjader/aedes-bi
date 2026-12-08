# Aedes BI

Plataforma de vigilância do *Aedes* em Recife. Reúne ovitrampas e EDLs da GEVACZ, chuva, clima, abastecimento e casos notificados, com painéis, operação do ciclo e app de campo offline.

**Repositório privado.** As planilhas da GEVACZ têm nomes e endereços e ficam fora do Git.

## Integrantes

| Nome | E-mail |
|---|---|
| Bruno Soares | bjsm@cesar.school |
| Daniel Veríssimo | dvo2@cesar.school |
| Diógenes Agra | daa3@cesar.school |
| Jader Santos | jms2@cesar.school |
| Mariana Silva | ms4@cesar.school |
| Patrick Cruz | pjmc@cesar.school |

## Planejamento (CRISP-DM)

| Fase | O que foi feito | Situação |
|---|---|---|
| **Negócio** | Perguntas, usuários e critérios de sucesso | Concluída |
| **Dados** | 961 arquivos da GEVACZ e 5 APIs avaliados | Concluída para Recife |
| **Preparação** | ETL da GEVACZ, Bronze, Silver, Gold e controle de qualidade | Concluída |
| **Modelagem** | Indicadores, interpolação da chuva e critério de prioridade | Concluída |
| **Avaliação** | Conferência com as planilhas, erro da interpolação e teste do critério | Técnica concluída |
| **Implantação** | Painéis, aplicativo de campo e rodada diária | No ar, em demonstração |

O detalhe está em [Planejamento CRISP-DM](docs/planejamento-crisp-dm.md).

## Pipeline de dados

```text
APIs públicas ─ coleta em Python ─ Bronze (RustFS) ─ Silver (Postgres) ─ Gold (Postgres) ─ API Go ─ painéis e app de campo
                       └────────────────── Prefect: agenda, filas e retentativas ──────────────────┘
```

| Etapa | O que faz | Onde está |
|---|---|---|
| **Extração** | Um coletor por fonte, com registro de início, fim e falha em `ops.ingestao` | `pipelines/aedes/apac.py`, `openmeteo.py`, `compesa.py`, `infodengue.py` |
| **Bronze** | Guarda a resposta original compactada, com SHA-256, antes de tratar | `pipelines/aedes/comum.py` |
| **Silver** | Corrige tipos e grava uma nova versão só quando o conteúdo mudou | os mesmos coletores, schema `silver` |
| **Transformação** | Controle de qualidade da chuva, interpolação, horas de água, clima e casos | `pipelines/aedes/qc_chuva.py` e `pipelines/aedes/motores/` |
| **Gold** | Valida duplicidade, faixa e queda de linhas, e publica em uma transação | `pipelines/aedes/motores/contrato.py` |
| **Qualidade** | 13 verificações diárias de atualidade, validade, completude e consistência | `pipelines/aedes/qualidade.py` |
| **Orquestração** | Rodada diária às 10h30, APAC a cada hora e histórico em filas | `pipelines/aedes/flows.py` e `pipelines/prefect.yaml` |

As etapas de contexto rodam em **Postgres/Python ou PySpark**, com o mesmo contrato de saída. Se o Spark falhar, a etapa conclui no Postgres.

### ETL da GEVACZ

As ovitrampas e EDLs vêm de planilhas e shapefiles. O módulo `aedes.gevacz_completo` executa as etapas em ordem:

| Etapa | O que faz | Onde está |
|---|---|---|
| **Territórios** | Lê os shapefiles de distritos e bairros, converte o sistema de coordenadas e recorta pelo limite municipal | `territorio.py` |
| **Originais** | Guarda os arquivos no Bronze, com SHA-256 e manifesto | `gevacz_bronze.py` |
| **Leitura** | Transforma planilhas e shapefiles em registros, um por palheta e ciclo | `gevacz_leitores.py` |
| **Normalização** | Corrige código, data, coordenada, bairro e situação, com regra e confiança | `gevacz_normaliza.py`, `gevacz_datas.py`, `gevacz_status.py` |
| **Posição** | Usa o shapefile pelo código ou pelo ponto mais próximo; sem ligação, usa o Excel conferido no bairro | `gevacz_cadastro.py` |
| **Ensaio** | Calcula tudo, gera o relatório e desfaz | `gevacz_simulacao.py` |
| **Carga** | Grava em `vig` e `org`, com autorização, e registra cada correção em `stg` | `gevacz_etl.py`, `gevacz_edl.py` |
| **Indicadores** | Calcula IPO, IDO e IDV e recusa a publicação se os territórios não fecharem | `ovt_gold.py` |
| **Conferência** | Compara com os totais das planilhas | `gevacz_conciliacao.py` |

Os arquivos ficam em `pipelines/aedes/`.

### Organização do código

- **Módulos:** orquestração (`flows.py`), coleta (um por fonte), GEVACZ (`gevacz_*`), filas (`fila_*`), motores (`motores/`) e base comum (`comum.py`).
- **Funções:** uma por tarefa. As de regra pura, como as de `gevacz_normaliza.py`, não acessam banco nem arquivos.
- **Classes:** representam dados, em geral imutáveis (`Codigo`, `Posicao`, `Escopo`), ou o estado de uma execução (`Ingestao`, `Progresso`).
- **Motores:** a tabela `ETAPAS` escolhe a implementação em Postgres ou PySpark.

### APIs

| Fonte | Dado | Endereço |
|---|---|---|
| APAC / Cemaden | Chuva por estação | `dados.apac.pe.gov.br:41120` |
| Open-Meteo | Clima observado e previsão | `archive-api.open-meteo.com` e `api.open-meteo.com` |
| Compesa | Áreas e calendário de abastecimento | `geo.compesa.com.br:6443` (ArcGIS REST) |
| InfoDengue | Dengue, chikungunya e zika por semana | `info.dengue.mat.br/api/alertcity` |
| IBGE | Municípios e malhas | `servicodados.ibge.gov.br` |

Nenhuma delas exige chave. Os arquivos da GEVACZ não são públicos.

### Bancos e frameworks

- **Bancos:** PostgreSQL 17 com PostGIS 3 (Silver, Gold, referência, operação e controle) e RustFS, compatível com S3 (Bronze e Parquet).
- **Pipeline:** Python 3.12, Prefect 3.9, httpx, pandas, NumPy, boto3, psycopg, openpyxl, xlrd, pyshp, Shapely e PySpark 4.0.
- **Aplicação:** API em Go 1.24; interface em Preact, TypeScript, Vite, MapLibre e uPlot; app de campo em PWA.
- **Ambiente:** Docker Compose.

### Segredos

Senhas e chaves ficam no `.env`, que está no `.gitignore`. O repositório tem só o `.env.example`, sem valores de senha.

### Apresentação

`apresentacao/aedes-bi-engenharia-de-dados.html` abre no navegador, sem internet. Teclas: setas navegam, `1` a `5` trocam abas, `N` mostra as notas, `T` troca o tema e `F` abre em tela cheia.

## Requisitos

- Docker com Compose. Funciona em x86 e ARM.
- 4 GB de RAM livres, ou cerca de 7 GB com o PySpark.
- Acesso à internet para IBGE, APAC, Open-Meteo, Compesa e InfoDengue.
- A pasta com os arquivos originais da GEVACZ.

## Como executar do zero

Os dados iniciais vêm **só das planilhas da GEVACZ**. As demais fontes entram depois, pela importação.

**1. Baixe o código e configure o ambiente.**

```bash
git clone https://github.com/msantosjader/aedes-bi.git
cd aedes-bi
cp .env.example .env
```

Preencha no `.env` ao menos `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD`, `PREFECT_DB_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` e `S3_BUCKET`. Use senhas só com letras e números, porque elas entram em URLs de conexão.

**2. Construa as imagens e crie o banco.**

```bash
docker compose build
docker compose up -d db rustfs
docker compose run --rm migrate
```

**3. Importe a GEVACZ.** Coloque os originais em `base/gevacz/`, com a pasta `INFORMAÇÕES - GEVACZ` dentro dela.

```bash
docker compose run --rm -T --no-deps -v "$PWD/base/gevacz:/dados:ro" --entrypoint python worker-transform \
  -m aedes.gevacz_completo --modo reconstrucao --pasta /dados --autorizacao AUTORIZO-RECONSTRUCAO-GEVACZ
```

Leva cerca de 2 minutos. **Espere o resumo final** antes de seguir. O comando ensaia antes de carregar e recusa rodar em um banco que já tenha palhetas.

**4. Suba o sistema.**

```bash
docker compose up -d
```

O app abre em `http://127.0.0.1:8080`. Sem login, ele só responde na própria máquina.

**5. Rode a primeira coleta diária.** As filas de histórico só começam depois dela.

```bash
docker compose exec worker-ingest prefect deployment run diaria-unica/diaria
```

**6. Importe o histórico** em **Administração → Importar**, escolhendo fontes e período. O histórico é baixado em blocos, a cada rodada das filas, para respeitar o limite de cada fornecedor.

A superfície de chuva exige **ao menos 180 dias de leituras** por estação. Com um período menor, a importação conclui, mas o mapa de chuva fica vazio.

## Publicar em um servidor

Antes de expor o sistema, configure no `.env`:

```env
OPERACAO_DEMO=1
AUTH_ATIVO=1
AUTH_ADMIN_INICIAL=nome@cesar.school
AUTH_URL_BASE=https://seu-endereco
AUTH_URLS_EXTRAS=
AUTH_SEGREDO=texto-aleatorio-com-32-caracteres-ou-mais
AUTH_CONFIA_PROXY=1
APP_PUBLICACAO=IP-PRIVADO:PORTA
EMAIL_HOST=
EMAIL_PORT=587
EMAIL_HOST_USER=
EMAIL_HOST_PASSWORD=
```

Use HTTPS em um proxy, porque o login e o app de campo dependem dele. Mantenha banco, RustFS e Prefect sem porta pública. Para ativar o PySpark, use `COMPOSE_PROFILES=spark` e ajuste as variáveis `SPARK_*` à máquina.

## Documentação

- [Planejamento CRISP-DM](docs/planejamento-crisp-dm.md)
- [Guia operacional](docs/guia-operacional.md)
- [Decisões de dados](docs/decisoes-dados.md)
- [Racional de engenharia de dados](docs/racional-engenharia-dados.md)
- [Racional de análise e visualização](docs/racional-dashboards.md)
- [Metodologia do QC da chuva](docs/metodologia-qc-chuva.md)
- [Metodologia das relações](docs/metodologia-relacoes.md)

## Licença

Copyright (c) 2026 Jader Santos. Todos os direitos reservados. O código está público apenas para leitura e avaliação; uso, cópia, modificação ou distribuição exigem autorização por escrito. Para licenciar, escreva para msantos.jader@gmail.com. Veja [LICENSE](LICENSE).
