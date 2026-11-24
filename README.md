# Aedes BI

Plataforma de vigilância do *Aedes* em Recife. Reúne ovitrampas e EDLs da GEVACZ, chuva, clima, abastecimento e casos notificados, com painéis, operação do ciclo e app de campo offline.

**Repositório privado.** As planilhas da GEVACZ têm nomes e endereços e ficam fora do Git.

## Requisitos

- Docker com Compose. Funciona em x86 e ARM.
- 4 GB de RAM livres, ou cerca de 7 GB com o PySpark.
- Acesso à internet para IBGE, APAC, Open-Meteo, Compesa e InfoDengue.
- A pasta com os arquivos originais da GEVACZ.

## Implantar do zero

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

Leva cerca de 2 minutos. **Espere o resumo final** antes de seguir. O comando recusa rodar em um banco que já tenha palhetas.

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

- [Guia operacional](docs/guia-operacional.md)
- [Decisões de dados](docs/decisoes-dados.md)
- [Racional de engenharia de dados](docs/racional-engenharia-dados.md)
- [Racional de análise e visualização](docs/racional-dashboards.md)
- [Metodologia do QC da chuva](docs/metodologia-qc-chuva.md)
- [Metodologia das relações](docs/metodologia-relacoes.md)
