# Proposta de login e perfis (O26)

Criada em 22/11/2026. **A fase de demonstração está implementada** e fica desligada até `AUTH_ATIVO=1`. O cadastro de pessoas já existe. Os perfis fixos e o filtro por distrito ficam para o staging.

**Atualização de 30/11/2026:** a escolha de perfil saiu da demonstração. Vale a D37 em `decisoes-dados.md`.

## 1. Resumo

- Começar com **magic link próprio**, sem Google e sem Descope: a pessoa informa o e-mail e recebe um link de acesso, junto com um código de 6 dígitos.
- Permitir só contas `@cesar.school`.
- **Primeira fase online: demonstração.** A pessoa entra e escolhe um perfil, com troca no menu lateral. Telas e ações mudam conforme o perfil.
- **Staging:** perfis passam a ser fixos e atribuídos por Gestor ou Administrador.
- **Exigir login em todo o sistema antes de publicar.** A seção 3 explica por quê.

## 1.1 Fases de acesso

### Demonstração online

- Login por magic link, só para `@cesar.school`. O primeiro acesso cria o usuário automaticamente.
- Depois do login, a pessoa escolhe um perfil. O menu lateral permite trocar a qualquer momento e mostra “Demonstração · atuando como …”.
- A troca muda menu, telas e ações, e **o backend também aplica o perfil ativo**, guardado na sessão.
- **Cada registro guarda o usuário real e o perfil usado**, por exemplo “fulano@cesar.school, atuando como Agente”.
- A operação continua no schema `demo` e não grava em `vig` nem `gold`.

**Limites, porque qualquer conta do domínio pode escolher qualquer perfil:**

- O perfil **Administrador** escolhido na demonstração só visualiza. Editar dados, importar, processar e gerenciar usuários de verdade fica restrito à conta definida em `AUTH_ADMIN_INICIAL`.
- Endereços e posições exatas de moradores não devem ficar disponíveis para todo o domínio. Proposta: ocultar número e complemento, deslocar os pontos no mapa e desligar o CSV com endereço, exceto para a conta administradora.

### Staging

- O primeiro login cria o usuário com perfil **Consulta**.
- Gestor ou Administrador atribui o perfil real e os distritos.
- O seletor de perfil sai. Se for útil, o Administrador pode ter um “ver como” somente leitura.
- Os registros continuam com autor e perfil, agora reais.

## 2. Forma de login

| Opção | Vantagem | Custo |
|---|---|---|
| **Magic link próprio (recomendado)** | Sem chave no Google, sem aviso de app não verificado, sem novo operador de identidade e sem dependência de fornecedor | O projeto cuida da segurança do fluxo e precisa de um serviço para enviar e-mail |
| Magic link pela Descope | Menos código de segurança | Mais um fornecedor tratando nome e e-mail |
| Google pela Descope | Um clique para entrar | Credenciais de teste limitadas a 100 logins por mês. Depois exige credencial Interna no Workspace |

O Google pode entrar depois como segunda forma de login, usando a mesma tabela de usuários e os mesmos perfis.

### Como funciona o magic link próprio

1. A pessoa informa o e-mail. O backend confere o domínio e responde sempre com a mesma mensagem, para não revelar quem tem cadastro.
2. O backend gera um token aleatório de 256 bits e um código de 6 dígitos. **Guarda só o hash**, com validade de 15 minutos e uso único.
3. O e-mail traz o link e o código.
4. **O link abre uma tela com o botão “Entrar”**. O login só acontece ao clicar, porque filtros de e-mail costumam abrir links sozinhos e gastariam o token.
5. O backend cria a sessão em um cookie `HttpOnly`, `Secure` e `SameSite=Lax`, e guarda só o hash da sessão no banco.
6. Perfil e situação são lidos do banco a cada requisição. Desativar um usuário ou mudar o perfil vale na hora.

**O código de 6 dígitos é necessário no celular:** o link do e-mail pode abrir em outro navegador, fora do app de campo instalado, e a sessão ficaria no lugar errado. Com o código, a pessoa entra no próprio app.

### Proteções obrigatórias

- Limite de pedidos por e-mail e por IP, e no máximo 5 tentativas por código.
- Conferência de `Origin` em toda gravação.
- Sessão com expiração e botão de sair, que a revoga no servidor.
- Registro de logins, falhas e alterações de usuários, sem guardar tokens ou códigos.

### Tabelas novas

| Tabela | Guarda |
|---|---|
| `acesso.usuario` | E-mail, nome, perfil, distritos, situação e último acesso |
| `acesso.token_login` | Hash do token e do código, validade, uso e tentativas |
| `acesso.sessao` | Hash da sessão, usuário, validade e revogação |
| `acesso.auditoria` | Quem fez o quê, quando, antes e depois |

**Falta escolher quem envia o e-mail:** o SMTP institucional, se a organização liberar, ou um serviço transacional com o domínio remetente configurado (SPF e DKIM).

## 3. Riscos atuais que o login precisa fechar

Hoje a API não tem autenticação. Em um endereço público, qualquer pessoa poderia:

- **Alterar ou apagar registros** por `POST`, `PATCH` e `DELETE` em `/api/v1/dados/{schema}/{tabela}`. Essas rotas não dependem de `OPERACAO_DEMO`.
- Iniciar, cancelar ou retomar importações e processamentos.
- Baixar os arquivos originais em `/api/v1/objetos/baixar`.
- Obter a posição exata das armadilhas em `/geo/ovitrampas.json` e das EDLs em `/geo/edls.json`.
- Com `OPERACAO_DEMO=1`, ver endereços e registrar eventos da operação.

**Regra proposta:** no primeiro momento, todas as rotas exigem login, inclusive `/campo`, `/geo` e `/tiles`. A permissão é sempre conferida no backend. Esconder um botão na tela não conta como proteção.

## 4. Perfis

| Perfil | Para quem | O que faz |
|---|---|---|
| **Administrador** | Responsável pelo sistema | Tudo, inclusive dados, importação, processamento e outros administradores |
| **Gestor** | Coordenação da GEVACZ | Abre, fecha e reabre ciclos, confere leituras, define o prazo das EDLs, exporta e gerencia usuários, exceto administradores |
| **Analista** | Análise e apoio à gestão | Vê todos os painéis, pontos, ocorrências e andamento da cidade, e digita fichas em papel. Não abre ou fecha ciclos nem resolve pendências |
| **Supervisor** | Supervisão de distrito | Acompanha e resolve pendências do seu distrito |
| **Apoio** | Ponto de apoio | Digita fichas de OVT e EDL e registra a chegada ao ponto de apoio |
| **Laboratório** | Laboratoristas | Recebimento, contagem e devoluções |
| **Agente** | Equipe de campo | App de campo, com a rota dos seus bairros |
| **Consulta** | Padrão ao entrar | Painéis agregados, sem endereço |

### O que cada perfil acessa

| Área | Admin | Gestor | Analista | Supervisor | Laboratório | Agente | Consulta |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| Painéis agregados | Sim | Sim | Sim | Sim | Sim | Não | Sim |
| Pontos exatos no mapa | Sim | Sim | Sim | Seu DS | Não | Sua rota | Não |
| Ocorrências com endereço e CSV | Sim | Sim | Sim | Seu DS | Não | Não | Não |
| Painel do ciclo | Sim | Sim | Leitura | Seu DS | Sem endereço | Não | Não |
| Abrir, fechar e reabrir ciclo | Sim | Sim | Não | Não | Não | Não | Não |
| Recebimento e laboratório | Sim | Sim | Não | Não | Sim | Não | Não |
| Conferência | Sim | Sim | Leitura | Não | Não | Não | Não |
| Pendências | Sim | Sim | Leitura | Seu DS | Não | Não | Não |
| Manutenção EDL | Sim | Sim | Leitura | Seu DS | Não | Registra visita | Não |
| App de campo | Sim | Sim | Não | Sim | Não | Sim | Não |
| Rotas | Sim | Sim | Leitura | Seu DS | Não | Não | Não |
| Digitar fichas em papel, sem contagem | Sim | Sim | Sim | Sim | Não | Sim | Não |
| Usuários | Todos | Exceto Admin | Não | Não | Não | Não | Não |
| Dados, importação e processamento | Sim | Não | Não | Não | Não | Não | Não |

### Gestão de usuários

- **Administrador** cria e atualiza usuários de todos os perfis.
- **Gestor** cria e atualiza todos, **exceto o Administrador**. Não pode promover ninguém a Administrador nem alterar o próprio perfil.
- O sistema tem **um único Administrador**, cujo perfil, email e situação não mudam pela tela.
- Na demonstração, gerenciar pessoas depende do **perfil cadastrado**, e não do perfil escolhido no menu.
- O cadastro inicial tem pessoas fictícias: 1 Gestor e 3 de cada um dos demais perfis, incluindo Apoio.
- Usuário é **desativado, e não apagado**, para preservar a autoria do histórico.
- Toda alteração fica na auditoria, com autor, antes e depois.
- Essas regras são conferidas no backend.

## 5. Implementação em etapas

1. **Proteção geral:** magic link com código, restrição de domínio no backend, sessão e bloqueio de todas as rotas.
2. **Usuários e perfis:** tabela de usuários, tela de gestão para Administrador e Gestor, e primeiro administrador definido por variável de ambiente.
3. **Permissões por rota e por distrito:** inclusive remoção de endereço das respostas para quem não pode vê-lo.
4. **Auditoria (O27):** toda alteração registra autor, antes e depois. Isso substitui o registro sem autor da demonstração.
5. **App de campo:** ao expirar a sessão sem sinal, os registros continuam na fila do aparelho e são enviados depois de um novo login.
6. **Operação real:** só depois das etapas anteriores e da validação de LGPD, o fechamento do ciclo passa a alimentar `vig` e `gold`.

## 6. LGPD

Validar com a Prefeitura antes de usar dados reais fora do ambiente local:

- Base legal e responsável pelo tratamento.
- Operadores envolvidos, incluindo o serviço de envio de e-mail, que recebe o endereço dos usuários.
- Local de armazenamento e prazo de retenção.
- Quem pode ver e exportar endereços.

## 7. Como ativar

Preencher no `.env` do ambiente, sem levar esse arquivo ao Git:

| Variável | Valor |
|---|---|
| `AUTH_ATIVO` | `1` |
| `OPERACAO_DEMO` | `1` |
| `AUTH_ADMIN_INICIAL` | E-mail do administrador |
| `AUTH_URL_BASE` | Endereço público com `https`, sem barra no final |
| `AUTH_URLS_EXTRAS` | Opcional. Outros endereços do mesmo app, separados por vírgula. O link do e-mail de login abre no endereço por onde a pessoa pediu |
| `AUTH_SEGREDO` | Resultado de `openssl rand -hex 32` |
| `AUTH_CONFIA_PROXY` | `1`, somente atrás de um proxy que controle `X-Forwarded-For` |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` | Dados do SMTP |

Sem `AUTH_ATIVO=1`, o app só responde em `localhost`. Com login ativo e configuração incompleta, ele não inicia.

## 8. Limites da demonstração

- Qualquer conta do domínio pode escolher Gestor e alterar ciclos e registros do schema `demo`. Os dados oficiais não são afetados.
- O Supervisor vê e altera só os distritos do cadastro em Painel, Pendências, Ocorrências, Apoio, Manutenção EDL, Rotas e app de campo. Os painéis agregados continuam com a cidade toda.
- Os distritos do Agente vêm da rota.
- Só a conta administradora vê endereços completos, posições exatas, `Dados`, `Arquivos` e o CSV.

**Já definido:** domínio `@cesar.school`, magic link próprio, seletor de perfil na demonstração, endereços mascarados e administrador inicial configurado por variável de ambiente, fora do Git.

## Fontes

- [Descope: provedores OAuth](https://docs.descope.com/auth-methods/oauth/providers)
- [Descope: login próprio com Google](https://docs.descope.com/auth-methods/oauth/providers/setting-up-your-own-apps/google)
- [Descope: preços](https://www.descope.com/pricing)
- [Descope: SDK em Go](https://github.com/descope/go-sdk)
- [Clerk: conexão com Google](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google)
- [Auth0: chaves de desenvolvimento](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/devkeys)
- [Google: preparação para produção do OAuth](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
- [Google Cloud: público do app](https://support.google.com/cloud/answer/15549945)
