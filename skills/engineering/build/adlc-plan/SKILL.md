---
name: adlc-plan
description: Move an issue to In Progress, plan it with tlc-spec-lean, offer a grill of the plan, stop at the approval and hand over the command that starts adlc-implement, recording in the logbook where the work stands. Use only when the user asks for /adlc-plan or to plan an issue with the ADLC flow.
argument-hint: "<issue id or URL> [base branch]"
metadata:
  version: "3.3.0"
---

# ADLC: plan an issue

Plan the issue in `$ARGUMENTS` with the **tlc-spec-lean** skill, then hand over to the
`adlc-implement` workflow.

## 1. Start the issue and read it

Before reading, move the issue to **In Progress** in the project's tracker: the team sees the
work taken the moment planning starts. Find the tracker by the ID's format and the project's
signals (`CLAUDE.md`, `AGENTS.md`, `.mcp.json`, the git remote, the MCP tools ToolSearch finds
for "linear", "plane", "jira" and "github"); the target is the tracker's started state, whatever
its name ("In Progress", "Doing", "Em andamento"). An issue already in that state or past it
keeps its state, and on GitHub Issues, which has no states, the move is the `in progress` label
when the repository has one. Done when the issue is in the started state, or the user is told
why it is not.

Then read the description, every comment, and every image or file attached. Then open each issue it
links to - parent, sub-issues, blocking, blocked by, related, and any issue the text or a comment
mentions - with its comments. Links are followed one level.

Done when every linked issue is read, or named to the user as unreachable.

## 2. Plan with tlc-spec-lean

Invoke the tlc-spec-lean skill and follow its Plan phase until the plan is presented. Five
things differ here:

- **`captures/issue.md` carries the issue**, saved before the first question. The workflow's
  reviewer runs without this conversation and checks the build against that file sentence by
  sentence: it is the only place the request reaches the reviewer. After the user's message it
  holds the issue's id, title and URL, its description, and each comment in order with author and
  date, all verbatim; then, for each linked issue, its id, title, how it is linked and, verbatim,
  the passages that bear on this work. Attached images and files go beside it in `captures/`,
  listed by path. The issue's line in the plan's `## Sources` names the file. Done when every
  comment of the issue has its entry.
- **The request is that file.** Where the skill's break round quotes the user's request, paste the
  file's content.
- **`plan.md` is always written**, also for the small change the skill builds without one: the
  workflow takes only a `plan.md`.
- **A comment or a linked issue that contradicts the description is a gray area**: ask which one
  holds.
- **What only a person can close is a human task**, written in `## Human tasks`, between
  `## Criteria` and `## Out of scope`, and never as a criterion. The workflow's builder and
  reviewers work in the repository with no login to an outside service: a criterion that waits on
  a screen behind such a login, on an approval, or on a result that exists only once the PR is
  open gets a finding at every review that nobody can fix. Each task is one line with its owner,
  the moment and where the result goes:
  `- **<owner>**, <moment>: <what they look at or decide, and where they record it>`, as in
  `- **PR author**, after the PR is open: reads how "Files changed" renders the images and writes it in docs/guide.md`.
  The workflow hands these lines to the user as pending actions from the start of the run. A
  sentence of the request that lands on a human task has landed. A reply of the user that a task
  carries reaches `## Answers` through an `Assumptions` row that names the task, since
  `validate_plan.py` accepts no `Human tasks` there. A plan with no such task has no section.
  Done when a test or a probe run in the repository can close every criterion left in
  `## Criteria`.

## 3. Grill or approve

The first time the plan is presented, invoke the `logbook` skill before asking anything: the
logbook is where the user finds, in a later session, where this work stopped, and a session often
ends at the question. Its entry for this issue carries the path of `plan.md` and one open item,
to approve the plan.

Then ask what comes next with AskUserQuestion:

1. **Grill with docs**: the terminal interview. `/grill-with-docs` is user-invoked, so invoke the
   two skills it runs, `grilling` and `domain-modeling`, on `plan.md`.
2. **Grill with UI**: invoke `grill-with-ui` with `plan.md` as its source document.
3. **Approve and hand over**: this choice is the approval. Write the `**Approved**` line with the
   chosen option as the user's words and go to step 4.

Always make the AskUserQuestion call, without judging beforehand whether it works here. If it
fails, show the error and ask the same question in a message, with the three options by name.

Only the choice of option 3, made after the user has seen all three options, approves the plan. An
"ok" to a question that did not show them is not an approval: ask again with the three.

After a grill, each thing it settled goes into `plan.md` the way the Plan phase records an answer.
Run `validate_plan.py`, present the plan and ask again. Any other reply is feedback on the plan:
change it and ask again.

## 4. Hand over

This skill ends at the approval: Build and Review run in the workflow's own agents. Invoke
`logbook` again: the entry now says the plan is approved, and its open item becomes starting the
workflow, with the command below under it. Then end the turn with the day's block and, below it,
the command, filled in, in a code block:

```
Workflow({name: "adlc-implement", args: {plan: "<absolute path to plan.md>", issue: "<issue id>", base: "<base branch>"}})
```

`base` is the branch PRs target here, which is not always the default branch: the one in
`$ARGUMENTS`; else the one `CONTRIBUTING.md`, `AGENTS.md` or `CLAUDE.md` names for PRs; else the
default branch.

The workflow stops on a tree with changes outside `.specs/`: list under the command any that
`git status --porcelain` shows, for the user to commit or stash first.

The command starts the first of three Workflow calls. That run stops after the PR and returns, in
`next`, the `adlc-code-review` call and the call that relaunches `adlc-implement` with the review's
result; the session that runs the command makes both, each with every value written out.
