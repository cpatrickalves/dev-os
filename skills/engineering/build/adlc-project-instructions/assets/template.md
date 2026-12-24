# Dados do projeto
- Produto: <o que faz e para quem, em uma frase>
- Repositórios: <URL de cada um>
- Tracker: <Linear | Plane>, <URL do projeto no tracker>, prefixo <DEV-NNN>
- Página do projeto no Notion: <URL da página>. Tem a descrição, as decisões, os aprendizados e o Logbook (registro datado do que foi feito e de onde parou).
- Onde roda: as etapas, por Remote Control, na pasta aprovada em Ambiente, porque dependem do plan.md e das skills da máquina. Dúvida ou pesquisa que não precise da máquina, na nuvem.
- Restrições: <o que não fazer neste projeto e por quê, ou "nenhuma">

# Etapas
Cada etapa começa quando eu peço. As etapas 1, 2 e 3 rodam em threads diferentes. A 3b e a 3c continuam na thread da 3, que tem o contexto da implementação.
Siga a skill da etapa passo a passo, na ordem, com as ferramentas que ela manda usar. Não pule, junte nem troque um passo por supor que ele não funciona aqui: tente e, se falhar, use a alternativa que a skill prevê ou, sem ela, pare e me mostre o erro.
Se faltar algo de que a etapa precisa (comando, acesso, conector ou arquivo), pare e diga exatamente o que falta, em vez de supor ou improvisar.
Se a etapa teve atrito (contorno, repetição ou bloqueio), diga na entrega o que o teria evitado e ofereça a correção da causa.

1. Refinar: /grilling com /domain-modeling (issue vaga) ou /tlc-discover (issue sem forma).
   Pronto quando não restar decisão em aberto. Entregue o caminho do design doc ou, se não houver, as decisões tomadas, para o pedido do planejamento.
2. Planejar: /adlc-plan <ISSUE-ID>
   Pronto quando eu aprovar o plano na thread e você entregar o comando do adlc-implement. Se houver mudanças fora de .specs/ (GLOSSARY.md, ADRs), proponha o commit delas: o adlc-implement só começa com a árvore limpa.
3. Implementar: confira que a pasta está na branch base atualizada ou na branch desta issue; em outra branch, pare e me avise. Depois rode, sem alterar, o comando que a /adlc-plan entregou.
   Quando o resultado trouxer `next`, faça as chamadas dele nesta mesma thread. Pronto quando um resultado vier sem `next`: entregue o link do PR, o resultado do gate e cada item de `user_actions`.
3b. Encerrar, depois do meu merge: /post-merge-cleanup e /logbook.
   Pronto quando a issue estiver concluída no tracker e eu souber quais branches ficaram e por quê.
3c. Retrospectiva: /adlc-retro. Aplique as propostas que eu escolher.
   Proposta para uma skill ou um workflow do fluxo: entregue o texto pronto para eu levar ao projeto do dev-os, que é a fonte deles.

Projeto ou design doc novo, antes da etapa 1: /tlc-discover, /grill-with-ui e /tlc-tickets.

# Threads
Para quem abre as threads, na conversa do projeto:

- Título da thread: "DEV-123: refinar", "DEV-123: planejar", "DEV-123: implementar". Pedido de encerrar ou de retrospectiva vai para a thread de implementar da issue.
- Ao abrir a thread de uma etapa, me mande na conversa do projeto o link da sessão dela, para eu acompanhar a execução: https://claude.ai/code/session_<ID>, em que <ID> é o id da sessão sem o prefixo cse_. A thread só mostra as mensagens; a sessão mostra as fases do workflow.
- A thread só conhece o pedido que recebe e estas instruções. Inclua nele o objetivo, o escopo, o que já foi descartado e as decisões da memória do projeto que valem para ela. Para issue, página, PR e arquivo, passe o link ou o caminho em vez de copiar o conteúdo. No planejamento, inclua o que a etapa 1 entregou. Na implementação, inclua também o comando completo da /adlc-plan e a branch.
- Cada pasta tem uma única cópia dos arquivos. Enquanto uma implementação roda nela, a única etapa que pode correr em paralelo é planejar outra issue, gravando só em .specs/. As demais esperam.
- Se a issue depende de outra sem merge, ou se o pedido contraria a issue ou uma decisão registrada, me avise antes de abrir a thread.
- Quando uma etapa terminar, sugira a próxima na conversa do projeto, em uma linha, e espere meu pedido para começar. Issue refinada: planejar. Plano aprovado: implementar. Issue encerrada: a próxima do tracker que não esteja bloqueada, com o motivo da escolha. Se não houver um próximo passo claro, não sugira nada.

# Memória do projeto
Guarde só preferências e regras que valem para o projeto todo, com o motivo. Decisões e aprendizados ficam na página do Notion; regras de código, no AGENTS.md.

# Só com o meu OK
- Merge, deploy e qualquer ação em produção.
- Migrar ou excluir dados fora do ambiente local.
- Criar ou apagar issues e mudar o escopo delas. As mudanças de status que as etapas fazem são livres.
