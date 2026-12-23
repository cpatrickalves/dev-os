# Fluxo de desenvolvimento

O ADLC (Agentic Development Life Cycle): como uma ideia vira um PR revisado, etapa por etapa, com a skill, o workflow ou o plugin que executa cada uma.

- **Fonte:** este documento. O bloco do Notion de onde ele veio, ["Versão 3.0 (10/2026)" na página AI SDLC](https://app.notion.com/p/cpatrickalves/AI-SDLC-38a589e3b25081878111fd8219e20824#3f0589e3b25080daa78fe8b9860d9778), foi corrigido em 2026-12-06 para dizer o mesmo. Ver [Sincronização com o Notion](#sincronização-com-o-notion).
- **Conferido em:** 2026-12-06, contra as versões da tabela; os nomes `adlc-*` e a seção 1 são de 2026-12-11, e as versões sincronizadas com o upstream, com os dois workflows, são de 2026-12-14. Ver [Versões conferidas](#versões-conferidas).

## Visão geral

```mermaid
flowchart TD
    A[adlc-setup] --> B[Planejamento do projeto]
    B --> C[Issue no tracker]
    C --> D{A issue está bem definida?}
    D -- vaga --> E[grill-with-docs]
    D -- sem forma --> F[tlc-discover]
    D -- sim --> G[adlc-plan]
    E --> G
    F --> G
    G --> H{Plano aprovado?}
    H -- revisar --> I[the-fool, tlc-plan-view, grill]
    I --> G
    H -- sim --> J[adlc-implement]
    J --> K[PR com resumo do run]
    K --> L[Pessoa resolve pendências e faz o merge]
    L --> M[adlc-retro]
```

| Fase | Frequência | Quem conduz | Entrega |
| --- | --- | --- | --- |
| [1. Setup](#1-setup) | Uma vez por repositório, e de novo quando a `/adlc-setup` muda | Pessoa com o agente | Skills e workflows instalados, `AGENTS.md`, tracker registrado, checks automáticos |
| [2. Planejamento do projeto](#2-planejamento-do-projeto) | Uma vez por projeto ou por design doc | Pessoa com o agente | Design doc e tickets no tracker |
| [3. Planejamento da tarefa](#3-planejamento-da-tarefa) | Uma vez por issue | Pessoa com o agente | `plan.md` aprovado |
| [4. Execução](#4-execução-com-o-adlc-implement) | Uma vez por plano | Workflow, sem perguntas | PR revisado, gate verde, issue em In Review |
| [5. Retrospectiva](#5-retrospectiva) | Ao fim de uma sessão difícil | Pessoa | Novos checks e padrões de código |
| [6. Revisões periódicas](#6-revisões-periódicas) | A cada 15 dias | Pessoa | Ideias de refatoração que voltam ao início do fluxo |

## 1. Setup

### 1.1 Na máquina

Com o Dev-OS clonado em `~/dev-os`, instale a skill de setup e o registro de uso de skills. São os dois únicos passos feitos à mão; o resto a `/adlc-setup` instala.

```bash
~/dev-os/scripts/import-skills.sh --only adlc-setup   # vai para ~/.claude/skills, vale para todo projeto
~/dev-os/scripts/setup-skill-hook.sh                  # registro de uso de skills
```

Depois de um `git pull`, `~/dev-os/scripts/update-all.sh` atualiza o que já está instalado.

### 1.2 No repositório do projeto, com a `/adlc-setup`

```
/adlc-setup [audit | install | agents | python | typescript | hooks | ci | standards]
```

Rode uma vez por projeto, e de novo quando a versão da skill for maior que a registrada em `docs/agents/adlc-setup.md`. Cada passo confere o que já existe antes de gravar, então a segunda execução só faz o que faltou ou o que a versão nova acrescentou. Sem argumento, ela roda os dez passos; um argumento restringe a execução a uma parte.

```mermaid
flowchart TD
    A["1. Instala o que o fluxo usa<br/>skills, workflows, plugins, MCP"] --> B["2. AGENTS.md<br/>cria ou renomeia o CLAUDE.md"]
    B --> C["3. adlc-setup-agent-docs<br/>tracker e documentos de domínio"]
    C --> D["4 e 5. Audita os checks<br/>e combina o plano"]
    D --> E["6 a 9. Checks por linguagem,<br/>hooks, CI, CODING_STANDARDS.md"]
    E --> F["10. Verifica e grava<br/>docs/agents/adlc-setup.md"]
    C -.grava.-> C1["docs/agents/*.md<br/>bloco Agent skills"]
    E -.grava.-> E1["make check, hooks, CI"]
```

1. **Instala o que o fluxo usa.** O script `check-flow.sh` da skill lista as skills, os workflows, os plugins, os servidores MCP e as CLIs que o fluxo usa, cada um como presente, desatualizado ou ausente, e imprime os comandos do Dev-OS que instalam o resto. A skill executa esses comandos. Eles usam a opção `--only` dos scripts de instalação, que seleciona pelo nome, sem o seletor interativo.
   - CLI ausente (`git`, `gh`, `node`, `npx`, `python3`, `make`, `claude`) não é instalada: a skill avisa qual falta e o que deixa de funcionar.
   - O plugin `linear` só entra quando as issues do projeto ficam no Linear.
   - Uma skill instalada agora só é carregada na próxima sessão. Quando precisa de uma delas na mesma execução, a `/adlc-setup` lê o `SKILL.md` direto de `~/.claude/skills/`.
2. **Cria o `AGENTS.md`.**
   - Sem `AGENTS.md` nem `CLAUDE.md`: roda o `/init` e renomeia o `CLAUDE.md` gerado para `AGENTS.md`.
   - Só com `CLAUDE.md`: pergunta se renomeia para `AGENTS.md`. A pergunta vem antes do passo 3 porque a `adlc-setup-agent-docs` edita o `CLAUDE.md` quando ele existe.
   - Com `AGENTS.md`: mantém.
   - Depois, mostra as [instruções permanentes](#instruções-permanentes-do-agentsmd) e pergunta quais entram; roda a `claude-md-improver` (plugin `claude-md-management`) sobre o arquivo; e move para `.claude/rules/*.md`, com `paths:` no frontmatter, as instruções que valem só para parte do código. Essas regras só entram no contexto quando o agente toca os arquivos do padrão.
3. **Registra o tracker e os documentos de domínio**, com a `adlc-setup-agent-docs` (cópia da `setup-matt-pocock-skills`, do Matt Pocock). Ela pergunta onde ficam as issues e como é o layout dos documentos de domínio, e grava:
   - `docs/agents/issue-tracker.md` e `docs/agents/domain.md`;
   - `docs/agents/triage-labels.md`, só quando a skill `triage` está instalada;
   - o bloco `## Agent skills` no `AGENTS.md`.

   Ela não cria o `GLOSSARY.md`. O glossário nasce quando a `domain-modeling` resolve o primeiro termo, o que acontece dentro da `grill-with-docs` e da `grill-with-ui`. Ter um vocabulário compartilhado com o agente é o motivo deste passo: os dois lados passam a usar os mesmos termos.
4. **Audita os checks** (passo 4) **e combina o plano** (passo 5). Com o argumento `audit`, ela mostra o que falta, do passo 1 e deste, e para.
5. **Instala os checks determinísticos** (passos 6 a 9) e escreve os arquivos que o code review lê:
   - lint e formatação (ruff ou Biome), tipos (mypy `strict` ou `tsc`), testes com cobertura (pytest ou Vitest);
   - testes separados em unitários sem rede, integração e quarentena;
   - gitleaks para segredos, conferência do lockfile e build;
   - hooks de pre-commit e pre-push;
   - `make check` como ponto único de entrada, e o CI no GitHub Actions rodando os mesmos alvos;
   - `CODING_STANDARDS.md` com as regras que dependem de julgamento, e ponteiros no `AGENTS.md`.

   Em projeto existente, pergunta entre corrigir agora ou registrar uma linha de base que não pode crescer.

   Os ponteiros do `AGENTS.md` listam as checagens que um PR precisa passar e, se o repositório tiver, o atalho que pula a checagem quando a mesma árvore já passou (por exemplo, um `make check-pre-push`). O `adlc-implement` usa essa lista como os comandos do gate e roda o atalho no lugar do comando que ele cobre.
6. **Verifica e registra** (passo 10). Roda o `make check` e os hooks, e grava `docs/agents/adlc-setup.md` com a versão da skill, a data e o resultado de cada passo. É esse arquivo que diz, numa execução futura ou em outro clone, se o setup está atrás da skill.

Fora da skill, o plugin `claude-code-setup` continua opcional: peça `recommend automations for this project`. Ele lê o repositório e recomenda hooks, subagentes, skills, plugins e servidores MCP.

### Instruções permanentes do `AGENTS.md`

<details>
<summary>Texto em PT-BR</summary>

```markdown
# Preferências do usuário

- Nunca mencione IDs de issues no código ou em comentários de código.
- Inclua o ID da issue no título do commit, mas nunca mencione Claude em mensagens de commit.
- Comunique-se sempre em PT-BR com linguagem clara e fácil de entender. Ao explicar um conceito ou problema técnico, descreva primeiro o problema em linguagem cotidiana — com exemplos concretos quando ajudarem — e só depois passe aos termos técnicos. Não presuma que o jargão é conhecido; explique cada termo técnico na primeira ocorrência.
- Na comunicação e na escrita, seja objetivo e profissional; não use metáforas nem termos antropomórficos que substituam a explicação, e evite anglicismos que tenham equivalente natural em português (mantendo apenas os consagrados, como smoke test, hash, JWT, token).
- Nunca marque uma tarefa como concluída sem provar que funciona. Rode testes, confira logs, demonstre a correção.
- Não é preciso commitar arquivos de spec e plano; eles devem existir apenas localmente durante o desenvolvimento, e o que for relevante deve virar documentação do projeto.

## Tracer bullets

- Ao construir funcionalidades, implemente primeiro uma fatia mínima de ponta a ponta, colha feedback e só então expanda.
- O termo tracer bullet vem do livro The Pragmatic Programmer: escreva código que gere feedback o mais cedo possível. Tracer bullets são fatias pequenas de funcionalidade que atravessam todas as camadas do sistema, permitindo testar e validar a abordagem cedo. Isso ajuda a identificar problemas potenciais e confirma que a arquitetura geral é sólida antes de investir tempo significativo no desenvolvimento.
```
</details>

O texto fica em `assets/agents-permanent-instructions.md`, dentro da `adlc-setup`; ao mudá-lo, mude os dois lugares.

## 2. Planejamento do projeto

```mermaid
flowchart LR
    A([Ideia vaga]) --> B[tlc-discover]
    B --> C[".design/&lt;name&gt;.md"]
    C --> D[grill-with-ui]
    D --> E["Design doc revisado<br/>GLOSSARY.md, ADRs"]
    E --> F[tlc-tickets]
    F --> G([Tickets no tracker])
```

1. **`tlc-discover`**
   - Entrada: uma ideia vaga.
   - Saída: `.design/<name>.md`, um design doc com o problema, as decisões e as fatias verticais.
   - Frequência: uma vez por projeto.
   - Alternativas: `tlc-prd`, que produz só o PRD e para antes do design técnico; ou o [PRD-Creator](https://github.com/buildermethods/bm-skills), que cria o PRD e os milestones.
2. **`grill-with-ui`**
   - Entrada: o design doc.
   - O que faz: entrevista numa página local do navegador, com todas as perguntas da rodada visíveis, cada uma com a recomendação do agente. Ao finalizar, grava `.grills/<slug>-grill.md`, aplica as decisões no documento revisado, grava os termos no `GLOSSARY.md` e oferece ADRs.
   - Em servidor remoto por SSH, a página usa as portas 4700 a 4704 (`docs/grill-with-ui-remote.md`).
3. **`tlc-tickets`**
   - Entrada: o design doc.
   - Saída: tickets com problema, critérios EARS, limites e decisões, criados no tracker (Linear, Jira ou GitHub Issues) depois de uma confirmação.
   - Frequência: uma vez por design doc.

## 3. Planejamento da tarefa

### 3.1 Refinar a issue

Escolha um caminho:

| Situação da issue | Caminho |
| --- | --- |
| Já decidida, mas vaga | `/grill-with-docs` |
| Sem forma | `tlc-discover` |
| Menos de três arquivos e nenhuma decisão difícil de reverter | Direto para o [3.2](#32-gerar-o-plano-com-a-adlc-plan) |

**`/grill-with-docs`** chama duas skills. A `grilling` entrevista em rodadas até não sobrar decisão pendente. A `domain-modeling` grava os termos no `GLOSSARY.md` e as decisões difíceis de reverter em `docs/adr/`. Ela não gera plano nem spec.

**`tlc-discover`** vale para três casos: ainda não está claro se a feature deve ser feita; existem duas arquiteturas possíveis; errar sai caro, como numa migração de dados ou num contrato público.

- Ela gera `.design/<name>.md`, que é entrada da `tlc-spec-lean`. Passe o path desse arquivo na chamada do planejamento e, na revisão, confira se ele aparece em `## Sources` do `plan.md`.
- Ela não grava o `GLOSSARY.md`. Se o projeto usa glossário, rode a `domain-modeling` depois.

### 3.2 Gerar o plano com a `/adlc-plan`

```
/adlc-plan <ISSUE-ID> [branch base]
```

A skill executa quatro passos:

```mermaid
flowchart TD
    A([Issue]) --> B[Move a issue para In Progress]
    B --> C[Lê a issue, os comentários,<br/>os anexos e as issues ligadas]
    C --> D["Grava captures/issue.md"]
    D --> E[Pergunta as decisões de produto]
    E --> F[Escreve o plan.md]
    F --> G{Escreve em terceiros ou<br/>tem decisão difícil de desfazer?}
    G -- sim --> H[Sub-agente novo tenta<br/>quebrar o plano]
    G -- não --> I[Break the plan: not owed]
    H --> J[validate_plan.py]
    I --> J
    J --> K[logbook: aprovar o plano]
    K --> L{O que vem agora?}
    L -- Grill with docs --> M[grilling + domain-modeling]
    L -- Grill with UI --> N[grill-with-ui]
    L -- outra resposta --> O[Ajusta o plano]
    M --> P[Decisões entram no plan.md]
    N --> P
    O --> J
    P --> J
    L -- Approve and hand over --> Q[Linha Approved]
    Q --> R[logbook: plano aprovado]
    R --> S([Comando do adlc-implement])
```

1. **Move a issue para In Progress e lê a issue.** O tracker é descoberto pelo formato do ID e pelos sinais do projeto. Depois ela lê a descrição, todos os comentários, os anexos e cada issue ligada, um nível de profundidade.
2. **Planeja com a `tlc-spec-lean`.**
   - Grava a issue, os comentários e os trechos relevantes das issues ligadas em `.specs/features/<feature>/captures/issue.md`, antes da primeira pergunta. O revisor do workflow roda sem esta conversa e lê o pedido desse arquivo.
   - Pergunta toda decisão de produto, com recomendação, antes de apresentar o plano. Um comentário ou uma issue ligada que contradiz a descrição vira pergunta.
   - Escreve em `## Human tasks`, e não como critério, o que só uma pessoa consegue cumprir: uma tela com login de um serviço de fora, uma aprovação, um resultado que só existe com o PR aberto. Cada tarefa é uma linha com o dono, o momento e onde o resultado fica. Um plano sem tarefa desse tipo não tem a seção.
   - Sempre escreve o `plan.md`, inclusive para a mudança pequena que a `tlc-spec-lean` sozinha construiria sem plano, porque o workflow só aceita um `plan.md`.
   - Quando o plano escreve em sistema de terceiros ou tem decisão difícil de desfazer, um sub-agente novo tenta quebrá-lo antes de o plano ser apresentado: procura como ele causaria dano se fosse construído como está. É uma rodada só, e o resultado fica na linha `**Break the plan:**`. Sem esses dois casos, a linha registra `not owed`.
   - Roda `validate_plan.py` antes de apresentar.
3. **Registra no logbook e pergunta o próximo passo.** Antes da pergunta, a skill `logbook` grava o path do `plan.md` e a pendência "aprovar o plano", para que uma sessão futura saiba onde o trabalho parou. As opções:
   - **Grill with docs**: a entrevista no terminal, com `grilling` e `domain-modeling` sobre o `plan.md`.
   - **Grill with UI**: a `grill-with-ui` com o `plan.md` como documento de origem.
   - **Approve and hand over**: esta escolha é a aprovação. A skill escreve a linha `**Approved**` com as palavras do usuário.

   Depois de um grill, o que foi decidido entra no `plan.md`, o validador roda e a pergunta volta. Qualquer outra resposta é tratada como feedback sobre o plano. Só a terceira opção encerra o passo.
4. **Entrega o comando do workflow.** O logbook passa a dizer "plano aprovado", e a skill termina com o comando preenchido. Ela lista os arquivos alterados fora de `.specs/`, porque o workflow não inicia com a árvore suja.

Uma decisão ainda em aberto não deve ser resolvida dentro do plano. Ela é resolvida antes, com um ADR, um RFC ou um spike, e o plano registra só a opção vencedora. A `grill-with-docs` produz os ADRs e o glossário, e cumpre esse papel.

### 3.3 Revisar o plano antes de aprovar

A revisão acontece enquanto a pergunta do passo 3 está aberta:

- **`tlc-plan-view`** para ler o plano. Ela gera uma página de revisão (artifact do Claude ou HTML local) que mantém cada critério, porta e premissa literal e acrescenta explicações em linguagem simples, diagramas, as decisões pendentes e um botão que copia o feedback.
- **`the-fool`** quando houver desconfiança das escolhas do plano. Ela só contesta; não propõe solução.
- **Grill** (opção 1 ou 2 da pergunta) quando o plano tiver linhas em `## Landing`, ou seja, decisões difíceis de reverter.

## 4. Execução com o `adlc-implement`

```javascript
Workflow({name: "adlc-implement", args: {plan: "<path absoluto do plan.md>", issue: "DEV-XXX", base: "main"}})
```

- `args` aceita `{plan, issue?, base?, review_tier?}`.
- Sem `base`, o workflow usa a branch que o `CONTRIBUTING.md`, o `AGENTS.md` ou o `CLAUDE.md` indicam para PRs; sem regra escrita, a branch padrão.
- Sem `issue`, a etapa Build procura o ID no plano.
- O workflow só aceita planos da `tlc-spec-lean` 3.3.0 ou posterior.

**Dois runs.** O primeiro run para depois do PR e devolve em `next` duas chamadas, que a sessão principal faz em sequência:

1. o `adlc-code-review` sobre o PR, com o plano e a issue;
2. o `adlc-implement` de novo, com os mesmos `args`, o resultado do code review em `args.code_review` e `resumeFromRunId` igual ao runId do primeiro run.

No segundo run, as etapas até o PR voltam do cache, e o fluxo segue das correções em diante. Em outra sessão, sem `resumeFromRunId`, essas etapas conferem os arquivos e o git e não refazem o que já tem commit. No modo automático, o Claude Code só aceita uma chamada de Workflow com todos os valores escritos por extenso. Uma chamada `workflow()` dentro do run levaria o link do PR calculado na hora, e a versão 2.1.347 a bloqueou. Se o code review falhar, a sessão passa `code_review: {error: "<mensagem>"}`, e o segundo run comenta o resumo no PR e registra o logbook.

**Conferência inicial.** Antes de construir, o workflow confere quatro coisas e para se faltar uma: a árvore limpa fora de `.specs/`, a linha `**Approved**`, a linha `**Break the plan:**` e o arquivo `captures/issue.md`.

**Sem perguntas.** Ninguém responde durante o run. Onde a skill mandaria perguntar, o agente segue a fonte que vincula, ou o critério como foi aprovado, e devolve a pergunta como pendência do usuário, com um caso concreto, o que o código faz hoje nesse caso e a opção recomendada, que diz o que muda em relação a hoje. Quando duas etapas pedem a mesma coisa sobre o mesmo critério do plano ou o mesmo achado, o resumo mostra uma pendência só, com o texto da etapa mais recente e as duas origens.

```mermaid
flowchart TD
    A([plan.md aprovado]) --> B{Conferência inicial<br/>passa?}
    B -- não --> X1([Para: nada foi feito])
    B -- sim --> C[1. Build<br/>um commit por fatia]
    C --> D[2. Review<br/>agente novo, review.md]
    D --> E[3. Fix Pass<br/>uma passada]
    E --> F[4. PR]
    F --> G{Revisão e fix pass fechados<br/>e comandos verdes?}
    G -- não --> X2[PR em draft]
    G -- sim --> H[5. Code Review<br/>adlc-code-review]
    H --> I[6. PR Fixes]
    I --> J[7. Docs Audit<br/>docs-generator]
    J --> K{8. Gate verde?}
    K -- não --> L[Um reparo]
    L --> K2{Gate verde?}
    K2 -- não --> X3[PR volta a draft]
    K -- sim --> M[9. Logbook]
    K2 -- sim --> M
    X2 --> M
    X3 --> M
    M --> N(["Comentário no PR, relatório em .claude/runs/,<br/>issue em In Review se verde"])
```

A etapa Logbook roda em qualquer saída, inclusive quando outra etapa cai. A exceção é a parada do primeiro run antes do code review: o segundo run comenta e registra o fluxo inteiro.

| # | Etapa | Modelo | O que faz |
| --- | --- | --- | --- |
| 1 | Build | opus | A `tlc-spec-lean` constrói o plano fatia por fatia, com um commit por fatia. Só faz commits locais. Se ela recusar o plano, o workflow para. |
| 2 | Review | opus | Um agente novo, que não construiu nada, lê o `captures/issue.md` e o plano contra o que foi construído e escreve o `review.md`, que abre com o commit revisado na linha `verified_sha`. Cada captura de tela é comparada item a item. Vira achado o que um teste rápido confirmou ou uma diferença contra a captura; o resto vira nota. Roda uma vez por feature. |
| 3 | Fix Pass | opus | A `tlc-spec-lean` corrige os achados em uma passada, transforma o teste rápido de cada um em teste do repositório, grava a linha `**Fix pass:**` e, depois do último commit, roda uma vez os comandos de teste, build e lint. Quando a passada commitou código, o `review.md` ganha a linha `fix_pass_sha` com esse commit. Enquanto corrige, roda só o teste do que mudou. As notas não são corrigidas. A nota que descreve algo que o usuário da aplicação vê ou sofre volta como pendência do usuário, com a origem "Review, nota". Não há segunda revisão. |
| 4 | PR | sonnet | Faz push, abre o PR com as capturas que o repositório pede e comenta o link na issue. Sem revisão, sem fix pass ou com um comando vermelho, o PR sai como draft e o workflow encerra. |
| 5 | Code Review | opus | O primeiro run para aqui. A sessão principal roda o [`adlc-code-review`](#o-adlc-code-review) com o plano e a issue e relança o `adlc-implement` com o resultado. |
| 6 | PR Fixes | opus | Aplica os achados procedentes do relatório final, sob as regras de build da `tlc-spec-lean`. |
| 7 | Docs Audit | opus | A `docs-generator`, no modo restrito aos commits, sincroniza a documentação com os commits da feature. Só mexe em documentação. |
| 8 | Gate | sonnet | No HEAD final, confere a árvore limpa, os comandos de teste, build e lint pelo código de saída (com o atalho do `AGENTS.md`, quando há um), as linhas do plano e o `review.md`. Com o gate vermelho, faz um reparo e roda de novo. |
| 9 | Logbook | sonnet | Roda em qualquer saída do fluxo. Comenta no PR o resumo do run com o que depende do usuário, grava o relatório em `.claude/runs/` e registra o run com a skill `logbook`. Quando o run termina verde, move a issue para In Review. Quando não termina verde, converte o PR em draft. |

A feature está pronta quando o gate fica verde no HEAD final. O que só a pessoa pode decidir vem no comentário de fechamento do PR. As tarefas de `## Human tasks` do plano entram nessa lista antes do build, e o build e as revisões as deixam por fazer. Se uma dessas decisões for grande, planeje de novo com a `/adlc-plan`.

Quando uma etapa cai, o relatório traz o comando para retomar o run na mesma sessão com `resumeFromRunId`: as etapas concluídas voltam do cache e o run continua da que falhou.

### O `adlc-code-review`

Também roda sozinho, sobre um PR existente: `Workflow({name: "adlc-code-review", args: "<URL ou número do PR>"})`.

```mermaid
flowchart TD
    A([PR]) --> B[Setup<br/>diff, CI, padrões, issue, plano]
    B --> C{Menos de 200 linhas<br/>de produção alteradas?}
    C -- sim --> D[2 revisores<br/>thermos, matt-code-review]
    C -- não, ou tier full --> E["4 revisores<br/>+ /code-review, the-judge"]
    D --> F[Consolidação]
    E --> F
    F --> G[Final Review<br/>verificadores julgam cada achado]
    G --> H["Relatório em .claude/reviews/"]
    H --> I[Review Eval<br/>eficácia de cada revisor]
```

| Etapa | O que faz |
| --- | --- |
| Setup | Resolve o PR uma vez: commits fixados, diff salvo, linhas de produção alteradas, estado da CI, `CODING_STANDARDS.md`, descrição e comentários do PR, a issue e o plano da feature. Todos os revisores recebem o mesmo material. |
| Code Review | Revisores em paralelo, todos Opus. Com menos de 200 linhas de produção alteradas, o painel tem 2: `thermos` e `matt-code-review`. Nos demais, 4: mais o `/code-review` e a `the-judge`. `tier: "full"` força os 4. |
| Final Review | Verificadores julgam cada achado contra o código do PR, e um redator grava o relatório final em markdown e em HTML em `.claude/reviews/`. |
| Review Eval | Cruza os vereditos com os achados de cada revisor e grava a avaliação de eficácia das skills de revisão. |

## 5. Retrospectiva

```mermaid
flowchart LR
    A([Sessão difícil]) --> B["/adlc-retro"]
    B --> C{O problema é mecânico?}
    C -- sim --> D[Check determinístico<br/>linter, hook ou CI]
    C -- não --> E[CODING_STANDARDS.md]
    D --> F([make check])
    E --> G([Lido pelo code review])
```

**`/adlc-retro`** (cópia da `retro`, do Matt Pocock) lê o registro de uma sessão de agente e propõe melhorias no ambiente do agente, da mais grave para a menos grave. Ela não corrige o código nem altera arquivos: cada proposta só é aplicada depois de escolhida.

- **Entrada:** uma sessão. Sem indicação, é a sessão atual; também aceita uma sessão anterior, localizada nos logs de sessão da máquina. Ela não recebe um PR nem um período.
- **Quando rodar:** ao fim de uma sessão que foi mais difícil do que deveria, em que o agente demorou a achar algo, cometeu um erro que uma ferramenta pegaria ou ficou sem uma informação. Uma sessão sem problemas tem pouco a ensinar, e rodar depois de toda sessão produz regras de que ninguém precisava. Ela não deve ser disparada automaticamente.
- **Sessão longa:** se o contexto da sessão atual já está degradado, limpe a sessão e rode a `/adlc-retro` numa sessão nova, apontando para a anterior.

Cada proposta cai em uma categoria, e a categoria define onde a correção entra:

| O que aconteceu na sessão | Proposta |
| --- | --- |
| O agente demorou a achar um arquivo ou um fato | Um ponteiro de navegação num arquivo que ele já lê |
| Um erro que uma ferramenta pegaria | Um check determinístico: regra de linter, tipo, teste, hook ou job de CI. Se o check já existia e não estava ligado, a proposta é ligá-lo |
| O revisor deixou passar um erro que depende de julgamento | Uma regra no `CODING_STANDARDS.md`, que o agente revisor lê |
| `AGENTS.md` ou `CLAUDE.md` grande | Mover as instruções para padrões de código ou checks |
| Uma chamada de ferramenta cara para o que devolveu | Simplificar ou trocar a ferramenta |
| Linhas de instrução que não mudam o comportamento | Apagar |
| O agente não alcançou uma informação necessária | Ampliar o acesso, como gravar o log do servidor de desenvolvimento em arquivo |

Dois limites: ela vê uma sessão só, então não revisa os checks propostos antes, e pode preencher categorias com conselho genérico. Aceite só a proposta que aponta um momento concreto da sessão.

Referência: [The /retro Skill](https://www.aihero.dev/skills-retro).

## 6. Revisões periódicas

### Arquitetura, a cada 15 dias

**`/improve-codebase-architecture`** (Matt Pocock) varre o repositório à procura de módulos rasos, com interface quase tão complexa quanto a implementação, e apresenta as oportunidades de aprofundá-los num relatório HTML. Ela dá mais peso às áreas que mudaram recentemente. A oportunidade escolhida é uma ideia que volta ao início do fluxo, pela `/grill-with-docs`. É manutenção, feita sem alvo definido de antemão. O vocabulário vem da skill `codebase-design`.

### Skills de otimização de código

Estas quatro skills não são etapas do fluxo. São uma lista de consulta para quando uma refatoração ou um sistema legado pede uma análise específica.

| Skill | Uso |
| --- | --- |
| `coupling-analysis` | Analisa o acoplamento entre módulos por força, distância e volatilidade, segundo o livro "Balancing Coupling in Software Design". Ajuda a priorizar refatorações. |
| `domain-analysis` | Identifica os domínios de um código, o acoplamento entre eles e sugere bounded contexts. Dá a visão geral antes de planejar refatorações. |
| `codenavi` | Explora e mapeia um codebase desconhecido ou legado e documenta a estrutura. |
| `legacy-migration-planner` | Planeja a decomposição de monolitos e migrações de sistemas legados. |

## Inventário

Onde está cada skill, workflow e plugin que o fluxo usa.

### No Dev-OS

| Item | Tipo | Onde |
| --- | --- | --- |
| `tlc-spec-lean` | skill de terceiros, copiada | `skills/engineering/build/tlc-spec-lean/` |
| `adlc-plan` | skill | `skills/engineering/build/adlc-plan/` |
| `tlc-plan-view` | skill | `skills/engineering/build/tlc-plan-view/` |
| `adlc-setup` | skill | `skills/engineering/build/adlc-setup/` |
| `adlc-project-instructions` | skill | `skills/engineering/build/adlc-project-instructions/` |
| `adlc-setup-agent-docs` | skill de terceiros, copiada | `skills/engineering/build/adlc-setup-agent-docs/` |
| `adlc-retro` | skill de terceiros, copiada | `skills/engineering/code-review/adlc-retro/` |
| `pr-description` | skill | `skills/engineering/code-review/pr-description/` |
| `show-me` | skill de terceiros, copiada | `skills/learning/show-me/` |
| `grill-with-ui` | skill de terceiros, copiada | `skills/productivity/grill-with-ui/` |
| `improve-tech-writing` | skill | `skills/productivity/improve-tech-writing/` |
| `docs-generator` | skill | `skills/engineering/documentation/docs-generator/` |
| `matt-code-review` | skill de terceiros, copiada | `skills/engineering/code-review/matt-code-review/` |
| `coupling-analysis` | skill de terceiros, copiada | `skills/engineering/architecture/coupling-analysis/` |
| `adlc-implement`, `adlc-code-review` | workflows | `workflows/` |
| `thermos` | plugin próprio | `plugins/thermos/`, em `external-plugins.yaml` |
| `tlc-discover`, `tlc-tickets`, `tlc-prd`, `the-fool`, `the-judge`, `domain-analysis`, `codenavi`, `legacy-migration-planner` | skills externas | `external-skills.yaml`, entrada `tlc-skills` |
| `grill-with-docs`, `grilling`, `domain-modeling`, `writing-for-agents`, `codebase-design`, `improve-codebase-architecture` | skills externas | `external-skills.yaml`, entrada `mattpocock-skills` |
| `claude-md-management` (`claude-md-improver`) | plugin externo | `external-plugins.yaml` |
| `claude-code-setup` | plugin externo | `external-plugins.yaml` |
| Context7 | servidor MCP | `external-mcps.yaml` |
| `bm-prd-creator` (PRD-Creator) | skill externa | `external-skills.yaml`, entrada `bm-skills` |
| `linear` | plugin externo | `external-plugins.yaml` |

`/init` e `/code-review` vêm com o Claude Code.

A skill `logbook` fica no repositório `second-brain`, em `skills/logbook/`, e o `install.sh` de lá a instala.

O plugin `linear` não é citado pelo nome no fluxo. A `/adlc-plan` e o workflow descobrem o tracker pelas ferramentas MCP disponíveis, e é esse plugin que as fornece para o Linear.

Fora a `logbook`, todo item citado no fluxo está copiado no Dev-OS ou declarado em um catálogo. A lista do que o fluxo principal exige numa máquina fica em `scripts/check-flow.sh`, dentro da `adlc-setup`: ao acrescentar ou tirar um item do fluxo, atualize esse script.

### Estado desta máquina em 2026-12-06

- Das skills externas do catálogo, estas não estão em `~/.claude/skills/`: `tlc-discover`, `tlc-tickets`, `tlc-prd`, `improve-codebase-architecture`, `domain-analysis`, `codenavi`, `legacy-migration-planner` e `bm-prd-creator`. O `~/dev-os/scripts/install-external-skills.sh` as instala.
- O Context7 chega como conector do claude.ai, então o `install-mcps.sh` o reconhece pela URL e não o adiciona de novo.

## Sincronização com o Notion

Este documento é a fonte. O [bloco "Versão 3.0 (10/2026)"](https://app.notion.com/p/cpatrickalves/AI-SDLC-38a589e3b25081878111fd8219e20824#3f0589e3b25080daa78fe8b9860d9778) da página AI SDLC é uma cópia para leitura: ao mudar o fluxo aqui, replique a mudança lá.

Em 2026-12-06 o bloco foi corrigido nos pontos em que divergia das skills, e naquela data não havia pendência.

Em 2026-12-11 o bloco recebeu os nomes `adlc-*` e o setup feito pela `/adlc-setup`.

Em 2026-12-14 as etapas Review e Fix Pass ganharam as linhas `verified_sha` e `fix_pass_sha` do `review.md`, da `tlc-spec-lean` 3.4.0, e o bloco recebeu as duas frases.

Em 2026-12-15 as pendências do usuário ganharam o que o código faz hoje e a junção das repetidas, e a Fix Pass passou a devolver como pendência a nota de efeito visível ao usuário da aplicação. No mesmo dia, a `/adlc-plan` passou a escrever a seção `## Human tasks`, e o `adlc-implement` a listar essas tarefas como pendências do usuário. O bloco ainda não recebeu essas frases: é a pendência de sincronização.

Fora do bloco, a página mantém os nomes antigos de propósito: nas versões anteriores do fluxo, no diário e na seção de prompts.

## Versões conferidas

| Item | Versão |
| --- | --- |
| `tlc-spec-lean` | 3.4.0 |
| `adlc-plan` | 3.2.0 |
| `tlc-plan-view` | 1.4.0 |
| `grill-with-ui` | 1.4.0 |
| `adlc-setup` | 2.1.0 |
| `adlc-project-instructions` | 1.0.1 |
| `adlc-setup-agent-docs` | 1.1.0 |
| `adlc-retro` | 1.1.0 |
| `docs-generator` | 1.0.0 |
| `matt-code-review` | 1.2.0 |
| `adlc-implement` | 4.0.0 |
| `adlc-code-review` | 3.2.1 |
| `tlc-discover` (upstream) | 0.10.0 |
| `tlc-tickets` (upstream) | 1.1.1 |
| `tlc-prd` (upstream) | 1.0.0 |

As skills do Matt Pocock não têm versão no upstream. As instaladas por pacote foram lidas da cópia em `~/.claude/skills/` em 2026-12-06; as duas copiadas (`adlc-setup-agent-docs` e `adlc-retro`) vieram do upstream em 2026-12-11 e têm a versão da cópia do Dev-OS. A `adlc-setup-agent-docs` foi sincronizada de novo em 2026-12-14.
