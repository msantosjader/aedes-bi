# Planejamento: ovitrampas, EDLs e ciclos de leitura

Plano de 21/11/2026. Ele organiza o histórico da GEVACZ e a passagem do trabalho das planilhas para o Aedes BI. Complementa o [plano de Pernambuco](planejamento-pernambuco-fila-redis.md), sem alterar suas tarefas.

## 1. Objetivo

1. Ter um cadastro único e auditável de ovitrampas, EDLs, ciclos e pessoas.
2. Importar o histórico de 2024 a 2026 sem perder o valor original.
3. Permitir abrir e fechar ciclos e registrar palhetas no web app.
4. Transformar a Visão Geral no painel de vigilância entomológica.
5. Oferecer a visão por **hexágono ou distrito sanitário** em todos os dados em que isso for válido.

## 2. Regras de trabalho

- **Nenhuma carga de leituras sem autorização explícita.** A carga é a tarefa O15.
- Uma tarefa por branch, com merge `--no-ff` em `main`.
- `base/`, `.env` e segredos não entram no Git.
- Todo valor corrigido mantém o original, a regra aplicada e a confiança.
- Leituras aprovadas não são sobrescritas. Correções geram nova versão.
- Endereço, nome e matrícula não aparecem em painéis abertos.
- Interface em português, datas em dd/mm/aaaa, acessível em tema claro e escuro.

## 3. Situação atual

### Fontes

| Fonte | Conteúdo |
|---|---|
| Planilhas 2024 e 2025 | Um arquivo por DS, uma aba por bairro, três colunas por ciclo |
| Planilha 2026 | Formato longo, 12 ciclos digitados, com datas do fluxo do laboratório |
| Georreferenciamento 2026 | ID, endereço, quarteirão, agente e coordenadas |
| Shapefiles 2026 | Posição das ovitrampas, por DS e bairro |
| Base de distritos | 8 distritos e 94 bairros |
| Total de EDL | Locais, unidades e parte das datas de instalação |
| Treinamentos | Fichas, calendário, fluxo e índices |

### Resultado da auditoria

| Item | Resultado |
|---|---:|
| Ovitrampas | 2.871 |
| Leituras com ovos em 2024 | 56.945 |
| Leituras com ovos em 2025 | 56.968 |
| Leituras com ovos em 2026 | 29.462 |
| Códigos históricos ligados ao código atual | 278 |
| Ovitrampas novas em 2026 | 333 |
| Posições pelo shapefile | 2.867 |
| Posições pelo Excel, validadas por bairro e rua | 4 |
| Ovitrampas sem posição | 0 |
| Pendências de cadastro com as regras da seção 4 | 0 |
| EDLs na planilha / no PDF | 1.431 / 1.416, em 379 locais na planilha |

### Estado no banco

O schema `vig` é versionado pelas migrações `036` a `048`, e os indicadores e o contexto publicados pelas `049` a `053`. Após a O15 e a O16, contém 72 ciclos, 2.871 armadilhas com seus locais, 379 pontos de EDL com seus locais, 1.430 EDLs agregadas, 152.515 palhetas e visitas, 143.375 leituras e 723 pessoas. Há 5.710 palhetas recuperadas: 4.700 têm leitura e ficam fora dos indicadores; 1.010 não têm leitura. A visão `vig.palheta_indicador` contém 138.675 palhetas examinadas, e `stg.pendencia` ficou vazia.

A execução `vig.processamento.id = 207` terminou com sucesso na versão `11d84f5`. O backup lógico `base/ovitrampas/backup_o15_11d84f5_20261122.dump` foi restaurado em uma base temporária e conferido antes da carga; o arquivo permanece fora do Git.

O cadastro anterior foi preservado sem alteração em `vig_provisorio`, com 2.871 armadilhas e as pendências antigas. Ele serve só para conferência e não deve ser usado em painéis ou no ETL final.

Os scripts avulsos, as listas de pendências e um backup do schema provisório estão em `base/ovitrampas/`, fora do Git.

### Relação com o plano de Pernambuco

- As tarefas T30 a T32 estão concluídas, e as migrações deste plano ocupam a faixa `035` a `057`.
- As frentes são independentes. Este plano não depende da T13 nem da carga histórica de Pernambuco (T18 e T19).
- O cruzamento da O19 usa os dados de Recife já publicados. Períodos sem chuva, clima ou abastecimento ficam identificados, sem estimativa.
- Novas cargas históricas de Pernambuco ou de leituras de ovos exigem pedido explícito.

**Próximo passo:** O48, revisar os painéis atuais pelo racional. As cargas O15 e O16 e toda a fase de processamento (O17 a O20 e O42) foram concluídas. A carga histórica de chuva, clima e Compesa está na fila. Migrações novas começam na `058`.

## 4. Regras de dados

### Identificação

- Código oficial: **3 letras e 4 números**, como `AFG5001`.
- Leitura do ID no shapefile, nesta ordem: `ID_OVT`, `OVITRAMPA`, `Name` e `FolderPath`.
- Em alguns distritos, `FolderPath` contém o bairro, e não o ID.

| Código antigo | Código atual | Quantidade |
|---|---|---:|
| `ND`, `VG`, `EM`, `IR`, `MG`, `ZU` | `NDT`, `VGM`, `EME`, `IRE`, `MGR`, `ZUM` | 181 |
| `MC` em Morro da Conceição | `MCN` | 16 |
| `VAR7xxxx` | `VARxxxx` | 76 |
| `MCZ7026` a `MCZ7030` | `MCX7026` a `MCX7030` | 5 |

### Coordenadas

**Decisão: quando a ovitrampa se relaciona ao shapefile, vale o shapefile.** Divergência com o Excel, endereço sem número ou ponto perto de um limite não geram pendência. Se a GEVACZ apontar um erro, a posição é corrigida depois e a anterior fica no histórico.

Sem relação com o shapefile, a ordem é: Excel convertido e validado pela rua, geocodificador e ponto representativo da rua.

**Mangueira:** os 15 pontos do shapefile não têm ID, e as 15 ovitrampas são relacionadas uma a uma. Treze se ligam pela coordenada do Excel, a até 26 m. As outras duas têm um dígito errado na latitude e ficam com os 2 pontos restantes:

| Ovitrampa | Latitude no Excel | Latitude corrigida | Distância ao ponto | Rua do endereço |
|---|---|---|---:|---:|
| `MGR5012` | `-8.088847` | `-8.078847` | 83 m | 46 m |
| `MGR5013` | `-8.8778073` | `-8.0778073` | 18 m | 48 m |

Essa correção só serve para achar o ponto. A coordenada gravada é a do shapefile.

**Sem shapefile:** `IMB6009`, `IMB6016`, `IPS6029` e `IBU8074` usam o Excel convertido, dentro do bairro e a até 68 m da rua.

Limpeza do Excel: trocar vírgula por ponto, remover espaços e letras, recolocar o separador decimal quando faltar (`-81164942` → `-8.1164942`) e forçar latitude e longitude negativas.

**Graus, minutos e segundos:** uma longitude entre `34.51` e `34.59` indica esse formato. Os valores vêm juntos, sem zero à esquerda, e terminam em milésimos de segundo:

```text
-7. 5954795   → 7° 59' 54,795"
-34. 5516959  → 34° 55' 16,959"
-8. 017729    → 8° 0' 17,729"
```

Fora do shapefile, a posição é validada pela rua do endereço, pelo bairro e pelo distrito.

### Ciclos e datas

- O calendário oficial marca a **instalação**. A coleta do ciclo N ocorre na data do ciclo N+1.
- Em 2026, 92,9% das coletas ficam a até 3 dias dessa data.
- Em 2024 e 2025 não há calendário oficial disponível. A coleta prevista é a mediana das coletas de cada ciclo, e a instalação é a coleta do ciclo anterior.
- O calendário está versionado em `pipelines/aedes/dados/calendario_ciclos.csv` e é carregado por `python -m aedes.ciclos`.
- A mediana da coleta do ciclo 24 de 2025 é 14/01/2026, igual à instalação oficial do ciclo 1 de 2026.
- Só duas datas são estimadas em 15 dias: a instalação do ciclo 1 de 2024 e a coleta do ciclo 24 de 2026.
- A duração dos ciclos varia de 9 a 25 dias, com mediana de 15. A exposição usa a duração real de cada ciclo.
- Situação inicial: 60 ciclos históricos, 9 aguardando dados (13 a 21 de 2026) e 3 planejados (22 a 24 de 2026).
- Para cada data, testar o mesmo dia e mês no ano anterior, atual e seguinte, e escolher o mais próximo da referência.

| Resultado em 144.385 datas de 2024 a 2026 | Quantidade | Tratamento |
|---|---:|---|
| Até 20 dias da referência | 142.986 | Aceita |
| De 21 a 30 dias | 719 | Aceita com alerta |
| Palheta recuperada, até 120 dias depois | 496 | Aceita com alerta |
| Recuperada mais tarde, com data legível | 21 | Mantém a data digitada, com confiança baixa |
| Demais datas incompatíveis com o ciclo | 163 | Data estimada, com confiança baixa |

O ano foi corrigido em **12.369** datas: 4.528 em 2024 e 7.841 em 2025. Em 2026, nenhuma.

- Coletas de janeiro nos últimos ciclos pertencem legitimamente ao ano seguinte.
- Recuperação tardia não é erro: das 680 datas a mais de 30 dias, 496 são palhetas recuperadas dentro do limite.
- **Data estimada:** usa a data mais comum do mesmo agente e bairro no ciclo, depois a do bairro e, por fim, a do calendário. As vizinhas precisam ser ao menos 3, com maioria na mesma data. Foram 104, 33 e 26 casos, respectivamente.
- O sistema não tenta adivinhar se o erro foi no dia ou no mês. O valor digitado fica guardado.
- Uma palheta recuperada nunca recebe data anterior ao ciclo.
- Texto só é aceito no formato dia/mês, como `16/;12`. Das 46 datas em texto, 9 foram aproveitadas.
- Nenhuma data bloqueia a carga. Os 184 ajustes ficam em `base/ovitrampas/simulacao/simulacao_ajustes.csv`, com célula, valor digitado, data usada e base, para conferência quando possível.
- Em 2026, 819 etapas do fluxo estão fora de ordem. Elas geram alerta e não são alteradas.

### Status

| Planilha | Ficha | Registro no sistema |
|---|---|---|
| F | Fechado | Visita sem acesso |
| R | Recusado | Visita sem acesso |
| D | Não aparece | Visita sem acesso |
| E | OVT extraviada | `ovt_extraviada` |
| Não aparece | Palheta extraviada | `palheta_extraviada`, somente nos registros novos do app |
| Não aparece | OVT seca | `ovt_seca` |
| REC, REC-2025, REC-2026 | Palheta recuperada | `recuperada`. Com ovos, a contagem fica no ciclo da linha da planilha |

Resultado da simulação em **152.515 registros** de armadilha por ciclo:

| Destino | Registros | Exemplo |
|---|---:|---|
| Aceito | 151.469 | Leitura, fechado, recusado, desocupado ou extraviada |
| Aceito com alerta | 1.046 | Recuperada sem contagem, leitura sem data, status contraditório ou sem leitura |
| Pendência | 0 | |

| Ano | Examinadas | Positivas | IPO | IDO | IDV |
|---|---:|---:|---:|---:|---:|
| 2024 | 54.989 | 54.354 | 98,85% | 201,16 | 198,83 |
| 2025 | 54.904 | 54.157 | 98,64% | 234,21 | 231,02 |
| 2026, ciclos 1 a 12 | 28.782 | 28.293 | 98,30% | 202,69 | 199,25 |

- São **143.375 leituras guardadas**. **138.675 entram nos indicadores**, e **4.700 de palhetas recuperadas ficam fora**, por decisão registrada na seção 12.
- Fechado ou extraviado **com ovos** (5 casos) mantém a contagem, com alerta, porque a palheta foi lida.
- Registro sem contagem e sem status útil fica como **sem leitura**, em perdas.
- `F` junto com `REC` (`IBU8036`) é tratado como recuperada sem contagem.
- Observação fora da legenda, como `+` ou um número, **não invalida a contagem**. Ela segue com alerta.
- As 1.010 recuperadas sem contagem ficam fora do denominador e aparecem em perdas.

`QT` é o **quarteirão**.

### Indicadores

Fórmulas das [Diretrizes Nacionais de 2025](https://bvsms.saude.gov.br/bvs/publicacoes/diretrizes_nacionais_arboviroses_urbanas.pdf) (Apêndice F) e da [Nota Técnica nº 3/2025 do Ministério da Saúde](https://www.saude.mg.gov.br/wp-content/uploads/2025/07/21-NOTA-TECNICA-No-3_2025-CGARBDEDTSVSAMS-Vigilancia-Entomologica-por-ovitrampas.pdf):

| Indicador | Fórmula |
|---|---|
| **IPO** | armadilhas positivas × 100 / armadilhas examinadas |
| **IDO** | ovos / armadilhas positivas, **sem multiplicar por 100** |
| **IDV** | ovos / armadilhas examinadas, positivas ou não |

- O “× 100” do IDO no slide do treinamento não é usado. Incluindo recuperadas, como fazem os resumos, a fórmula sem multiplicação reproduz 93,28% das 3.035 células bairro-ciclo dos consolidados de 2024 e 2025.
- **Positiva:** contagem maior que zero.
- **Negativa:** contagem igual a zero. Entra como examinada, conforme as notas técnicas.
- **Examinada:** palheta com contagem válida, inclusive zero, **exceto recuperada**.
- **Recuperada:** não entra em IPO, IDO e IDV. A leitura e a marca `recuperada` ficam guardadas (seção 12).
- **Sem contagem:** fechado, recusado, desocupado, extraviada, seca ou recuperada sem ovos não entram no denominador e aparecem em cobertura e perdas. As fontes mandam registrar essas intercorrências, mas não definem o denominador. Esta é uma decisão do projeto.
- Um hexágono sem armadilha aparece como “sem armadilha”, nunca como zero.

## 5. Modelo de dados

| Área | Tabelas |
|---|---|
| Território | `ref.distrito_sanitario`, `ref.bairro`, `ref.microarea`, `ref.hexagono_distrito` |
| Pessoas | `org.pessoa` (matrícula e nome), `org.pessoa_alias` |
| Locais | `vig.local`, `vig.local_versao` (endereço e coordenadas de ovitrampas e EDLs) |
| Cadastro | `vig.armadilha`, `vig.armadilha_codigo`, `vig.armadilha_instalacao`, `vig.armadilha_responsavel`, `vig.pendencia_cadastro` |
| Ciclo | `vig.ciclo`, `vig.ciclo_distrito` |
| Operação | `vig.palheta`, `vig.visita`. Remessa em lote entra na O30 |
| Laboratório | `vig.leitura`. Aprovação entra na O31 |
| EDL | `vig.edl_ponto`, `vig.edl_instalacao`, `vig.edl_visita`, `vig.edl_evento`; unidade e manutenção por unidade são legadas |
| Auditoria | `vig.evento`, `vig.processamento` |
| Importação | `stg.gevacz_arquivo`, `stg.gevacz_linha`, `stg.correcao`, `stg.decisao_manual`, `stg.pendencia` |
| Publicação | `gold.ovt_palheta_ciclo`, `gold.ovt_territorio_ciclo`, `gold.ovt_contexto_ciclo`, `gold.ciclo_operacao` |

- A unidade central é a **palheta em um ciclo**, única por armadilha e ciclo.
- Pessoas começam só com **matrícula e nome**. O técnico de laboratório pode ficar sem matrícula até ser preenchida.
- Agente, técnico e aprovador ficam registrados em cada visita, leitura e aprovação.
- Quem contou uma palheta não aprova a própria leitura.

### Palheta, visita e leitura

| Etapa | O que representa | Registro |
|---|---|---|
| **Palheta** | A armadilha em um ciclo | Uma por armadilha e ciclo, ligada à instalação daquele período |
| **Visita** | Ida ao imóvel para instalar, coletar ou recuperar | Data, resultado, agente e cada nova tentativa |
| **Entrega** | Passagem pelo Apoio, laboratório e distrito | Datas na própria palheta, porque as planilhas não informam lotes |
| **Leitura** | Contagem de ovos | Versionada: correção cria nova versão e preserva a anterior |

- Palheta com zero ovos é **examinada e negativa**.
- Sem leitura, a palheta fica fora do denominador e aparece em cobertura e perdas.
- Palheta sem acesso ou extraviada não recebe leitura pelo fluxo normal. Casos históricos contraditórios viram pendência no ETL.
- Datas fora de ordem não são bloqueadas no banco, porque existem no histórico. O ETL as registra como alerta.
- `vig.palheta_indicador` é a base única de IPO, IDO e IDV.

### EDLs

| Tabela | O que representa |
|---|---|
| `vig.edl_ponto` | O ponto estratégico ou equipamento acompanhado, com categoria, data de ativação e quantidades agregadas |
| `vig.edl_instalacao` | O período do ponto em um endereço, com as mesmas regras de correção e mudança das ovitrampas |
| `vig.edl_visita` | Cada visita ao ponto, com resultado, observações, quantidade total e quantidade ativa observadas |
| `vig.edl_evento` | Ações e ocorrências da visita, como manutenção, reparo, troca, aumento, redução, perda e extravio, com quantidade e detalhe |

- O resumo da planilha informa **379 pontos e 1.431 EDLs**. Esse total serve como referência agregada; não é necessário distribuir ou cadastrar cada unidade individualmente.
- Cada visita realizada registra o total encontrado e quantas estavam ativas. O retrato da visita fica no histórico, mesmo quando uma visita posterior muda a quantidade atual.
- A quantidade atual do ponto pode aumentar ou diminuir por ajustes registrados em visita. Os eventos ligados à visita detalham reparos, trocas, perdas, extravios e demais ações.
- A data de ativação do ponto e as datas de instalação ou retirada só são preenchidas quando confirmadas por uma fonte; datas ausentes não são estimadas.
- A manutenção vence em 30 dias após a última visita de manutenção realizada. **Sem registro aparece como “sem registro”, nunca como atraso.**
- Imóvel fechado não conta como manutenção realizada.
- O responsável pelo imóvel não é guardado nas tabelas finais, por minimização de dados pessoais.
#### Conciliação das fontes de EDL (22/11/2026)

A conciliação comparou o resumo, as abas `DS x - TOTAL` e os oito shapefiles, **sem gravar no banco**. Os shapefiles estão em SIRGAS UTM 25S e foram convertidos para latitude e longitude.

| DS | Locais no resumo | Pontos ativos nas abas | Linhas retiradas | EDLs no resumo | EDLs nas abas | Feições no shapefile | Ligados | Só na aba | Só no shapefile |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| I | 47 | 46 | 1 | 235 | 235 | 43 | 42 | 4 | 1 |
| II | 52 | 52 | 0 | 180 | 180 | 52 | 49 | 3 | 3 |
| III | 41 | 41 | 0 | 240 | 240 | 41 | 39 | 2 | 2 |
| IV | 53 | 53 | 2 | 208 | 208 | 53 | 53 | 0 | 0 |
| V | 60 | 61 | 1 | 187 | 187 | 60 | 59 | 2 | 1 |
| VI | 37 | 37 | 0 | 127 | 127 | 37 | 37 | 0 | 0 |
| VII | 34 | 34 | 0 | 93 | 92 | 37 | 33 | 1 | 4 |
| VIII | 55 | 55 | 2 | 161 | 161 | 51 | 46 | 9 | 5 |
| **Total** | **379** | **379** | **6** | **1.431** | **1.430** | **374** | **358** | **21** | **16** |

- **Os 379 pontos fecham** quando as linhas abaixo de `RETIRADO` ficam fora. A contagem anterior de 377 considerava só linhas com nome preenchido.
- DS I tem um ponto a menos e DS V um a mais que o resumo, e o total se compensa.
- **As EDLs diferem em 1 unidade**, no DS VII, seção de pontos estratégicos (53 nas linhas e 54 no resumo).
- O próprio resumo tem categorias que não somam o total da linha: DS IV soma 209 para um total de 208, e DS VIII soma 164 para um total de 161.
- As 6 linhas retiradas representam 5 locais, porque a mesma reciclagem aparece nas abas dos DS I e V. Elas não entram como pontos ativos.
- **358 pontos (94,5%) foram ligados ao shapefile**, cobrindo 1.364 das 1.430 EDLs: 132 por coordenada até 30 m, 44 por coordenada e texto, e 182 por nome ou endereço. Nomes genéricos, como “Reciclagem” ou “Oficina”, não bastam para ligar.
- **21 ligações devem ser conferidas:** 19 têm mais de 100 m entre aba e shapefile, e 2 têm só semelhança parcial de texto. Elas entram com confiança baixa.
- Dos 21 pontos sem shapefile, 9 têm coordenada na aba e **12 ficam sem posição** até serem localizados, 8 deles no DS VIII.
- As 16 feições sem linha ativa não viram pontos automaticamente.
- As categorias diferem do resumo em um local: 148 pontos estratégicos contra 149, e 72 demais unidades contra 71.
- Dois pontos ficam sem bairro, apenas com o distrito. Outros 12 tiveram o bairro definido pelo polígono.
- Há data de instalação em 16 linhas, todas de abas com essa coluna. Ausências continuam sem estimativa.

**Regra para a carga:** a aba define identidade, categoria e quantidade. A posição vem do shapefile quando há ligação, e da aba quando não há. O resumo fica como referência e não é forçado a fechar.

A lista está em `base/ovitrampas/edl/edl_conciliacao_pontos.csv`, fora do Git.

#### Importação das EDLs

O módulo `aedes.gevacz_edl` e o deployment `gevacz-edl/manual-edl` fazem a importação. O padrão é ensaiar e desfazer. A carga real exige `AUTORIZO-CARGA-EDL`.

- O código do ponto é estável (`EDL-DS1-…`) e vem de distrito, nome, logradouro e bairro. Ele não depende da linha da planilha. Se o nome ou o endereço mudar na planilha, o ponto precisa ser revisto para não virar outro.
- Reimportar atualiza a quantidade de referência, mas não sobrescreve a quantidade atual de um ponto que já recebeu visita.
- A data de instalação só é usada quando está na planilha. A data de ativação fica vazia até haver fonte confirmada.
- O nome do local pode conter o nome de uma pessoa, como em comércios pequenos. Por isso, nome e endereço não vão para painéis abertos.

**Carga de 22/11/2026**, autorizada por Jader Santos: execução `vig.processamento.id = 221`, na versão `27ec8c3`, pelo deployment `gevacz-edl/manual-edl`.

| Conferência | Resultado |
|---|---:|
| Pontos e instalações | 379 |
| EDLs agregadas | 1.430 |
| Ponto estratégico | 148 pontos, 696 EDLs |
| Outros equipamentos | 88 pontos, 418 EDLs |
| Unidades de saúde e apoio | 71 pontos, 168 EDLs |
| Demais unidades de saúde | 72 pontos, 148 EDLs |
| Posição: alta, média e baixa | 132, 214 e 21 |
| Sem posição | 12 |
| Ovitrampas, palhetas e leituras | Sem alteração |

- O backup `base/ovitrampas/backup_o16_4464946_20261122.dump` foi feito antes da carga e restaurado em uma base temporária, com as 80 tabelas nas mesmas contagens.
- O ensaio anterior e o ensaio repetido depois da carga mantiveram os totais, sem duplicar pontos.
- Sem visitas importadas, os 379 pontos aparecem com manutenção **“sem registro”**, nunca como atrasados.

### Pessoas

- A **matrícula** identifica a pessoa. Mesmo nome com matrículas diferentes continua como pessoas diferentes.
- A mesma matrícula com nome abreviado é ligada automaticamente, e o cadastro usa a versão mais completa.
- **Nome diferente na mesma matrícula:** vale a matrícula, com o nome da **primeira ocorrência cronológica**. As outras grafias ficam ligadas e podem ser ajustadas depois.
- Ficam para conferência: matrícula fora do padrão e registro sem matrícula.
- Matrícula fora do padrão não é corrigida por suposição.
- Toda grafia original fica em `org.pessoa_alias`.

Na simulação, 1.024 das 1.122 grafias de agentes foram ligadas pela matrícula, incluindo 72 com nome diferente. Ficam para conferência 109 grafias: 87 de agentes sem matrícula, 11 com matrícula fora do padrão e 11 técnicos sem matrícula. Nenhuma impede a carga. A lista está em `base/ovitrampas/pessoas_revisao.csv`, fora do Git, por conter dados pessoais.

### Endereços e coordenadas com histórico

Ovitrampas e EDLs usam a mesma estrutura:

| Tabela | Papel | Campos principais |
|---|---|---|
| `vig.local` | Um lugar físico | id, tipo |
| `vig.local_versao` | O que sabemos sobre esse lugar | local_id, versão, endereço, número, bairro, quarteirão, geom, tipo_alteracao, motivo, procedência, autor, registrado_em, vigente |
| `vig.armadilha_instalacao` | Período da ovitrampa em um lugar | armadilha_id, local_id, início, fim, precisão da data, motivo |
| `vig.edl_instalacao` | Período da EDL em um lugar | edl_ponto_id, local_id, início, fim, precisão da data, motivo |

A palheta aponta para a instalação da ovitrampa. Cada visita de EDL pertence ao ponto estratégico e pode apontar para a instalação vigente naquele endereço. Assim, o sistema distingue os dois casos:

| Caso | O que muda | Efeito nas análises |
|---|---|---|
| **Correção:** o ponto estava registrado errado | Nova versão do **mesmo local** | Todo o histórico passa a ser analisado no ponto corrigido |
| **Mudança de local:** a armadilha foi fisicamente movida | Fecha a instalação e abre outra em **novo local** | Cada leitura fica no local em que foi feita, e a série mostra a mudança |

- Nenhuma versão é apagada. A anterior deixa de ser vigente e continua consultável.
- Uma correção move todo o histórico daquele local. Os ciclos cujo conteúdo mudou sobem a `versao_publicada`.
- Uma mudança mantém no local antigo as palhetas instaladas antes da data. Se for registrada depois do fato, as palhetas instaladas a partir da data passam para o novo local.
- Local sem bairro usa o polígono que contém o ponto. Assim, uma correção não tira palhetas dos indicadores.
- O código da armadilha continua o mesmo nos dois casos.
- Se a data exata da mudança for desconhecida, registra-se o ciclo e a precisão da data.
- O banco preserva versões de local e instalações anteriores. A tela **Gerenciar cadastro** permite corrigir a data de início de uma instalação aberta, com motivo e registro do valor anterior. Correções de endereço e mudanças físicas continuam usando as funções de local.
- Em **Operação → Gerenciar cadastro**, Pessoas, Ovitrampas e EDLs ficam em abas. Para ovitrampas e EDLs, a data principal é a de ativação, quando o ponto começou a operar. A data da instalação física é opcional no formulário. Ao trocar endereço ou coordenadas já registrados, o formulário pede a data da mudança. Marque a opção de correção se o ponto sempre esteve no mesmo lugar.
- Inativar retira o ponto da lista ativa e mantém leituras e visitas no histórico. Em EDLs, a tela também permite corrigir a quantidade atual de equipamentos sem registrar uma visita.
- `vig.local_da_armadilha` devolve o local de uma armadilha em uma data, sempre com a versão corrigida mais recente.
- As EDLs usam as mesmas tabelas versionadas de local; a visita registra o ponto e, quando conhecido, a instalação vigente.

### Procedência

`stg.rastrear(entidade, id)` devolve o caminho completo de um registro final: execução, versão do código, destino, arquivo, hash, aba, linha, valores originais e regras aplicadas.

- Linhas originais e resultados de carga não podem ser alterados. Resultados de simulação podem ser limpos.
- As regras ficam em `stg.regra`, com versão.
- Decisões manuais só podem ser revogadas e são reaplicadas pelo ETL.
- Toda carga real registra a versão do código, gravada na imagem dos workers.
- A área `stg` pode conter dados pessoais e não é exposta em painéis.

Todo dado responde de onde veio e o que foi feito com ele:

- **Arquivo:** caminho no object storage, hash, data de recebimento e fonte.
- **Registro:** aba, linha, coluna, ou arquivo e feição do shapefile. No app: usuário e tela.
- **Valor:** original e final.
- **Tratamento:** regra, versão da regra, confiança e, se houver, decisão manual.
- **Processamento:** `vig.processamento` guarda execução do Prefect, versão do código, regras, insumos, totais, status e ciclo. Cada linha `gold` aponta para esse registro.

### Arquivos originais

Os originais da GEVACZ ficam em `bronze/gevacz/originais/`, identificados pelo hash do conteúdo. O manifesto fica em `bronze/gevacz/manifestos/`, e cada caminho original está em `stg.gevacz_arquivo`.

| Item | Resultado |
|---|---:|
| Arquivos registrados | 961 |
| Conteúdos únicos no object storage | 709 (53 MB) |
| Temporários ignorados (`.lock`, `~$`, `log`) | 31 |

- O envio é bloqueado se o bucket tiver política ou ACL pública.
- Um objeto existente nunca é sobrescrito por conteúdo diferente.
- Cada objeto é relido e conferido pelo SHA-256.
- O comando simula por padrão e só grava com `--enviar`:

```bash
docker compose run --rm --no-deps \
  -v "$PWD/base/gevacz:/dados:ro" worker-ingest python -m aedes.gevacz_bronze /dados --enviar
```

### Leitores e normalização

`python -m aedes.gevacz_cadastro` lê os originais do RustFS e devolve só totais, sem gravar nas tabelas finais.

| Conferência | Resultado |
|---|---:|
| Armadilhas | 2.871 |
| Códigos originais ligados | 3.149, sem código inválido |
| Leituras 2024 / 2025 / 2026 | 56.945 / 56.968 / 29.462 |
| Posições pelo shapefile | 2.867 |
| Posições pelo Excel validado no bairro | 4 |
| Sem posição | 0 |
| Conflitos de posição no shapefile | 0 |

- Pontos do shapefile podem ter altitude (`POINTZ`). A altitude é ignorada.
- As colunas das planilhas são localizadas pelo cabeçalho, porque 16 abas de 2024 e 2025 têm uma coluna a menos. Uma aba com cabeçalho e sem armadilhas interrompe a leitura.
- Duas células de 2024 têm data e ovos deslocados uma coluna (`VAR4122` no ciclo 14 e `BRT6021` no ciclo 13). A contagem é preservada, com alerta `colunas_deslocadas`, e as datas vão para revisão na O11.
- Todos os nomes de bairro das fontes foram ligados aos 94 bairros oficiais.
- **Oito bairros do DS IV não têm ovitrampa em 2026:** Caxangá, Cidade Universitária, Cordeiro, Iputinga, Madalena, Prado, Torre e Torrões. Isso é coerente com o treinamento, que não lista o DS IV entre os distritos 100% cobertos. Nos painéis, eles aparecem como “sem armadilha”.

### Simulação da importação

`python -m aedes.gevacz_simulacao --saida <pasta>` combina código, posição, data, status e pessoa, e informa o que entraria em cada tabela. O relatório, as pendências e os ajustes para conferência ficam em `base/ovitrampas/simulacao/`, fora do Git.

| Tabela | Registros previstos |
|---|---:|
| `vig.armadilha`, `vig.local`, `vig.local_versao` e `vig.armadilha_instalacao` | 2.871 cada |
| `vig.armadilha_codigo` | 3.149 |
| `vig.palheta` e `vig.visita` | 152.515 cada |
| `vig.leitura` | 143.375, sendo 138.675 nos indicadores e 4.700 de recuperadas |
| `vig.armadilha_responsavel` | 5.398 períodos |
| `org.pessoa` / `org.pessoa_alias` | 723 / 1.133 |
| `ref.microarea` | 116 |
| `stg.gevacz_linha` | 42.591 |

| Destino da palheta | Registros |
|---|---:|
| Aceito | 149.325 |
| Aceito com alerta | 3.190 |
| Pendência | 0 |

- As 11 verificações passaram: totais, posição, bairro, distrito, ciclo, conflitos e registros divergentes.
- Linhas repetidas da mesma armadilha contam uma vez. O ETL mantém a linha mais completa e desconsidera a linha sem valor. Em `SJS1002` e `SJS1003` (2024), as linhas 41 e 42 têm agente e são as usadas; as linhas 23 e 24 têm os mesmos valores, sem agente.
- Nenhuma palheta fica bloqueada. Os 210 ajustes aplicados ficam em `simulacao_ajustes.csv` para conferência opcional.
- 109 grafias de pessoas ficam para conferência, sem impedir a carga das leituras.
- O relatório não contém nomes nem matrículas.

### Conciliação com a GEVACZ

`python -m aedes.gevacz_conciliacao --saida <pasta>` compara as linhas das armadilhas com os rodapés das abas e com os consolidados. **A fonte de verdade são as linhas. Nenhum valor é ajustado para fechar com um resumo.** A lista de diferenças fica em `base/ovitrampas/simulacao/conciliacao_diferencas.csv`.

| Comparação | Resultado |
|---|---:|
| IDO igual ao consolidado, com recuperadas fora | 1.792 de 3.035 (59,04%) |
| IDO igual ao consolidado, se incluirmos recuperadas | 2.831 de 3.035 (93,28%) |
| Total de ovos igual ao rodapé da aba | 4.049 de 4.059 (99,75%) |
| Ovos nos ciclos do consolidado, incluindo recuperadas | 19.454.065 nas linhas e 19.384.075 no consolidado (+0,36%) |
| Armadilhas por bairro e ano iguais | 165 de 168 |

| Causa das 1.243 diferenças com a regra atual | Células | Diferença mediana no IDO |
|---|---:|---:|
| **Resumo inclui recuperadas, e nossa regra não** | 1.159 | 6,1 |
| Consolidado difere do rodapé, que confere com as linhas | 46 | 8,1 |
| Compatível com uma leitura a menos no consolidado | 22 | 5,9 |
| Consolidado com zero em ciclo que tem leituras | 7 | 178,0 |
| IDO do rodapé incoerente com o total da aba | 3 | 99,7 |
| Data digitada na coluna de ovos e somada como ovos | 2 | 1.475,2 |
| Sem causa identificada | 4 | 42,2 |

- Sem contar o efeito da decisão sobre recuperadas, restam **84 células (2,8%)** com diferença. Dessas, 80 têm causa provável.
- As causas são testes numéricos. Elas indicam a explicação provável, sem confirmar o que ocorreu na digitação.
- Os consolidados usam vínculos externos para os rodapés das planilhas e guardam o último valor salvo. Em Ibura III, ciclo 1 de 2024, a célula `C80` aponta para `'[8]IBURA 3'!G43`, mas guarda 142,40, enquanto `G43` hoje vale 348,59. **Confirmado como erro do consolidado: vale 348,59.** Ao abrir o arquivo, não atualize os vínculos se quiser ver o valor original.
- Os consolidados só cobrem até o ciclo 18 de 2024 e o ciclo 19 de 2025. Os ciclos seguintes são conferidos pelos rodapés.
- A conciliação encontrou 16 abas com uma coluna a menos, que o leitor não lia. Após a correção, os totais passaram a 152.515 palhetas e 143.375 leituras válidas.

### ETL automático

O pipeline decide sozinho o destino de cada registro, sem script manual:

```text
RustFS (originais) → leitura → normalização → regras e validação
  → aceito | aceito com alerta | pendência | rejeitado com motivo
  → tabelas finais → gold
```

- Roda pelo Prefect, com modo de **simulação** que gera o relatório sem gravar nas tabelas finais.
- É idempotente: repetir o mesmo arquivo com as mesmas regras não duplica nem altera dados.
- Detecta arquivo novo ou alterado pelo hash.
- Registros com problema não interrompem a carga dos demais e ficam em pendência.
- **Decisões manuais ficam em `stg.decisao_manual`** e são reaplicadas em toda execução, para uma nova rodada não desfazer correções.
- De-para de códigos, calendários e regras ficam versionados no projeto, não dentro de planilhas ou scripts avulsos.
- A publicação só ocorre se os totais conciliarem.

**Execução no Prefect:** o deployment `gevacz-etl/manual` não tem agendamento.

| Modo | O que faz |
|---|---|
| `simulacao`, padrão | Grava tudo em uma transação, repete a gravação, confere que nada duplicou e **desfaz** |
| `carga` | Confirma a gravação. Exige autorização explícita e plano aprovado nas verificações. A versão do código vem da imagem |

- O ensaio pelo Prefect levou cerca de 1 minuto e deixou as tabelas finais vazias.
- Com os mesmos arquivos, regras e decisões, uma nova carga termina como `sem_mudancas`.
- Uma leitura corrigida por uma pessoa nunca é sobrescrita pela fonte.
- Posição já instalada não muda por carga. A alteração passa pelo fluxo de correção ou de mudança de local.
- Decisões manuais aceitas: contagem e data da palheta, e posição da armadilha.

### Indicadores publicados

A O17 publica uma linha por palheta e ciclo em `gold.ovt_palheta_ciclo`, e a O18 agrega em `gold.ovt_territorio_ciclo`. As fórmulas ficam em `gold.ovt_ipo`, `gold.ovt_ido` e `gold.ovt_idv`, e denominador zero devolve vazio, nunca zero.

| Situação da palheta | Palhetas | Nos indicadores |
|---|---:|---|
| Examinada | 138.675 | Sim |
| Recuperada com contagem | 4.700 | Não (D20) |
| Recuperada sem contagem | 1.010 | Não |
| Sem acesso: fechado, recusado ou desocupado | 4.566 | Não |
| Ovitrampa extraviada | 3.556 | Não |
| Sem informação | 8 | Não |
| **Total** | **152.515** | |

| Ano | Examinadas | Positivas | Ovos | IPO | IDO | IDV |
|---|---:|---:|---:|---:|---:|---:|
| 2024 | 54.989 | 54.354 | 10.933.594 | 98,85% | 201,16 | 198,83 |
| 2025 | 54.904 | 54.157 | 12.684.099 | 98,64% | 234,21 | 231,02 |
| 2026, ciclos 1 a 12 | 28.782 | 28.293 | 5.734.827 | 98,30% | 202,69 | 199,25 |

- A publicação é atômica. Ela é recusada se os totais por ano diferirem das leituras ou se a tabela encolher mais de 10%.
- **Conferência com as planilhas:** as 152.515 palhetas têm a mesma contagem e as mesmas marcas de examinada, positiva e recuperada calculadas a partir dos originais.
- O bairro vem da versão vigente do local. Uma correção de endereço move o histórico, e uma mudança real mantém cada leitura no local onde foi feita.
- Território ou ciclo sem palheta não tem linha, para não virar zero.
- A tabela por palheta contém o código da armadilha e não deve ir para painel aberto sem agregação.
- Primeira publicação por palheta: `vig.processamento.id = 230`, versão `185be70`.

### Agregação por território

A O18 soma as palhetas em cada nível e recalcula IPO, IDO e IDV. **Não há média de médias.** Publicação vigente de 22/11/2026: `vig.processamento.id = 251`, versão `4023223`.

| Nível | Territórios | Linhas por ciclo | Palhetas | Examinadas |
|---|---:|---:|---:|---:|
| Município | 1 | 60 | 152.515 | 138.675 |
| Distrito | 8 | 480 | 152.515 | 138.675 |
| Bairro | 86 de 94 | 4.407 | 152.515 | 138.675 |
| Hexágono | 246 de 401 | 13.093 | 152.515 | 138.675 |

- Bairro, distrito e hexágono fecham com o município em todos os 60 ciclos, sem palheta fora da grade. A publicação é recusada se algum nível não fechar.
- **Regra do hexágono:** vale o hexágono que contém o ponto. Ponto até 250 m fora da grade usa o mais próximo, como ocorre com 17 armadilhas (756 palhetas), a no máximo 147 m. Além disso, fica sem hexágono.
- **Correção de origem:** `VAR4219` e `VAR4220` tinham a longitude na coluna da latitude no shapefile. Com autorização de Jader Santos em 22/11/2026, receberam a coordenada do Excel, validada na Várzea, como versão 2 do local. A versão original fica no histórico, e o backup anterior é `base/ovitrampas/backup_correcao_var_4023223_20261122.dump`. O ETL agora rejeita feição de shapefile fora de Recife e usa o Excel validado.
- **Amostra pequena:** 1.492 das 13.093 linhas de hexágono (11,4%) têm menos de 3 palhetas examinadas, e 98 têm nenhuma, com indicadores vazios. O painel deve avisar quando o denominador for baixo.
- Os 155 hexágonos sem linha aparecem como “sem armadilha”, nunca como zero.

### Contexto na janela de exposição

A O19 publica em `gold.ovt_contexto_ciclo`, nos mesmos níveis e ciclos dos indicadores, o que as **palhetas examinadas** viveram entre a instalação e a coleta. Publicação de 22/11/2026: `vig.processamento.id = 266`, versão `f7a2d73`.

**A carga histórica está na fila.** As lacunas abaixo descrevem os dados de 22/11/2026 e devem diminuir quando ela terminar. A republicação é automática.

| Dado | 2024 | 2025 | 2026 | Situação |
|---|---:|---:|---:|---|
| Palhetas examinadas | 54.989 | 54.904 | 28.782 | |
| Chuva completa | 52.723 | 54.904 | 28.782 | Falta 31/12/2023, no ciclo 1 de 2024 |
| Temperatura média e umidade | 52.723 | 54.904 | 28.782 | Falta o mesmo dia |
| Mínima e máxima | 0 | 16.086 | 28.782 | Disponíveis de forma completa a partir do ciclo 18 de 2025 |
| Abastecimento | 0 | 0 | 0 | Aguarda a fila da importação #15, só para 2026 |
| Pontos de EDL com data confirmada | 0 | 0 | 9 a 16 | Só 16 dos 379 pontos têm data |

- **Janela:** começa na instalação do calendário oficial, porque a instalação real não é registrada por palheta, e termina na coleta. Em 305 palhetas com data ausente, anterior à instalação ou de baixa confiança, usa a coleta prevista.
- **Chuva e temperatura** exigem todos os dias da janela. Sem isso, ficam vazias. Em 4,13% dos dias usados, a chuva vem do modelo, identificada como tal.
- **Abastecimento** exige 70% dos dias da janela, e cada dia exige 70% das economias do hexágono. A área entra pelo peso de economias × fração da área no hexágono. Só usa dados consolidados ou provisórios. O cálculo foi testado com dados fictícios em transação desfeita.
- **EDLs:** ponto sem data aparece como “sem data”, porque não se sabe se estava ativo no ciclo. A quantidade não entra, pois só existe a atual. Doze pontos sem posição não entram em hexágono.
- **Validação:** a publicação é recusada se linhas, palhetas ou totais por nível não fecharem. A chuva municipal dos 12 ciclos de 2026 foi recalculada por outra consulta, com resultado igual.
- O cruzamento mostra **associação, não causa**.

### Janelas de contexto (planejado em 22/11/2026)

A chuva ou a falta de água de hoje não explica os ovos do ciclo atual. Os ovos vêm de fêmeas que se desenvolveram semanas antes, então o contexto passa a ter três janelas, contadas a partir da instalação do ciclo:

| Janela | Período | O que representa |
|---|---|---|
| Exposição | Instalação até a coleta | Condições durante a postura. É a janela já publicada na O19 |
| Recente | 14 dias antes da instalação | Criadouros e larvas que podem ter originado as fêmeas |
| Anterior | 15 a 28 dias antes da instalação | Efeito mais lento do acúmulo de água |

- As janelas são fixadas antes de olhar o resultado. Janelas livres ficam fora, para evitar achar padrão por acaso.
- Os prazos biológicos ainda devem ser confirmados na literatura e com a GEVACZ.
- A janela não é filtro global: ela muda o contexto, e não o IDO. Ovitrampas e Visão geral mostram as três lado a lado, e só o painel de Relações (O49) tem seletor.
- A associação deve descontar a sazonalidade e continua sem provar causa.
- O abastecimento só terá 2026, cerca de 12 ciclos: pode ser exibido, mas não sustenta conclusão sobre defasagem.

### Publicação automática

A O20 colocou indicadores e contexto no contrato dos motores, como a etapa `ovitrampas_gold`. Palhetas, territórios e contexto são publicados **numa única transação**: se qualquer validação falhar, os dados anteriores continuam no ar.

- O deployment `ovitrampas-gold/horaria-ovitrampas` roda no minuto 20 de cada hora.
- Ele só publica se, desde a última publicação, mudaram chuva, clima, abastecimento, leituras, visitas, locais ou instalações de EDL. Caso contrário, termina como `sem_mudancas`.
- Ele cede a vez à rodada diária e não altera as filas de importação. Uma falha aqui não derruba um bloco de coleta.
- A execução aparece em Administração → Processamento como “Indicadores de ovitrampas”.
- A etapa roda sempre no Postgres, mesmo com o PySpark ligado, porque são cerca de 150 mil palhetas e a publicação leva cerca de 10 segundos.
- A versão do código fica gravada na imagem, então recriar os workers não interrompe a publicação.
- Correção ou mudança de local é detectada na rodada seguinte. A publicação compara o conteúdo e sobe `vig.ciclo.versao_publicada` só nos ciclos que mudaram. Republicar sem mudança não altera a versão.
- Primeira publicação automática: `vig.processamento.id = 281`, versão `64496ee`, com os mesmos totais da publicação manual.

## 6. Fluxo do ciclo

```text
planejado → em campo → em coleta → no laboratório → em conferência
          → fechado por DS → publicado → reaberto com motivo → nova versão
```

**Ao fechar um ciclo:**

1. Validar pendências, datas, duplicidades e desfecho de todas as palhetas.
2. Congelar a versão e registrar quem fechou.
3. Enfileirar o fluxo `ciclo-fechado` no Prefect.
4. Exportar a versão para Parquet no RustFS.
5. Calcular IPO, IDO, IDV, cobertura e perdas.
6. Agregar por hexágono, bairro, DS e município.
7. Cruzar chuva, temperatura e abastecimento entre instalação e coleta.
8. Calcular a exposição às EDLs ativas na data.
9. Validar os totais e publicar de forma atômica.
10. Registrar a qualidade, invalidar o cache e avisar os responsáveis.

O processamento é idempotente por `ciclo + versão`. Uma recuperação tardia reabre o ciclo e gera nova versão.

## 7. Hexágono e distrito

Dos 401 hexágonos de Recife, 300 ficam em um único DS e 101 cruzam limites. O distrito **não** é a soma dos hexágonos.

**Fonte das divisões:** os shapefiles da GEVACZ, com 8 distritos e 94 bairros. O original fica no RustFS, e cada registro aponta para a ingestão e a feição de origem. O modelo guarda o código IBGE, para receber outros municípios depois. Hoje, a carga cobre só Recife.

As geometrias são recortadas pelo limite municipal usado nos hexágonos. Os polígonos da GEVACZ deixam **1,04 km² (0,48%)** desse limite sem distrito, afetando parcialmente 79 hexágonos. Nesses casos, as frações usam só a parte coberta e somam 1.

Para recarregar, com a pasta dos shapefiles montada em `/dados`:

```bash
docker compose run --rm --no-deps -v "<pasta>:/dados:ro" worker-ingest python -m aedes.territorio /dados
```

A carga é idempotente e reaproveita o original quando o conteúdo não mudou. `ref.microarea` será preenchida pelo ETL das planilhas.

| Dado | Agregação por distrito |
|---|---|
| Ovitrampas | Distrito do cadastro |
| EDLs | Distrito do local |
| Chuva e temperatura | Média ponderada pela fração de área |
| Abastecimento | Economias × fração da área no DS |
| InfoDengue | Não existe por distrito. Mostrar o valor municipal identificado |

### Relação com bairros

A O44 criou `ref.hexagono_bairro` e `ref.area_bairro`. O distrito é obtido do bairro, então bairro e distrito sempre se encaixam.

| Relação | Unidades | Ligações | Em mais de um bairro |
|---|---:|---:|---:|
| Hexágono → bairro | 401 hexágonos, 94 bairros | 847 | 221 |
| Área da Compesa → bairro | 286 áreas, 93 bairros | 686 | 147 |

- As frações somam 1 por hexágono e por área. Elas usam a parte coberta pelos bairros.
- A soma dos bairros reproduz a fração de cada hexágono em `ref.hexagono_distrito`.
- As **634.007 economias** de Recife fecham em área, bairro, distrito e município. Cada área entra por economias × fração no município × fração no bairro.
- A área `TBLD09` não toca nenhum bairro, por 19 m, e usa o mais próximo. A regra aceita até 250 m e registra a origem como `proximo`.
- O bairro **PAU FERRO** (DS VII, 0.79 km²) não tem área da Compesa e deve aparecer como “sem dado”, nunca como zero.
- As relações são refeitas ao recarregar o território e ao atualizar as áreas da Compesa.
- Os painéis usam `ref.bairro.nome_exibicao`, com acentos. O nome da fonte, em maiúsculas e sem acento, continua intacto e segue como chave do ETL.

### Dados por distrito e bairro

A O45 criou `GET /api/v1/unidades/{chuva|temperatura|abastecimento}/{data}`, com `nivel=distrito|bairro`, `dias=7|15|30` e `distrito=<id>` para abrir os bairros de um distrito. As geometrias estão em `/geo/distritos.json` e `/geo/bairros.json`.

- Chuva e temperatura são ponderadas pela área do hexágono dentro da unidade. Abastecimento é ponderado pelas economias.
- Cada nível soma valores e pesos antes de dividir, sem média de médias.
- A unidade só recebe valor com pelo menos 70% do peso coberto. Abaixo disso, aparece como sem dado, com a cobertura informada.
- A resposta traz todas as unidades, inclusive as sem dado, além do valor do município, da fonte e do status.
- **Conferência:** recalculei 94 bairros e 8 distritos a partir dos hexágonos e das áreas, em 3 janelas de chuva e temperatura e 2 de abastecimento. A maior diferença foi 0,094, compatível com o arredondamento para uma casa.
- Pau Ferro não tem área da Compesa e fica sem dado de abastecimento.

## 8. Tarefas

### Fase 0. Regras

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O01 | Documentar plano e tarefas | `docs/planejamento-ovitrampas` | Concluída: plano e situação atual na `main` |
| O02 | Validar as regras | `docs/regras-gevacz` | Concluída: respostas e pontos adiados na seção 10 |
| O03 | Registrar as decisões de dados | `docs/regras-gevacz` | Concluída junto com a O02, em `decisoes-dados.md` (D18) |

### Fase 1. Estrutura versionada

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O04 | Criar distritos, bairros, microáreas e relação com hexágonos | `feat/territorio-distritos` | Concluída: 8 DS, 94 bairros e 401 hexágonos com frações que somam 1 |
| O05 | Versionar o cadastro `vig` | `feat/cadastro-ovitrampas` | Concluída: estrutura final na migração 036 e schema provisório preservado |
| O06 | Criar pessoas com matrícula e nome | `feat/pessoas-matricula` | Concluída: estrutura na migração 037 e normalizador testado. Nomes entram pelo ETL |
| O07 | Criar ciclos e calendários | `feat/ciclos-calendario` | Concluída: 72 ciclos de 2024 a 2026, contínuos, com a origem de cada data |
| O08 | Criar palheta, visita e leitura | `feat/modelo-palheta` | Concluída: migração 039, sem duplicidade, com leituras versionadas e regra de examinada testada |
| O09 | Criar o modelo de EDL | `feat/modelo-edl` | Concluída: migração 040; a operação por ponto estratégico e o histórico de visitas/eventos foram acrescentados na migração 048 |
| O38 | Criar locais versionados de ovitrampas e EDLs | `feat/cadastro-ovitrampas` | Concluída junto com a O05: correção e mudança de local testadas, sem perder versões |
| O39 | Criar a estrutura de procedência e processamento | `feat/procedencia` | Concluída: migração 041, com rastreio do registro final até arquivo, linha, regra e execução |

### Fase 2. Importação do histórico

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O40 | **Subir os arquivos históricos da GEVACZ para o object storage** | `feat/gevacz-bronze` | Concluída: 961 arquivos e 709 conteúdos únicos, em área privada, com manifesto, hash e releitura |
| O10 | Implementar leitores e normalização de IDs e coordenadas | `feat/gevacz-leitores` | Concluída: leem do RustFS e reproduzem 2.871 armadilhas, 3.149 códigos, 143.373 contagens e 2.871 posições em simulação |
| O11 | Implementar a correção de datas | `feat/gevacz-datas` | Concluída: 144.385 datas tratadas em simulação, 99,87% utilizáveis e original preservado |
| O12 | Implementar o mapeamento de status | `feat/gevacz-status` | Concluída: 152.515 registros com destino, 143.375 leituras guardadas, 138.675 nos indicadores e nenhuma pendência |
| O13 | Criar a simulação de importação | `feat/gevacz-simulacao` | Concluída: relatório completo, 11 verificações aprovadas e nada gravado nas tabelas finais |
| O14 | Conciliar com os consolidados | `analise/gevacz-conciliacao` | Concluída: 1.239 das 1.243 diferenças com causa provável, das quais 1.159 vêm da decisão sobre recuperadas |
| O41 | Orquestrar o ETL completo no Prefect | `feat/gevacz-etl` | Concluída: `gevacz-etl/manual` ensaia e desfaz por padrão, repete sem duplicar e preserva decisões manuais |
| O15 | **Carregar as leituras pelo ETL, com autorização** | `feat/gevacz-carga` | Concluída: Prefect `gevacz-etl/manual`, processamento 207 em `sucesso`, 143.375 leituras guardadas, 138.675 nos indicadores, 723 pessoas, zero pendências e procedência na versão `11d84f5`; backup restaurado e conferido antes da carga |
| O16 | Importar as EDLs | `feat/gevacz-edls` | Concluída: processamento 221 em `sucesso`, 379 pontos, 1.430 EDLs, 358 ligados ao shapefile, 367 com posição e 21 ligações a conferir. Pontos com quantidade agregada de referência, sem criar unidades artificiais nem inventar datas |

### Fase 3. Processamento

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O17 | Calcular os indicadores por palheta e território | `feat/ovt-gold` | Concluída: processamento 230, 152.515 palhetas publicadas, 138.675 no denominador e todas iguais às planilhas |
| O18 | Agregar por hexágono, bairro, DS e município | `feat/ovt-territorio` | Concluída: processamento 251, totais fechados nos 60 ciclos em todos os níveis |
| O19 | Cruzar clima, abastecimento e EDLs no período de exposição | `feat/ovt-contexto` | Concluída: processamento 266, lacunas identificadas e sem estimativa. Republicar após a carga histórica |
| O20 | Integrar a etapa aos motores | `feat/ovt-motor` | Concluída: etapa `ovitrampas_gold`, publicação atômica e republicação automática quando os dados mudam |
| O52 | Calcular as janelas de contexto antes da instalação | `feat/ovt-janelas-contexto` | Concluída sob demanda pela API de unidades, sem nova tabela no gold. Publicar no gold fica para quando o painel de Relações precisar da série completa. Prazos biológicos ainda a confirmar |
| O42 | Reprocessar os ciclos afetados por correção de local | `feat/ovt-reprocessamento` | Concluída: correção move o histórico, mudança preserva o passado e só os ciclos alterados sobem de versão, com testes de ponta a ponta |

### Fase 4. Painéis

Decisões, motivos e critério de pronto estão no [racional de análise e visualização](racional-dashboards.md).

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O44 | Relacionar hexágonos e áreas da Compesa a bairros e distritos | `feat/relacao-bairros` | Concluída: 401 hexágonos e 286 áreas ligados, frações somam 1 e 634.007 economias fecham entre os níveis |
| O45 | Servir chuva, temperatura e abastecimento por distrito e bairro | `feat/api-unidade-territorial` | Concluída: API por distrito e bairro, conferida com hexágonos e áreas, com diferença máxima de 0,094 |
| O46 | Definir tokens, paletas, escalas e componentes de KPI | `feat/sistema-visual` | Concluída: 36 regras medidas em contraste, daltonismo e cinza, classes fixas do IDO e componente de KPI |
| O21 | Criar o seletor de visual: Hexágonos ou Distritos e bairros | `feat/filtro-territorial` | Concluída: vale em Chuva, Temperatura e Abastecimento, com detalhe do distrito para bairro, e mantém a escolha ao recarregar. Testada no navegador, em celular e nos dois temas |
| O47 | Criar as camadas opcionais de ovitrampas e EDLs | `feat/camadas-pontos` | Concluída: 2.871 ovitrampas e 367 EDLs, desligadas ao abrir, com forma distinta, agrupamento, área de ação e sem endereço, nome do local, morador ou agente. **A posição exata precisa ficar atrás de login antes de qualquer publicação (O26)** |
| O22 | Transformar a Visão Geral em vigilância entomológica | `feat/visao-entomologica` | Concluída: conclusão do ciclo, KPIs, mapa nos dois visuais, prioridades, evolução, distritos, perdas e ação. Falta o teste dos 5 segundos com pessoa externa (O50) |
| O23 | Criar o mapa de ovitrampas | `feat/mapa-ovitrampas` | Concluída: aba Ovitrampas com ciclo, 4 indicadores, mapa, pontos, ranking, série e mapa de calor, com “sem armadilha” separado de zero |
| O24 | Criar o painel de operação | `feat/painel-operacao` | Concluída: ciclos sem leitura, tempos por etapa e distrito, perdas e evolução. Datas de fluxo existem só em 2026 |
| O25 | Criar o painel de EDLs | `feat/painel-edl` | Concluída: locais, densidade, proximidade das ovitrampas e prioridades sem EDL. Manutenção aparece como sem registro até haver visitas |
| O48 | Revisar os painéis atuais pelo racional | `feat/revisao-paineis` | Chuva, Temperatura, Abastecimento e InfoDengue passam no critério de pronto |
| O54 | Separar as visões em Malha hexagonal, Distritos e Bairros | `feat/visoes-territoriais` | Concluída: vale em Chuva, Temperatura, Abastecimento, Visão geral, Ovitrampas e EDLs, com distrito abrindo seus bairros |
| O55 | Abrir o detalhe do bairro na linha do mapa de calor | `fix/calor-detalhe` | Concluída: a evolução abre na própria linha, sem alterar mapa, ranking nem rolagem |
| O56 | Revisar títulos e textos | `fix/titulos-paineis` | Concluída: inventário no racional, títulos afirmam achados e não afirmam causa |
| O57 | Dar leitura própria ao painel de EDLs | `feat/edl-alcance` | Pontos, alcance, categoria e IDO alto fora do raio, sem seletor de ciclo |
| O58 | Trazer os gráficos úteis do `cesar-aedes-bi` | `feat/graficos-proximidade` | Concluída: mediana de ovos perto × longe, com quartis, e leituras válidas e ausentes. Matriz distrito × ciclo e série de uma OVT ficam para depois |
| O59 | Localizar os 12 pontos de EDL sem posição | `fix/edl-locais` | Candidatos aprovados e gravados com backup |
| O60 | Validar a cobertura da rede com a GEVACZ | `analise/cobertura-rede` | Lacunas explicadas e avisadas no painel |
| O61 | Revisar o critério de elevação sustentada | `fix/criterio-elevacao` | Picos não elevam a própria base, com efeito aceito pela GEVACZ |
| O53 | Mostrar as três janelas de contexto em Ovitrampas e Visão geral | `feat/contexto-janelas` | Concluída: bloco lado a lado segue ciclo e território e não afirma causa. Comparação com o normal da época adiada, pois há só 3 anos de dados |
| O49 | Criar o painel de relações | `feat/painel-relacoes` | Estudo interno em andamento, em `metodologia-relacoes.md`. O app mostra só que o tema está em estudo |
| O50 | Fechar a auditoria de acessibilidade e o teste dos 5 segundos | `chore/auditoria-paineis` | Todos os painéis passam, com resultado registrado no racional |
| O51 | Avaliar casos abertos por bairro | `analise/casos-bairro` | **Adiada em 22/11/2026**, porque a base demora a ser atualizada. Detalhes em `plano-proximas-etapas.md`. Uso agregado, sem dados pessoais, decidido e documentado |

### Fase 5. Operação no web app

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O62 | Conferir o modelo contra a Ficha OVT e a Ficha de Recuperação | `analise/modelo-fichas` | Concluída: mapa no guia operacional. Falta criar o nº de ordem da ficha |
| O66 | Registrar os ciclos de manutenção das EDLs | `feat/edl-manutencao` | Concluída sem prazo obrigatório (decisão de 22/11/2026): visita registrada quando ocorrer, com água e tela, offline, e alerta de última visita por local. Regra de ciclo pode entrar depois |
| O65 | Criar o modo de demonstração da operação | `feat/operacao-demo` | Concluída como demonstração: ciclos, ficha impressa, campo offline, laboratório, conferência, pendências, fechamento e reabertura. A versão real das O28 a O34, O63 e O64 depende de login e LGPD |
| O26 | (Adiada: perfis a definir) Implementar o acesso | `feat/acesso-operacional` | Área operacional com login, gestor abre e fecha ciclos, painéis sem dados pessoais. Outros perfis ficam para depois |
| O27 | Criar a auditoria de eventos | `feat/auditoria-eventos` | Toda alteração registra autor, antes e depois |
| O28 | Abrir e administrar ciclos | `feat/ciclos-admin` | Abertura gera as palhetas das armadilhas ativas dos 8 DS e imprime a Ficha OVT no layout atual |
| O29 | Registrar instalação, coleta, visita e recuperação | `feat/ciclo-campo` | Funciona no celular e cobre a Ficha OVT, a Ficha de Recuperação e as alterações de endereço. Vem depois do laboratório |
| O63 | Criar o aplicativo de campo leve e instalável | `feat/campo-pwa` | Abre sem internet e cumpre as metas em 3G lento e celular simples |
| O64 | Criar a fila offline e a sincronização | `feat/campo-offline` | Queda de rede, reenvio, duplicidade e conflito testados, sem perda de registro |
| O30 | Criar remessas em lote e registrar leituras do laboratório | `feat/ciclo-laboratorio` | Tabelas de remessa criadas, com lançamento em lote e alerta de valor atípico |
| O31 | Criar a aprovação e devolver leituras | `feat/ciclo-aprovacao` | Gestor confere antes de fechar, com motivo obrigatório na devolução. Aprovação por outra pessoa fica para quando houver mais perfis |
| O32 | Fechar e publicar o ciclo | `feat/ciclo-fechamento` | Fluxo completo da seção 6, testado e idempotente |
| O33 | Reabrir com nova versão | `feat/ciclo-reabertura` | Versão anterior preservada e painéis atualizados |
| O34 | Criar a tela de pendências de cadastro | `feat/pendencias-cadastro` | Pendências do ETL podem ser resolvidas no app e viram decisões manuais |
| O43 | Atualizar endereço e coordenadas no app | `feat/locais-edicao` | Usuário escolhe correção ou mudança de local, informa motivo e consulta o histórico |

### Fase 6. Implantação

| ID | Tarefa | Branch | Pronto quando |
|---|---|---|---|
| O35 | Implantar nos 8 DS, com a planilha em paralelo por 2 ou 3 ciclos | `chore/implantacao-ds` | Resultado de cada DS confere com a planilha paralela |
| O36 | Encerrar a planilha paralela | `chore/encerra-planilha` | Gestor aprova a troca e todos os DS operam só no app |
| O37 | Fechar guia operacional e treinamento | `docs/guia-ovitrampas` | Guia por papel publicado |

## 9. Ordem de execução

A ordem vigente, com as tarefas O52 a O62, está em [`plano-proximas-etapas.md`](plano-proximas-etapas.md).

1. **O01 a O03:** documentação e regras.
2. **O04 a O09, O38 e O39:** estrutura versionada, locais e procedência.
3. **O40:** originais no object storage.
4. **O10 a O14 e O41:** ETL automático, simulado e conciliado.
5. **O15 e O16:** somente com autorização.
6. **O17 a O20 e O42:** processamento.
7. **O44 a O46 e O21:** base visual e seletor territorial, que não dependem da carga de leituras.
8. **O47, O22 a O25, O48, O52, O53 e O49 a O51:** painéis, com as janelas de contexto antes do painel de relações.
9. **O26, O27 e O28:** login do gestor, auditoria, abertura do ciclo e ficha impressa.
10. **O30 a O33:** laboratório, conferência, fechamento e reabertura. Vêm antes do campo porque a maior dor relatada pela GEVACZ é contar, anotar e digitar.
11. **O29, O34 e O43:** campo no celular, pendências e endereços.
12. **O35 a O37:** implantação nos 8 DS, com planilha paralela.

## 10. Regras validadas

| Tema | Decisão |
|---|---|
| `QT` | Quarteirão |
| `REC-*` | Recuperada |
| `E` | A ovitrampa foi extraviada |
| Calendários de 2024 e 2025 | Não há no momento. Valem as regras de ajuste por ciclo |
| IPO, IDO e IDV | Fórmulas do Ministério da Saúde, na seção 4 |
| EDLs | A planilha informa **1.431** como quantidade agregada de referência para 379 pontos |
| Histórico de EDLs | O histórico operacional será registrado por ponto em visitas e eventos; ativação e outras datas não confirmadas ficam vazias |
| `MGR5012` e `MGR5013` | Resolvidas pelo dígito corrigido e pelo shapefile |
| Mudança de local no histórico | Sem registro de mudança, cada ovitrampa tem uma instalação. Mudanças passam a ser registradas pela O43 |
| Aprovação de leituras | Adiada para os fluxos de perfis e login |
| Fechamento e reabertura de ciclo | Adiados para os fluxos de perfis e login |

**Ainda sem resposta, sem bloquear a estrutura:** o significado dos tipos de imóvel O, C e R, que fica guardado como veio, e se o campo terá celular e internet.

## 11. Decisões pendentes

| Decisão | Recomendação | Quando |
|---|---|---|
| Acesso à área operacional | Painel agregado aberto e área operacional com login | Antes da O26 |
| Tratamento de dados pessoais | Validar com a Prefeitura (LGPD) | Antes da O26 |
| Quem aprova leituras | Decidido em 22/11/2026: o gestor confere nesta primeira versão | O31 |
| Quem abre, fecha e reabre ciclos | Decidido em 22/11/2026: perfil gestor | O26 a O33 |
| Implantação | Decidido em 22/11/2026: todos os DS juntos, sem piloto em um DS | O35 |
| Destino dos registros do app | Decidido em 22/11/2026: após o login, fechar o ciclo publica em `vig` e `gold`, com planilha em paralelo nos primeiros 2 ou 3 ciclos | O26, O32 e O35 |
| Publicação do ciclo | Parcial por DS, consolidado com os 8 fechados | Antes da O32 |
| Uso em campo | Decidido em 22/11/2026: web instalável, leve e com funcionamento offline obrigatório | O63 e O64 |
| Autorização da carga histórica | Somente após a conciliação | Na O15 |

## 12. Decisões e pontos em aberto

Os pontos em aberto não bloqueiam a carga. As regras atuais valem até uma nova decisão, e cada mudança deve ser registrada aqui e em `decisoes-dados.md`.

### Decisão: palhetas recuperadas fora dos indicadores

**Decisão de Jader Santos, em 21/11/2026:** palhetas recuperadas **não entram em IPO, IDO e IDV**, mesmo que os resumos da GEVACZ as considerem.

**Motivo:** elas ficaram fora do período correto de coleta e sem manutenção. A data e a contagem podem distorcer o resultado para qualquer lado.

| Ano | IDO sem recuperadas (oficial no projeto) | IDO com recuperadas, critério dos resumos |
|---|---:|---:|
| 2024 | **201,16** | 201,68 |
| 2025 | **234,21** | 234,85 |
| 2026, ciclos 1 a 12 | **202,69** | 203,96 |

- As 4.700 leituras ficam guardadas com a marca `recuperada`.
- Os painéis devem informar quantas ficaram fora em cada ciclo.
- Por bairro e ciclo, 1.159 células diferem do consolidado só por essa decisão, com diferença mediana de 6,1 no IDO.

### Recomendação: substituir a palheta recuperada, sem contagem

**Decisão de 22/11/2026, a levar à GEVACZ.** O sistema recomenda substituir a palheta recuperada sem contar. A opção “Enviar para contagem” continua disponível, porque é a rotina atual, e essa contagem fica no ciclo de origem e fora dos índices.

| Medida | Normal (138.675) | Recuperada (4.700) |
|---|---:|---:|
| Mediana de ovos | 142 | 145 |
| Média de ovos | 211,7 | 234,9 |
| Percentil 90 | 470 | 541 |

- 2.615 recuperadas (56%) foram coletadas mais de 14 dias depois da data prevista.
- Incluí-las muda o IDO do ciclo em 0,68% na média e em no máximo 2,98%.
- São cerca de 78 palhetas por ciclo no laboratório.
- Contar no ciclo atual foi descartado, porque mistura ovos de dois períodos.

A tela de Ovitrampas tem a opção **Incluir recuperadas**, para comparar. Ela é um cenário: o padrão continua sem recuperadas (D20), e a classificação de prioridade não muda.

### Decisão: nomes diferentes na mesma matrícula

**Decisão de Jader Santos, em 21/11/2026:** registrar pela **matrícula e pelo nome da primeira ocorrência**. Os ajustes necessários serão feitos depois. São 72 grafias, e todas continuam ligadas à pessoa e consultáveis.

### Outros pontos

| Ponto | Situação atual | Quem pode resolver |
|---|---|---|
| Planilhas dos ciclos 13 a 20 de 2026 | Coleta prevista já passou e não há leituras no sistema | GEVACZ |
| Espera de 12 a 13 dias entre apoio e laboratório nos DS III, IV e VII, contra 0 nos DS I, VI e VIII, no ciclo 12 | Confirmar se é rotina de entrega ou forma de registro | GEVACZ |
| Alto José do Pinho e Monteiro: prioritários no ciclo 12 e sem EDL | Avaliar inclusão na estratégia | GEVACZ |
| Visitas de manutenção das EDLs | Nenhuma registrada. O painel não pode indicar atraso | GEVACZ |
| Critério de elevação sustentada (D26) | Em uso para priorizar bairros | GEVACZ |
| Consolidados desatualizados ou com erro | As linhas prevalecem. Ibura III, ciclo 1 de 2024, vale 348,59, e não 142,40 | GEVACZ |
| Data somada como ovos em Brasília e Várzea Barreiras | Resumos da GEVACZ estão inflados nesses ciclos | GEVACZ |
| 163 datas estimadas | Usadas com confiança baixa e original guardado | Conferência por amostra |
| 21 recuperadas muito tardias | Mantêm a data digitada | GEVACZ |
| 1.010 recuperadas sem contagem | Fora do denominador, em perdas | GEVACZ |
| Hexágonos com menos de 3 palhetas examinadas (11,4% das linhas) | Publicados. Definir aviso ou mínimo nos painéis | Projeto e GEVACZ |
| 109 grafias sem matrícula válida | Cadastradas pelo nome, sem bloquear leituras. Prioridade: matrículas dos 11 técnicos | GEVACZ |
| 72 grafias com nome diferente na mesma matrícula | Registradas pela matrícula e primeira ocorrência | Ajuste posterior |
| EDLs: 1 unidade a menos no DS VII, categorias do resumo sem fechar nos DS IV e VIII | A aba prevalece, e o resumo fica como referência | GEVACZ |
| EDLs: 21 ligações a conferir, 12 pontos sem posição e 16 feições sem linha ativa | Listados em `edl_conciliacao_pontos.csv` | GEVACZ |
| 8 bairros do DS IV sem ovitrampa | Aparecem como “sem armadilha” | GEVACZ |
| Tipos de imóvel O, C e R | Guardados como vieram | GEVACZ |
| Celular e internet em campo | Definir antes da O29 | GEVACZ |
