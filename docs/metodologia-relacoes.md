# Metodologia do estudo de Relações

Estudo **interno**, iniciado e repetido após o fim da fila em 22/11/2026. O app mostra apenas que o tema está em estudo. Nenhum aviso, índice ou prioridade usa estes resultados.

**Pergunta:** vale considerar chuva, temperatura e falta d'água para entender a quantidade de ovos nas ovitrampas?

**Reproduzir:** `scripts/analisar_relacoes_hex.py`, que só lê dados.

## Dados

| Tema | Fonte | Como chega ao hexágono |
|---|---|---|
| Ovos | `gold.ovt_territorio_ciclo`, nível hexágono, com ao menos 5 palhetas examinadas | Direto. Recuperadas fora (D20) |
| Chuva | `gold.chuva_celula_dia` (APAC interpolada) | Direto. Soma da janela, exige todos os dias |
| Temperatura | `gold.v_clima_hexagono_dia` (Open-Meteo) | Média da janela, exige todos os dias, sem previsão |
| Abastecimento | `gold.abastecimento_area_dia` (calendário **programado** da Compesa) | Peso = economias da área × fração da área dentro do hexágono. Exige 90% dos dias |

Medidas de água: horas por dia, % de dias sem água, maior sequência sem água, % de economias com 7 ou 14 dias seguidos sem água e % de dias com menos de 2 h.

## Janelas

Contadas a partir da instalação prevista do ciclo: 14 dias antes, 30 dias antes e exposição (instalação até a coleta prevista).

## Comparação

1. Cada hexágono é comparado **com ele mesmo, no mesmo número de ciclo em outros anos**. Isso retira as diferenças fixas do local e a estação do ano.
2. Mede-se a correlação de Spearman (r), de −1 a +1, entre as diferenças.
3. O intervalo de 95% vem de 500 reamostragens de **ciclos**, porque hexágonos do mesmo ciclo compartilham o clima.

## Resultado após a fila (22/11/2026)

A análise cobriu 10.768 pares hexágono-ciclo, em 204 hexágonos, com mediana de 12 palhetas examinadas por hexágono-ciclo. As áreas Compesa intersectam 306 hexágonos; a cobertura mediana é 100%.

| Tema | Melhor janela | r com IDO e IDV | IPO |
|---|---|---:|---|
| Temperatura | 30 dias antes | −0,24 (−0,33 a −0,14) | Sem sinal |
| Chuva | 30 dias antes | 0,19 (0,07 a 0,30) | Sem sinal |
| Horas de água | Exposição | 0,08 (0,03 a 0,13) | Sem sinal |
| % de dias sem água | 14 dias antes | −0,04 (−0,08 a −0,01) | Sem sinal |
| 7 ou mais dias sem água | Todas | Sem sinal | Sem sinal |

Uma variante que retira também o efeito de cada ciclo não encontrou relação relevante em nenhum tema, com |r| ≤ 0,05. Ela isola diferenças entre locais no mesmo ciclo, e chuva e temperatura variam pouco nessa escala.

## Limites

- Relação não prova causa.
- São menos de 3 anos, com muitos testes, e sinais fracos podem surgir por acaso.
- Mesmo após o fim da fila, a chuva cobre 41 a 46 dos 60 ciclos, conforme a janela, porque alguns períodos não têm todos os dias observados.
- O abastecimento é o programado, e não a falta real. Eventos críticos são raros.
- O IPO está saturado perto de 98%.
- O InfoDengue foi deixado fora por ora. Ele traz casos notificados, e não confirmados.
- Os prazos das janelas ainda precisam ser validados com a GEVACZ.

## Próximos passos do estudo

1. Validar as janelas com a GEVACZ.
2. Repetir a cada ano novo de dados.
3. Buscar registro de falta real de água.
