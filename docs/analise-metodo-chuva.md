# Comparação exploratória dos métodos de chuva

Análise em 21/11/2026, sem publicação. A amostra disponível cobre **Recife**, não as regiões de Pernambuco. Olinda compartilha estações da rede de Recife, mas não havia alvos elegíveis dentro do seu limite; Petrolina também não teve pares elegíveis. Não é possível estimar erro regional nem validar o comportamento acima de 8 km com estes dados.

## Método

Para cada estação automática elegível e dia, oculta-se a leitura da estação alvo e estima-se a chuva com até quatro estações aprovadas da rede municipal a até 20 km, por IDW de potência 2 e distância mínima de 50 m. Comparam-se as estimativas com a leitura aprovada da estação omitida. Consideram-se dias com pelo menos cinco estações aprovadas **antes** da omissão e apenas pares que também têm chuva do ponto climático mais próximo. O modelo é o Open-Meteo já armazenado; seus pontos não são necessariamente coincidentes com as estações.

No corte fixo usa-se IDW até o raio e modelo além dele. Na transição gradual, o peso do IDW cai linearmente de 100% na metade do raio a zero no raio; fora dele usa-se o modelo. Onde não há estação em 20 km, usa-se o modelo. As mesmas observações são usadas para comparar todas as opções. O indicador é erro absoluto médio (MAE), em mm/dia, com peso igual por estação-dia; não equivale a erro por hexágono ou por área. O IDW de referência usa até 20 km após omitir a estação, e não reproduz a superfície publicada no ponto original.

O QC e a seleção das estações já haviam sido calculados com o histórico completo: a omissão ocorre somente na interpolação. Há dependência entre dias e entre estações, portanto o número de pares não é uma contagem de amostras independentes. Não se mediu a incerteza estatística. A disponibilidade simultânea de modelo e estações pode enviesar a amostra.

Período: 01/02/2024 a 20/11/2026; 9.746 pares, 16 estações de Recife.

| Método | Todos | Chuva observada ≥10 mm (1.118 pares) | ≥20 mm (550 pares) |
|---|---:|---:|---:|
| IDW até 20 km | 1,480 | 6,407 | 8,363 |
| Modelo | 4,651 | 20,089 | 31,803 |
| Corte fixo 6 km | 1,458 | 6,268 | 8,025 |
| Transição 3–6 km | 1,588 | 6,630 | 8,743 |
| Corte fixo 8 km | 1,480 | 6,407 | 8,363 |
| Transição 4–8 km | 1,487 | 6,340 | 8,255 |
| Corte fixo 10 km | 1,480 | 6,407 | 8,363 |
| Transição 5–10 km | 1,470 | 6,337 | 8,259 |

| Distância à estação restante mais próxima | Pares | Estações alvo | IDW | Modelo | Fixo 6 | Gradual 6 | Fixo 8/10 | Gradual 8 | Gradual 10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0–2 km | 5.895 | 11 | 1,109 | 4,387 | 1,109 | 1,109 | 1,109 | 1,109 | 1,109 |
| 2–4 km | 2.684 | 11 | 1,936 | 5,462 | 1,936 | 1,979 | 1,936 | 1,936 | 1,936 |
| 4–6 km | 954 | 6 | 1,571 | 4,021 | 1,571 | 2,775 | 1,571 | 1,869 | 1,606 |
| 6–8 km | 213 | 3 | 5,607 | 4,592 | 4,592 | 4,592 | 5,607 | 4,561 | 4,977 |

Na faixa de 6–8 km há apenas 28 pares com chuva ≥10 mm, de três estações: MAE de 19,391 mm para IDW, 13,842 para modelo e corte fixo 6 km, 13,491 para transição 4–8 km e 15,874 para transição 5–10 km. Essas diferenças não bastam para extrapolar a outras regiões.

## Interpretação e próximo passo

O corte fixo de 6 km é o candidato exploratório com menor MAE global e nos dois cortes de chuva forte em Recife. A diferença global em relação ao IDW é pequena e concentrada em apenas três estações; não demonstra que 6 km seja ótimo nem seguro no estado. A transição 3–6 km piora o erro entre 4 e 6 km. Os cortes de 8 e 10 km não foram realmente diferenciados nesta amostra, pois não houve pares acima de 8 km.

**Atualização:** a validação regional abaixo contradiz a sugestão inicial de adotar o corte fixo de 6 km no estado. Não aprovar esse corte com base apenas em Recife.

Para reproduzir com os dados locais, execute `docker compose exec -T worker-transform python - < scripts/analisar_metodo_chuva.py`. O script usa transação somente leitura e informa uma impressão digital da superfície de Recife para comparação antes e depois. Os resultados dependem do conteúdo atual do banco.

## Amostra regional adicional

Em 21/11/2026, uma exportação temporária da APAC de 01/10/2025 a 31/10/2026 foi usada sem importação ao banco. O arquivo Open-Meteo ECMWF IFS foi consultado nos pontos das estações para 01/01 a 31/10/2026. Os dados agregados e os códigos das estações estão em `resultados-validacao-chuva-regional.json`.

SHA-256 do XLSX obtido: `49c3a1c424f3b6f20cb3fbd68bef42116e1baa12ae1e9801fcd9517d93cd31d8`. O arquivo de entrada permanece temporariamente em `/tmp/aedes-apac-validacao-regional.xlsx` e não faz parte do Git.

Aplicou-se o QC existente separadamente a cada mesorregião, em vez de por município, usando todo o período exportado; esta adaptação exploratória ainda não é o QC regional de produção. Estações convencionais, reprovadas ou com alerta de viés foram excluídas. Entre as que tinham pelo menos 90 dias aprovados em 2026, selecionaram-se até seis por mesorregião, distribuídas pelo ordenamento da distância à estação aprovada mais próxima. Foram obtidas 22 estações de quatro mesorregiões; São Francisco não teve estação elegível selecionada. Os dias incluem até 31/10/2026, com chuva observada e modelada simultaneamente.

Após ocultar a estação alvo em cada dia, o IDW usa até quatro estações aprovadas em até 20 km, independentemente do município ou da mesorregião, e recorre ao modelo quando nenhuma estiver disponível. A validação não exige cinco estações por dia, portanto não replica integralmente o motor publicado. Distâncias referem-se à estação aprovada restante mais próxima no dia. Seleção, QC e interpolação não são independentes; o resultado mede erros nas estações escolhidas, não garante representatividade de todos os hexágonos ou das estações ausentes. O Sertão tem apenas quatro alvos e seis pares de chuva ≥10 mm; não há base para conclusão robusta ali. O modelo em ponto de estação também pode diferir do ponto representativo que uma implementação estadual adotaria.

| Região | Pares | Estações | IDW até 20 km com fallback | Modelo | Fixo 6 km | Fixo 8 km | Fixo 10 km |
|---|---:|---:|---:|---:|---:|---:|---:|
| Agreste | 1.545 | 6 | 1,619 | 2,464 | 2,037 | 1,967 | 1,967 |
| Mata | 1.723 | 6 | 2,917 | 4,332 | 3,725 | 3,333 | 3,333 |
| Metropolitana | 1.524 | 6 | 2,304 | 5,218 | 3,079 | 2,920 | 2,565 |
| Sertão | 915 | 4 | 1,427 | 1,427 | 1,427 | 1,427 | 1,427 |
| Total | 5.707 | 22 | 2,163 | 3,597 | 2,727 | 2,547 | 2,452 |

O IDW aparece igual ao modelo no Sertão porque não havia outra estação aprovada a até 20 km nesses pares. Nos 440 pares com chuva observada ≥10 mm, os MAEs foram 10,362 mm para IDW com fallback, 18,704 mm para modelo, 13,604 mm para fixo 6, 12,452 mm para fixo 8 e 11,631 mm para fixo 10. As transições graduais de 3–6, 4–8 e 5–10 km tiveram MAE global de 2,767, 2,697 e 2,589 mm, respectivamente.

Na faixa de 6–8 km, com 495 pares de cinco estações, o IDW teve MAE de 1,384 mm e o modelo de 3,460 mm; em 10–20 km, com 1.187 pares de cinco estações, os valores foram 2,329 e 3,720 mm. Acima de 20 km os 2.085 pares usam o modelo em todos os métodos, não representam uma comparação entre IDW e modelo. Os detalhes por distância, região e chuva forte estão no JSON.

**Decisão:** manter IDW até 20 km e usar o modelo em cada hexágono-dia sem superfície de estações; não implantar corte de 6 km ou transição gradual. A amostra regional favorece usar a estação até 20 km, mas é pequena e depende de QC exploratório; não prova que 20 km seja ótimo nem valida o Sertão ou São Francisco. Reavaliar com dados estaduais adicionais.

O fallback é feito em visão comum, depois da superfície calculada pelo motor selecionado. Comparação em Recife de 14 a 20/11/2026: Postgres e PySpark geraram 2.807 hexágono-dia idênticos. A tabela publicada permaneceu com 402.203 linhas e o mesmo hash. Na janela de 17 a 23/03/2026, antes calculada inteiramente pelo modelo pela falta de alguns dias de APAC, a combinação por dia alterou 396 dos 401 acumulados: diferença absoluta média de 1,73 mm e máxima de 3,8 mm. A mudança é intencional e indicada como origem mista no mapa.

Reprodução: obtenha uma exportação APAC estadual para 01/10/2025–31/10/2026; copie `scripts/validar_chuva_regional.py` para `/tmp` no worker e execute `docker compose exec -T worker-transform python /tmp/validar_chuva_regional.py < arquivo.xlsx > resultado.json`. A execução consulta o Open-Meteo e não escreve no banco; revisões nas fontes podem mudar o resultado.
