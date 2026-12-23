---
name: adlc-project-instructions
description: "Write the project instructions of a claude.ai project (threads and coordinator) for a software product that uses the ADLC flow, filled from the repository, the tracker and Notion. Use only when the user asks for /adlc-project-instructions or for the instructions of a software project on Claude; for any other kind of project, use simple-project-instructions."
argument-hint: "[path of another repository of the same product]"
metadata:
  version: "1.0.0"
  reference: "Ben AI, 'Claude Projects Setup Pack': https://benai.notion.site/Claude-Projects-Setup-Pack-4331124570fe81139b89d91e59559ed0"
---

# ADLC project instructions

Every thread of a claude.ai project starts from the project instructions, and so does the coordinator that opens the threads. This skill turns `assets/template.md` into the instructions of one product. The template is the single source of the flow's rules: fill the `<fields>` of its first block, "Dados do projeto", and copy every other line as it is, `/adlc-plan <ISSUE-ID>` included.

Talk to the user in their language. The instructions stay in the language of the template.

## 1. Fill from the sources

Read before asking. Take each field from the first source that has it:

| Field | Sources, in order |
|---|---|
| Produto | the product's Notion page, `README.md`, `AGENTS.md`; one sentence with what it does and for whom |
| Repositórios | `git remote get-url origin` of this folder and of each path in `$ARGUMENTS`, without credentials |
| Tracker | `Tracker` on the Notion page, `docs/agents/issue-tracker.md`, the `Issue Tracker:` line of `.logbook.md`; the prefix comes from an issue key |
| Página do projeto no Notion | the `Notion Projeto:` line of `.logbook.md`, then a search by the repository URL and by name |
| Onde roda | fixed text; with more than one folder, add each path and what it is for |
| Restrições | the user, in step 2 |

The tracker field takes the URL of the project in the tracker, not of one issue. A value two sources disagree on goes to step 2 with both.

When the user already has instructions for this project (pasted, or visible because you run inside it), start from them: keep what they added, and bring the template's lines up to date.

Done when every field has a value with a known source, or is on the list of questions.

## 2. Ask only what is missing

One question per turn, with `AskUserQuestion` when it is available, each with your recommended answer.

- **Restrictions**, always: what must no thread do in this project, and why? Offer what you saw in the repository that suggests one (production credentials, a client's data, a frozen module). A restriction already in `AGENTS.md` or under "Só com o meu OK" is not repeated.
- Each field step 1 left without a source, or with two.

Done when each restriction has its reason, or the user said there is none.

## 3. Check the machine

The template tells threads to use commands, a folder and services. Look for each one here, on the machine where the threads will run, and keep what fails for the checklist:

- every `/command` and workflow the template names is installed (`~/.claude/skills/`, `~/.claude/workflows/`, the project's `.claude/`);
- `docs/agents/adlc-setup.md` exists, the record that `/adlc-setup` ran;
- the tracker and the Notion page answer from this session.

In a cloud session this machine is not that one: say so and put the three items on the checklist as unchecked.

## 4. Hand over

1. **The instructions**, in one code block, with no `<field>` left in the first block and under 16,000 characters (the limit of the setting). The one exception to copying as it is: a project with no Notion page loses that line, and the memory block names the place where it keeps decisions.
2. **The checklist**, only with what is still to do: install or connect what step 3 missed, start the Remote Control server in the folder, approve the folder under **Project settings > Environment**. The commands are in `~/dev-os/software-factory/claude-project-setup.md`.
3. **How to save**: paste into **Project settings > General > Project instructions**, or send the text in the project conversation asking to update the instructions. Inside the project conversation, offer to save it yourself and wait for the yes. New instructions reach new threads only.

Close with one line per field naming its source, so the user can check it, and ask what to change.
