# Dev-OS

Skills, agentes e workflows que levam uma feature do plano ao PR revisado.

## Language

**Plano aprovado**:
Um `.specs/features/<feature>/plan.md` escrito pela tlc-spec-lean, com a linha `**Approved**` nas palavras do usuário, sem pergunta `blocks` em aberto e com a linha `**Break the plan:**` preenchida: a rodada em que um sub-agente novo tenta quebrar o plano antes da aprovação, ou `not owed`.
_Avoid_: spec, design doc

**Gate de conclusão**:
No `tlc-spec-lean-workflow`: a árvore limpa, os comandos de teste, build e lint do repositório saindo com 0 no HEAD final, as linhas `**Review:**` e `**Fix pass:**` no plano e o `review.md` em disco.
_Avoid_: done, testes passando
