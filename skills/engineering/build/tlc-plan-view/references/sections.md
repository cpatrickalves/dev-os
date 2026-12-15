# Sections of a tlc-spec-lean plan

For each section of `plan.md`: the purpose line the page prints under the heading (copy it in the
plan's language), and what the explanation boxes in that section owe the reader.

| Section | Purpose line (pt) | Purpose line (en) |
| --- | --- | --- |
| Problem | O que está errado hoje, quem é afetado e quanto custa. A última frase diz o que muda para o usuário quando a entrega sair. | What is wrong today, who pays for it and what it costs. The last sentence says what changes for a user when this ships. |
| Must never | O que não pode acontecer, com o mecanismo que impede cada dano e o critério cujo teste falha sem esse mecanismo. | What must never happen, with the mechanism that prevents each harm and the criterion whose test fails without that mechanism. |
| External behavior | O comportamento de terceiros em que o plano se apoia, e como cada um foi verificado. | The third-party behavior the plan relies on, and how each one was verified. |
| `**Break the plan:**` | O que um agente novo encontrou ao tentar quebrar o plano antes de você ler, e o que mudou por causa disso. | What a fresh agent found when it tried to break the plan before you read it, and what changed because of it. |
| Criteria | O que o sistema precisa fazer, em critérios testáveis. Cada critério vira um teste quando o plano é construído. | What the system must do, as testable criteria. Each one becomes a test when the plan is built. |
| Human tasks | O que só uma pessoa consegue cumprir, com o dono e o momento de cada tarefa. O build e as revisões deixam essas tarefas por fazer. | What only a person can close, with the owner and the moment of each task. The build and the reviews leave these tasks undone. |
| Shape | O caminho que a mudança percorre no código e o que ela altera no que já existe. | The path the change takes through the code and what it changes in what already exists. |
| Changes underneath | O que já existe e muda de comportamento: termos do domínio, dados gravados e quem lê esses dados. | What already exists and changes: domain terms, stored data and who reads that data. |
| Surface | As interfaces externas que mudam: rotas, entradas, saídas e quem pode chamar. | The external interfaces that change: routes, inputs, outputs and who may call them. |
| Landing | As decisões caras de desfazer, com o formato exato e a alternativa rejeitada. | The decisions that are expensive to reverse, with their exact shape and the alternative rejected. |
| Out of scope | O que fica fora desta entrega e por quê. | What this delivery leaves out, and why. |
| Assumptions | Decisões tomadas sem pergunta explícita. `n` significa que ninguém confirmou ainda. | Decisions taken without an explicit question. `n` means nobody has confirmed it yet. |
| Answers | As suas respostas às perguntas do planejamento, literais, e o que carrega cada uma no plano. | Your replies to the planning questions, verbatim, and what carries each one in the plan. |
| Differences from the source | Onde o produto se afasta do design ou da captura de origem, com a decisão que aprovou cada diferença. | Where the product departs from the source design or capture, with the decision that approved each departure. |
| Sources | De onde vem cada informação do plano, e se ela obriga (binding) ou só informa. | Where each part of the plan comes from, and whether it binds or only informs. |

## What each explanation owes

**Criterion.** Say in plain words what a user or a caller observes when the criterion holds. Name
the EARS pattern only when it changes the meaning (`WHILE` is a state that must hold, `IF` is an
error path). Walk one example through the rule when the criterion has examples; when it has none
and the rule is abstract, give one and mark it inferred. Link the Shape step that implements it.

**Human task.** Say why no agent can close it (the login, the approval or the open PR it waits
on) and what stays unfinished until its owner does it. Say what a reviewer should check: whether
the owner and the moment are right, and whether a criterion above waits on a person too.

**Shape step.** Say what the module does today (from the plan's own words) and what this change
adds to it. `(exists)`, `(new)` and `(door N)` are markers of the plan; explain them once, in the
section's first box.

**Landing door.** Say what becomes hard to change once it ships and why the rejected alternative
lost, in one sentence each. Say what a reviewer should check: usually whether the literal shape is
the one they want to live with.

**Assumption.** Say what was assumed, what happens if it is wrong, and whether a human confirmed it
(`y`) or not (`n`). Every `n` row is also a pending decision at the end of the page.

**Must never row.** Say the harm in one sentence and how the mechanism stops it, and link the
criterion and the door it names. Say what a reviewer should check: whether a harm they fear is
missing from the table.

**External behavior row.** Say what the plan gets wrong if the third party behaves otherwise, and
how strong the evidence is: `sandbox`, `test` and `production` were seen; `doc` and `vendor
support` were promised.

**Break the plan line.** Say what the round found and link each passage the plan changed because
of it. `not owed` gets the reason in one sentence.

**Table box** (Changes underneath, Out of scope, Answers, Sources, Surface). One box under the
whole table: what the table is for and the row a reviewer should look at first, with the reason.

## Attention points

An attention point is something in the plan that does not add up, found by reading the plan
against itself. Look for:

- a cross-reference that points at the wrong item (a row naming "critério 21" for a behaviour
  criterion 15 creates);
- a reader in `Changes underneath` with neither a criterion nor an `Out of scope` row;
- a sentence of `Problem` that no criterion covers;
- a criterion with no concrete value, or one that no single run can settle;
- a door in `Landing` that no criterion or Shape step uses;
- an `Assumptions` row with `y` that no quoted reply backs: in `## Answers`, or in the row's
  rationale when the plan has no such section;
- a `Must never` row whose criterion does not exercise its mechanism;
- an `External behavior` row marked `assumed`, or one about what a call does besides (an email, a
  notification, access granted) known only by `doc` or `vendor support`;
- a clause of an `## Answers` reply that none of the criteria it names carries.

Each one names the passages it compares, with links to both, and says what to ask the planner.
Write none when none is found: an invented problem costs the reviewer more than a missed one.
