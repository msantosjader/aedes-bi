# Implementação da seleção territorial

## Objetivo

Permitir escolher Recife, um ou mais municípios ou todo Pernambuco na importação e nos painéis. Recife permanece em destaque. O escopo da importação e o escopo de visualização são escolhas independentes. Recife é a seleção inicial em ambos. Na importação, a escolha territorial fica acima das fontes e vale para todas as fontes selecionadas. A opção específica de InfoDengue em todo Pernambuco será removida quando a seleção territorial compartilhada estiver integrada de ponta a ponta.

## Sequência de implementação

1. Persistir os municípios de cada importação e de cada etapa, com migração das importações já existentes. Criar uma lista de municípios de PE que inclua municípios cadastrados mesmo quando não estão ativos para todas as fontes. O escopo estadual deve ter uma lista de municípios consistente e recuperável ao retomar.
2. Criar o seletor de múltiplos municípios e a opção Pernambuco inteiro na tela de importação. Exibir claramente a cobertura efetiva de cada fonte e validar a seleção também na API.
3. Generalizar o planejamento e os workers para executar por município e fonte. Salvar o município em cada etapa para permitir retomada, cancelamento, acompanhamento e reprocessamento sem alterar outro território. Fontes sem configuração devem gerar informação explícita por município.
4. Adaptar a APAC por município, incluindo os parâmetros de consulta, limites municipais e o tratamento de estações que atendem regiões próximas. Validar o QC quando houver poucas estações e definir cobertura para o Sertão antes de apresentar uma superfície como disponível.
5. Gerar e associar pontos climáticos por município, preservando identificadores, resolução e metadados de origem. Controlar o volume de chamadas e manter Recife e seus dados existentes.
6. Generalizar as áreas da Compesa para geometrias que cruzam municípios, com identidade estável e associação territorial. Revalidar a regra de mês publicado, a publicação por área e a conferência, incluindo áreas compartilhadas.
7. Usar a lista de municípios selecionados no InfoDengue e preservar falhas parciais por município. A abrangência PE deve ter processamento recuperável, sem repetir desnecessariamente municípios bem-sucedidos.
8. Compartilhar a seleção territorial entre painéis, filtrar consultas e geometrias na API e ajustar totais, séries, limites e enquadramento do mapa ao escopo. O InfoDengue mantém Recife delineado mesmo quando outro município está selecionado. Os demais painéis devem indicar ausência de dados onde uma fonte não cobre o território.
9. Verificar um município, vários municípios e PE, as quatro fontes, retomada e falhas parciais, concorrência, dados existentes de Recife, limites dos provedores e equivalência entre motores aplicáveis. Testar a seleção, a mudança de escopo e os mapas em desktop e celular.

## Condições de aceite

- O escopo escolhido é persistido e exibido corretamente na importação e em cada etapa.
- O Prefect processa somente os territórios solicitados, e uma falha não apaga nem altera os dados de outros municípios.
- Os mapas, séries e indicadores respeitam a seleção. Os totais usam apenas os municípios selecionados e identificam cobertura ausente.
- Recife é o padrão e continua identificável ao selecionar outros territórios.
- Dados de Recife anteriores à migração continuam legíveis e as rotinas existentes continuam funcionando.
- Antes de executar importação estadual completa, validar um lote pequeno e a capacidade de cada fonte.

## Situação inicial

O InfoDengue já possui coleta estadual, mas a importação oferece apenas um município ou PE para essa fonte. O clima usa pontos fixos de Recife. A Compesa recorta áreas em Recife e a APAC exige parâmetros por município. As consultas dos demais mapas ainda não aplicam seleção territorial. A generalização dessas fontes e do dashboard ainda está pendente.
