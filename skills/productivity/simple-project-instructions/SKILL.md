---
name: simple-project-instructions
description: "Interview the user and write the project instructions and setup checklist of a claude.ai project that does not follow the ADLC flow: studying, research, documents, recurring work, or a repository without ADLC. For a project on the ADLC flow, use /adlc-project-instructions."
argument-hint: "[what the project is for]"
disable-model-invocation: true
metadata:
  version: "1.2.0"
  reference: "Ben AI, 'Claude Projects Setup Pack': https://benai.notion.site/Claude-Projects-Setup-Pack-4331124570fe81139b89d91e59559ed0; Claude Code docs, 'Projects': https://code.claude.com/docs/en/claude-projects"
---

# Simple project instructions

A claude.ai project has a coordinator, the conversation the user talks to, which opens threads that do the work. Both start from the project instructions. Weak projects share two causes: the instructions are vague, and nobody decided what runs in the cloud and what runs on the user's computer. This skill settles both in a short interview.

Talk to the user, and write the instructions, in the user's language. The template below is in Portuguese; translate its headings when the user writes in another one.

## 1. Read before asking

Look at `$ARGUMENTS`, the conversation, the files and pages the user named, the `CLAUDE.md` or `AGENTS.md` of the project's repository, and the skills and connectors this session lists. Everything found there is an answer the interview no longer needs.

If the work fits in one conversation, with no recurring context, no parallel tasks and nothing that runs for days, say that a normal chat is enough. If every task needs the user's computer and they do not want to follow it from claude.ai, say that a local session fits better. Then let the user decide.

## 2. Interview

At most 7 questions, one per turn, with `AskUserQuestion` when it is available and the answers are choices. Skip what is already answered. When the user tells everything at once, ask only about the gaps.

1. **Goal** (always first): what is the main result you want from this project, and who is it for?
2. **Tasks**: which separate tasks lead to it? Which repeat, and which can run at the same time?
3. **Sources**: what must every thread read before starting, and where does it live today?
4. **Place**: does any task need files, apps or a signed-in site that exist only on your computer, or should it run on a server you keep on? For each machine: its name, the folder, and whether threads will edit the same repository at the same time.
5. **Skills and connectors**: which ones does the work use? Are the skills on your Claude account or only on the computer?
6. **Done and limits**: how do you know a delivery is good? What should Claude never do, or ask first, and why?
7. **Last** (always): is there anything else I need to know?

Push once past a vague answer: "help me study" becomes "what should you be able to do in a month, and what would you hand over first?". Use the kind of project to choose what to press on:

| Kind | Press on | Default for "pronto quando" |
|---|---|---|
| Learning | current level, target, time per week, how to test understanding | the user answered the check questions without help |
| Research | the decision it feeds, accepted sources, how recent | every claim has a link and a date, and conflicts between sources are shown |
| Documents | audience, format, model to follow, who approves | it follows the model, and every number was checked against its source |
| Recurring work | frequency, where the result goes, what the user reads each time | the result is in the agreed place and the open items are listed |
| Repository without ADLC | how a change is delivered (branch, pull request), which check runs before, who merges | the pull request is open, the check passes, and what was not tested is named |

Rules about the code stay in the repository's `CLAUDE.md` or `AGENTS.md`, which its threads already read. If the repository has `docs/agents/adlc-setup.md`, it follows ADLC: point the user to `/adlc-project-instructions`.

Small choices are yours: pick a default and list it as an assumption.

## 3. Look for blind spots

Before writing, check each one. Ask one more question only if its answer changes the setup.

- Every task has a place to run, and everything it uses exists in that place.
- A scheduled task that runs in the cloud uses nothing that lives only on one machine.
- Every skill, file, folder and connector named was seen or given by the user. For an unknown name, leave a `<campo>` and list it as open.
- Every limit has its reason. With the reason, Claude also handles the cases the rule did not foresee.
- Each rule holds for the whole project. A detail of one task goes in that task's request.
- Nothing repeats what the user's global preferences already say.

### Cloud or your machine

| | Cloud thread | Thread on your machine (computer or server), by Remote Control |
|---|---|---|
| Reaches | uploaded files, Google Drive folders, connectors, skills on the Claude account, project memory | the folder's live files, and the skills and tools installed there |
| Does not reach | anything that exists only on your machine | the project memory, which is not loaded: a rule it must follow goes in the instructions |
| Runs | with your machines off | only while that machine is on with `claude remote-control` running in the folder, or with the Claude desktop app open and the folder on its list |

Prefer the cloud, and send to a machine only the task that needs it. When the user has already chosen a machine, follow the choice and write their reason.

In a git repository, the server gives each thread its folder in one of two modes. Pick one and say why:

- `worktree`: each thread gets its own copy. Use it when threads change the repository in parallel, or when something else uses the folder, such as scripts that install from it: a thread that switches branches there would change what they read.
- `same-dir`: all threads share the folder. Use it when a thread needs files another one left out of git, and for a folder that is not a git repository.

## 4. Write the instructions

Fill this template. Keep the order, drop the blocks and lines with nothing to say, and aim for under 2,500 characters (the setting takes 16,000). Use plain sentences, with no capitals for emphasis.

```markdown
# Objetivo
<o resultado que quero e para quem, em uma ou duas frases>

# Fontes
- <página, arquivo ou pasta, com link ou caminho>: <o que tem>. Leia antes de <tarefa>.

# Tarefas
Se faltar algo de que a tarefa precisa (arquivo, acesso, conector ou skill), pare e diga exatamente o que falta, em vez de supor ou improvisar.

- <tarefa>: <skill ou modo de fazer>. Entregue <formato> em <lugar>. Pronto quando <critério que dá para conferir>.

# Onde roda
- Na nuvem: <tarefas que só usam arquivos enviados, links e conectores>.
- Na máquina <nome>, por Remote Control: <tarefas>, na pasta <caminho>, porque <motivo>.

# Threads
- Quando uma tarefa terminar, sugira a próxima na conversa do projeto, em uma linha, com o motivo, e espere meu pedido para começar. Se não houver um próximo passo claro, não sugira nada.

# Memória do projeto
- Guarde: <preferências e regras que valem para o projeto todo>, com o motivo.
- Não guarde: <detalhes de uma tarefa só>. <Onde ficam os resultados e as decisões.>

# Só com o meu OK
- <ação>, porque <motivo>.
```

Copy the `# Threads` line as it is. Add another line to that block only for a rule the user wants fixed, such as how many threads run at once or whether to propose a thread before opening it. A softer preference about how the coordinator works can be said in the project conversation, which saves it to the memory.

Example, for a research project:

```markdown
# Objetivo
Escolher a ferramenta de atendimento da equipe até março. O resultado é uma recomendação para a diretoria.

# Fontes
- Requisitos da equipe (<link>): o que é obrigatório e o que é desejável. Leia antes de avaliar qualquer ferramenta.

# Tarefas
Se faltar algo de que a tarefa precisa (arquivo, acesso, conector ou skill), pare e diga exatamente o que falta, em vez de supor ou improvisar.

- Avaliar uma ferramenta: uma thread por ferramenta. Entregue uma página com os requisitos atendidos, o preço e os riscos. Pronto quando cada afirmação tiver link e data.
- Comparar: depois das avaliações. Entregue uma tabela e uma recomendação. Pronto quando todo requisito obrigatório tiver resposta para cada ferramenta.

# Onde roda
- Na nuvem: tudo.

# Threads
- Quando uma tarefa terminar, sugira a próxima na conversa do projeto, em uma linha, com o motivo, e espere meu pedido para começar. Se não houver um próximo passo claro, não sugira nada.

# Memória do projeto
- Guarde: critérios que eu mudar ou acrescentar, com o motivo.
- Não guarde: dados de uma ferramenta. Eles ficam na página dela.

# Só com o meu OK
- Criar conta ou pedir demonstração, porque o fornecedor passa a me procurar.
```

## 5. Hand over

1. **The instructions**, in one code block.
2. **The checklist**, numbered, with only the steps that apply:
   - create the project under **Projects > New project**;
   - save the instructions: paste into **Project settings > General > Project instructions**, or send them in the project conversation asking to update the instructions;
   - turn memory on in the Claude settings, under **Capabilities**;
   - add the named files, folders or Google Drive folders in the project's **Context** tab. An upload is a copy: after a change, upload it again and choose **Replace**;
   - for the tasks that run on a machine, start the server in the folder and leave it on, with Claude Code 2.1.302 or later. In a git repository: `claude remote-control --name "<organization>-<product>-server" --spawn=<worktree or same-dir>`; in any other folder, without `--spawn`. On a server, run it in a terminal that survives the end of the SSH session;
   - with that server on, approve the folder under **Project settings > Environment**;
   - add to the Claude account the skills that cloud threads use, and connect the connectors.
3. **The first request**, in a code block: one real job from the interview, saying what done looks like and asking which threads will open and where each one runs.
4. **The routine**, only when the user wants something on a schedule: a request with the time, the sources, the 3 to 5 things to show and the place of the result. Each run updates the same page or dashboard, so there is one link to open.

Under them, at most two lines: what you assumed and what is still open. Then ask what to change. New instructions reach new threads only.

Done when the user accepts the text, or has it saved in the project.
