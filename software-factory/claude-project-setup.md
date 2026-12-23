# Fluxo no Claude Projects

Como rodar o [fluxo de desenvolvimento](development-flow.md) em threads do Claude Projects: o que preparar na máquina, como configurar o projeto e o que pedir em cada etapa.

- **Decisão (2026-12-22):** o trabalho roda em threads do Claude Projects. O herdr fica para manter os servidores ligados e para as sessões que quero conduzir no terminal.
- **Conferido em:** 2026-12-22, contra a documentação do [Projects](https://code.claude.com/docs/en/claude-projects) e do [Remote Control](https://code.claude.com/docs/en/remote-control), a `adlc-plan` 3.2.0, a `post-merge-cleanup` 1.2.0, a `adlc-retro` 1.1.0, o `adlc-implement` 4.1.0 e a `hccs` do [PR 40](https://github.com/cpatrickalves/dev-os/pull/40).
- **Testado em uma thread por Remote Control (2026-12-22):** em modo automático, a thread chamou o `adlc-implement` sem bloqueio, e o workflow parou na validação dos argumentos, como esperado. A `/adlc-plan` e a `/post-merge-cleanup` aparecem entre as skills que ela pode chamar.
- **Ainda não testado:**
  - executar a `/adlc-plan`, a `/post-merge-cleanup` e a `/adlc-retro` em uma thread;
  - as permissões dos agentes que o workflow abre, para commit, push, PR e tracker;
  - a memória automática do Claude Code na thread.

## Visão geral

```mermaid
flowchart LR
    P[Conversa do projeto] --> T1[Thread: planejar]
    P --> T2[Thread: implementar]
    T1 --> S["Servidor de Remote Control<br/>na pasta do repositório"]
    T2 --> S
    S --> R["Repositório, plan.md,<br/>skills e workflows da máquina"]
```

| Peça | Regra |
| --- | --- |
| Projeto do Claude | Um por produto. Se o produto tem vários repositórios, todos ficam no mesmo projeto |
| Servidor de Remote Control | Um por pasta de repositório. Atende várias threads |
| Thread | Duas por issue: uma para refinar e planejar, outra para implementar, encerrar e fazer a retrospectiva |
| Linear ou Plane | Continua sendo a fonte das tarefas. O Claude Projects só executa |

### Nomes

| Item | Padrão | Exemplo |
| --- | --- | --- |
| Projeto do Claude | `<organização>-<produto>` | `acme-loja` |
| Servidor | `<organização>-<produto>-server` | `acme-loja-server` |
| Thread | `<ISSUE-ID>: <etapa>` | `DEV-123: planejar` |

O sufixo `-server` separa o servidor das sessões na lista do Claude. O nome do servidor é só um título: o Claude acha onde abrir a thread pela máquina e pela pasta.

### Onde a thread roda

| | Remote Control | Nuvem |
| --- | --- | --- |
| Arquivos | A pasta que já está na máquina | Um clone novo do GitHub em cada thread |
| Skills, workflows e MCP | Os instalados na máquina | Os do repositório e os da conta no claude.ai |
| Memória do projeto do Claude (**Project settings > Memory**) | Não é carregada na thread | É carregada na thread |
| Memória automática do Claude Code (`~/.claude/projects/<projeto>/memory/`) | A da máquina, a mesma das sessões no terminal (a confirmar no teste) | A da máquina não chega à nuvem |
| Use para | O fluxo `adlc-*`, bancos locais, rede interna e repositórios fora do GitHub | Dúvidas sobre o código e ajustes pequenos |

O fluxo `adlc-*` roda por Remote Control. O `plan.md` não vai para o git, então uma thread de implementação na nuvem não o encontraria.

## 1. Preparar a máquina

Uma vez por máquina.

1. Atualize o Claude Code. O Projects exige a versão 2.1.302 ou posterior.

   ```bash
   claude update
   ```

2. Rode `claude` e entre com `/login`, na mesma conta do claude.ai. API key não funciona com o Remote Control.
3. Atualize as skills e os workflows do Dev-OS. Repita este passo depois de cada mudança no Dev-OS.

   ```bash
   cd ~/dev-os && git pull && ~/dev-os/scripts/update-all.sh
   ```

4. Instale a `hccs` e a `hccr`, as funções de zsh que abrem o servidor e as sessões no herdr. Depois, abra um terminal novo. Exige `zsh`, `python3` e `hc`.

   ```bash
   ~/dev-os/herdr/setup-hccr.sh
   ```

5. Em cada repositório que ainda não passou pelo setup, rode a `/adlc-setup` em uma sessão no terminal. Ver [Setup](development-flow.md#1-setup).

**Permissões:** quando o modo automático está disponível, as threads rodam em modo automático, com as permissões do seu usuário na máquina. Se ele alcança produção, restrinja esse acesso antes.

## 2. Ligar o servidor

Um por pasta de repositório:

```bash
cd <pasta do repositório>
hccs <organização>-<produto>
```

A [`hccs`](../herdr/README.md#hccr-and-hccs) acrescenta o `-server` ao nome, dá esse nome à aba do herdr e inicia o servidor em `same-dir`. Em um SSH puro, ela cria o terminal no herdr. Se já houver um servidor com o mesmo nome, ela mostra onde ele está e não abre outro.

Na primeira vez em cada pasta, confirme no terminal que confia nela e que quer ativar o Remote Control. Para sair e deixar o servidor rodando, use `Ctrl+\`.

Sem a `hccs`, rode o comando por extenso em uma aba do herdr:

```bash
claude remote-control --name "<organização>-<produto>-server" --spawn=same-dir
```

- **Por que `same-dir`:** as threads de planejamento e de implementação precisam ver o mesmo `plan.md`. Com `worktree`, cada thread teria a sua cópia do repositório, sem o plano. Se o servidor perguntar o modo, escolha `1`. A tecla `w` troca o modo com o servidor ligado, então não a use.
- **`claude remote-control` não é `claude --remote-control`:** o primeiro é o servidor, que aceita threads novas. O segundo, usado pela `hccr`, abre uma sessão só.
- **O terminal do servidor só mostra o status.** As conversas ficam nas threads.
- **Mantenha o servidor ligado.** Se ele parar, as threads daquela pasta param também.

## 3. Criar o projeto

1. Em [claude.ai/code](https://claude.ai/code), abra **Projects > New project**. Preencha o nome, o objetivo em uma linha e os repositórios do GitHub.
2. Em **Project settings > General > Project instructions**, cole as [instruções](#instruções-do-projeto) com o bloco "Dados do projeto" preenchido.
3. Com o servidor ligado, aprove a pasta em **Project settings > Environment** (**Configurações do projeto > Ambiente**). Em **Seu computador**, clique em **Adicionar** e escolha a pasta do repositório, que aparece sob o nome da máquina. A partir daí, o Claude usa a pasta sem pedir autorização.
4. Se aparecer um cartão de autorização no chat, a pasta não está nessa lista. Ao autorizar por ele, deixe a opção **Worktree** desligada.

Na mesma tela, **Ambiente de nuvem** e **Repositórios em cada thread** valem só para as threads na nuvem. A VPS não é cadastrada ali: ela aparece na lista quando o servidor está ligado.

### Instruções do projeto

Entra aqui só o que não está no `AGENTS.md`, que a thread já lê. Mudanças nas instruções valem para threads novas.

Uma correção que vale para as próximas threads vai para estas instruções ou para o `AGENTS.md`. O Claude tende a guardá-la na memória do projeto, que a thread por Remote Control não carrega. Revise o texto depois das primeiras três a cinco issues e sempre que o projeto mudar de fase.

A linha **Onde roda** continua necessária mesmo com a pasta aprovada: a aprovação diz o que o Claude pode usar, e não que ele deve usar. Sem a linha, a thread pode abrir na nuvem ou só editar os arquivos da pasta, sem as skills da máquina. Se o projeto usa mais de uma pasta, acrescente o caminho de cada uma e para que serve.

A página no Notion só é lida se a thread tiver acesso ao Notion, por um conector ou servidor MCP. Confira isso na máquina antes do primeiro planejamento.

```markdown
# Dados do projeto
- Produto: <o que faz e para quem, em uma frase>
- Repositórios: <URL de cada um>
- Tracker: <Linear | Plane>, <URL do projeto no tracker>, prefixo <DEV-NNN>
- Página do projeto no Notion: <URL da página>. Tem a descrição, as decisões, os aprendizados e o logbook do projeto: consulte antes de refinar ou planejar.
- Onde roda: Remote Control, na pasta aprovada em Ambiente
- Restrições: <o que não fazer neste projeto, ou "nenhuma">

# Etapas
Cada etapa começa quando eu peço. Se faltar algo de que ela precisa (comando, acesso, conector ou arquivo), pare e diga exatamente o que falta, em vez de supor ou improvisar.
Se a etapa teve atrito (contorno, repetição ou bloqueio) ou eu corrigi o seu trabalho, diga na entrega o que teria evitado isso e ofereça a correção da causa no lugar dela: AGENTS.md (repositório), estas instruções (projeto) ou dev-os (skills e workflows).

1. Refinar: /grilling com /domain-modeling (issue vaga) ou /tlc-discover (issue sem forma).
   Pronto quando não restar decisão em aberto. Entregue o caminho do design doc, se houver, para o pedido do planejamento.
2. Planejar: /adlc-plan <ISSUE-ID>
   Pronto quando eu aprovar o plano na thread e você entregar o comando do adlc-implement. Se houver mudanças fora de .specs/ (GLOSSARY.md, ADRs), proponha o commit delas: o adlc-implement só começa com a árvore limpa.
3. Implementar: confira que a pasta está na branch base atualizada ou na branch desta issue; em outra branch, pare e me avise. Depois rode, sem alterar, o comando que a /adlc-plan entregou.
   Quando o resultado trouxer `next`, faça as chamadas dele nesta mesma thread. Pronto quando um resultado vier sem `next`: entregue o link do PR, o resultado do gate e cada item de `user_actions`.
4. Encerrar, depois do meu merge: /post-merge-cleanup e /logbook.
   Pronto quando a issue estiver concluída no tracker, o logbook estiver gravado e eu souber quais branches ficaram e por quê.
5. Retrospectiva: /adlc-retro.
   Pronto quando cada proposta que eu escolher estiver aplicada. A que muda uma skill ou um workflow do fluxo sai como texto pronto, para eu levar ao projeto do dev-os, que é a fonte deles.

Projeto ou design doc novo, antes da etapa 1: /tlc-discover, /grill-with-ui e /tlc-tickets.

# Threads
Para quem abre as threads, na conversa do projeto:

- Abra uma thread para refinar e planejar e outra para implementar, encerrar e fazer a retrospectiva. Título: "DEV-123: planejar", "DEV-123: implementar".
- A thread só conhece o pedido que recebe e estas instruções. Inclua nele o objetivo, o escopo, o que já foi descartado e as decisões da memória do projeto que valem para ela. Para issue, página, PR e arquivo, passe o link ou o caminho em vez de copiar o conteúdo. Na implementação, inclua também o comando completo da /adlc-plan e a branch.
- Cada pasta tem uma única cópia dos arquivos. Enquanto uma implementação roda nela, a única etapa que pode correr em paralelo é planejar outra issue, gravando só em .specs/. As demais esperam.
- Se a issue depende de outra sem merge, ou se o pedido contraria a issue ou uma decisão registrada, me avise antes de abrir a thread.

# Só com o meu OK
- Merge, deploy e qualquer ação em produção.
- Migrar ou excluir dados fora do ambiente local.
- Criar ou apagar issues e mudar o escopo delas. As mudanças de status que as etapas fazem são livres.
```

## 4. Usar no dia a dia

Peça uma etapa por vez, na conversa do projeto:

| Etapa | O que pedir | O que volta | O que depende de mim |
| --- | --- | --- | --- |
| Planejar | "Planeje a DEV-123" | `plan.md` e o comando do `adlc-implement` | Responder às perguntas e aprovar o plano, na thread |
| Implementar | "Implemente a DEV-123" | PR com o resultado do gate e as pendências | Resolver as pendências e fazer o merge |
| Encerrar | "Fiz o merge da DEV-123, pode encerrar" | Branches removidas, issue em Done, logbook e decisões atualizados no Notion, e até três aprendizados propostos | Escolher os aprendizados que entram na página |
| Retrospectiva | "Rode a retro da DEV-123" | Propostas de melhoria no ambiente do agente, da mais grave para a menos grave | Escolher as que serão aplicadas |

- **Acompanhar:** no **Overview**, olhe os grupos **Waiting on you** e **Ready for review**. Para um resumo, pergunte "o que precisa de mim?" na conversa.
- **Responder a uma permissão:** responda dentro da thread. Uma resposta na conversa do projeto não a libera.
- **Paralelo:** comece com duas ou três threads. A revisão é minha, e cada thread consome o limite do plano.
- **Decisões que valem para as próximas threads:** as de código vão para o `AGENTS.md` ou um ADR, e as do projeto, para a seção Decisões da página no Notion. A `logbook` do Notion grava lá, sem perguntar, só as que limitam outra issue, mudam o combinado com o cliente, substituem uma anterior ou são difíceis de desfazer. As demais ficam na entrada do dia. No encerramento da issue, ela propõe até três aprendizados e grava só os que eu escolher. A memória do projeto do Claude serve à conversa e às threads na nuvem. A memória automática do Claude Code é outra: fica na máquina.

### O que fica fora das threads

- A `/adlc-setup` tem `disable-model-invocation: true`, então o Claude não consegue chamá-la. Rode-a em uma sessão no terminal.
- A `/grill-with-ui` abre uma página na máquina em que a thread roda. Em uma VPS, siga o [guia de acesso remoto](../docs/grill-with-ui-remote.md).

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| A máquina ou a pasta não aparece | Confira se o servidor está ligado na pasta e se a conta é a mesma do claude.ai |
| "Lost contact with your folder" | Ligue o servidor de novo, na mesma pasta e com o mesmo comando. As sessões voltam se ele parou há menos de cerca de quatro horas |
| A `hccs` diz que o terminal já existe | Entre com o `hc attach` que ela mostra e rode a `hccs` de novo lá dentro |
| O servidor encerrou sozinho | Acontece depois de uns 10 minutos sem rede. Ligue de novo |
| "Claude is out of date on your device" | Rode `claude update` na máquina e reinicie o servidor |
| A implementação não acha o `plan.md` | Confira se o servidor está em `same-dir` e se a opção **Worktree** estava desligada no cartão |
| O `adlc-implement` para na conferência inicial | A mensagem diz o que falta. Se forem mudanças fora de `.specs/`, faça commit ou stash antes de rodar de novo |
| A `/adlc-plan` não está disponível | Atualize o Dev-OS na máquina e abra uma thread nova. A chamada por thread exige a versão 3.2.0 |
