# Dev-OS

Skills, agentes e workflows que levam uma feature do plano ao PR revisado.

## Language

**Plano aprovado**:
Um `.specs/features/<feature>/plan.md` escrito pela tlc-spec-lean ou pela tlc-plan, com a linha `**Approved**` nas palavras do usuário e sem pergunta `blocks` em aberto. Na tlc-spec-lean, também com a linha `**Break the plan:**` preenchida: a rodada em que um sub-agente novo tenta quebrar o plano antes da aprovação, ou `not owed`.
_Avoid_: spec, design doc

**Gate de conclusão**:
No `tlc-spec-lean-workflow`: a árvore limpa, os comandos de teste, build e lint do repositório saindo com 0 no HEAD final, as linhas `**Review:**` e `**Fix pass:**` no plano e o `review.md` em disco.
No `tlc-dev-flow`: o estado em que `validate_verification.py` sai com 0 e `proofs.md` está verde no HEAD atual.
_Avoid_: done, testes passando
