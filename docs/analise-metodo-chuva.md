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

**Recomendação provisória:** manter a superfície publicada e avaliar o corte fixo de 6 km como candidato, sem aprová-lo para implementação. Repetir a análise em redes independentes do Agreste, Sertão e Zona da Mata, com eventos fortes e estações mais isoladas, antes de escolher um método estadual. A T03 permanece aberta para a comparação regional; a carga estadual completa continua sujeita à autorização prevista no plano.

Para reproduzir com os dados locais, execute `docker compose exec -T worker-transform python - < scripts/analisar_metodo_chuva.py`. O script usa transação somente leitura e informa uma impressão digital da superfície de Recife para comparação antes e depois. Os resultados dependem do conteúdo atual do banco.
