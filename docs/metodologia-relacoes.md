# Metodologia do estudo de Relações

O app mostra os temas como **Em estudo** e apresenta o resultado exploratório de EDL × OVT. Nenhum aviso, índice ou prioridade usa estes resultados.

## Chuva, temperatura e abastecimento

Vale considerar chuva, temperatura e falta d'água para entender a quantidade de ovos nas ovitrampas?

**Reproduzir:** `scripts/analisar_relacoes_hex.py`, que só lê dados.

### Dados

| Tema | Fonte | Como chega ao hexágono |
|---|---|---|
| Ovos | `gold.ovt_territorio_ciclo`, nível hexágono, com ao menos 5 palhetas examinadas | Direto. Recuperadas fora (D20) |
| Chuva | `gold.chuva_celula_dia` (APAC interpolada) | Direto. Soma da janela, exige todos os dias |
| Temperatura | `gold.v_clima_hexagono_dia` (Open-Meteo) | Média da janela, exige todos os dias, sem previsão |
| Abastecimento | `gold.abastecimento_area_dia` (calendário **programado** da Compesa) | Peso = economias da área × fração da área dentro do hexágono. Exige 90% dos dias |

Medidas de água: horas por dia, % de dias sem água, maior sequência sem água, % de economias com 7 ou 14 dias seguidos sem água e % de dias com menos de 2 h.

### Janelas

Contadas a partir da instalação prevista do ciclo: 14 dias antes, 30 dias antes e exposição (instalação até a coleta prevista).

### Comparação

1. Cada hexágono é comparado **com ele mesmo, no mesmo número de ciclo em outros anos**. Isso retira as diferenças fixas do local e a estação do ano.
2. Mede-se a correlação de Spearman (r), de −1 a +1, entre as diferenças.
3. O intervalo de 95% vem de 500 reamostragens de **ciclos**, porque hexágonos do mesmo ciclo compartilham o clima.

### Resultado após a fila (22/11/2026)

A análise cobriu 10.768 pares hexágono-ciclo, em 204 hexágonos, com mediana de 12 palhetas examinadas por hexágono-ciclo. As áreas Compesa intersectam 306 hexágonos; a cobertura mediana é 100%.

| Tema | Melhor janela | r com IDO e IDV | IPO |
|---|---|---:|---|
| Temperatura | 30 dias antes | −0,24 (−0,33 a −0,14) | Sem sinal |
| Chuva | 30 dias antes | 0,19 (0,07 a 0,30) | Sem sinal |
| Horas de água | Exposição | 0,08 (0,03 a 0,13) | Sem sinal |
| % de dias sem água | 14 dias antes | −0,04 (−0,08 a −0,01) | Sem sinal |
| 7 ou mais dias sem água | Todas | Sem sinal | Sem sinal |

Uma variante que retira também o efeito de cada ciclo não encontrou relação relevante em nenhum tema, com |r| ≤ 0,05. Ela isola diferenças entre locais no mesmo ciclo, e chuva e temperatura variam pouco nessa escala.

### Limites

- Relação não prova causa.
- São menos de 3 anos, com muitos testes, e sinais fracos podem surgir por acaso.
- Mesmo após o fim da fila, a chuva cobre 41 a 46 dos 60 ciclos, conforme a janela, porque alguns períodos não têm todos os dias observados.
- O abastecimento é o programado, e não a falta real. Eventos críticos são raros.
- O IPO está saturado perto de 98%.
- O InfoDengue foi deixado fora por ora. Ele traz casos notificados, e não confirmados.
- Os prazos das janelas ainda precisam ser validados com a GEVACZ.

### Próximos passos do estudo

1. Validar as janelas com a GEVACZ.
2. Repetir a cada ano novo de dados.
3. Buscar registro de falta real de água.

## Proximidade de EDLs e contagem de ovos nas ovitrampas

Em Recife, as ovitrampas próximas de pontos cadastrados de estações disseminadoras de larvicida (EDLs) tiveram contagens diferentes das demais no mesmo bairro e ciclo?

### Dados e método

- Foram usadas as 138.675 palhetas examinadas de 2.869 ovitrampas em 60 ciclos de 2024 a 2026. A contagem é `gold.ovt_palheta_ciclo.ovos_indicador`, incluindo zeros. A coordenada é a da instalação vinculada à palheta, com as correções de posição do cadastro.
- Dos 379 pontos cadastrados como ativos, 367 tinham coordenada e quantidade informada positiva. A distância em metros foi calculada entre cada ovitrampa e o ponto de EDL mais próximo desse cadastro. Para cada raio, comparamos palhetas a até aquela distância com as que ficaram fora dela. Os raios são cumulativos.
- A diferença ajustada compara palhetas **do mesmo bairro e ciclo**. Grupos com todas as ovitrampas do mesmo lado do raio não contribuem para a estimativa. Os intervalos vêm de 10 mil reamostragens por bairro para manter juntas as leituras repetidas. A correção de Bonferroni dá cobertura conjunta aproximada de 95% para os cinco raios.
- O cadastro tem 16 pontos com data de instalação, de 28/01 a 19/03/2026, e nenhum com data de ativação ou visita realizada. O estudo usa a localização dos pontos do cadastro como referência espacial para toda a série. Para avaliar a operação das estações ao longo do tempo, são necessárias as datas de ativação, retirada e manutenção, com cobertura suficiente dos pontos e ciclos.

### Resultado de 23/11/2026

| Raio | Palhetas dentro do raio | Palhetas comparáveis no mesmo bairro e ciclo | Diferença ajustada em ovos por palheta | Intervalo ajustado |
|---:|---:|---:|---:|---:|
| 100 m | 13.567 | 129.523 | +13,7 | −5,4 a +32,7 |
| 200 m | 42.180 | 137.517 | +10,4 | −6,0 a +27,0 |
| 300 m | 73.228 | 135.978 | +14,1 | −5,1 a +32,2 |
| 400 m | 100.378 | 127.139 | +12,8 | −9,5 a +30,9 |
| 500 m | 117.248 | 107.028 | +20,2 | −6,4 a +40,2 |

As estimativas apontaram para mais ovos perto dos pontos cadastrados, mas todos os intervalos incluem zero. A leitura foi a mesma ao restringir a análise aos 12 ciclos de 2026 ou ao excluir os 21 pontos de EDL marcados para conferência. **Nenhum dos cinco raios apresentou uma associação conclusiva.**

A escolha de locais para as EDLs pode refletir diferenças de risco que já existiam dentro do mesmo bairro. Além disso, os raios comparam grupos diferentes. A 500 m, por exemplo, 85% das palhetas estavam dentro do raio e só 48 bairros tinham palhetas dos dois lados em algum ciclo, contra 82 bairros a 300 m. A maior diferença estimada a 500 m não permite definir um raio de efeito.

Para reproduzir a análise, execute a partir da raiz do projeto com o banco e o `worker-ingest` locais em execução. O script usa uma transação somente leitura e imprime resultados agregados.

```sh
docker compose exec -T worker-ingest python - < scripts/analisar_relacoes_edl_ovt.py
```
