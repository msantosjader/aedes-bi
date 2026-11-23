# Plano das próximas etapas

Criado em 22/11/2026, a partir da revisão dos painéis com o responsável pelo projeto. Este documento define a ordem de trabalho. O detalhe de cada regra continua em `planejamento-ovitrampas-ciclos.md`, `racional-dashboards.md` e `decisoes-dados.md`.

A execução em cartões pequenos está em [`tarefas-implementacao.md`](tarefas-implementacao.md).

## 1. Onde estamos

Atualizado em 22/11/2026, ao fim da execução autônoma.

| Frente | Situação |
|---|---|
| Revisão de interface | **Concluída na `main`:** três visões, mapa, gráficos, mapa de calor, ranking, KPIs, menu e títulos |
| Contexto | **Concluído:** três janelas lado a lado em Visão geral e Ovitrampas |
| EDLs | **Concluído:** raio, filtro por tipo de local e comparação perto × longe |
| Fluxo do ciclo | **Concluído:** perda de amostra por ciclo |
| Operação do ciclo | **Concluída como demonstração:** ciclos, ficha impressa, campo offline, laboratório, conferência, pendências, fechamento e reabertura, com dados fictícios |
| Seletor de ciclo | **Concluído:** barra fixa única em Visão geral, Ovitrampas e Fluxo do ciclo. O ciclo acompanha a troca de aba |
| Manutenção EDL | **Concluída:** prazo opcional na própria tela, com 0 = sem prazo (padrão). Sem prazo, nenhum local é classificado como atrasado |
| Painel | **Concluído:** abas Andamento, Pendências, Ciclos e Rotas, EDLs no mapa, filtro de reincidentes, detalhe das fases e atualização a cada 30 segundos. O histórico mostra quem preencheu e quem registrou |
| Ocorrências | **Concluída em modo local:** Ovitrampas > Ocorrências, por malha, distrito e bairro, com os tipos da ficha, ordenação e CSV. Padrão: 3 ou mais em 12 ciclos. Contém endereços |
| Apoio | **Concluído em demonstração:** Digitar fichas e chegada ao ponto de apoio. A digitação usa a regra do app de campo para reconhecer recuperação, busca OVT pelo código e registra a origem `ficha_papel`. Manutenção EDL também aceita a ficha digitada |
| Laboratório | **Concluído em demonstração:** abas Recebimento (chegada ao laboratório), Contagem e Conferência. Conferido por leitura ou em lote. Leitura atípica sem conferência exige motivo para fechar o ciclo |
| Rotas | **Concluído em demonstração:** atribuição por distrito, bairro e OVT, rota fixa e substituição por ciclo, histórico, Minha rota no campo, sugestão em Digitar fichas e andamento por agente. Faltam a seleção no mapa e a exceção de EDL por local |
| Pessoas | **Concluído em demonstração:** Administração > Pessoas, com cadastro fictício inicial |
| App de campo | **Concluído em demonstração:** quantidade de EDLs, data em dd/mm/aaaa, contagens em gráfico com data da leitura e estados claros da rota |
| Operação com dados reais | **Não iniciada.** Depende de login, perfis e LGPD |

### O que falta, e por quê

| Tarefa | Bloqueio |
|---|---|
| O59, 12 locais de EDL | Os 12 já estão no cadastro e ficam como estão. Falta a posição dos 12, o endereço de 8 e o bairro de 2. Completar quando houver a informação |
| O60, cobertura da rede | Resposta da GEVACZ. O aviso no painel já existe |
| O61, critério de elevação | Muda a priorização e depende da GEVACZ |
| O49, Relações | **Estudo interno** em `metodologia-relacoes.md`. Fila concluída e análise repetida em 22/11/2026. O app mostra só “em estudo”; falta validar prazos com a GEVACZ |
| O50, acessibilidade | Auditoria automática sem problemas. Falta o teste com pessoas |
| O51, casos por bairro | **Adiada por decisão do responsável (22/11/2026):** a base demora a ser atualizada. Ver a nota na Etapa 3 |
| O26 e versão real de O28 a O34, O43, O63 e O64 | **Demonstração implementada** com magic link e troca de perfil, em [`proposta-login-perfis.md`](proposta-login-perfis.md). Para a versão real faltam perfis fixos, gestão de usuários, filtro por distrito, LGPD e o nº de ordem da ficha no modelo |
| O35 a O37, implantação | Depende da operação real, de HTTPS e de teste em celular físico |

## 2. Decisões já tomadas

| Decisão | Efeito |
|---|---|
| A malha não se chama H3 | É uma grade própria de 500 m de lado, chamada “Malha hexagonal” |
| Hexágono não recebe nome próprio | Código fixo mais o bairro de maior área e, se cobrir ao menos 30%, o segundo |
| Na malha, a tela usa a visão ampla de Recife | Distrito aberto é limpo ao entrar na malha |
| Contexto considera o período antes do ciclo | Três janelas fixas: exposição, 14 dias antes e 15 a 28 dias antes |
| A janela não é filtro global | Ela muda o contexto, e não o IDO |
| Fechar ciclo alimentará os dados oficiais | Depois do login, o fechamento publica as contagens em `vig` e `gold` e atualiza os painéis. Nos primeiros 2 ou 3 ciclos, a planilha segue em paralelo para conferência. Até lá, os registros ficam em `demo` |
| Login e perfis ficam para depois | Operação é demonstrada sem login, só em ambiente local e com dados isolados |
| App de campo leve | Pensado para 3G com sinal oscilante e funcionamento offline |
| Implantação nos 8 DS juntos | Com planilha em paralelo por 2 ou 3 ciclos |
| Laboratório vem antes do campo | Ataca a maior dor relatada: contar, anotar e digitar |

## 3. Etapas

### Etapa 1. Consolidar a interface

| ID | Tarefa | Pronto quando |
|---|---|---|
| — | Commitar a revisão por assunto: mapa e distritos; malha hexagonal; gráficos e mapa de calor; ranking e KPIs; EDLs; menu e layout; documentação | `main` com testes de Go, narrativa e navegador aprovados |
| O54 | Separar as visões em **Malha hexagonal, Distritos e Bairros** | Vale em todas as telas com mapa. Clicar em distrito abre seus bairros, e Bairros mostra os 94 sem filtro. Preferência antiga abre em Distritos |
| O55 | Abrir o detalhe do bairro na própria linha do mapa de calor | Clicar na tabela não altera a parte de cima da tela |
| O56 | Revisar todos os títulos e textos | Cada título afirma um achado, sem causa não comprovada. Ação fica em recomendação. Critério: apostila 5.3, ED2 aula 2 e Knaflic (2015) |
| O48 | **Concluída:** revisão dos painéis de Contexto | Escalas de InfoDengue e Abastecimento corrigidas e medidas com `medir-paletas` |
| O50 | Fechar acessibilidade e teste dos 5 segundos | Decisão sobre usar `axe-core` tomada e teste feito com pessoas que não construíram o painel |

### Etapa 2. Fechar pendências de dados

| ID | Tarefa | Pronto quando |
|---|---|---|
| — | **Concluído:** conferir o histórico após a fila | Compesa, chuva e clima completos, com contexto republicado (confirmado pelo responsável em 22/11/2026) |
| O59 | Completar os 12 pontos de EDL sem posição, quando houver informação | Dados confirmados e gravados com backup testado, autor, fonte e motivo. Decisão de 22/11/2026: manter o cadastro atual até lá |
| O60 | Validar a cobertura da rede com a GEVACZ | Resposta sobre os 8 bairros do DS IV sem leitura e os bairros que só têm dados a partir do ciclo 10 de 2026. Painel avisa quando um distrito cobre só parte dos bairros |
| O61 | Revisar o critério de elevação sustentada (D26) | Picos anteriores não elevam a própria base, com efeito medido e aceito pela GEVACZ |

**Situação dos 12 pontos:**

| Situação | Pontos | Próximo passo |
|---|---|---|
| Forte, no shapefile | US União das Vilas, US Sítio São Braz | Confirmar o bairro, pois a planilha diverge |
| Provável | Oficina Av. Beberibe 1722, Escola José Múcio Monteiro, USF Parque dos Milagres (2 linhas) | Confirmar, e tratar a provável duplicata da USF |
| Revisar | BR 101 Sul, 04 | Verificar a feição ligada ao nº 483 |
| Só a rua | Rua Carnijó, 165 | Obter o número no campo |
| Não achados | Rua Rio Tambado 132, escolas Severina B. Teixeira, Futuro Feliz e Serra da Prata | Pedir à GEVACZ ou coletar em campo |

### Etapa 3. Aprofundar a análise

| ID | Tarefa | Pronto quando |
|---|---|---|
| O52 | Calcular as três janelas de contexto | Gold publica as janelas com validação. Prazos biológicos confirmados na literatura e com a GEVACZ |
| O53 | Mostrar as janelas em Ovitrampas e Visão geral | Bloco lado a lado, comparado ao normal da época |
| O57 | Dar ao painel de EDLs uma leitura própria | Sem seletor de ciclo. Mostra pontos, alcance, categoria e áreas de IDO alto fora do raio |
| O58 | Trazer os gráficos úteis do `cesar-aedes-bi` | Distribuição perto × longe e perto × longe por ciclo em EDLs. Leituras válidas e ausentes em Operação. Depois, matriz distrito × ciclo e série de uma OVT, esta com login |
| O49 | Criar o painel de Relações | Filtros de indicador, contexto, janela e território. Dispersão, comparação das defasagens sem sazonalidade e distritos |
| O51 | **Adiada:** avaliar casos por bairro | Uso agregado, sem dados pessoais, decidido e documentado |

**Limites:** proximidade não prova eficácia da EDL, porque elas podem ter sido instaladas onde já havia mais ovos. Só 16 dos 379 pontos têm data confirmada. O abastecimento terá cerca de 12 ciclos, insuficientes para concluir sobre defasagem.

**O51, para retomar depois:**

- **Fonte:** Dados Abertos da Prefeitura do Recife (`dados.recife.pe.gov.br`), conjunto “Casos de Dengue, Zika e Chikungunya”.
- **Por que ficou para depois:** atualização trimestral, um arquivo por ano e só download. Em novembro de 2026, o último ano disponível era 2025. O acompanhamento semanal continua com o InfoDengue.
- **Valor:** registros com bairro (99,9% preenchido) e distrito sanitário, úteis para análise histórica e cruzamento com ovitrampas.
- **Antes de usar:** conferir `CLASSI_FIN` no dicionário de dados. No arquivo de zika de 2025, 716 de 821 registros têm valor 2, que no SINAN costuma indicar caso descartado.
- **Privacidade:** os arquivos trazem logradouro e data de nascimento. Agregar por bairro e semana na entrada e não guardar o original em local compartilhado.
- **Primeiro passo ao retomar:** avaliar 2024 e 2025 sem gravar no banco e comparar os totais com o InfoDengue.

### Etapa 4. Operação real do ciclo

| Ordem | ID | Tarefa | Pronto quando |
|---:|---|---|---|
| 1 | O62 | Conferir o modelo contra as fichas | Cada campo da Ficha OVT e da Ficha de Recuperação tem destino no banco |
| 2 | O65 | Modo de demonstração isolado | `OPERACAO_DEMO=1`, schema `demo`, sem escrita em `vig` ou `gold` |
| 3 | O27 | Auditoria | Toda alteração registra autor, antes e depois |
| 4 | O28 | Abrir ciclo e imprimir a ficha | Gera as palhetas ativas dos 8 DS e a Ficha OVT no layout atual |
| 5 | O30 | Remessas e contagem do laboratório | Lançamento em lote, com alerta de valor atípico |
| 6 | O31 | Conferência pelo gestor | Devolução com motivo obrigatório |
| 7 | O32 | Fechar e processar | Fluxo da seção 6 do planejamento, testado e idempotente |
| 8 | O33 | Reabrir com nova versão | Versão anterior preservada |
| 9 | O63, O64, O29 | Campo no celular, offline | Visitas, recuperação e alterações de endereço funcionam sem internet e sincronizam |
| 10 | O34, O43 | Pendências e endereços | Resolvidas no app, com histórico |
| Depois | O26 | Login e perfis | Definidos pelo responsável, com LGPD validada. Obrigatório antes de uso público ou real |

**Campos a conferir na O62:**

- **Ficha OVT:** ciclo, bairro, DS, supervisor e matrícula, nº de ordem, data da visita, armadilha, quarteirão, logradouro, número e tipo do imóvel, visitado, fechado, recusado, observações, ciclo recuperado, nº de ovos, total, alterações de endereço, agente e matrícula, data da leitura e laboratorista.
- **Observações da ficha:** OVT seca, OVT extraviada, palheta extraviada e palheta recuperada.
- **Ficha de Recuperação:** data do recolhimento, armadilha, ciclo, quarteirão, logradouro, número e tipo do imóvel, visitado, nº de ovos, matrícula, supervisor, data da leitura e laboratorista.

### Etapa 5. Implantação

| ID | Tarefa | Pronto quando |
|---|---|---|
| O35 | Implantar nos 8 DS, com planilha em paralelo por 2 ou 3 ciclos | Resultado de cada DS confere com a planilha |
| O36 | Encerrar a planilha paralela | Gestor aprova a troca |
| O37 | Fechar guia e treinamento | Guia por papel publicado |

## 4. Telas da operação

Requisito definido em 22/11/2026: **o trabalho de campo deve carregar rápido em rede fraca e funcionar sem internet**, enviando os dados quando a conexão voltar.

### Menu

O menu lateral ganha a seção **Operação**, separada da análise. O painel que hoje se chama Operação mede o fluxo e passa a se chamar **Fluxo do ciclo**, dentro de Vigilância.

```text
Visão geral
VIGILÂNCIA   Ovitrampas · EDLs · Fluxo do ciclo
CONTEXTO     Chuva · Temperatura · Abastecimento · InfoDengue
OPERAÇÃO     Ciclos · Laboratório · Conferência · Pendências
Administração
```

A seção só aparece após o login. **O agente de campo não usa este menu:** ele entra em um aplicativo próprio, em `/campo`.

### Telas por uso

| Quem | Tela | Função | Tarefa |
|---|---|---|---|
| Gestor | Ciclos | Abrir, acompanhar, fechar e reabrir, e imprimir fichas | O28, O32, O33 |
| Laboratório | Laboratório | Receber remessas e digitar a contagem em lote, com teclado | O30 |
| Gestor | Conferência | Revisar valores atípicos e devolver com motivo | O31 |
| Gestor | Pendências | Resolver cadastro, conflitos e endereços | O34, O43 |
| Agente | Minha rota | Armadilhas do ciclo, na ordem da ficha, com o que falta | O29, O63 |
| Agente | Registro da visita | Data, visitado, fechado, recusado, observação e alteração de endereço | O29, O63 |
| Agente | Recuperação | Equivalente à Ficha de Recuperação | O29, O63 |
| Agente | Envio | O que está salvo no aparelho, enviado ou com erro | O64 |

### Aplicativo de campo

| Tema | Definição |
|---|---|
| Formato | Web instalável (PWA), sem loja de aplicativos |
| Peso | Pacote próprio, sem mapa e sem gráficos. Meta inicial: até 100 KB comprimidos na primeira carga |
| Velocidade | Meta inicial: abrir em até 5 s em 3G lento na primeira vez e em até 1 s nas seguintes |
| Sem internet | Interface guardada por service worker e rota do ciclo baixada para o aparelho (IndexedDB) |
| Salvamento | Cada registro é salvo primeiro no aparelho e entra em uma fila de envio |
| Envio | Automático ao reconectar e ao abrir o app, com botão manual. Não depender só de sincronização em segundo plano, que não existe em todos os navegadores |
| Duplicidade | Cada registro tem identificador gerado no aparelho. Reenviar não duplica |
| Conflito | Nada é sobrescrito. Registros divergentes da mesma palheta vão para Pendências |
| Datas | Guarda a data da visita e a data de envio separadamente |
| Clareza | Mostra sempre “Salvo no aparelho”, “Enviado” ou “Falta enviar” |
| Privacidade | O aparelho guarda só a rota do agente. Sair da conta só apaga os dados depois de enviar tudo, e a rota expira ao fim do ciclo |

**Consequência para o backend:** as APIs da operação já nascem idempotentes e baseadas em eventos, desde a O28, para o offline não exigir refazer o fluxo depois.

**Atualização:** o login por link e os perfis de demonstração já foram implementados (ver [proposta](proposta-login-perfis.md)). O parágrafo abaixo fica como registro da decisão inicial.

**Login e perfis adiados (decisão de 22/11/2026):** a operação será construída e demonstrada **sem login**. Perfis, entrada sem internet e a rota por agente serão definidos depois pelo responsável pelo projeto. Enquanto isso:

- A operação só fica disponível com `OPERACAO_DEMO=1`, em ambiente local. Sem essa variável, as rotas e telas ficam desligadas, porque mostram endereços e nomes.
- A demonstração grava em um schema separado (`demo`) e nunca altera `vig` nem `gold`.
- O celular guarda a rota escolhida na tela, e não a de um agente autenticado. A expiração ao fim do ciclo continua valendo.
- Antes de qualquer uso público ou com dados reais, a O26 é obrigatória.

**Tarefas novas:**

| ID | Tarefa | Pronto quando |
|---|---|---|
| O63 | Criar o aplicativo de campo leve e instalável | Abre sem internet e cumpre as metas em 3G lento simulado e em celular simples |
| O64 | Criar a fila offline e a sincronização | Testes de queda de rede, reenvio, duplicidade e conflito aprovados, sem perda de registro |

## 5. O que depende de decisão

| Decisão | Responsável | Antes de |
|---|---|---|
| Confirmar posição, endereço e bairro dos 12 locais | GEVACZ ou campo | O59 |
| Cobertura da rede no DS IV e novos bairros | GEVACZ | O60 |
| Critério de elevação sustentada | GEVACZ | O61 |
| Prazos biológicos das janelas | GEVACZ e literatura | O52 |
| Tratamento de dados pessoais (LGPD) | Prefeitura | O26 |
| Perfis, login e entrada sem internet (adiados) | Responsável pelo projeto | Uso público ou com dados reais |
| Aparelhos usados em campo (próprios ou da Prefeitura, modelos) | GEVACZ | O63 |

### Perguntas para a GEVACZ

Registradas em 22/11/2026, **sem efeito por enquanto**. As respostas viram um trabalho de correção posterior.

| Tema | Pergunta | Tarefa |
|---|---|---|
| Contagem | Como tratar recontagem e qual valor prevalece? | Regras de leitura |
| Recuperação | A palheta recuperada conta no ciclo seguinte ou no ciclo de origem? | D20 |
| Recuperadas sem contagem | Por que os ciclos 10, 11 e 12 de 2026 não têm contagem nas recuperadas: ainda não foram digitadas ou deixaram de ser contadas? | D20 |
| Fórmula | O IDO é mesmo sem “× 100”, ao contrário do slide de treinamento? | IDO |
| Priorização | O critério de elevação sustentada está adequado? | D26, O61 |
| Cobertura | Os 8 bairros do DS IV sem OVT estão fora da rede de propósito? E os bairros com dados só a partir do ciclo 10 de 2026? | O60 |
| EDLs | Existe prazo oficial de manutenção? | Manutenção EDL |
| EDLs | Qual é a posição dos 12 locais, o endereço de 8 e o bairro de 2? | O59 |
| Datas | O que houve nas 59 leituras de 2026 com data anterior à coleta e nas 9 com mais de 60 dias depois dela? | Qualidade |
| Contexto | Quais janelas e prazos biológicos usar em Relações? | O49, O52 |
| Ocorrências | Recuperada deve contar como ocorrência por padrão? | Ocorrências |

### Antes de publicar online

- **Publicar sempre com `AUTH_ATIVO=1`.** Sem isso, o app recusa acessos fora de `localhost`. A configuração está em [`proposta-login-perfis.md`](proposta-login-perfis.md).
- Antes do primeiro acesso online, testar o envio real de e-mail e confirmar que ele não cai no spam.
- Um teste online da operação exige login (O26) ou, no mínimo, acesso restrito por rede ou autenticação na entrada, além de HTTPS.

### Acessibilidade (O50)

`axe-core` adotado em 22/11/2026. Rodar com `node web/scripts/auditar-acessibilidade.mjs`, que analisa 25 telas em tema claro e escuro, no desktop e no celular, sem gravar dados. **Resultado atual: nenhum problema automático nas 100 análises**, depois de corrigir o acesso por teclado às áreas roláveis, o controle aninhado no mapa do Painel do ciclo e o contraste de botões e etiquetas.

A ferramenta não cobre tudo: leitor de tela e uso real ainda precisam de teste humano. O teste dos 5 segundos com pessoas de fora do projeto continua pendente.

## 6. Regras que seguem valendo

- Uma tarefa por branch, com merge `--no-ff` na `main`. Sem push sem pedido.
- `base/` e segredos não entram no Git.
- Nova carga real exige autorização. Correção permanente exige backup completo e restauração testada.
- Respeitar os limites da Compesa e não acelerar a fila.
- Não inventar metas nem ajustar valores para bater com resumos.
- Painel aberto não mostra endereço, morador, agente ou matrícula. Pontos exatos ficam atrás de login antes de qualquer uso público.
- Associação não é apresentada como causa.
