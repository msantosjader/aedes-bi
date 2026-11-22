# Tarefas de implementação

Cartões pequenos para execução com o Sonnet, derivados de `plano-proximas-etapas.md`. Faça **um cartão por vez**, na ordem. Cada cartão deve caber em uma sessão curta e mexer em poucos arquivos.

## Como executar um cartão

1. Leia o cartão e os arquivos citados. Não amplie o escopo.
2. Crie a branch indicada a partir da `main`. Cartões da mesma branch seguem em sequência.
3. Implemente, rode as verificações e confira no navegador.
4. Faça o commit terminando com a linha de coautoria configurada na sessão.
5. Ao fechar a tarefa, faça merge `--no-ff` na `main` e apague a branch. Sem push.
6. Marque o cartão como concluído neste arquivo.

**Pare e pergunte** se o cartão exigir migração não prevista, gravação em `vig`, carga de dados, nova dependência, mudança de regra de indicador ou alteração fora dos arquivos citados.

**Verificações:**

```bash
# Go
docker run --rm -v "$PWD/app:/src" -w /src -e GOFLAGS=-buildvcs=false golang:1.24-alpine sh -c 'gofmt -l .; go vet ./... && go test ./...'
# Web
docker run --rm -v "$PWD/web:/w:ro" -w /w node:24-alpine sh -c 'node scripts/testar-narrativa.mjs && node scripts/medir-paletas.mjs'
# Aplicação
docker compose build app && docker compose up -d --no-deps app
```

**Regras de interface:** português, datas dd/mm/aaaa, claro e escuro, sem rolagem lateral em 390 px, leitura que não dependa só de cor, título com achado e sem causa não comprovada, nenhum dado pessoal em painel aberto.

## Estado

| Cartão | Título | Depende de | Situação |
|---|---|---|---|
| C00 | Commitar a revisão atual | — | Concluído |
| C01 | Tipo de visão com três opções | C00 | Concluído |
| C02 | Seletor com três botões | C01 | Concluído |
| C03 | Três visões em `MapaOvt` | C02 | Concluído |
| C04 | Três visões em `Mapa` | C02 | Concluído |
| C05 | Ranking de Ovitrampas nas três visões | C03 | Concluído |
| C06 | Conferir Visão geral e EDLs nas três visões | C03 | Concluído |
| C07 | Linha de detalhe no mapa de calor | C00 | Concluído |
| C08 | Clique do mapa de calor abre a linha | C07 | Concluído |
| C09 | Inventário dos títulos | C00 | Concluído |
| C10 | Títulos de Visão geral e Ovitrampas | C09 | Concluído |
| C11 | Títulos de Operação e EDLs | C09 | Concluído |
| C12 | Títulos de Contexto | C09 | Concluído |
| C13 | Escala do InfoDengue | C00 | Concluído |
| C14 | Escala do Abastecimento | C00 | Concluído |
| C15 | Aviso de cobertura parcial do distrito | C05 | Concluído |
| C16 | Remover seletor de ciclo do mapa de EDLs | C06 | Concluído |
| C17 | Filtro de categoria das EDLs | C16 | Concluído |
| C18 | Gráfico de leituras válidas e ausentes | C00 | Concluído |

## Cartões

### C00. Commitar a revisão atual

- **Branch:** `fix/mapa-distritos`, já aberta.
- **Passos:** rodar as verificações, conferir `git status` e commitar o código e a documentação em dois commits. Os assuntos dividem os mesmos arquivos, por isso não separar por trechos. Fazer o merge.
- **Pronto quando:** `main` contém a revisão e `git status` está limpo, sem nada de `base/` ou `.env`.

### O54. Malha hexagonal, Distritos e Bairros

Branch: `feat/visoes-territoriais`.

#### C01. Tipo de visão com três opções

- **Arquivo:** `web/src/estado.ts`.
- **Passos:** trocar `Visual` para `"hexagonos" | "distritos" | "bairros"`. Ao ler do `localStorage`, converter `"unidades"` para `"distritos"`. Limpar o distrito aberto ao entrar em `hexagonos`.
- **Pronto quando:** a preferência antiga abre em Distritos. Erros de tipo nos outros arquivos são esperados até C05.

#### C02. Seletor com três botões

- **Arquivo:** `web/src/SeletorVisual.tsx`.
- **Passos:** opções “Malha hexagonal”, “Distritos” e “Bairros”. Clicar em Bairros limpa o distrito aberto.
- **Pronto quando:** os três botões cabem em 390 px e indicam o ativo com `aria-pressed`.

#### C03. Três visões em `MapaOvt`

- **Arquivo:** `web/src/MapaOvt.tsx`, `web/src/camadasDistrito.ts`.
- **Passos:** `nivel` passa a ser `hexagono` na malha, `distrito` em Distritos sem distrito aberto e `bairro` em Bairros ou com distrito aberto. Em Bairros sem filtro, pintar os 94 bairros e manter o contorno forte dos distritos. Clicar em distrito abre seus bairros.
- **Pronto quando:** o botão **‹ Todos os distritos** aparece só com distrito aberto e volta para Distritos.

#### C04. Três visões em `Mapa`

- **Arquivo:** `web/src/Mapa.tsx`.
- **Passos:** aplicar a regra do C03 em Chuva, Temperatura e Abastecimento. Conferir `modoUnidades`, legenda e ranking lateral.
- **Pronto quando:** as três telas funcionam nas três visões, com valores por bairro iguais aos anteriores.

#### C05. Ranking de Ovitrampas nas três visões

- **Arquivo:** `web/src/Ovitrampas.tsx`.
- **Passos:** ranking por hexágono, distrito ou bairro conforme a visão. Mapa de calor segue o distrito aberto.
- **Pronto quando:** IDO, IDV, IPO e Cobertura funcionam nas três visões.

#### C06. Conferir Visão geral e EDLs nas três visões

- **Arquivos:** `web/src/VisaoGeral.tsx`, `web/src/Edls.tsx`, somente se precisar.
- **Pronto quando:** o foco de um bairro nunca destaca um hexágono de mesmo id, e o mapa de EDLs mostra os valores corretos em cada visão.

### O55. Detalhe no mapa de calor

Branch: `fix/calor-detalhe`.

#### C07. Linha de detalhe

- **Arquivo:** `web/src/Ovitrampas.tsx`, `web/src/style.css`.
- **Passos:** abaixo da linha do bairro, abrir uma linha com `colSpan` total contendo `GraficoLinhas` do bairro contra Recife. Reutilizar `/api/v1/ovitrampas/serie`.
- **Pronto quando:** só uma linha fica aberta, com botão de fechar.

#### C08. Clique abre a linha

- **Arquivo:** `web/src/Ovitrampas.tsx`.
- **Passos:** o clique no nome do bairro deixa de chamar `onEscolher`. Remover a prop se ficar sem uso.
- **Pronto quando:** clicar na tabela não muda mapa, ranking, evolução nem posição da rolagem.

### O56. Títulos e textos

Branch: `fix/titulos-paineis`. Critério: o título afirma um achado, com número e posição. Não afirma causa. A ação fica em “O que fazer”. Referência: apostila 5.3, ED2 aula 2 e V19, V20 e V29 do racional.

#### C09. Inventário

- **Arquivos:** `web/src/narrativa.ts` e títulos fixos em `web/src/*.tsx`.
- **Passos:** listar em tabela o texto atual, se passa no critério e a sugestão. **Não alterar código** e levar a tabela para aprovação.

#### C10, C11 e C12. Aplicar por grupo

- **C10:** Visão geral e Ovitrampas. **C11:** Operação e EDLs. **C12:** Chuva, Temperatura, Abastecimento e InfoDengue.
- **Passos:** aplicar só os textos aprovados e atualizar `web/scripts/testar-narrativa.mjs`.
- **Pronto quando:** os testes passam e empate continua sem vencedor.

### O48. Escalas de Contexto

Branch: `feat/revisao-paineis`.

#### C13. InfoDengue

- **Arquivo:** `web/src/paletas.ts`.
- **Passos:** melhorar a separação das classes, hoje com ΔE mínimo de 6,0 a 7,2, sem mudar as quebras.
- **Pronto quando:** `medir-paletas` passa e o ΔE mínimo melhora em claro e escuro.

#### C14. Abastecimento

- **Arquivo:** `web/src/paletas.ts`.
- **Passos:** corrigir o contraste das classes claras sem mudar as quebras.
- **Pronto quando:** `medir-paletas` passa em claro e escuro.

### O60. Aviso de cobertura

Branch: `feat/aviso-cobertura-rede`.

#### C15. Cobertura parcial do distrito

- **Arquivos:** `web/src/Ovitrampas.tsx`, `web/src/narrativa.ts`.
- **Passos:** com distrito aberto, contar os bairros com leitura no ciclo e avisar, por exemplo, “Só 4 dos 12 bairros do DS IV têm leitura neste ciclo.”
- **Pronto quando:** o aviso aparece no DS IV, some em distrito completo e tem teste de narrativa. Não explicar a causa antes da resposta da GEVACZ.

### O57. Leitura própria das EDLs

Branch: `feat/edl-alcance`.

#### C16. Mapa de EDLs sem ciclo

- **Arquivo:** `web/src/Edls.tsx`.
- **Passos:** confirmar que nenhum controle de ciclo aparece e que o texto deixa claro de qual ciclo vêm as prioridades.
- **Pronto quando:** cadastro e ciclo não se confundem na tela.

#### C17. Filtro de categoria

- **Arquivos:** `web/src/Edls.tsx`, `web/src/MapaOvt.tsx`, `web/src/camadasPontos.ts`.
- **Passos:** filtrar os pontos do mapa por categoria com um seletor. Não alterar a API. Se a categoria não vier em `/geo/edls.json`, **parar e perguntar**.
- **Pronto quando:** mapa e legenda seguem o filtro.

### O58. Gráficos do `cesar-aedes-bi`

Branch: `feat/leituras-operacao`.

#### C18. Leituras válidas e ausentes

- **Arquivos:** `app/operacao.go`, `web/src/Operacao.tsx`.
- **Passos:** mostrar por ciclo as palhetas examinadas e as fora do cálculo, em barras empilhadas e com tabela alternativa. Usar `gold.ovt_territorio_ciclo`.
- **Pronto quando:** a soma fecha com o total de palhetas de cada ciclo e o título não trata perda como queda de infestação.

**Todos os cartões C00 a C18 foram concluídos em 22/11/2026.**

## Ainda não quebrar

Estas tarefas dependem de decisão ou de desenho, e devem ser detalhadas com o Opus antes de ir para o Sonnet:

| Tarefas | Motivo |
|---|---|
| O59 | Exige autorização, backup e gravação permanente |
| O61 | Muda critério de priorização e depende da GEVACZ |
| O52, O53 e O49 | Migração, gold e método estatístico. Prazos biológicos a confirmar |
| O50 | Decisão sobre `axe-core` e teste com pessoas |
| O62, O63, O64 e O26 a O37 | Modelo operacional, segurança, LGPD e fluxo transacional |
