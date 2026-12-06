# Software Factory

Documentação do meu fluxo de desenvolvimento de software com agentes. O objetivo de médio prazo é uma fábrica de software agêntica: uma issue entra, um PR revisado sai, e a pessoa decide só o que não pode ser delegado.

Esta pasta descreve o fluxo como ele roda hoje. As skills, os workflows e os plugins que o executam ficam no restante do Dev-OS; aqui fica a ordem em que são usados, o que cada etapa recebe e o que entrega.

## Documentos

| Documento | Conteúdo |
| --- | --- |
| [development-flow.md](development-flow.md) | O fluxo completo: setup, planejamento do projeto, planejamento da tarefa, execução, retrospectiva e revisões periódicas. Traz também o inventário de skills, plugins e servidores MCP, e o que falta sincronizar com o Notion. |

## Estado atual

O fluxo tem dois trechos:

1. **Planejamento, com uma pessoa.** A `/tlc-spec-lean-plan` lê a issue, pergunta as decisões de produto e para na aprovação do `plan.md`.
2. **Execução, sem perguntas.** O `tlc-spec-lean-workflow` constrói o plano, revisa, corrige, abre o PR, roda o code review, sincroniza a documentação e confere o gate. O que só a pessoa decide chega no comentário de fechamento do PR.

### Onde uma pessoa ainda atua

Esta lista é o ponto de partida para automatizar o que falta:

- Escolher a issue e iniciar a `/tlc-spec-lean-plan`.
- Responder as decisões de produto e aprovar o plano.
- Colar o comando que inicia o workflow. A skill de planejamento entrega o comando pronto, mas não o executa.
- Ler o comentário de fechamento do PR, resolver as pendências listadas e fazer o merge.
- Rodar a retrospectiva e a revisão de arquitetura, que hoje não têm gatilho.

## Como manter

- A fonte do fluxo é este repositório. O bloco do Notion de onde ele veio, ["Versão 3.0 (10/2026)" na página AI SDLC](https://app.notion.com/p/cpatrickalves/AI-SDLC-38a589e3b25081878111fd8219e20824#3f0589e3b25080daa78fe8b9860d9778), fica como cópia para leitura: ao mudar o fluxo aqui, replique a mudança nesse bloco.
- Ao mudar uma skill ou um workflow citado em `development-flow.md`, atualize o documento no mesmo commit. A tabela "Versões conferidas" diz contra qual versão cada trecho foi escrito.
- Uma skill ou um plugin que entra no fluxo precisa estar no Dev-OS: copiado em `skills/` ou `plugins/`, ou declarado em `external-skills.yaml`, `external-plugins.yaml`, `external-mods.yaml` ou `external-mcps.yaml`. A seção "Inventário" do documento lista o que ainda falta.
