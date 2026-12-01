# Racional de engenharia de dados

Situação em 30/11/2026. Este documento explica **por que o Aedes BI foi construído assim**. As regras detalhadas estão em [decisões de dados](decisoes-dados.md), o funcionamento diário no [guia operacional](guia-operacional.md) e a parte visual no [racional de análise e visualização](racional-dashboards.md).

## 1. Problema

A vigilância do *Aedes* em Recife depende de dados que chegam em ritmos e formatos diferentes: planilhas de ovitrampas, estações de chuva, modelo de clima, calendário de abastecimento e casos notificados. A engenharia precisa entregar uma base em que a equipe confie para responder **onde a infestação sobe e onde agir neste ciclo**.

| Requisito | Consequência na arquitetura |
|---|---|
| Fontes externas instáveis ou que mudam o passado | Guardar a resposta original e versionar o dado tratado |
| Número errado pode direcionar mal uma equipe | Validar antes de publicar e manter a versão anterior até a troca |
| Indicador precisa ser auditável | Registrar regra, origem, versão e autor |
| Agente trabalha sem sinal | Registro local, envio posterior e reenvio sem duplicar |
| Dados têm endereço e nomes | Isolar, mascarar e controlar acesso no servidor |
| Hoje é Recife, depois Pernambuco | Modelo por território e motor de processamento trocável |
| Equipe pequena | Poucos serviços, tudo reproduzível com Docker Compose |

## 2. Arquitetura

```text
Fontes                 Bronze            Silver e cadastro       Gold            Consumo
APAC ─────────┐
Open-Meteo ───┤
Compesa ──────┼─ Python ─ RustFS ──────  Postgres/PostGIS ─────  Postgres ─────  API Go ─ Web
InfoDengue ───┤          (original)      silver, ref, vig        gold            │
Planilhas ────┘                                                                  └─ App de campo
GEVACZ                     ▲                    ▲                    ▲               (offline)
                           └──────── Prefect: agenda, filas, retentativas ───────┐
                                     Motor: Postgres/Python ou PySpark ──────────┘

App de campo e telas de trabalho ─ API ─ schema demo (eventos, isolado de vig e gold)
```

A API **sempre lê o Postgres**. Ela não sabe qual motor calculou o resultado, por isso trocar o motor não altera a aplicação.

## 3. Escolhas de tecnologia

| Escolha | Por quê | Alternativa descartada | Custo aceito |
|---|---|---|---|
| **Postgres com PostGIS** | Une dados, geometria e transações. Serve a API com baixa complexidade | Data warehouse separado | Limite de escala em uma máquina |
| **RustFS (compatível com S3)** | Guarda originais e Parquet com a mesma interface de um lake em nuvem | Arquivos soltos em disco | Mais um serviço |
| **Prefect** | Agenda, filas, retentativas e histórico em Python | Cron | Servidor e workers precisam estar ativos |
| **PySpark opcional** | Prepara o crescimento sem obrigar Java em toda instalação | Spark obrigatório | Duas implementações a manter iguais |
| **API em Go** | Binário único, leve, com o site embutido | Expor o banco a um BI pronto | Código próprio de API |
| **Preact, Vite e MapLibre** | Interface leve e mapas sem chave de fornecedor | Ferramenta de BI pronta | Telas construídas pelo projeto |
| **PWA para o campo** | Funciona sem internet e não exige loja de aplicativos | App nativo | Offline exige HTTPS |
| **Docker Compose** | Sobe o ambiente inteiro com um comando | Kubernetes | Não há alta disponibilidade |

Redis foi avaliado no planejamento, mas **não está em uso**. As filas de histórico ficam no Postgres e são consumidas pelo Prefect.

## 4. Camadas

| Schema | Papel | Por que existe |
|---|---|---|
| RustFS `bronze` | Resposta original de cada fonte | Permite reprocessar sem coletar de novo |
| `silver` | Dado tratado e versionado | A fonte pode reescrever o passado, e a versão anterior não se perde |
| `ref` | Territórios, fontes, estações, áreas e grade | Dimensões comuns às fontes |
| `stg`, `org`, `vig` | Preparação, pessoas e vigilância entomológica | Separa dados pessoais do que é publicado |
| `gold` | Tabelas e visões prontas para consumo | A API lê um contrato estável |
| `ops` | Execuções, filas, qualidade e configurações | Observabilidade fora dos dados de negócio |
| `demo` | Operação do ciclo em demonstração | Testa o fluxo real sem tocar em `vig` e `gold` |
| `acesso` | Usuários, sessões, tokens e auditoria | Autenticação separada dos dados |

**Volume atual:** 152.515 palhetas em 60 ciclos históricos, 143.375 leituras, 494.868 linhas de chuva por célula e dia, 341.350 de abastecimento por área e dia, 239.544 de arboviroses, 2.871 armadilhas no cadastro e 379 pontos de EDL.

## 5. Ingestão

- **Responsabilidade única:** cada fonte tem seu coletor, separado da transformação e da carga.
- **Idempotência:** reimportar grava só o que mudou.
- **Original primeiro:** a resposta vai ao Bronze antes do tratamento.
- **Falha isolada:** a rodada diária tenta todas as fontes, e o erro de uma não impede as demais.
- **Histórico em filas:** blocos pequenos, dos mais recentes para os mais antigos, respeitando o limite de cada fornecedor. A Compesa pausa sozinha se a coleta falhar, para não insistir contra o WAF.
- **Dado bruto não é bloqueado por alerta:** um dado não coletado pode não voltar. O bloqueio acontece só na publicação.

## 6. Transformação e publicação

Toda etapa segue o mesmo contrato: **recebe um território, calcula em tabela de carga, valida e publica em uma transação**. Publicar um município não altera outro, e se a validação falhar o painel continua com a versão anterior.

| Etapa | Postgres/Python | PySpark |
|---|---|---|
| QC da chuva | Sim | Sim |
| Superfície de chuva | Sim | Sim |
| Clima diário | Sim | Sim |
| Abastecimento diário | Sim | Sim |
| Consolidado InfoDengue | Sim | Sim |
| Indicadores de ovitrampas | Sim | **Não** |

**Decisão sobre o PySpark:** o Postgres é o motor padrão do código, e o interruptor escolhe o motor em uso. Em 30/11/2026, produção usa **PySpark com o worker ativo**. Se ele falhar ou estiver parado, a etapa conclui no Postgres e registra o motivo.

- Na medição de 402.203 linhas, o Postgres levou 3,9 s e o Spark 9,0 s, com resultado idêntico.
- Em cerca de 4 milhões de linhas, os dois empataram. Acima disso, o Spark foi mais rápido.
- Portanto, **para Recife o Spark não é necessário por desempenho**. Ele existe para o crescimento e para Pernambuco.
- O teste foi em modo local, com 4 CPUs em uma máquina. Não houve validação em cluster.

## 7. Qualidade de dados

| Momento | Controle | Efeito |
|---|---|---|
| Durante a coleta | Tentativas e registro de falhas | Não perde a rodada inteira |
| Chuva | [QC por comparação com a rede de estações](metodologia-qc-chuva.md) | Marca pico, falso zero e viés |
| Antes de publicar | Contrato de saída: duplicidade, faixa e queda de linhas | **Bloqueia** a troca |
| Ovitrampas | Bairro, distrito e hexágono devem fechar com o município | **Recusa** a publicação |
| Diariamente às 11h | Atualidade, validade, completude e consistência | Alerta no painel |
| Na interpolação | Validação ocultando cada estação | Erro médio de 1,50 mm em 9.446 pares |

**Falta de dado nunca vira zero.** Armadilha sem leitura, calendário não publicado e data ausente têm estado próprio.

## 8. Modelagem das ovitrampas

- **Armadilha, local e palheta são entidades separadas.** A armadilha pode mudar de lugar sem reescrever a história.
- **Correção é diferente de mudança** (D25): correção ajusta todo o histórico, e mudança vale a partir da data informada.
- **Indicadores são recalculados em cada nível** (D23): somam-se palhetas, sem média de médias.
- **Recuperadas ficam fora de IPO, IDO e IDV** (D20), mas continuam guardadas. Um cenário separado mostra o efeito de incluí-las.
- **O valor original é preservado** quando uma data ou posição é ajustada, com indicação de confiança.

## 9. Operação do ciclo

A operação foi modelada como **registro de eventos**, e não como edição de uma linha.

| Decisão | Motivo |
|---|---|
| Eventos só de inserção, com bloqueio no banco | Auditoria: nada é sobrescrito |
| Identificador gerado no aparelho | Reenvio após queda de sinal não duplica |
| Data do ocorrido separada da data do registro | Registro offline mantém a hora real |
| Situação atual calculada por visão | Uma correção é só mais um evento |
| Autor, perfil e pessoa de atuação em cada evento | Saber quem digitou e em nome de quem |
| Rota fixa separada da substituição do ciclo | O agente costuma manter a rota, e a exceção não apaga a regra (D29) |
| Histórico das mudanças de rota | Saber quem alterou, quando e o valor anterior |
| Rota guardada expira 45 dias após o último download | Protege endereços sem apagar a rota de um ciclo em andamento (D31) |

## 10. Segurança e privacidade

- Login por link e código, restrito ao domínio autorizado. Na demonstração publicada, cada email precisa ser aprovado pelo administrador (D32).
- **As permissões são aplicadas no servidor.** Esconder um botão não é considerado proteção.
- Toda conta aprovada entra como Gestor, e o perfil é decidido no servidor (D37). A matriz de perfis continua no código.
- Quando o perfil Supervisor está em uso, ele fica limitado ao próprio distrito também na API (D30).
- Na demonstração, o número do imóvel é removido e a posição é deslocada entre 120 e 250 m para quem não é o administrador real.
- Pessoas de exemplo substituem nomes reais na operação.
- Segredos ficam no `.env`, fora do Git.
- A auditoria de segurança registra logins, bloqueios, uso de dados sensíveis, exportações e alterações por 180 dias, sem registrar a navegação comum (D34).

A revisão de **LGPD ainda precisa ser feita** antes do uso com dados reais de operação.

## 11. Escala para Pernambuco

**Já preparado:** modelo por município e fonte, filas por bloco, publicação isolada por território e motor Spark nas etapas de contexto.

**Ainda falta:**

- Definir a rede regional de referência do QC, pois municípios com poucas estações não formam referência.
- Validar a cobertura de chuva no Sertão.
- Generalizar as partes da Compesa, Open-Meteo e grade que ainda assumem Recife.
- Levar os indicadores de ovitrampas ao PySpark, se o volume justificar.
- Concluir a confirmação da rodada diária nos 185 municípios (T13) e o piloto histórico (T18).

## 12. Relação com a disciplina

| Conceito | Aplicação |
|---|---|
| ETL e responsabilidade única | Coletores, transformações e carga em módulos separados |
| Arquitetura medalhão | Bronze no RustFS, Silver e Gold no Postgres |
| Idempotência | Reimportação e reenvio não duplicam |
| Orquestração | Prefect com filas, agendas e retentativas |
| Qualidade | Quatro dimensões e contrato de publicação |
| Spark | Motor plugável, sem `toPandas()`, com escrita pelos conectores |
| Lakehouse | Bronze e intermediário Parquet no RustFS |
| Segredos | Variáveis de ambiente fora do Git |

## 13. Limites conhecidos

- Não há alerta externo de falha. Os problemas aparecem no painel.
- A linhagem por execução é parcial. Na Silver, só o QC da chuva é exportado em Parquet, quando roda no PySpark.
- A temperatura não tem correção de viés com o INMET.
- O abastecimento é o **calendário programado**, e não a falta real de água.
- A operação em `demo` ainda não publica em `vig` e `gold`.
- O app de campo ainda não foi testado em celular físico com HTTPS.
- Não há alta disponibilidade, e a rotina de backup precisa ser definida antes da publicação.
