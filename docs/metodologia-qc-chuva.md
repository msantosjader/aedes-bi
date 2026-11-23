# Metodologia do QC da chuva

Situação em 23/11/2026. **QC** significa controle de qualidade. A regra está em `pipelines/aedes/qc_chuva.py` e é a mesma nos motores Postgres e PySpark.

## Por que existe

Um pluviômetro com defeito costuma registrar **zero**, e o sistema não teria como distinguir isso de um dia sem chuva. Ele também pode registrar um valor absurdo. Se essas leituras entrassem no mapa, a chuva de um bairro ou da cidade ficaria errada.

Não existe um valor verdadeiro da chuva para conferir. Por isso, o QC usa a melhor referência disponível: **o que as outras estações registraram no mesmo dia**.

## Como funciona

1. Cada estação é comparada com a **mediana das outras estações** no mesmo dia. A comparação exige ao menos 3 outras estações com leitura.
2. Cada dia de cada estação recebe uma situação, como `OK`, `PICO_ESPURIO` ou `ZERO_FALSO`.
3. A estação recebe uma nota de viés, calculada só com os dias aprovados.
4. A superfície usa apenas os dias `OK` de **estações automáticas sem alerta de viés**.
5. O dia só é calculado com ao menos 5 estações automáticas aprovadas. Cada hexágono usa até 4 estações em 20 km, com mais peso para as mais próximas.

As leituras originais continuam guardadas. O QC decide o que entra no cálculo, sem apagar o dado.

## Regras

| Problema | Regra | Efeito |
|---|---|---|
| **Pico falso** | A estação marcou mais de 80 mm no dia e a mediana das outras ficou abaixo de 5 mm | Descarta o dia |
| **Zero falso** | No mês, a estação somou menos de 15% da referência, e a referência teve ao menos 40 mm | Descarta o **mês inteiro** |
| **Falha contínua** | Há dois meses de zero falso com até 4 meses de distância, e nenhum mês entre eles teve resposta normal (ao menos 50% da referência, com referência de 20 mm ou mais) | Descarta também os meses do intervalo |
| **Viés** | No total, a estação mediu menos de 70% ou mais de 160% da referência | A estação fica fora da superfície |
| **Histórico curto** | A estação tem menos de 180 dias com leitura | A estação é excluída |
| **Sem leitura** | A fonte não trouxe o dia ou o mês | Fica sem dado. **Nunca vira zero** |

O teste de zero falso roda duas vezes, porque retirar uma estação ruim melhora a referência das demais.

## Situações registradas

| Situação | Significado |
|---|---|
| `OK` | Leitura aprovada |
| `PICO_ESPURIO` | Pico falso |
| `ZERO_FALSO` | Dia em um mês de zero falso |
| `FALTANTE_APAC` | A APAC trouxe o mês, mas sem valor nesse dia |
| `MES_AUSENTE` | Sem dado da APAC para esse período |
| `FORA_OPERACAO` | Antes da primeira ou depois da última leitura da estação |
| `ESTACAO_EXCLUIDA` | Estação com histórico curto |

## Exemplo real

Em 07/03/2026, a estação Campina do Barreto marcou **301,3 mm**, enquanto a estação vizinha com mais chuva marcou 7,4 mm. O QC descartou a leitura. Sem isso, a chuva média de Recife nesse dia seria **32,4 mm em vez de 4,5 mm**.

## O que a auditoria encontrou

Auditoria feita em 22/11/2026, sem alterar dados, nas estações automáticas de Recife a partir de 01/02/2024. Foram 17.967 dias-estação em operação.

| Situação | Dias-estação |
|---|---:|
| Aprovados | 10.696 |
| Mês ausente | 3.039 |
| Zero falso | 1.787 |
| Faltantes | 1.417 |
| Estação excluída | 1.025 |
| Pico falso | 3 |

- **Picos:** os 3 casos estão em Campina do Barreto e são erros claros.
- **Zero falso:** marcou 67 meses em 8 estações. Dos 59 meses com ao menos 40 mm na rede, 57 ficaram abaixo de 15% das estações próximas, 2 entre 15% e 50% e nenhum acima de 50%.
- **Viés:** Imbiribeira (0,66) ficou fora. Pina (0,71) passou por pouco.
- **Cobertura:** 1.004 de 1.025 dias têm ao menos 5 estações automáticas aprovadas.

### Efeito na chuva anual de Recife

| Ano | Sem QC (mm) | Com QC (mm) | Diferença sem QC |
|---|---:|---:|---:|
| 2024 | 980,1 | 1.224,7 | −20,0% |
| 2025 | 1.520,5 | 1.968,2 | −22,7% |
| 2026 | 1.390,2 | 1.632,8 | −14,9% |

### Erro da estimativa

| Teste | Erro sem QC | Erro com QC |
|---|---:|---:|
| Esconder uma estação automática (9.462 pares) | 1,67 mm | 1,49 mm |
| O mesmo, em dias com 10 mm ou mais | 8,01 mm | 6,42 mm |
| Estimar as 3 convencionais, fora do cálculo (1.438 pares) | 2,25 mm | 2,23 mm |
| O mesmo, em dias com 10 mm ou mais (215 pares) | 9,52 mm | 9,33 mm |

O primeiro teste favorece o QC, porque avalia apenas leituras aprovadas por ele. O teste com as convencionais é o mais independente e mostra **ganho pequeno**.

**Conclusão:** o QC funciona bem contra erros grosseiros e evita subestimar a chuva anual. Ele não deve ser apresentado como uma grande melhora de precisão em cada ponto do mapa.

## Limites conhecidos

- **Falha de poucos dias pode passar.** O teste olha o mês inteiro. A estação Pina ficou zerada em 05 a 17/07/2024 (13 dias, 51,4 mm na rede), 22 a 31/05/2025 (10 dias, 92,1 mm) e 09 a 15/04/2026 (7 dias, 59,2 mm). Esses 30 dias entraram no mapa.
- **Dias bons podem ser descartados.** O zero falso retira o mês inteiro. A estação Porto em 04/2025 (48% da referência) e 07/2025 (34%) pode ter sido um caso de rigor excessivo.
- **A referência depende da rede.** Se várias estações falharem juntas, a mediana também é afetada.
- **A rede é municipal.** Antes de Pernambuco, é preciso definir uma rede regional, porque municípios com poucas estações não formam referência.

## Decisão

Em 23/11/2026, decidiu-se **manter o QC como está**. Uma regra para sequências de dias zerados dentro do mês foi avaliada como melhoria possível, mas não foi aplicada, porque mudaria os números de chuva publicados.
