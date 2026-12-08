# Padrão das apresentações

Vale para as apresentações internas (D41) e para o que for mostrado fora do sistema sobre o Aedes BI.

## Visual

- **Cores e fonte do sistema:** fundo `#f2f5f9`, superfície branca, texto `#05234b`, texto secundário `#4a5f7a`, borda `#d8e0ea` e destaque `#055cb8`. No escuro: `#071427`, `#0e2038`, `#eaf2fb`, `#a6b7cc`, `#24405f` e `#4daeff`. Fonte do sistema operacional (`system-ui`).
- **Marca:** logo e "Aedes **BI**" no canto superior esquerdo, levando ao início do site.
- **Claro e escuro:** botão com lua ou sol. A escolha fica em `localStorage["aedes.tema"]` (`claro` ou `escuro`), a mesma chave do sistema. Sem escolha salva, segue o sistema operacional.
- **Sem fontes externas:** a página abre igual sem internet, e cada arquivo é único, com as imagens embutidas, para poder ir por email.
- **Buscadores:** `<meta name="robots" content="noindex, nofollow">` na página e `X-Robots-Tag` no servidor.

## Formato

- **Slides**, quando é para apresentar: menu lateral por assunto, setas para avançar, `F` para tela cheia, `N` para notas e `T` para o tema. Exemplo: `apresentacao/aedes-bi-engenharia-de-dados.html`.
- **Rolagem**, quando é para ler sozinho: o título da seção fica fixo e cada passo ocupa uma tela, com o print à esquerda e as decisões recolhidas à direita. No fim, todas as decisões com busca. Exemplo: `apresentacao/aedes-bi-analise-visualizacao-dados.html`.

## Texto

Frases curtas e sem jargão. Cada tela diz o que mostra numa frase. O detalhe técnico e o motivo ficam nas decisões, que abrem ao toque.

## Publicar

1. Atualizar o arquivo em `apresentacao/`.
2. Se for uma apresentação nova, incluir o endereço em `apresentacoes` (`app/main.go`), a cópia no `app/Dockerfile` e o cartão em Administração → Apresentações.
3. Registrar a decisão em `docs/decisoes-dados.md`.
