# Factory

Documentação do meu fluxo de desenvolvimento de software com agentes, o ADLC (Agentic Development Life Cycle). O objetivo de médio prazo é uma fábrica de software agêntica: uma issue entra, um PR revisado sai, e a pessoa decide só o que não pode ser delegado.

Esta pasta descreve o fluxo como ele roda hoje. As skills, os workflows e os plugins que o executam ficam no restante do Dev-OS; aqui fica a ordem em que são usados, o que cada etapa recebe e o que entrega.

## Documentos

| Documento | Conteúdo |
| --- | --- |
| [development-flow.md](development-flow.md) | O fluxo completo: setup, planejamento do projeto, planejamento da tarefa, execução, retrospectiva e revisões periódicas. Traz também o inventário de skills, plugins e servidores MCP, e o que falta sincronizar com o Notion. |
| [claude-project-setup.md](claude-project-setup.md) | Como rodar o fluxo em threads do Claude Projects: preparar a máquina, ligar o servidor de Remote Control, configurar o projeto com as instruções que a `/adlc-project-instructions` escreve e o que pedir em cada etapa. |

## Estado atual

As etapas do fluxo têm o prefixo `adlc-`: `/adlc-setup` prepara o projeto, `/adlc-plan` planeja a issue, o workflow `adlc-implement` executa o plano, o workflow `adlc-code-review` revisa o PR e `/adlc-retro` faz a retrospectiva.

Depois do setup, o fluxo tem dois trechos:

1. **Planejamento, com uma pessoa.** A `/adlc-plan` lê a issue, pergunta as decisões de produto e para na aprovação do `plan.md`.
2. **Execução, sem perguntas.** O `adlc-implement` constrói o plano, revisa, corrige, abre o PR, roda o code review, sincroniza a documentação e confere o gate. O que só a pessoa decide chega no comentário de fechamento do PR.

### Onde uma pessoa ainda atua

Esta lista é o ponto de partida para automatizar o que falta:

- Rodar a `/adlc-setup` uma vez por projeto, e de novo quando a skill muda.
- Escolher a issue e iniciar a `/adlc-plan`.
- Responder as decisões de produto e aprovar o plano.
- Colar o comando que inicia o workflow. A skill de planejamento entrega o comando pronto, mas não o executa.
- Ler o comentário de fechamento do PR, resolver as pendências listadas e fazer o merge.
- Rodar a retrospectiva e a revisão de arquitetura, que hoje não têm gatilho.

## Como manter

- A fonte do fluxo é este repositório. O bloco do Notion de onde ele veio, ["Versão 3.0 (10/2026)" na página AI SDLC](https://app.notion.com/p/cpatrickalves/AI-SDLC-38a589e3b25081878111fd8219e20824#3f0589e3b25080daa78fe8b9860d9778), fica como cópia para leitura: ao mudar o fluxo aqui, replique a mudança nesse bloco.
- Ao mudar uma skill ou um workflow citado em `development-flow.md`, atualize o documento no mesmo commit. A tabela "Versões conferidas" diz contra qual versão cada trecho foi escrito.
- Uma skill ou um plugin que entra no fluxo precisa estar no Dev-OS: copiado em `skills/` ou `plugins/`, ou declarado em `external-skills.yaml`, `external-plugins.yaml`, `external-mods.yaml` ou `external-mcps.yaml`. A exceção é a `logbook`, que fica no repositório `second-brain`. A seção "Inventário" do documento lista o que ainda falta.
