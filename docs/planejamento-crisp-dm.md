# Planejamento CRISP-DM

Organização do Aedes BI nas seis fases do CRISP-DM, em 30/11/2026. O projeto não treina modelo preditivo. A fase de modelagem reúne indicadores, interpolação, critério de prioridade e estudos de relação.

## 1. Entendimento do negócio

- **Problema:** os dados da vigilância do *Aedes* em Recife estavam em planilhas, shapefiles e sites de órgãos diferentes.
- **Usuários:** gestão, analistas, supervisores, apoio, laboratório e agentes.
- **Perguntas:** onde a infestação sobe, onde agir no ciclo e como está a coleta.
- **Critérios de sucesso:** origem rastreável de cada número, atualização diária sem ação manual e indicadores que fecham entre bairro, distrito e município.
- **Situação:** concluída. As metas dos indicadores ainda dependem da GEVACZ.

## 2. Entendimento dos dados

- **GEVACZ:** 961 arquivos, com 709 conteúdos diferentes.
- **APIs:** APAC, Open-Meteo, Compesa, InfoDengue e IBGE.
- **Achados:** códigos antigos, datas e coordenadas incorretas; sensor de chuva com falha; Compesa só com calendário programado; InfoDengue altera semanas anteriores; zika termina na semana 7 de 2024 para Recife.
- **Situação:** concluída para Recife.

## 3. Preparação dos dados

- **GEVACZ:** leitura, normalização, posição pelo shapefile, ensaio e carga. São 29.293 correções registradas com regra e confiança.
- **APIs:** Bronze, Silver com versões e Gold validada.
- **Chuva:** controle de qualidade por comparação entre estações.
- **Situação:** concluída e automatizada.

## 4. Modelagem

| Técnica | Uso | Motivo |
|---|---|---|
| Indicadores IPO, IDO e IDV | Positividade e densidade de ovos | Diretrizes do Ministério da Saúde |
| Interpolação por distância (IDW) | Chuva por hexágono | Poucas estações para cobrir a cidade |
| Critério de prioridade | Bairro 25% acima da própria média em dois ciclos | Reduzir alarme isolado |
| Correlação de Spearman | Chuva, temperatura e água com ovos | Estudo exploratório |
| Diferença no mesmo bairro e ciclo | Proximidade de EDL e ovos | Estudo exploratório |

- **Situação:** concluída para os indicadores e o critério. Os estudos de relação são exploratórios. Modelo preditivo não foi feito.

## 5. Avaliação

| Item | Resultado |
|---|---|
| Total de ovos igual ao rodapé das planilhas | 4.049 de 4.059 (99,75%) |
| Interpolação, ocultando cada estação | Erro absoluto médio de 1,50 mm em 9.446 pares; 6,44 mm nos 1.101 pares com 10 mm ou mais |
| Critério de prioridade, em 3.179 combinações de bairro e ciclo | Marca 6,7%, e 51,9% seguem altos no ciclo seguinte, contra 29,4% sem filtro |
| Temperatura, 30 dias antes, com IDO e IDV | r = −0,24 (−0,33 a −0,14) |
| Chuva, 30 dias antes, com IDO e IDV | r = 0,19 (0,07 a 0,30) |
| Mesma análise, retirando também o efeito do ciclo | Sem relação relevante (módulo de r até 0,05) |
| Proximidade de EDL | Intervalos incluem zero; não mede eficácia |
| Postgres e PySpark | Mesmo resultado em 402.203 linhas |

- **Situação:** parcial. O critério e os prazos precisam ser validados com a GEVACZ. Relação não prova causa, e nenhum aviso do sistema usa esses estudos.

## 6. Implantação

- **Entregas:** painéis, aplicativo de campo, rodada diária e documentação.
- **Execução:** Docker Compose, com Prefect na orquestração.
- **Monitoramento:** 13 verificações diárias de qualidade.
- **Situação:** no ar em demonstração. Faltam perfis fixos, revisão de LGPD e publicação da operação nos dados oficiais.

## Próxima volta do ciclo

1. Validar critério e prazos com a GEVACZ.
2. Importar os ciclos de 2026 sem contagem.
3. Repetir os estudos a cada ano novo de dados.
4. Avaliar modelo preditivo, com separação temporal entre treino e teste.
5. Expandir para Pernambuco.
