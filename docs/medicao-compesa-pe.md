# Medição limitada da Compesa em Pernambuco

Em 21/11/2026 foram feitas oito consultas de leitura ao serviço da Compesa, sem importar dados ou publicar uma carga estadual. O script [medir_compesa.py](../scripts/medir_compesa.py) registra as contagens e os tempos; o resultado daquela execução está em [resultados-medicao-compesa.json](resultados-medicao-compesa.json).

| Medida | Resultado |
|---|---:|
| Feições de áreas que intersectam o envelope de PE | 4.161 |
| Feições no envelope de Recife | 687 |
| Feições no envelope de Petrolina | 72 |
| Feições amostradas em Recife | 3 |
| Períodos / serviços na amostra, em cerca de 45 dias | 6 / 9 |
| Relatórios da amostra, no ano consultado | 30 |
| Tempo por consulta, sem pausa deliberada | 0,057 a 0,564 s |

Os valores espaciais são contagens de **feições**, não de identificadores únicos de áreas: o envelope também alcança regiões fora do polígono e uma área pode ter mais de uma feição. A amostra é pequena, escolhida a partir das primeiras feições de Recife, e não representa todas as regiões ou épocas do ano. Os tempos são apenas os das respostas de contagem e atributos pequenos; não incluem paginação volumosa, geometria, tentativas, processamento espacial, banco ou carga completa. O script espera um segundo antes de cada consulta, excluído desses tempos.

A rotina atual consulta os calendários em grupos de até 100 áreas. Se, apenas para dimensionamento, as 4.161 feições correspondessem a 4.161 áreas únicas, seriam 42 grupos; em cada grupo são feitas consultas separadas para períodos e serviços, com paginação conforme o número de resultados. Portanto, **não há duração estadual confiável ainda**. A fila histórica usa lotes de até 20 áreas e, no máximo, um lote por hora; não se deve extrapolar a vazão diária a partir dessa fila.

Para planejar a T12, usar **10h30 de Recife como horário inicial proposto** para uma rodada diária única, sujeito à medição do piloto e à revisão dos agendamentos existentes para evitar coletas duplicadas. Isso não é garantia de término em uma janela: a T18 deve medir número de áreas únicas, chamadas, paginação, tempo de processamento e taxa de erros por região. Manter a atualização das 18h da Compesa enquanto houver necessidade de atualização adicional; a T12 deve explicitar seu relacionamento com a rodada única.
