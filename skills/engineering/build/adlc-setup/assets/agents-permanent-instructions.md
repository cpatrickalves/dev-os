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
