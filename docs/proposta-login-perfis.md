# Proposta de login e perfis (O26)

Criada em 22/11/2026. **Proposta para decisão: nada aqui foi implementado.**

## 1. Resumo

- Usar **Descope** para o login com Google.
- Começar com as credenciais de teste da própria Descope, sem criar chave no Google.
- Permitir só contas do domínio definido pelo responsável. O domínio informado foi `@cesar.schoopl`, **a confirmar**, porque pode ser `@cesar.school`.
- Entrar com conta do domínio não libera endereços. Quem entra pela primeira vez recebe o perfil **Consulta**, e um administrador atribui os demais.
- **Exigir login em todo o sistema antes de publicar.** A seção 3 explica por quê.

## 2. Serviço de login

Nenhum serviço avaliado elimina a credencial própria do Google em produção de forma definitiva. As credenciais compartilhadas existem para teste.

| Serviço | Sem chave no Google | Em produção |
|---|---|---|
| **Descope** | Sim, com limite de 100 logins por mês somando todos os provedores | Recomenda credencial própria |
| Clerk | Só em instância de desenvolvimento | Exige credencial própria |
| Auth0 | Chaves de desenvolvimento | Não devem ser usadas em produção |

**Por que Descope:** o plano gratuito atende 7.500 usuários ativos por mês, há SDK em Go, igual ao backend, e as credenciais de teste permitem começar já.

### Caminho recomendado

| Fase | Como funciona | Quem precisa agir |
|---|---|---|
| Testes online | Google pelas credenciais de teste da Descope, até 100 logins por mês | Criar a conta na Descope |
| Uso contínuo | Credencial Google do tipo **Interno**, criada dentro do Google Workspace da organização. Só contas da organização entram e **não há verificação do Google** | Alguém com permissão no Workspace |
| Alternativa | Código de acesso por e-mail, pela Descope, restrito ao domínio. Dispensa credencial do Google | Configurar na Descope |

O tipo **Interno** resolve o aviso de “app não verificado”, mas só existe para projetos criados sob a organização no Google Workspace.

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
| **Administrador** | Responsável pelo sistema | Tudo, inclusive usuários, dados, importação e processamento |
| **Gestor** | Coordenação da GEVACZ | Abre, fecha e reabre ciclos, confere leituras, define o prazo das EDLs e exporta |
| **Supervisor** | Supervisão de distrito | Acompanha e resolve pendências do seu distrito |
| **Laboratório** | Laboratoristas | Recebimento, contagem e devoluções |
| **Agente** | Equipe de campo | App de campo, com a rota dos seus bairros |
| **Consulta** | Padrão ao entrar | Painéis agregados, sem endereço |

### O que cada perfil acessa

| Área | Admin | Gestor | Supervisor | Laboratório | Agente | Consulta |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Painéis agregados | Sim | Sim | Sim | Sim | Não | Sim |
| Pontos exatos no mapa | Sim | Sim | Seu DS | Não | Sua rota | Não |
| Ocorrências com endereço e CSV | Sim | Sim | Seu DS | Não | Não | Não |
| Painel do ciclo | Sim | Sim | Seu DS | Sim, sem endereço | Não | Não |
| Abrir, fechar e reabrir ciclo | Sim | Sim | Não | Não | Não | Não |
| Recebimento e laboratório | Sim | Sim | Não | Sim | Não | Não |
| Conferência | Sim | Sim | Não | Não | Não | Não |
| Pendências | Sim | Sim | Seu DS | Não | Não | Não |
| Manutenção EDL | Sim | Sim | Seu DS | Não | Registra visita | Não |
| App de campo | Sim | Sim | Sim | Não | Sim | Não |
| Administração e usuários | Sim | Não | Não | Não | Não | Não |

## 5. Implementação em etapas

1. **Proteção geral:** login Google, restrição de domínio validada no backend, sessão e bloqueio de todas as rotas.
2. **Usuários e perfis:** tabela de usuários com e-mail, perfil, distritos e situação, tela de administração e primeiro administrador definido por variável de ambiente.
3. **Permissões por rota e por distrito:** inclusive remoção de endereço das respostas para quem não pode vê-lo.
4. **Auditoria (O27):** toda alteração registra autor, antes e depois. Isso substitui o registro sem autor da demonstração.
5. **App de campo:** ao expirar a sessão sem sinal, os registros continuam na fila do aparelho e são enviados depois de um novo login.
6. **Operação real:** só depois das etapas anteriores e da validação de LGPD, o fechamento do ciclo passa a alimentar `vig` e `gold`.

## 6. LGPD

Validar com a Prefeitura antes de usar dados reais fora do ambiente local:

- Base legal e responsável pelo tratamento.
- Operadores envolvidos, incluindo a Descope, que passa a tratar nome e e-mail dos usuários.
- Local de armazenamento e prazo de retenção.
- Quem pode ver e exportar endereços.

## 7. Decisões pendentes

1. Confirmar o domínio permitido.
2. Confirmar Descope.
3. Confirmar os perfis e a matriz de acesso.
4. Indicar o e-mail do primeiro administrador. Ele precisa pertencer ao domínio permitido.
5. Definir quem na organização pode criar a credencial **Interna** no Google Workspace.

## Fontes

- [Descope: provedores OAuth](https://docs.descope.com/auth-methods/oauth/providers)
- [Descope: login próprio com Google](https://docs.descope.com/auth-methods/oauth/providers/setting-up-your-own-apps/google)
- [Descope: preços](https://www.descope.com/pricing)
- [Descope: SDK em Go](https://github.com/descope/go-sdk)
- [Clerk: conexão com Google](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google)
- [Auth0: chaves de desenvolvimento](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/devkeys)
- [Google: preparação para produção do OAuth](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
- [Google Cloud: público do app](https://support.google.com/cloud/answer/15549945)
