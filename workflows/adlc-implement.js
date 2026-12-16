export const meta = {
  name: 'adlc-implement',
  version: '4.1.0',
  description: 'Fluxo de desenvolvimento a partir de um plano aprovado na tlc-spec-lean: build fatia por fatia → revisão por um agente novo → uma passada de correção → PR → code review com o plano, num segundo run → correções → auditoria de docs → gate com os comandos do repositório → resumo do run comentado no PR → issue em In Review',
  whenToUse:
    'Quando existir um .specs/features/<feature>/plan.md aprovado na tlc-spec-lean 3.3.0 ou posterior (linhas **Approved** e **Break the plan:**), com o pedido original em captures/issue.md, onde a /adlc-plan o grava, para executar de ponta a ponta e revisar só o PR.  Uso: Workflow({name: "adlc-implement", args: "/path/.specs/features/<feature>/plan.md"}) ou args: {plan, issue?, base?, review_tier?}; review_tier: "full" força os 4 revisores no code review. O run para depois do PR e devolve em next as duas chamadas seguintes: o adlc-code-review e este workflow de novo, com o resultado do code review em args.code_review',
  phases: [
    { title: 'Build', detail: 'uma etapa própria confere a árvore limpa fora de .specs/, a linha **Approved**, a linha **Break the plan:** e o pedido original em captures/issue.md, e para o fluxo se faltar um deles; cada tarefa de `## Human tasks` do plano entra como pendência do usuário; depois, a tlc-spec-lean constrói o plano fatia por fatia, um commit por fatia; só commits locais', model: 'opus' },
    { title: 'Review', detail: 'um agente novo, com o prompt fixo de references/review.md da skill, lê o pedido e o plano contra o que foi construído, inventaria cada captura linha a linha e escreve o review.md, que abre com o commit revisado (verified_sha): achado é o que uma sonda confirmou ou uma diferença contra a captura, o resto é nota; roda uma vez por feature', model: 'opus' },
    { title: 'Fix Pass', detail: 'a tlc-spec-lean retoma a feature, corrige em uma passada os achados do review.md, transforma a sonda de cada um em teste, grava a linha **Fix pass:** e, quando commitou código, o fix_pass_sha no review.md, roda os comandos de teste, build e lint do repositório e devolve como pendência do usuário cada nota do revisor que descreve algo que o usuário da aplicação vê ou sofre', model: 'opus' },
    { title: 'PR', detail: 'faz push e abre o PR com as capturas que o repo pede, comenta o link do PR na issue; sem revisão, sem fix pass ou com um comando vermelho, o PR sai como draft e o fluxo encerra', model: 'sonnet' },
    { title: 'Code Review', detail: 'o primeiro run para aqui e devolve as chamadas do adlc-code-review e do segundo run; o segundo run recebe o resultado do code review em args.code_review e segue' },
    { title: 'PR Fixes', detail: 'aplica os achados procedentes do relatório final sob as regras de build da tlc-spec-lean; se a etapa cair, uma leitura do repositório diz o que já entrou', model: 'opus' },
    { title: 'Docs Audit', detail: 'a skill docs-generator, no modo commit-scoped, sincroniza a documentação com os commits da feature', model: 'opus' },
    { title: 'Gate', detail: 'no HEAD final: árvore limpa, os comandos do repositório pelo exit code, as linhas do plano e o review.md; com o gate vermelho, um reparo e o gate roda de novo', model: 'sonnet' },
    { title: 'Logbook', detail: 'sempre, em qualquer saída do fluxo: comenta no PR o resumo do run com o que depende do usuário, move a issue para In Review quando o run termina verde, grava o relatório em .claude/runs/ e registra o run com a skill logbook', model: 'sonnet' },
  ],
}

// O input é o path do plan.md aprovado (string) ou {plan, issue?, base?, review_tier?, code_review?}.
// - issue: ID da issue (ex.: "DEV-322"). Sem ele, a etapa Build procura no plano.
// - base: branch alvo do PR. Padrão: a branch que o CONTRIBUTING.md, o AGENTS.md ou o
//   CLAUDE.md do repositório indicam para PRs; sem regra escrita, a branch padrão (origin/HEAD).
// - code_review: o resultado do adlc-code-review, que a sessão principal passa no segundo run.
const input = typeof args === 'string' ? { plan: args } : args ?? {}
const planPath = String(input.plan ?? '').trim()
if (!planPath) {
  throw new Error('Informe o path do plan.md aprovado em args, ex.: args: ".specs/features/minha-feature/plan.md"')
}
if (!/(^|\/)plan\.md$/.test(planPath)) {
  throw new Error(`args precisa ser o path de um plan.md (recebido: "${planPath}"). A mudança pequena, que a tlc-spec-lean constrói sem plan.md, não passa por este workflow.`)
}
const issueArg = String(input.issue ?? '').trim()
const base = String(input.base ?? '').trim()
// Vai para o adlc-code-review como tier: "full" força os 4 revisores num diff pequeno.
const reviewTier = input.review_tier ?? 'auto'
// O resultado do adlc-code-review, no segundo run (ver a Etapa 5). Sem ele, o run para depois do PR.
const reviewInput = input.code_review && typeof input.code_review === 'object' ? input.code_review : null
// O script não roda git: sem base, o agente lê a branch alvo nas convenções do repositório.
// A branch padrão do remoto nem sempre recebe os PRs (ex.: padrão prod, PRs para dev).
const baseRef = base
  ? `"${base}"`
  : 'a branch alvo de PRs que o CONTRIBUTING.md, o AGENTS.md ou o CLAUDE.md do repositório indicam; ' +
    'sem regra escrita, a branch padrão do repositório (`git symbolic-ref --short refs/remotes/origin/HEAD`, sem o prefixo `origin/`)'
const featureDir = planPath.includes('/') ? planPath.replace(/\/[^/]*$/, '') : '.'
const feature = planPath.split('/').filter(Boolean).slice(-2, -1)[0] || 'run'
// O pedido original, literal: a issue com os comentários e as issues ligadas. A tlc-spec-lean não
// o grava em arquivo; quem grava é a /adlc-plan, como uma fonte do plano.
const requestPath = `${featureDir}/captures/issue.md`
const WORKFLOW = 'adlc-implement'

// agent() aguardado direto lança quando o agente trava em todas as tentativas, quando a saída não
// valida no schema em cinco tentativas e quando o budget acaba; só parada manual e erro de API
// devolvem null. Um throw encerraria o run sem passar por finish(): sem o comentário no PR, sem
// relatório e sem logbook. Toda etapa chama run(), que troca o throw pelo null que ela já trata.
const failures = {}
// As etapas que ficaram sem resultado, na ordem. Um resume do run (resumeFromRunId) devolve do
// cache o que concluiu antes da primeira chamada que falhou e roda de novo dali em diante.
const dropped = []
let firstFailed = ''
const run = async (prompt, opts) => {
  let out = null
  try {
    out = await agent(prompt, opts)
  } catch (err) {
    failures[opts.label] = String(err?.message ?? err)
    log(`⚠️ ${opts.label}: ${failures[opts.label]}`)
  }
  if (out == null) {
    dropped.push(opts.label)
    firstFailed = firstFailed || opts.label
  }
  return out
}
// O motivo que vai no texto da pendência.
const why = label => failures[label] ?? 'bloqueio ou erro'
// Agentes que só leem ou julgam são baratos de repetir: um que caiu ganha mais uma tentativa.
const fresh = async (prompt, opts) => {
  const first = await run(prompt, opts)
  if (first != null) return first
  const second = await run(prompt, { ...opts, label: `${opts.label} (2ª tentativa)` })
  // A segunda tentativa cobriu a primeira: a etapa não ficou sem resultado.
  if (second != null) dropped.splice(dropped.lastIndexOf(opts.label), 1)
  return second
}

// ── O que depende do usuário ────────────────────────────────────────────────
// O usuário planeja, roda este workflow e olha só o PR. Toda pendência que só ele resolve entra
// aqui, na hora em que o script a descobre, e sai em dois lugares: no comentário de fechamento do
// PR e em user_actions, o primeiro campo do resultado. Um workflow não pergunta nada no meio do run.
// kind: decision (pergunta de produto ou do plano), judgement (um julgamento que os agentes não
// podem fazer) ou action (algo a executar à mão).
// local: a pendência é da mecânica deste run nesta máquina (retomar o run, o relatório que não foi
// gravado). Ela fica fora do comentário do PR, que outras pessoas leem.
// current: o que o código faz hoje no caso de scenario. Sem ele, o usuário não sabe se a opção
// recomendada muda o comportamento ou só confirma o que já está commitado (setur, DEV-340).
// keys: o que a pendência resolve, `criterio:<n>` para um critério do plano e
// `achado:<relatório>:<id>` para um achado. Duas etapas pedem a mesma coisa com textos diferentes
// (setur, DEV-364: o Build e a PR Fixes, sobre o critério 24), e só a chave mostra que é uma só.
const userActions = []
// A etapa que escreveu o texto atual de cada pendência.
const lastStage = new Map()
const needUser = (kind, source, what, { scenario = '', current = '', recommendation = '', local = false, keys = [], stage = source } = {}) => {
  // Duas pendências da mesma etapa com a mesma chave são duas perguntas do mesmo agente, e ficam as duas.
  const same = keys.length ? userActions.find(a => lastStage.get(a) !== stage && keys.some(k => a.keys.includes(k))) : null
  if (same) {
    // Fica o texto da etapa mais recente, que conhece o estado mais novo (o PR já aberto, a
    // correção já feita). O `what` anterior fica em earlier: se era outra pergunta sobre o mesmo
    // critério, o usuário ainda a vê.
    if (same.what !== what) same.earlier.push(`${lastStage.get(same)}: ${same.what}`)
    Object.assign(same, { kind, what, scenario, current, recommendation, source: `${same.source}; ${source}`, keys: [...new Set([...same.keys, ...keys])] })
    lastStage.set(same, stage)
    return
  }
  if (userActions.some(a => a.kind === kind && a.what === what)) return
  const action = { kind, what, scenario, current, recommendation, source, local, keys, earlier: [] }
  lastStage.set(action, stage)
  userActions.push(action)
}
// Só o número do critério vira chave ("24", "4a", "critério 24"): "S1" é uma fatia, e um texto
// livre juntaria pendências que não são a mesma.
const criterionKey = value => {
  const m = /^\s*(?:crit[ée]rio\s*)?#?(\d+[a-z]?)\s*$/i.exec(String(value ?? ''))
  return m ? `criterio:${m[1].toLowerCase()}` : ''
}
// `report` é o relatório que numera o achado: a Final Review e a PR Fixes falam do mesmo F02.
const findingKey = (report, id) => {
  const norm = String(id ?? '').trim().toUpperCase().replace(/^([A-Z]+)0+(\d)/, '$1$2')
  return norm ? `achado:${report}:${norm}` : ''
}
// Os itens que um agente devolveu. A documentação não diz se minLength é validado no schema,
// então o caso concreto e o estado atual são conferidos aqui.
const needUserItems = (kind, source, items, { report = source, stage = source } = {}) => {
  for (const item of items ?? []) {
    const from = item.finding_id ? `${source}, ${item.finding_id}` : source
    if (!String(item.scenario ?? '').trim()) log(`⚠️ Pendência do usuário sem caso concreto (${from}): ${item.what}`)
    if (!String(item.current ?? '').trim()) log(`⚠️ Pendência do usuário sem o que o código faz hoje (${from}): ${item.what}`)
    needUser(kind, from, item.what, {
      scenario: item.scenario,
      current: item.current,
      recommendation: item.recommendation,
      keys: [criterionKey(item.criterion), findingKey(report, item.finding_id)].filter(Boolean),
      stage,
    })
  }
}
// Os itens de `## Human tasks` como o agente os copiou: sem o marcador da lista, e sem a linha
// `None - <motivo>` de uma seção que existe e não tem tarefa.
const humanTaskLines = items =>
  (items ?? [])
    .map(item => String(item ?? '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
    .filter(item => item && !/^(none|nenhuma)\b/i.test(item))
const userItemsSchema = (description = 'O que só o usuário pode decidir ou julgar; vazio quando não há') => ({
  type: 'array',
  description,
  items: {
    type: 'object',
    properties: {
      finding_id: { type: 'string', description: 'ID do achado de origem (ex.: "F03"), ou ""' },
      criterion: { type: 'string', description: 'O número do critério do plano que a pendência resolve, só o número (ex.: "24" ou "4a"); "" quando ela não vem de um critério' },
      what: { type: 'string', minLength: 10, description: 'Uma linha: o que o usuário precisa decidir ou julgar' },
      scenario: {
        type: 'string',
        minLength: 40,
        description: 'Um caso concreto, com valores de entrada, e o resultado de cada opção (ex.: "formulário aberto às 23:50 do dia 25 e salvo às 00:10 do dia 26: com a opção A a venda fica no dia 25; com a B, no dia 26")',
      },
      current: {
        type: 'string',
        minLength: 10,
        description:
          'O que o código faz hoje no caso de scenario, com o commit curto quando uma das opções já está commitada ' +
          '(ex.: "O id fica, a consulta sai com ele, e o seletor mostra Carregando… (df22817)"); "Nada construído para este caso" quando ainda não há código para ele',
      },
      recommendation: {
        type: 'string',
        minLength: 10,
        description: 'A opção que você escolheria e o motivo, em uma frase, e o que ela muda em relação a current, ou "nada" quando ela confirma o que o código já faz',
      },
    },
    required: ['criterion', 'what', 'scenario', 'current', 'recommendation'],
  },
})
const USER_ITEMS_SCHEMA = userItemsSchema()
// A skill manda perguntar ao usuário em três pontos do build e da fix pass. Aqui ninguém responde.
const SEM_USUARIO =
  'Não há usuário neste run para responder perguntas. Onde a skill manda perguntar ou parar (um critério que discorda da fonte, ' +
  'um teste ou critério que parece errado, uma diferença contra uma captura que vincula cuja correção pede uma decisão), não decida por ele: ' +
  'siga a fonte que vincula quando houver uma e, sem ela, o critério como foi aprovado; faça o resto; e devolva a pergunta em needs_user, ' +
  'com o que decidir em uma linha, um caso concreto com o resultado de cada opção, o que o código faz hoje nesse caso e a opção que você escolheria, ' +
  'com o que ela muda em relação a hoje. Quando a pergunta vem de um critério do plano, o número dele vai em criterion. Quem lê a pergunta não viu o código. ' +
  'Sem pergunta, needs_user fica vazio. '

// ── As linhas do plano ──────────────────────────────────────────────────────
// A skill guarda o estado do run em três linhas do plan.md. Os agentes copiam cada linha como
// está e o script decide: são as mesmas expressões do check_commit.py da skill.
const APPROVED_RE = /Approved\s*\**\s*:\s*\**\s*\d{4}-\d{2}-\d{2}\b/i
const REVIEW_SENT_RE = /Review\s*:?\s*\**\s*:?\s*sent at\s+`?([0-9a-f]{4,40})/i
const FIX_DONE_RE = /Fix pass\s*:?\s*\**\s*:?\s*done\b/i
// A rodada "break the plan" roda na sessão de planejamento, antes da aprovação: um sub-agente novo
// tenta quebrar o plano, e a linha registra a rodada, ou `not owed` quando o plano não escreve em
// terceiro nem tem porta de mão única. Um agente de workflow não tem como criar o sub-agente
// (conferido no Claude Code 2.1.337), então este run só confere que a rodada foi registrada.
const BREAK_DONE_RE = /Break the plan\s*:?\s*\**\s*:?\s*\W*(round\s+\d+|not owed)\b/i
const PLAN_LINES_PROPS = {
  approved_line: { type: 'string', description: `A linha inteira de ${planPath} que começa com \`**Approved**\`, copiada como está, ou "" se não houver` },
  review_line: { type: 'string', description: `A linha inteira de ${planPath} que começa com \`**Review:**\`, copiada como está, ou "" se não houver` },
  fix_pass_line: { type: 'string', description: `A linha inteira de ${planPath} que começa com \`**Fix pass:**\`, copiada como está, ou "" se não houver` },
  has_review: { type: 'boolean', description: `true quando ${featureDir}/review.md existe` },
}

// ── Os comandos do repositório ──────────────────────────────────────────────
// Não há validador depois do build: o sinal determinístico são os comandos de teste, build e lint
// do próprio repositório. A etapa Build diz quais são, e as etapas seguintes rodam essa mesma
// lista, na mesma ordem, e devolvem o exit code de cada um. O script compara por posição.
const COMMAND_RESULTS_SCHEMA = {
  type: 'array',
  description: 'Um item por comando da lista recebida, na mesma ordem',
  items: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'O comando, como foi rodado' },
      exit_code: { type: 'integer', description: 'O exit code do comando' },
    },
    required: ['command', 'exit_code'],
  },
}
const COMANDO_LONGO =
  'Um comando que pode passar de 10 minutos (uma suíte e2e, por exemplo) roda em segundo plano (Bash com `run_in_background: true`), ' +
  'com a saída e o exit code gravados num arquivo fora do repositório que termina com a linha `EXIT=<código>`. ' +
  'Espere no mesmo turno: rode em primeiro plano `until grep -q \'^EXIT=\' <arquivo>; do sleep 10; done` com `timeout: 600000`, ' +
  'e repita até a linha `EXIT=` aparecer ou até completar 30 minutos. O passo seguinte e o resultado só vêm depois dessa linha. '
// A suíte inteira repetida no meio das correções domina o tempo do run: ela roda uma vez, no fim da etapa.
const TESTE_FOCADO =
  'Enquanto constrói ou corrige, rode só o teste do que mudou (o arquivo ou o teste, do jeito que o AGENTS.md ou os READMEs do repositório ensinam). '
// O atalho é do repositório; o workflow só manda usá-lo. O comando rodado volta em commands e sai no relatório.
const ATALHO_DA_ARVORE =
  'Se o AGENTS.md do repositório documenta um atalho que pula a checagem já aprovada na mesma árvore, ' +
  'rode o atalho no lugar do comando que ele cobre. '
let cmds = []
const rodarComandos = () =>
  cmds.length
    ? `Rode, na raiz do repositório, um de cada vez e nesta ordem, os comandos ${JSON.stringify(cmds.map(c => c.command))}, e guarde o exit code de cada um. ` +
      ATALHO_DA_ARVORE +
      COMANDO_LONGO
    : 'A etapa Build não encontrou comando de teste, build ou lint no repositório: commands fica vazio. '
// Os comandos vermelhos que contam: os que não rodaram e os que falharam sem já estarem vermelhos
// antes de qualquer mudança (build.md da skill: esses não são do builder, vão para o usuário).
const redCommands = results =>
  cmds
    .map((c, i) => ({ command: c.command, red_before: c.red_before, exit_code: results?.[i]?.exit_code }))
    .filter(c => c.exit_code !== 0 && !c.red_before)
    .map(c => `\`${c.command}\` ${c.exit_code === undefined ? 'não rodou' : `saiu com ${c.exit_code}`}`)

// ── Relatório do run ────────────────────────────────────────────────────────
// O resultado inteiro não cabe na notificação que o orquestrador recebe, e o arquivo de saída da
// tarefa fica num diretório temporário. O detalhe de cada fase vai para um markdown no
// repositório. O script não escreve arquivo: ele monta o texto, e um agente o grava como está.
const runsDir = '.claude/runs'
const screensDir = `${runsDir}/${feature}-screens`
const bullets = (items, empty) => (items?.length ? items.map(item => `- ${item}`) : [`- ${empty}`])
const KIND_LABEL = { decision: 'Decisão', judgement: 'Julgamento', action: 'Ação' }
const actionLines = actions =>
  actions.flatMap((a, i) => [
    `${i + 1}. **${KIND_LABEL[a.kind] ?? a.kind}:** ${a.what}`,
    ...(a.scenario ? [`   - **Caso:** ${a.scenario}`] : []),
    ...(a.current ? [`   - **Hoje:** ${a.current}`] : []),
    ...(a.recommendation ? [`   - **Recomendação:** ${a.recommendation}`] : []),
    `   - **Origem:** ${a.source}`,
    ...(a.earlier?.length ? [`   - **Texto das etapas anteriores:** ${a.earlier.join(' | ')}`] : []),
  ])
const gateLine = gate =>
  !gate ? 'não rodou' : gate.ok ? `verde em ${gate.head || 'HEAD não informado'}` : `vermelho em ${gate.head || 'HEAD não informado'}: ${gate.problems.join('; ')}`
const reviewCounts = review => {
  const verdicts = review?.final_review?.verdicts ?? []
  // Sem os vereditos, que a sessão principal não copia, vale o resumo já contado pelo adlc-code-review.
  if (!verdicts.length && review?.final_review?.summary) return review.final_review.summary
  const count = verdict => verdicts.filter(v => v.verdict === verdict).length
  return `${count('procedente')} procedente(s), ${count('improcedente')} improcedente(s), ${count('nao_verificavel')} não verificável(is)`
}
// As seções que o comentário do PR e o relatório local têm em comum.
const sharedSections = d => [
  '### Revisão independente',
  '',
  ...(d.review
    ? [`- Veredito: ${d.review.verdict}`, `- Achados (sonda confirmada ou diferença contra uma captura): ${d.review.findings.length}`]
    : [d.review_on_disk ? '- O review.md já estava em disco, de um run anterior.' : '- Não concluiu.']),
  ...(d.fix
    ? [
        '',
        'Corrigido na fix pass:',
        ...bullets(d.fix.fixed, 'nada'),
        '',
        'Mantido, com o motivo:',
        ...bullets(d.fix.kept, 'nada'),
        '',
        'Notas do revisor, que a fix pass não corrige:',
        ...bullets(d.fix.notes, 'nenhuma'),
        ...(d.fix.behavior_notes?.length
          ? ['', `${d.fix.behavior_notes.length} dela(s) descreve(m) algo que o usuário da aplicação vê ou sofre e está(ão) em "O que depende de você", com a origem "Review, nota".`]
          : []),
      ]
    : ['', '- A fix pass não rodou ou não concluiu.']),
  '',
  '### Code review',
  '',
  ...(d.code_review
    ? [
        `- Vereditos: ${reviewCounts(d.code_review)}`,
        ...(d.fixes
          ? ['', 'Aplicado:', ...bullets(d.fixes.applied, 'nada'), '', 'Não aplicado, com o motivo:', ...bullets(d.fixes.rejected, 'nada')]
          : ['', '- A etapa PR Fixes não concluiu.']),
      ]
    : ['- Não rodou.']),
  '',
  '### Documentação',
  '',
  ...(d.docs_audit ? bullets([...(d.docs_audit.docs_updated ?? []), ...(d.docs_audit.adrs_created ?? [])], 'nenhum documento mudou') : ['- A auditoria não rodou ou não concluiu.']),
  '',
]
// O comentário de fechamento do PR. A primeira linha é a marca que uma tentativa seguinte procura
// para editar o comentário em vez de criar outro.
const PR_COMMENT_TITLE = `## ${WORKFLOW}: resumo do run`
// Como achar o tracker da issue: vale para o comentário com o link do PR e para a mudança de status.
const TRACKER_HINT =
  'Descubra o tracker pelo formato do ID e pelos sinais do projeto ' +
  '(CLAUDE.md, AGENTS.md, .mcp.json, o remote do git e as ferramentas MCP disponíveis: procure com ToolSearch por "linear", "plane", "jira" e "github"); ' +
  '"#45" num repositório GitHub é GitHub Issues (`gh issue ... 45`). '
const buildPrComment = (result, d) => {
  const actions = result.user_actions.filter(a => !a.local)
  return [
    PR_COMMENT_TITLE,
    '',
    `- **Estado:** ${result.stopped ? `o fluxo parou antes do fim: ${result.stopped}` : 'o fluxo foi até o fim'}`,
    `- **Gate:** ${gateLine(result.gate)}`,
    `- **Plano:** \`${planPath}\``,
    '',
    '### O que depende de você',
    '',
    ...(actions.length ? actionLines(actions) : ['Nada pendente.']),
    '',
    ...sharedSections(d),
    ...(result.gate?.commands?.length
      ? ['### Comandos do gate', '', '| Comando | Exit code |', '| --- | --- |', ...result.gate.commands.map(c => `| \`${c.command}\` | ${c.exit_code}${c.red_before ? ' (já vermelho antes do build)' : ''} |`), '']
      : []),
  ].join('\n')
}
const buildReport = (result, d) => {
  const b = d.build
  const review = d.code_review
  return [
    `# ${WORKFLOW}: ${feature}`,
    '',
    `- **Plano:** ${planPath}`,
    `- **Estado:** ${result.stopped ? `parou: ${result.stopped}` : 'o fluxo foi até o fim'}`,
    `- **PR:** ${result.pr_url || 'não foi aberto'}`,
    `- **Comentário de fechamento no PR:** ${result.pr_comment || 'não foi publicado'}`,
    ...(result.issue_status ? [`- **Status da issue:** ${result.issue_status}`] : []),
    `- **Gate:** ${gateLine(result.gate)}`,
    ...(result.incomplete.length ? [`- **Etapas sem resultado:** ${result.incomplete.join(', ')}`] : []),
    '',
    '## O que depende de você',
    '',
    ...(result.user_actions.length ? actionLines(result.user_actions) : ['Nada pendente.']),
    '',
    '## Build',
    '',
    ...(b ? [`- Status: ${b.status}`, `- Branch: ${b.branch || 'n/d'}, base ${b.base_sha || 'n/d'}, HEAD ${b.head || 'n/d'}`, `- Issue: ${b.issue || 'nenhuma'}`, '', b.summary] : ['Não concluiu.']),
    '',
    '## Review, Fix Pass, Code Review e Docs',
    '',
    ...(d.review ? [`Relatório do revisor: ${featureDir}/review.md`, '', d.review.summary, ''] : []),
    ...(d.fix ? [`Fix pass em ${d.fix.head || 'n/d'}: ${d.fix.summary}`, ''] : []),
    ...sharedSections(d),
    ...(review
      ? [
          `- Relatório final do code review: ${review.final_review?.markdown_path || 'a Final Review não concluiu'}`,
          `- Relatório consolidado: ${review.consolidated_report || 'n/d'}`,
          `- Avaliação dos revisores: ${review.reviewers_evaluation || 'n/d'}`,
          '',
        ]
      : []),
    ...(d.fixes ? [`PR Fixes em ${d.fixes.head || 'n/d'}: ${d.fixes.summary}`, ''] : []),
    ...(d.docs_audit ? [d.docs_audit.summary, ''] : []),
    '## PR',
    '',
    ...(d.pr
      ? [`- Link: ${d.pr.pr_url}`, `- Draft: ${d.pr.draft ? 'sim' : 'não'}`, `- Capturas: ${d.pr.captures || 'n/d'}`, `- Comentário na issue: ${d.pr.issue_comment || 'n/d'}`]
      : ['Não rodou.']),
    '',
    '## Gate',
    '',
    `- ${gateLine(result.gate)}`,
    ...(d.gate_repair ? [`- Reparo em ${d.gate_repair.head || 'n/d'}: ${d.gate_repair.summary}`] : []),
    '',
    '## Rodar o gate de novo',
    '',
    ...(result.gate_commands.length
      ? ['Na raiz do repositório, com a árvore limpa fora de .specs/:', '', '```', ...result.gate_commands, '```']
      : ['O repositório não tem comando de teste, build ou lint conhecido deste run.']),
    '',
  ].join('\n')
}

const writeReport = (result, detail, label = 'run-report') => {
  const head = result.gate?.head || detail.fix?.head || detail.build?.head || ''
  const path = `${runsDir}/${feature}${head ? `-${head}` : ''}.md`
  return run(
    `Grave o arquivo "${path}", a partir da raiz do repositório, com o conteúdo markdown abaixo, exatamente como está ` +
      '(sem reformatar, resumir ou completar), criando a pasta se faltar e substituindo o arquivo se ele existir. ' +
      `Se o git não ignora "${runsDir}/" (git check-ignore -q ${runsDir}/x falha), acrescente a linha "${runsDir}/" ao arquivo indicado por ` +
      'git rev-parse --git-path info/exclude, que vale só neste clone. Não commite. Retorne o path absoluto do arquivo.\n\n' +
      buildReport(result, detail),
    {
      label,
      phase: 'Logbook',
      model: 'sonnet',
      effort: 'low',
      schema: {
        type: 'object',
        properties: { report_path: { type: 'string', description: 'Path absoluto do relatório gravado' } },
        required: ['report_path'],
      },
    },
  )
}

// ── Etapa final: Logbook ────────────────────────────────────────────────────
// Roda em toda saída do fluxo, inclusive nas que param cedo.
// O agente não tem a conversa, então o resumo do run faz o papel dela.
const writeLogbook = async outcome => {
  const entry = await run(
    `Invoque a skill logbook (via Skill tool) e registre este run do workflow ${WORKFLOW}. ` +
      'Você não tem a conversa: use o resumo do run abaixo, o git log do dia e, para o detalhe de cada fase, ' +
      `${outcome.report_path ? `o relatório do run em ${outcome.report_path}` : 'só o resumo (o relatório do run não foi gravado)'}. Plano: ${planPath}.\n\n` +
      `${JSON.stringify(outcome, null, 2)}\n\n` +
      'Grave só o registro, no arquivo ou no Notion, conforme a skill logbook instalada, sem git add nem commit. O summary diz o que entrou no registro, sem falar de git: ' +
      'em muitos repositórios o .claude/ é ignorado, e "não commitei" vira uma pendência que não existe (setur, 2026-12-09).',
    {
      label: 'logbook',
      phase: 'Logbook',
      model: 'sonnet',
      effort: 'low',
      schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path do arquivo escrito ou link da entrada no Notion, ou ""' },
          summary: { type: 'string', description: 'Em uma frase: o que entrou no registro, ou por que nada entrou' },
        },
        required: ['path', 'summary'],
      },
    },
  )
  if (!entry) log('⚠️ A etapa Logbook não concluiu — rodar /logbook manualmente.')
  else log(entry.path ? `Logbook atualizado em ${entry.path}` : `⚠️ Logbook não atualizado: ${entry.summary}`)
  return entry
}

// Toda saída do fluxo passa por aqui e devolve a mesma forma. Com o PR aberto, o que o usuário
// precisa ler vai para um comentário nele antes do relatório local. `detail` leva o resultado de
// cada fase e só vai para o comentário e o relatório.
const finish = async (detail, stopped = '') => {
  phase('Logbook')
  // Com etapa sem resultado, o caminho é retomar o run, e ele vem antes das pendências manuais
  // dessas etapas, que ficam para outra sessão.
  const incomplete = dropped.filter(label => !label.endsWith('(2ª tentativa)'))
  if (incomplete.length) {
    userActions.unshift({
      kind: 'action',
      what:
        `Retomar este run nesta mesma sessão: relançar o workflow ${WORKFLOW} com os mesmos args e \`resumeFromRunId\` igual ao runId deste run. ` +
        `As etapas concluídas antes de "${firstFailed}" voltam do cache; ela e as seguintes rodam de novo.`,
      scenario: `Etapas sem resultado neste run: ${incomplete.join(', ')}.`,
      recommendation: 'Retomar antes de resolver à mão as pendências dessas etapas: elas servem para outra sessão, onde o resume não funciona. Em outra sessão, rodar o workflow de novo sobre o mesmo plano também retoma, pelos arquivos da feature e pelo git.',
      source: 'Workflow',
      local: true,
    })
  }
  const review = detail.code_review
  const prUrl = detail.pr?.pr_url ?? ''
  const result = {
    user_actions: userActions,
    status: stopped ? 'stopped' : 'completed',
    incomplete,
    ...(stopped ? { stopped } : {}),
    pr_url: prUrl,
    pr_comment: '',
    issue_status: '',
    gate: detail.gate ?? null,
    report_path: '',
    gate_commands: cmds.map(c => c.command),
    review_reports: review
      ? {
          final: review.final_review?.markdown_path ?? '',
          html: review.final_review?.html_path ?? '',
          consolidated: review.consolidated_report ?? '',
          reviewers_evaluation: review.reviewers_evaluation ?? '',
        }
      : null,
    captures: detail.pr ? { published: !!detail.pr.captures_published, detail: detail.pr.captures || '' } : null,
  }
  if (prUrl) {
    // Um PR pronto para revisão com o gate vermelho ou com o fluxo cortado passaria por entregue.
    const toDraft = !!stopped || !result.gate?.ok
    const comment = await run(
      contextoAutorizado('Logbook', prUrl) +
        `Comente no PR ${prUrl} com o markdown abaixo, exatamente como está (sem reformatar, resumir ou completar). ` +
        `Se o PR já tem um comentário que começa com "${PR_COMMENT_TITLE}", de uma tentativa anterior deste workflow, edite esse comentário em vez de criar outro. ` +
        (toDraft
          ? 'Se o PR não está em draft, converta-o em draft: o run não terminou verde. '
          : 'O estado de draft do PR fica como está. ') +
        'Retorne o link do comentário.\n\n' +
        buildPrComment(result, detail),
      {
        label: 'pr-comment',
        phase: 'Logbook',
        model: 'sonnet',
        effort: 'low',
        schema: {
          type: 'object',
          properties: { comment_url: { type: 'string', description: 'Link do comentário publicado ou editado' } },
          required: ['comment_url'],
        },
      },
    )
    if (comment?.comment_url) {
      result.pr_comment = comment.comment_url
      log(`Resumo do run comentado no PR: ${comment.comment_url}`)
    } else {
      log('⚠️ O resumo do run não foi comentado no PR.')
      needUser('action', 'Logbook', `Ler as pendências no relatório do run: o comentário de fechamento não foi publicado no PR ${prUrl} (${why('pr-comment')}).`, { local: true })
    }
    // Só o run que terminou verde entrega para revisão: um PR que voltou a draft deixa a issue como está.
    const issueId = issueArg || detail.build?.issue || ''
    if (issueId && !toDraft) {
      const moved = await run(
        `Você executa a etapa "Logbook" do workflow ${WORKFLOW}, que o usuário pediu para rodar de ponta a ponta sobre o plano ${planPath}. ` +
          `O run terminou verde com o PR ${prUrl} pronto para revisão. Mova a issue ${issueId}, no tracker do projeto, para o estado de revisão: ` +
          '"In Review" ou o equivalente desse tracker ("Code Review", "Em revisão"), o estado entre o trabalho começado e o concluído. ' +
          'Essa mudança de status é escopo autorizado pelo usuário; responsável, comentários e os outros campos ficam como estão. ' +
          TRACKER_HINT +
          'Uma issue já nesse estado ou adiante dele (concluída, fechada) fica onde está. Num tracker sem esse estado, ou no GitHub Issues sem um label equivalente, ' +
          'a issue fica como está e status diz por quê.',
        {
          label: 'issue-status',
          phase: 'Logbook',
          model: 'sonnet',
          effort: 'low',
          schema: {
            type: 'object',
            properties: {
              moved: { type: 'boolean', description: 'true quando a issue terminou no estado de revisão' },
              status: { type: 'string', description: 'O estado em que a issue terminou, ou por que não foi movida' },
            },
            required: ['moved', 'status'],
          },
        },
      )
      result.issue_status = moved?.status || `não movida (${why('issue-status')})`
      if (moved?.moved) log(`Issue ${issueId}: ${moved.status}`)
      else {
        log(`⚠️ Issue ${issueId} não foi para In Review: ${result.issue_status}`)
        needUser('action', 'Logbook', `Mover a issue ${issueId} para In Review: ${result.issue_status}.`, { local: true })
      }
    }
  }
  const pendingAtReport = userActions.length
  const report = await writeReport(result, detail)
  if (report?.report_path) {
    result.report_path = report.report_path
    log(`Relatório do run: ${report.report_path}`)
  } else {
    log('⚠️ O relatório do run não foi gravado.')
    needUser('action', 'Relatório', 'O relatório do run não foi gravado: o detalhe de cada fase está só no journal.jsonl do run, na pasta da sessão em ~/.claude/projects/.', { local: true })
  }
  const entry = await writeLogbook(result)
  if (!entry?.path) needUser('action', 'Logbook', `Rodar /logbook: o run não foi registrado${entry?.summary ? ` (${entry.summary})` : ''}.`, { local: true })
  result.logbook = entry ? { path: entry.path, summary: entry.summary } : null
  // Uma pendência que nasceu depois da gravação (o logbook que falhou) entra no arquivo.
  if (result.report_path && userActions.length > pendingAtReport) {
    const again = await writeReport(result, detail, 'run-report (pendências finais)')
    if (!again?.report_path) log('⚠️ O relatório do run ficou sem as últimas pendências; elas estão em user_actions.')
  }
  return result
}
// Uma parada antecipada devolve o mesmo resultado, com status "stopped": um throw só carrega a
// mensagem, e user_actions se perderia. Quem chama usa `return await fail(...)`.
// ── Passagem para o code review ─────────────────────────────────────────────
// O resultado do adlc-code-review chega em args.code_review, escrito por extenso pela sessão
// principal. Ela copia só os campos abaixo: os vereditos inteiros fariam a chamada longa demais, e
// o resumo deles já vem contado em final_review.summary. O resultado inteiro também serve.
const normalizeCodeReview = r => {
  const final = r.final_review ?? null
  const markdown = String(final?.markdown_path ?? r.final_report ?? '').trim()
  const consolidated = String(r.consolidated_report ?? '').trim()
  if (!markdown && !consolidated) return null
  return {
    final_review: markdown
      ? {
          markdown_path: markdown,
          html_path: final?.html_path ?? '',
          summary: String(final?.summary ?? r.summary ?? ''),
          verdicts: Array.isArray(final?.verdicts) ? final.verdicts : [],
        }
      : null,
    consolidated_report: consolidated,
    reviewers_evaluation: r.reviewers_evaluation ?? '',
    user_questions: Array.isArray(r.user_questions) ? r.user_questions : [],
  }
}
// O primeiro run termina aqui, sem comentário no PR, relatório nem logbook: quem os faz é o
// segundo run, que conhece o run inteiro. next vem antes do resto porque a notificação corta o fim
// de um resultado longo.
const handoff = (codeReviewArgs, detail) => {
  const resumeArgs = { ...input, code_review: '<campos do resultado do adlc-code-review>' }
  log(`PR ${detail.pr.pr_url} pronto para o code review. Próximo passo: o adlc-code-review e depois este workflow de novo, com o resultado em code_review.`)
  return {
    next: {
      status: 'awaiting_code_review',
      instructions:
        'Este run parou antes do code review de propósito, e o fluxo continua com duas chamadas de Workflow feitas pela sessão principal, em sequência. ' +
        'Escreva cada valor por extenso na chamada, sem variável nem valor calculado: no modo automático, o Claude Code bloqueia uma chamada de Workflow montada de outro jeito. ' +
        '1. Rode a chamada de code_review_call como está. ' +
        '2. Com o resultado dela, rode a chamada de resume_call com resumeFromRunId igual ao runId deste run, quando a sessão é a mesma. ' +
        'Em args.code_review, copie do resultado do adlc-code-review os campos final_review.markdown_path, final_review.html_path, final_review.summary, ' +
        'consolidated_report, reviewers_evaluation e user_questions, no mesmo formato. ' +
        'Se o adlc-code-review falhar ou for bloqueado, rode a chamada 2 mesmo assim, com code_review: {error: "<a mensagem do erro>"}: ' +
        'o segundo run comenta o resumo no PR e registra o logbook.',
      code_review_call: { name: 'adlc-code-review', args: codeReviewArgs },
      resume_call: { name: WORKFLOW, args: resumeArgs, resumeFromRunId: '<runId deste run>' },
    },
    user_actions: userActions,
    status: 'awaiting_code_review',
    pr_url: detail.pr.pr_url,
    pr_draft: !!detail.pr.draft,
    build: detail.build,
    review_summary: detail.review?.summary ?? (detail.review_on_disk ? 'review.md já estava em disco' : ''),
    fix_pass: detail.fix?.summary ?? '',
  }
}

const fail = (message, detail = {}) => {
  log(`⛔ ${message}`)
  return finish(detail, message)
}

// ── Etapa 1: Build ──────────────────────────────────────────────────────────
// Uma mudança do usuário já presente na árvore entraria nos commits da feature. O fluxo para antes
// de qualquer commit, em vez de guardar a mudança com git stash: se o run cair no meio, um stash
// automático esconderia o trabalho do usuário. A conferência é uma etapa própria: o resultado dela
// não se refaz quando a Build recomeça depois de um stall, nem num resume. Dentro do prompt da
// Build, ela dispararia contra as sobras da tentativa anterior da própria Build.
// Ela também lê o que o run exige antes de construir: as linhas **Approved** e **Break the plan:**
// e o pedido original. A
// skill cola o pedido no prompt do revisor a partir da conversa de planejamento, que este run não
// tem: aqui ele vem de captures/issue.md, onde a /adlc-plan grava a issue, literal.
phase('Build')
log(`Construindo o plano: ${planPath}`)

const pre = await fresh(
  'Esta etapa só lê o estado do repositório. Na raiz dele, rode `git status --porcelain`, `git rev-parse --abbrev-ref HEAD` e ' +
    `\`git rev-parse --short HEAD\`. Leia ${planPath} e copie as quatro linhas pedidas, cada uma como está no arquivo, ` +
    'e cada item da lista da seção `## Human tasks`, quando o plano tem essa seção. ' +
    `Confira se ${requestPath} e ${featureDir}/review.md existem. Retorne o que encontrou.`,
  {
    label: 'tree-check',
    phase: 'Build',
    model: 'sonnet',
    effort: 'low',
    schema: {
      type: 'object',
      properties: {
        clean: { type: 'boolean', description: 'true quando `git status --porcelain` não lista arquivo fora de .specs/' },
        files: { type: 'array', items: { type: 'string' }, description: 'Cada arquivo fora de .specs/ que o git status listou, ou vazio' },
        branch: { type: 'string', description: 'Branch atual' },
        head: { type: 'string', description: 'SHA curto do HEAD' },
        plan_exists: { type: 'boolean', description: `true quando ${planPath} existe` },
        has_request: { type: 'boolean', description: `true quando ${requestPath} existe` },
        break_line: { type: 'string', description: `A linha inteira de ${planPath} que começa com \`**Break the plan:**\`, copiada como está, ou "" se não houver` },
        human_tasks: {
          type: 'array',
          items: { type: 'string' },
          description: `Cada item da lista da seção \`## Human tasks\` de ${planPath}, copiado inteiro e como está; vazio quando o plano não tem a seção`,
        },
        ...PLAN_LINES_PROPS,
      },
      required: ['clean', 'files', 'branch', 'head', 'plan_exists', 'has_request', 'break_line', 'human_tasks', 'approved_line', 'review_line', 'fix_pass_line', 'has_review'],
    },
  },
)
if (!pre) {
  const motivo = why('tree-check (2ª tentativa)')
  needUser('action', 'Build', `Rodar o ${WORKFLOW} de novo sobre ${planPath}: a conferência inicial não concluiu (${motivo}) e nada foi feito.`, { local: true })
  return await fail(`A conferência inicial não concluiu (${motivo}).`)
}
if (!pre.plan_exists) {
  needUser('action', 'Build', `Conferir o path do plano: ${planPath} não existe a partir da raiz do repositório.`, { local: true })
  return await fail(`O plano ${planPath} não existe. Nada foi feito.`)
}
if (!APPROVED_RE.test(pre.approved_line)) {
  needUser('action', 'Build', `Aprovar o plano ${planPath} na tlc-spec-lean: falta a linha **Approved** com a data e as suas palavras.`, { local: true })
  return await fail(`O plano ${planPath} não tem a linha **Approved**. Nada foi feito.`)
}
if (!BREAK_DONE_RE.test(pre.break_line)) {
  needUser(
    'action',
    'Build',
    `Rodar a rodada "break the plan" da tlc-spec-lean sobre ${planPath}, na sessão de planejamento, e aprovar o plano que sair dela: ` +
      'falta a linha **Break the plan:** com `round 1` ou `not owed`.',
    { recommendation: 'Um plano aprovado na tlc-spec-lean 3.2.0 não tem essa linha: planeje a feature de novo na 3.3.0.', local: true },
  )
  return await fail(`O plano ${planPath} não tem a linha **Break the plan:** preenchida. Nada foi feito.`)
}
if (!pre.has_request) {
  needUser(
    'action',
    'Build',
    `Salvar o pedido original (a issue com os comentários, ou a mensagem que pediu a feature), literal, em ${requestPath} e rodar o workflow de novo: o revisor lê o pedido desse arquivo.`,
    { recommendation: 'A /adlc-plan grava esse arquivo ao planejar uma issue. Um plano que veio de outra skill é planejado de novo na tlc-spec-lean.', local: true },
  )
  return await fail(`Falta ${requestPath}. Nada foi feito.`)
}
if (!pre.clean) {
  const files = pre.files.join(', ')
  needUser(
    'action',
    'Build',
    `Commitar ou guardar com git stash as mudanças fora de .specs/ e rodar o workflow de novo: ${files}`,
    {
      recommendation: `O que for de uma tentativa anterior desta feature, commite como WIP na branch ${pre.branch}: o build retoma na primeira fatia que nenhum commit nomeia.`,
      local: true,
    },
  )
  return await fail(`A árvore de trabalho tem mudanças fora de .specs/: ${files}. Nada foi feito.`)
}

// Um critério que só uma pessoa cumpre (uma tela com login de um serviço de fora, uma aprovação,
// um resultado que só existe com o PR aberto) rende um achado sem correção em cada revisão e uma
// pendência por etapa (setur, DEV-364, critério 24). A /adlc-plan escreve cada um em
// `## Human tasks`, fora de `## Criteria`. As tarefas entram aqui, antes do build, para saírem no
// resumo em qualquer fim do run, e os agentes do build e das revisões ficam sabendo que não são deles.
const humanTasks = humanTaskLines(pre.human_tasks)
for (const task of humanTasks) needUser('action', 'Plano, Human tasks', task)
if (humanTasks.length) log(`O plano tem ${humanTasks.length} tarefa(s) de uma pessoa em \`## Human tasks\`: elas saem no resumo do run.`)
const TAREFAS_DA_PESSOA = humanTasks.length
  ? 'A seção `## Human tasks` do plano lista o que uma pessoa faz à mão, e o workflow já entrega essas tarefas ao usuário: ' +
    'trate cada tarefa dessa seção como entregue ao dono dela. Ela fica por fazer e fora das pendências que você devolve. '
  : ''

// Os agentes de um workflow não têm a ferramenta Agent, então a skill não consegue mandar o
// revisor: ela cairia em "run the review prompt in a new session, or hand it to the user". Por isso
// o builder para depois de escrever a linha **Review:**, e a revisão é uma etapa agent() deste
// script, que já começa sem o contexto do autor, como a regra 5 pede.
const build = await run(
  `Invoque a skill tlc-spec-lean (via Skill tool) e construa o plano aprovado em ${planPath}: a fase Build, de references/build.md. ` +
    `A etapa anterior deste workflow conferiu a árvore limpa fora de .specs/ em ${pre.head}, na branch ${pre.branch}, as linhas **Approved** e **Break the plan:** e o ${requestPath}. ` +
    'Mudança sem commit ou branch de feature que você encontrar agora vêm de uma tentativa anterior desta etapa: ' +
    'retome a partir delas pela tabela "Resuming work" de references/memory.md da skill, mantendo o que já foi feito. ' +
    'Se toda fatia já tem commit e a linha `**Review:**` já está escrita, não refaça nada: rode os comandos e retorne o estado. ' +
    'Antes de construir, confira cada critério do plano contra o CONTRIBUTING.md do repositório. ' +
    'Um critério que contradiz uma regra dele (por exemplo, citar ID de issue onde o CONTRIBUTING.md não permite) volta para o plano. ' +
    'Nesse caso, ou com uma pergunta `blocks` em aberto no plano, pare sem construir e retorne status "refused", com a causa em refusal, o motivo em summary e a pergunta em needs_user. ' +
    SEM_USUARIO +
    TAREFAS_DA_PESSOA +
    `Antes do primeiro commit, se a branch atual for ${baseRef} ou a branch padrão do repositório, crie uma branch de feature a partir de ${baseRef} ` +
    'seguindo a convenção de nomes do repositório. ' +
    'Faça só commits locais (regra 6 da skill): o push e o PR são de uma etapa seguinte do workflow. ' +
    'A revisão também é do workflow, porque aqui você não tem como criar sub-agentes. Quando o build terminar (toda fatia commitada, ' +
    'os comandos de teste, build ou type check e lint do repositório rodados, a árvore limpa), escreva no plano a linha ' +
    '`**Review:** sent at <HEAD curto>`, sem commit só para ela: o revisor é despachado nesse HEAD pela etapa Review deste workflow. ' +
    'O review.md é escrito só por ele. ' +
    'Em commands, liste os comandos de teste, build ou type check e lint que os scripts, a CI ou o AGENTS.md do repositório nomeiam, ' +
    'como você os rodou depois do último commit, cada um com o exit code final e red_before. ' +
    'Quando o AGENTS.md lista as checagens de um PR, a lista é essa. ' +
    'Um comando que outro da lista já roda fica de fora (um `check` que chama `lint` e `test` dispensa os dois): confira no Makefile ou no package.json. ' +
    `Para red_before, leia antes o resultado da CI no commit ${pre.head} (no GitHub, \`gh run list --commit <SHA completo>\`, com o SHA de \`git rev-parse\`): o comando que a CI rodou ali vale pelo job dela. ` +
    'Rode na base só o comando que a CI não cobre, ou quando ela não tem resultado para esse commit. ' +
    TESTE_FOCADO +
    'A lista inteira roda uma vez, depois do último commit. ' +
    COMANDO_LONGO +
    'Em app_start, diga como subir o app para usar as telas da feature: o comando, as portas e os dados que ele precisa; "" quando a feature não tem tela. ' +
    'Antes de retornar, encerre o app e os servidores que você subiu: o revisor sobe os dele. ' +
    'Você termina com status "built" quando toda fatia está commitada e nenhum comando ficou vermelho por causa do build; ' +
    '"red" quando o build terminou e um comando que não estava vermelho antes continua vermelho, com o comando e a falha em summary. ' +
    (issueArg ? `A issue é ${issueArg}. ` : 'Se o plano citar o ID de uma issue, retorne-o; senão retorne "". '),
  {
    label: 'build',
    phase: 'Build',
    model: 'opus',
    effort: 'medium',
    schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['built', 'red', 'refused'],
          description: 'built: toda fatia commitada e nenhum comando vermelho por causa do build; red: o build terminou e um comando que não estava vermelho antes continua vermelho; refused: o plano não pode ser construído como está',
        },
        branch: { type: 'string', description: 'Branch local com os commits da feature' },
        base_sha: { type: 'string', description: 'SHA do commit de onde a feature partiu (git merge-base da branch com a base)' },
        head: { type: 'string', description: 'SHA curto do HEAD final do build' },
        slices: { type: 'array', items: { type: 'string' }, description: 'Uma linha por fatia: a fatia e o SHA curto do commit que a fecha' },
        commands: {
          type: 'array',
          description: 'Os comandos de teste, build ou type check e lint do repositório, na ordem em que rodam; vazio quando o repositório não tem nenhum',
          items: {
            type: 'object',
            properties: {
              command: { type: 'string', description: 'O comando inteiro, como se roda na raiz do repositório' },
              exit_code: { type: 'integer', description: 'O exit code da última vez que rodou' },
              red_before: { type: 'boolean', description: 'true quando o comando já estava vermelho antes de qualquer mudança desta feature' },
            },
            required: ['command', 'exit_code', 'red_before'],
          },
        },
        app_start: { type: 'string', description: 'Como subir o app para usar as telas da feature (comando, portas, dados), ou ""' },
        has_screens: { type: 'boolean', description: 'true quando a feature cria ou muda uma tela' },
        issue: { type: 'string', description: 'ID da issue (do args ou do plano), ou "" quando não há' },
        refusal: {
          type: 'string',
          enum: ['', 'open_question', 'contradicts_repo_rule', 'needs_replan'],
          description: 'A causa da recusa: open_question (pergunta blocks em aberto), contradicts_repo_rule (critério que contradiz uma regra do repositório), needs_replan (outro motivo que volta para o plano). "" quando status não é refused',
        },
        needs_user: USER_ITEMS_SCHEMA,
        summary: { type: 'string', description: 'Resumo curto do que foi construído. Na recusa: o critério ou a regra que impede o build e o que precisa mudar no plano' },
      },
      required: ['status', 'branch', 'base_sha', 'head', 'slices', 'commands', 'app_start', 'has_screens', 'issue', 'refusal', 'needs_user', 'summary'],
    },
  },
)
if (!build) {
  needUser('action', 'Build', `Rodar o ${WORKFLOW} de novo sobre ${planPath}: a etapa Build não concluiu (${why('build')}). Os commits que ela fez estão na branch local, e o build retoma a partir deles.`, { local: true })
  return await fail(`A etapa Build não concluiu (${why('build')}).`)
}
if (build.status === 'refused') {
  needUserItems('decision', 'Build', build.needs_user)
  const REFUSAL = {
    open_question: `Responder na tlc-spec-lean as perguntas blocks em aberto do plano ${planPath}.`,
    contradicts_repo_rule: `Mudar na tlc-spec-lean o critério do plano ${planPath} que contradiz uma regra do repositório.`,
  }
  needUser('action', 'Build', REFUSAL[build.refusal] ?? `Mudar o plano ${planPath} na tlc-spec-lean: ele não pode ser construído como está.`, {
    scenario: build.needs_user?.length ? '' : build.summary,
    recommendation: 'Aprovar o plano corrigido e rodar o workflow de novo.',
    local: true,
  })
  return await fail(`O plano foi recusado${build.refusal ? ` (${build.refusal})` : ''}: o motivo está em user_actions.`, { build })
}
needUserItems('decision', 'Build', build.needs_user)
cmds = build.commands ?? []
const issue = issueArg || build.issue || ''
let head = build.head
log(`Feature ${feature} na branch ${build.branch} em ${build.head} (status: ${build.status}, ${build.slices.length} fatia(s))`)
if (!cmds.length) log('⚠️ A etapa Build não encontrou comando de teste, build ou lint no repositório: o gate confere só a árvore e as linhas do plano.')
if (build.status === 'red') log(`⚠️ O build terminou com comando vermelho: ${redCommands(cmds).join('; ') || build.summary}. A fix pass tenta de novo.`)

// Cadeia de autorização explícita: cada subagente é avaliado pelo prompt que recebe, isolado.
// Sem esta ligação branch ↔ pedido original do usuário, o push autônomo é classificado
// como escrita externa não autorizada e o subagente é bloqueado.
const contextoAutorizado = (etapa, prUrl) =>
  `Você executa a etapa "${etapa}" do workflow ${WORKFLOW}, que o usuário pediu para rodar de ` +
  `ponta a ponta sobre o plano aprovado em ${planPath} (feature "${feature}"). A branch ${build.branch} ` +
  'foi criada pela etapa Build deste mesmo workflow, a partir desse plano. ' +
  'Fazem parte do escopo já autorizado pelo usuário, inclusive para a regra 6 da tlc-spec-lean: push NESSA branch; ' +
  (prUrl ? `edição do corpo, comentários e o estado de draft do PR ${prUrl}; ` : `a criação de um PR dela para ${baseRef}; `) +
  'e o push de capturas de tela para a branch que as convenções de PR do repositório reservam a elas, quando reservam. ' +
  'Fora de escopo (não faça): merge do PR, push para qualquer outra branch, criar outros PRs, ' +
  'alterar outros repositórios, commitar os relatórios pr-review-* que o code review deixa em .claude/reviews/, ' +
  `commitar o que está em ${runsDir}/, commitar .specs/ quando o repositório não rastreia essa pasta. `

// ── Etapa 2: Review ─────────────────────────────────────────────────────────
// O prompt é o de references/review.md da skill, em inglês e sem acréscimo: nada do que o autor
// construiu, nenhuma pista de onde olhar. Uma diferença: lá o pedido vai colado no prompt, e este
// script não lê arquivos, então o revisor lê o captures/issue.md ele mesmo, antes de qualquer outra coisa.
// Outra, só num plano com `## Human tasks`: uma frase diz que essas tarefas ficam fora do trabalho conferido.
// A revisão roda uma vez por feature: com o review.md já em disco, de um run anterior, ela não se repete.
phase('Review')

let review = null
const reviewOnDisk = pre.has_review
if (reviewOnDisk) {
  log(`${featureDir}/review.md já existe, de um run anterior: a revisão não roda de novo.`)
} else {
  review = await fresh(
    `Someone else implemented a feature in the repository at your working directory (branch ${build.branch}). ` +
      `The user's request is in ${requestPath}, verbatim, with the captures it came with listed by path: read it before anything else. ` +
      `The approved plan is ${planPath}, and the design captures it cites are in ${featureDir}/captures/. ` +
      (humanTasks.length ? 'Its `## Human tasks` section lists what a person does by hand, outside this work: a task there that is still undone is expected, and is neither a finding nor a note. ' : '') +
      `The work is every commit after ${build.base_sha}, plus anything uncommitted.\n\n` +
      'Check whether what was built does what the request and the spec ask. Decide yourself how to check it. At least:\n' +
      "- read the request, and each reply quoted in the plan's `## Answers`, sentence by sentence against what was built, not only the criteria: a clause of a reply binds like the request;\n" +
      "- for a screen, open the running app at each capture's size, bring it to each captured state, and inventory the capture: one row per thing it draws - " +
      'each text, control, icon, colour, border, alignment, row height and spacing, and what fits in the window - marked `same` or `differs`, ' +
      'with what the running screen shows instead. A difference the spec approves is noted, not counted. Write the rows to the review, one table per capture;\n' +
      '- read the code hardest where behavior goes wrong: undo and reversal, money and rounding, bounds, the rules of the existing code the change must keep, ' +
      'and each `## Must never` row on every path.\n\n' +
      'Look for behavior that is wrong, not for tests that are weak: do not grade the tests. A suspicion that money, stock or data is lost or misstated, ' +
      'that something is refused that should pass or let through that should be refused, or that a quoted reply is broken, gets one probe - ' +
      'a throwaway test or request, kept in a scratch directory outside the repository - with its input and what it returned. Probe nothing else. ' +
      'A suspicion no probe confirmed, a weak test and anything smaller is a note.\n\n' +
      'Do not change the code, do not commit, and do not change the data the running app holds or anything outside the repository but that scratch directory. ' +
      'To reach a state the data does not have, stub the response in the browser or use a throwaway copy of the database, and say which in the review. ' +
      `Write to ${featureDir}/review.md, starting with the line \`verified_sha: <full sha>\` - the output of \`git rev-parse HEAD\` when you began - ` +
      'and reply with the same: your verdict; `## Findings`, each problem a probe confirmed, with the probe, ' +
      'and each `differs` row; `## Notes`, the rest, one line each.\n\n' +
      'Environment\n' +
      '- Stay in this repository; do not change the workspace root.\n' +
      `- ${build.app_start ? `How to start the app, as the builder recorded it: ${build.app_start}` : 'The builder recorded no app to start for this feature.'}\n` +
      '- No other copy of the app is running: start your own, and stop it before you finish.\n' +
      '- No git push.\n',
    {
      label: 'review',
      phase: 'Review',
      model: 'opus',
      effort: 'high',
      schema: {
        type: 'object',
        properties: {
          verdict: { type: 'string', description: 'O veredito do review.md, em uma linha' },
          findings: {
            type: 'array',
            description: 'Cada item de `## Findings` do review.md: um problema que uma sonda confirmou ou uma linha `differs` do inventário de uma captura; ou vazio',
            items: {
              type: 'object',
              properties: {
                problem: { type: 'string', description: 'O problema, em uma frase' },
                evidence: { type: 'string', description: 'A sonda, com a entrada e o que ela retornou; ou a captura e o que a tela mostra no lugar' },
              },
              required: ['problem', 'evidence'],
            },
          },
          notes: { type: 'array', items: { type: 'string' }, description: 'Cada linha de `## Notes` do review.md, ou vazio' },
          summary: { type: 'string', description: 'O que foi conferido e como, em poucas frases' },
        },
        required: ['verdict', 'findings', 'notes', 'summary'],
      },
    },
  )
  if (review) log(`Revisão: ${review.verdict} (${review.findings.length} achado(s), ${review.notes.length} nota(s))`)
  else log(`⚠️ A revisão não concluiu (${why('review (2ª tentativa)')}). O PR sai como draft.`)
}
const reviewed = !!review || reviewOnDisk

// ── Etapa 3: Fix Pass ───────────────────────────────────────────────────────
// A skill fecha a revisão com uma passada de correção, e não há segunda revisão. Sem review.md
// não há o que fechar: a linha **Fix pass:** fica por escrever, e o PR sai como draft.
let fix = null
if (reviewed) {
  phase('Fix Pass')
  fix = await run(
    `Você executa a etapa "Fix Pass" do workflow ${WORKFLOW}, sobre o plano aprovado em ${planPath} (feature "${feature}", branch ${build.branch}). ` +
      `Invoque a skill tlc-spec-lean (via Skill tool) e retome a feature pelos arquivos em ${featureDir}/: o revisor escreveu ${featureDir}/review.md, ` +
      'e o que segue é a fix pass, de references/review.md, seção "Fix once". ' +
      'Se a linha `**Fix pass:** done` já está no plano, de uma tentativa anterior desta etapa, não corrija de novo: confira que a árvore está limpa, rode os comandos e retorne o estado. ' +
      SEM_USUARIO +
      TAREFAS_DA_PESSOA +
      'A passada corrige os itens de `## Findings`. A sonda de cada achado vira um teste no repositório: a sonda ficou fora dele, numa pasta do revisor, ' +
      'então escreva o teste a partir da entrada e do retorno que o review.md registra. ' +
      'As linhas de `## Notes` ficam sem correção: copie cada uma em notes. ' +
      'Depois classifique cada nota. Ela é de comportamento quando descreve algo que o usuário da aplicação vê ou sofre: uma mensagem que não aparece, um dado errado, uma tela que pisca. ' +
      'Nota de estilo, de leitura do código, de layout que o plano não fixa ou de teste fraco não é de comportamento. ' +
      'Cada nota de comportamento vai também em behavior_notes, sem correção e sem sonda nova: o que julgar em uma linha, um caso concreto com o que o usuário da aplicação vê, ' +
      'o que o código faz hoje nesse caso, pelo que você leu, e a opção que você escolheria entre corrigir agora, abrir uma issue ou aceitar. ' +
      'Quem lê a pendência não viu o código nem o review.md. Sem nota de comportamento, behavior_notes fica vazio. ' +
      'Um achado de que você discorda fica como está: registre-o em kept, com o motivo. ' +
      'Escreva a linha `**Fix pass:**`, commite, e deixe a árvore limpa, inclusive do que o navegador do revisor deixou para trás. ' +
      'A linha `fix_pass_sha`, que a skill grava no review.md quando a passada commitou código, vem depois desse commit: ' +
      'num repositório que rastreia .specs/, ela vai num commit próprio, que toca só o review.md. ' +
      'Faça só commits locais: o push e o PR são da etapa seguinte. ' +
      TESTE_FOCADO +
      'Depois do último commit: ' +
      rodarComandos() +
      (build.has_screens
        ? `A feature tem telas: com o app no HEAD final, salve em ${screensDir}/ uma captura de cada tela que a feature cria ou muda, no tamanho da captura do plano quando houver uma. ` +
          `Elas vão para o corpo do PR e não entram em commit: se o git não ignora "${runsDir}/" (git check-ignore -q ${runsDir}/x falha), acrescente a linha "${runsDir}/" ` +
          'ao arquivo indicado por git rev-parse --git-path info/exclude. Encerre o app antes de retornar. '
        : ''),
    {
      label: 'fix-pass',
      phase: 'Fix Pass',
      model: 'opus',
      effort: 'medium',
      schema: {
        type: 'object',
        properties: {
          fixed: { type: 'array', items: { type: 'string' }, description: 'Cada achado corrigido e o que mudou, ou vazio' },
          kept: { type: 'array', items: { type: 'string' }, description: 'Cada achado que ficou como está e o motivo, ou vazio' },
          notes: { type: 'array', items: { type: 'string' }, description: 'Cada linha de `## Notes` do review.md, copiada como está, ou vazio' },
          behavior_notes: userItemsSchema('Uma pendência por linha de `## Notes` que descreve algo que o usuário da aplicação vê ou sofre; vazio quando não há'),
          needs_user: USER_ITEMS_SCHEMA,
          fix_pass_line: { type: 'string', description: 'A linha `**Fix pass:**` do plano, copiada como está' },
          commands: COMMAND_RESULTS_SCHEMA,
          screenshots: { type: 'array', items: { type: 'string' }, description: `Paths das capturas salvas em ${screensDir}/, ou vazio` },
          head: { type: 'string', description: 'SHA curto do HEAD final' },
          summary: { type: 'string', description: 'Resumo curto da fix pass' },
        },
        required: ['fixed', 'kept', 'notes', 'behavior_notes', 'needs_user', 'fix_pass_line', 'commands', 'screenshots', 'head', 'summary'],
      },
    },
  )
  if (fix) {
    needUserItems('decision', 'Fix Pass', fix.needs_user, { report: 'review' })
    // Uma nota é uma suspeita que nenhuma sonda confirmou, e nenhuma etapa seguinte decide sobre
    // ela. A que descreve um defeito visível ao usuário da aplicação chega a ele como julgamento:
    // sem isso o PR vai para a base com o defeito, sem correção e sem pergunta (setur, DEV-340).
    needUserItems('judgement', 'Review, nota', fix.behavior_notes, { report: 'review', stage: 'Fix Pass' })
    head = fix.head
    log(`Fix pass em ${fix.head}: ${fix.fixed.length} corrigido(s), ${fix.kept.length} mantido(s), ${fix.notes.length} nota(s) do revisor, ${fix.behavior_notes?.length ?? 0} de comportamento`)
  } else {
    log(`⚠️ A etapa Fix Pass não concluiu (${why('fix-pass')}). O PR sai como draft.`)
  }
}

// O PR só sai pronto para revisão quando a skill daria o trabalho por entregue (regra 4): a
// revisão fechada pela fix pass e os comandos do repositório passando.
const notReady = []
if (!reviewed) notReady.push(`a revisão independente não concluiu (${why('review (2ª tentativa)')})`)
else if (!fix) notReady.push(`a fix pass não concluiu (${why('fix-pass')})`)
else {
  if (!FIX_DONE_RE.test(fix.fix_pass_line)) notReady.push('a linha **Fix pass:** done não está no plano')
  notReady.push(...redCommands(fix.commands))
}
const ready = notReady.length === 0

// ── Etapa 4: PR ─────────────────────────────────────────────────────────────
phase('PR')

const pr = await run(
  contextoAutorizado('PR') +
    'Passos, nesta ordem. ' +
    '1. Título e corpo. Carregue a skill `pr-description` (ferramenta Skill) e escreva os dois; onde ela e as convenções de PR do repositório divergem, valem as convenções. ' +
    `O corpo é texto para quem revisa: resume a feature (resumo do build: ${build.summary}) e cita o plano ${planPath}. ` +
    (issue
      ? `Cite a issue ${issue} no título e no corpo, só neles; o PR fica sem vínculo com work items do servidor Git (ex.: sem \`--work-items\` no Azure DevOps). `
      : 'O PR sai sem referência a issue. ') +
    (ready ? '' : `Diga no corpo que o PR está em draft porque: ${notReady.join('; ')}. `) +
    `2. PR. Faça push da branch ${build.branch} e crie o PR dela para ${baseRef}, seguindo as convenções de PR do repositório: ` +
    (ready ? 'pronto para revisão. ' : 'como draft. ') +
    `Se a branch já tem um PR aberto, criado por uma tentativa anterior desta etapa, atualize o título e o corpo dele, ${ready ? 'tire-o do draft se estiver' : 'deixe-o em draft'} e devolva esse link. ` +
    '3. Capturas. Se o diff cria ou muda uma tela, ponha capturas no corpo. ' +
    (fix?.screenshots?.length
      ? `A fix pass salvou as capturas no HEAD final: ${fix.screenshots.join(', ')}. `
      : `Não há capturas salvas por este run em ${screensDir}/. `) +
    'As convenções do repositório dizem onde publicá-las; quando não dizem, siga a seção de screenshots da `pr-description`. ' +
    'Sem capturas, o corpo e o campo captures dizem por quê. ' +
    // O comentário na issue faz parte do escopo autorizado desta etapa, além do que contextoAutorizado lista.
    (issue
      ? `4. Issue. Comente na issue ${issue}, no tracker do projeto, com o link do PR (e "draft" quando ele saiu como draft); ` +
        'esse comentário também é escopo autorizado pelo usuário. Se a issue já tem um comentário com o link deste PR, devolva o link desse comentário. ' +
        TRACKER_HINT +
        'Status, responsável e os outros campos da issue ficam como estão: o status muda no fim do run. ' +
        'Sem acesso ao tracker, explique em issue_comment por que não comentou. '
      : '') +
    'Você termina com o PR aberto, o corpo atualizado e todo campo do resultado preenchido. ',
  {
    label: 'pr',
    phase: 'PR',
    model: 'sonnet',
    effort: 'medium',
    schema: {
      type: 'object',
      properties: {
        pr_url: { type: 'string', description: 'URL do PR criado ou atualizado' },
        draft: { type: 'boolean', description: 'true quando o PR está em draft' },
        captures: { type: 'string', description: 'Capturas publicadas no corpo, ou por que o PR não leva capturas' },
        captures_published: { type: 'boolean', description: 'true quando o corpo do PR leva pelo menos uma captura de tela' },
        issue_comment: { type: 'string', description: 'URL do comentário com o link do PR na issue, ou por que não foi comentado ("" sem issue)' },
      },
      required: ['pr_url', 'draft', 'captures', 'captures_published', 'issue_comment'],
    },
  },
)
if (!pr?.pr_url) {
  needUser('action', 'PR', `Abrir o PR da branch ${build.branch}: a etapa PR não devolveu o link (${why('pr')}). Os commits da feature estão na branch local.`, { local: true })
  return await fail('A etapa PR não retornou o link do PR.', { build, review, review_on_disk: reviewOnDisk, fix })
}
log(`PR ${pr.draft ? 'em draft' : 'aberto'}: ${pr.pr_url}`)
if (pr.captures) log(`Capturas: ${pr.captures}`)
// O PR sem capturas numa feature com telas é decisão do usuário, não do agente: o aviso precisa chegar a ele.
if (build.has_screens && !pr.captures_published) {
  needUser('action', 'PR', `Publicar as capturas de tela no corpo do PR ou aceitar o PR sem elas: ${pr.captures || 'a etapa PR não informou o motivo'}.`)
}
if (pr.issue_comment) log(`Issue ${issue}: ${pr.issue_comment}`)
if (!ready) {
  // O code review não roda sobre trabalho que a própria skill não daria por entregue.
  const retomar = `Rodar o workflow ${WORKFLOW} de novo sobre ${planPath}: ele retoma pelos arquivos da feature e pelo git, sem refazer o que já tem commit.`
  needUser('action', 'PR', `Fechar o que falta antes do code review: ${notReady.join('; ')}.`, { recommendation: retomar })
  return await fail(`PR em draft, sem code review: ${notReady.join('; ')}.`, { build, review, review_on_disk: reviewOnDisk, fix, pr })
}
if (pr.draft) needUser('action', 'PR', `Tirar o PR ${pr.pr_url} do draft: a revisão e a fix pass fecharam, os comandos passam e o PR continua em draft.`)

// ── Etapa 5: Code Review ────────────────────────────────────────────────────
// O code review roda num Workflow próprio, lançado pela sessão principal, e não por workflow()
// daqui. No modo automático, o Claude Code só aceita uma chamada de Workflow com todos os valores
// escritos por extenso, e os args do code review saem deste run (o link do PR). Na 2.1.347 a
// verificação bloqueou a chamada aninhada e o run parou aqui (setur, DEV-341). Por isso o fluxo tem dois
// runs: o primeiro para aqui e devolve as duas chamadas seguintes; o segundo recebe o resultado do
// adlc-code-review em code_review e segue das correções em diante. Num resume (resumeFromRunId),
// as etapas até o PR voltam do cache; sem resume, elas conferem os arquivos e o git e não refazem
// o que já tem commit.
phase('Code Review')

const codeReviewArgs = { pr: pr.pr_url, issue, plan: planPath, tier: reviewTier, html: false, called_by: WORKFLOW }
if (!reviewInput) return handoff(codeReviewArgs, { build, review, review_on_disk: reviewOnDisk, fix, pr })

const codeReview = reviewInput.error ? null : normalizeCodeReview(reviewInput)
if (!codeReview) {
  const reviewError = String(reviewInput.error ?? 'o resultado em code_review não traz o relatório consolidado')
  dropped.push('adlc-code-review')
  firstFailed = firstFailed || 'adlc-code-review'
  needUser('action', 'Code Review', `Rodar o workflow adlc-code-review sobre ${pr.pr_url}: ele falhou (${reviewError}), e as etapas PR Fixes, Docs Audit e Gate não rodaram.`)
  return await fail(`O adlc-code-review falhou: ${reviewError}.`, { build, review, review_on_disk: reviewOnDisk, fix, pr })
}
log(`Code review recebido: ${codeReview.final_review?.markdown_path || codeReview.consolidated_report}`)
const finalReport = codeReview.final_review?.markdown_path
const reviewQuestions = codeReview.user_questions ?? []
needUserItems('decision', 'Code Review (Final Review)', reviewQuestions, { report: 'code-review' })
// Sem a Final Review, ninguém verificou os achados contra o código antes da PR Fixes.
if (!finalReport) {
  needUser(
    'judgement',
    'Code Review',
    `Conferir os achados do code review de ${pr.pr_url}: a Final Review não concluiu, e a etapa PR Fixes julgou sozinha os achados do relatório consolidado.`,
    { recommendation: 'Rodar o workflow adlc-code-review de novo sobre o PR antes do merge.' },
  )
}

// ── Etapa 6: PR Fixes ───────────────────────────────────────────────────────
// O ciclo da skill fechou na fix pass ("There is no second review"), e o check_commit.py dela
// passa a dizer que mudança nova fica fora da passada. Esta rodada é do workflow, pedida pelo
// usuário: as correções seguem as regras de build da skill, e as linhas **Review:** e
// **Fix pass:** e o review.md ficam como estão.
// Daqui em diante todo commit vem depois do `fix_pass_sha` do review.md. A skill sugere um hook
// de PR que recusa código depois desse SHA: ele recusaria todo PR deste workflow. Quem cobre
// esses commits é o code review, e o Gate confere o HEAD final.
const headBeforeFixes = head
phase('PR Fixes')

const fixesSource = finalReport
  ? `O relatório final do code review em ${finalReport} lista só os achados procedentes, já julgados contra o código. ` +
    'Os itens das seções "Não verificáveis" e "Decisões a rever" não são aplicados: registre-os entre os rejeitados, com a seção de origem. '
  : `A Final Review do code review não concluiu. Julgue você os achados do relatório consolidado em ${codeReview.consolidated_report}, ` +
    'verificando cada um contra o código antes de aceitar: premissa que não procede, correção que quebraria funcionalidade existente, ' +
    'overengineering e item fora do escopo do plano são improcedentes. '

const fixes = await run(
  contextoAutorizado('PR Fixes', pr.pr_url) +
    `Invoque a skill tlc-spec-lean (via Skill tool) e leia references/build.md: você aplica na feature "${feature}" (arquivos em ${featureDir}/) os achados de um code review feito depois do ciclo da skill. ` +
    'A revisão da skill já fechou: as linhas `**Review:**` e `**Fix pass:**` do plano e o review.md ficam como estão, e o aviso do check_commit.py de que ' +
    'mudança nova fica fora da passada não se aplica a esta etapa, que o usuário pediu. ' +
    fixesSource +
    `Esta etapa pode estar recomeçando depois de uma queda: parta do que já está commitado desde ${headBeforeFixes}. ` +
    'As correções seguem as regras do build: o teste é escrito a partir do critério, um teste só muda com a afirmação que ele prova (regra 2), ' +
    'uma captura que vincula só muda pelo usuário (regra 3), e o plano continua verdadeiro: `Landing`, `Surface` e o shape guardado ganham linhas, ' +
    'e o caminho e `Changes underneath` mudam no commit que os muda. ' +
    'Um achado que contradiz uma decisão do plano, ou que pede uma decisão de produto, não é aplicado: registre-o entre os rejeitados. ' +
    'Na dúvida entre correção e decisão de produto, não aplique. ' +
    'Cada item que você deixou de aplicar porque depende de uma decisão do usuário vai também em user_decisions: o que decidir em uma linha, ' +
    'um caso concreto com valores de entrada e o resultado de cada opção, o que o código faz hoje nesse caso, com o commit, ' +
    'e a opção que você escolheria com o motivo e com o que ela muda em relação a hoje. ' +
    'Quando a decisão vem de um critério do plano, o número dele vai em criterion. ' +
    'Quem lê a pergunta não viu o código nem o relatório. ' +
    (reviewQuestions.length ? `A Final Review já levantou as perguntas de ${reviewQuestions.map(q => q.finding_id).join(', ')}: não as repita em user_decisions. ` : '') +
    'Sem decisão para o usuário, user_decisions fica vazio. ' +
    TAREFAS_DA_PESSOA +
    'Commite cada correção. ' +
    TESTE_FOCADO +
    'Depois do último commit: ' +
    rodarComandos() +
    (build.has_screens
      ? `Se uma correção muda uma tela, use-a no navegador no tamanho da captura do plano, compare com a captura, salve a captura nova em ${screensDir}/ ` +
        'e atualize o corpo do PR como a etapa PR publicou (convenções do repositório; sem elas, a seção de screenshots da `pr-description`). '
      : '') +
    `Faça push para a branch ${build.branch} e comente no PR listando somente as correções aplicadas e suas justificativas; ` +
    'se o PR já tem esse comentário, de uma tentativa anterior desta etapa, edite-o em vez de criar outro. ' +
    `O resultado descreve o intervalo ${headBeforeFixes}..HEAD inteiro, inclusive o que uma tentativa anterior desta etapa commitou. `,
  {
    label: 'pr-fixes',
    phase: 'PR Fixes',
    model: 'opus',
    effort: 'medium',
    schema: {
      type: 'object',
      properties: {
        applied: { type: 'array', items: { type: 'string' }, description: 'Correções aplicadas, ou vazio' },
        rejected: { type: 'array', items: { type: 'string' }, description: 'Itens não aplicados e o motivo, ou vazio' },
        user_decisions: USER_ITEMS_SCHEMA,
        commands: COMMAND_RESULTS_SCHEMA,
        head: { type: 'string', description: 'SHA curto do HEAD final' },
        summary: { type: 'string', description: 'Resumo curto do ciclo de correção' },
      },
      required: ['applied', 'rejected', 'user_decisions', 'commands', 'head', 'summary'],
    },
  },
)
// A PR Fixes pode cair depois de commitar. A pendência diz o que já entrou em vez de mandar
// aplicar tudo de novo, e o Gate precisa saber do HEAD novo.
let fixState = null
if (!fixes) {
  fixState = await run(
    `Esta etapa só lê o estado do repositório. A etapa PR Fixes do workflow ${WORKFLOW} parou sem devolver resultado e pode ter deixado commits na branch ${build.branch}. ` +
      `Na raiz do repositório, rode \`git status --porcelain\`, \`git rev-parse --short HEAD\` e \`git log --oneline ${headBeforeFixes}..HEAD\`. Retorne o que encontrou.`,
    {
      label: 'pr-fixes-state',
      phase: 'PR Fixes',
      model: 'sonnet',
      effort: 'low',
      schema: {
        type: 'object',
        properties: {
          head: { type: 'string', description: 'SHA curto do HEAD' },
          commits: { type: 'array', items: { type: 'string' }, description: 'Cada linha do git log do intervalo (SHA curto e assunto), ou vazio' },
          dirty_tree: { type: 'boolean', description: 'true quando o git status lista arquivo fora de .specs/' },
        },
        required: ['head', 'commits', 'dirty_tree'],
      },
    },
  )
  const source = finalReport ?? codeReview.consolidated_report
  const landed = fixState ? (fixState.commits.length ? ` Ela já commitou: ${fixState.commits.join('; ')}.` : ' Ela não deixou commit.') : ''
  log(`⚠️ Etapa PR Fixes não concluiu (${why('pr-fixes')}).${landed}`)
  needUser('action', 'PR Fixes', `Aplicar no PR as correções do code review que ainda faltam (${source}): a etapa PR Fixes não concluiu (${why('pr-fixes')}).${landed}`)
  if (fixState?.head) head = fixState.head
} else {
  needUserItems('decision', 'PR Fixes', fixes.user_decisions, { report: 'code-review' })
  head = fixes.head
  log(`PR Fixes em ${fixes.head}: ${fixes.applied.length} aplicada(s), ${fixes.rejected.length} não aplicada(s)`)
}

// ── Etapa 7: Docs Audit ─────────────────────────────────────────────────────
phase('Docs Audit')

const docsAudit = await run(
  contextoAutorizado('Docs Audit', pr.pr_url) +
    `Invoque a skill docs-generator (via Skill tool) no "Commit-scoped update mode", com o escopo ${build.base_sha}..HEAD. ` +
    'Não há usuário neste run: no passo Approve, aplique todos os itens, e escreva você mesmo os arquivos, porque aqui não há sub-agentes. ' +
    `Uma decisão de arquitetura do plano (${planPath}) ou de .specs/STATE.md que o código passou a seguir e não está em doc versionada vira ADR, ` +
    'ou entra no doc de arquitetura quando o repositório não tem pasta de ADRs; o texto se lê sem abrir .specs/ nem a issue. ' +
    'Doc e código citam só docs versionadas, sem ID de issue do tracker (ex.: "DEV-88"), que deixa de ser acessível depois da entrega. ' +
    'Arquivo git-ignored em docs/ é temporário: o que importa dele vai para doc versionada. ' +
    'Edite só documentação; um achado que pede mudança de código, de teste ou fora desta branch vai no resumo. ' +
    `Você termina quando cada commit do escopo tem doc atualizada ou skip com motivo, e os docs estão commitados e enviados para ${build.branch}. `,
  {
    label: 'docs-audit',
    phase: 'Docs Audit',
    model: 'opus',
    effort: 'medium',
    schema: {
      type: 'object',
      properties: {
        docs_updated: { type: 'array', items: { type: 'string' }, description: 'Arquivos de documentação criados ou atualizados, ou vazio' },
        adrs_created: { type: 'array', items: { type: 'string' }, description: 'ADRs promovidos a partir de achados da auditoria, ou vazio' },
        summary: { type: 'string', description: 'Resumo da auditoria de documentação' },
      },
      required: ['docs_updated', 'adrs_created', 'summary'],
    },
  },
)
if (!docsAudit) {
  log(`⚠️ Etapa Docs Audit não concluiu (${why('docs-audit')}).`)
  needUser('action', 'Docs Audit', `Rodar a skill docs-generator sobre a branch ${build.branch}: a auditoria de documentação não concluiu (${why('docs-audit')}).`)
}

// ── Etapa 8: Gate ───────────────────────────────────────────────────────────
// A PR Fixes e a Docs Audit commitam depois da fix pass, e só o HEAD final interessa ao merge.
// Quem confere não escreveu nada: roda os comandos, lê as linhas do plano e devolve os fatos. O
// veredito é do script. O resultado não vira comentário próprio: ele sai no comentário de
// fechamento do PR, que finish() publica.
phase('Gate')

const runGate = label =>
  fresh(
    contextoAutorizado('Gate', pr.pr_url) +
      `Esta etapa só confere e relata: código, testes e o plano ficam como estão. Na branch ${build.branch}: ` +
      `se houver commit local sem push, faça push para ${build.branch}. Rode \`git status --porcelain\` e \`git rev-parse --short HEAD\`. ` +
      rodarComandos() +
      `Leia ${planPath} e copie as três linhas pedidas, cada uma como está no arquivo, e confira se ${featureDir}/review.md existe. ` +
      'Em output_tail, as últimas linhas da saída de cada comando que não saiu com 0. ',
    {
      label,
      phase: 'Gate',
      model: 'sonnet',
      effort: 'medium',
      schema: {
        type: 'object',
        properties: {
          head: { type: 'string', description: 'SHA curto do HEAD conferido' },
          clean: { type: 'boolean', description: 'true quando `git status --porcelain` não lista arquivo fora de .specs/' },
          files: { type: 'array', items: { type: 'string' }, description: 'Cada arquivo fora de .specs/ que o git status listou, ou vazio' },
          commands: COMMAND_RESULTS_SCHEMA,
          output_tail: { type: 'string', description: 'As últimas linhas da saída de cada comando que falhou, ou ""' },
          ...PLAN_LINES_PROPS,
        },
        required: ['head', 'clean', 'files', 'commands', 'output_tail', 'approved_line', 'review_line', 'fix_pass_line', 'has_review'],
      },
    },
  )
const judgeGate = g => {
  const problems = []
  if (!g.clean) problems.push(`árvore com mudanças fora de .specs/ (${g.files.join(', ')})`)
  problems.push(...redCommands(g.commands))
  if (!APPROVED_RE.test(g.approved_line)) problems.push('o plano está sem a linha **Approved**')
  if (!REVIEW_SENT_RE.test(g.review_line)) problems.push('o plano está sem a linha **Review:** sent at')
  if (!FIX_DONE_RE.test(g.fix_pass_line)) problems.push('o plano está sem a linha **Fix pass:** done')
  if (!g.has_review) problems.push('o review.md não está em disco')
  return {
    ok: problems.length === 0,
    head: g.head,
    problems,
    output_tail: g.output_tail,
    commands: cmds.map((c, i) => ({ command: g.commands?.[i]?.command ?? c.command, red_before: c.red_before, exit_code: g.commands?.[i]?.exit_code ?? 'não rodou' })),
  }
}

let gateRaw = await runGate('gate')
let gate = gateRaw ? judgeGate(gateRaw) : null
let gateRepair = null
if (gate && !gate.ok) {
  log(`⚠️ Gate vermelho em ${gate.head}: ${gate.problems.join('; ')}. Um reparo e o gate roda de novo.`)
  gateRepair = await run(
    contextoAutorizado('Gate', pr.pr_url) +
      `Invoque a skill tlc-spec-lean (via Skill tool) e leia references/build.md. O gate final da feature "${feature}" ficou vermelho em ${gate.head}: ${gate.problems.join('; ')}. ` +
      (gate.output_tail ? `Saída dos comandos que falharam:\n${gate.output_tail}\n` : '') +
      'Conserte em uma passada o que o gate acusa, sob as regras do build: um teste só muda com a afirmação que ele prova, então um comando que só passaria ' +
      'com um teste ou um critério mudado não é consertado aqui e volta em needs_user. Arquivo que uma ferramenta deixou para trás é apagado ou ignorado como o repositório faz, nunca commitado para limpar a árvore. ' +
      'As linhas `**Review:**` e `**Fix pass:**` do plano e o review.md ficam como estão. ' +
      `Commite e faça push para ${build.branch}. O gate roda de novo depois de você. `,
    {
      label: 'gate-repair',
      phase: 'Gate',
      model: 'opus',
      effort: 'medium',
      schema: {
        type: 'object',
        properties: {
          head: { type: 'string', description: 'SHA curto do HEAD depois do reparo' },
          needs_user: USER_ITEMS_SCHEMA,
          summary: { type: 'string', description: 'O que o reparo mudou, ou por que não mudou nada' },
        },
        required: ['head', 'needs_user', 'summary'],
      },
    },
  )
  needUserItems('judgement', 'Gate (reparo)', gateRepair?.needs_user)
  if (gateRepair) {
    log(`Reparo do gate em ${gateRepair.head}: ${gateRepair.summary}`)
    gateRaw = await runGate('gate (depois do reparo)')
    // Sem a segunda conferência, o resultado é o da primeira: o reparo não foi visto por ninguém.
    gate = gateRaw ? judgeGate(gateRaw) : { ...gate, problems: [...gate.problems, 'o gate não rodou de novo depois do reparo'] }
  }
}
if (!gate) {
  log(`⚠️ Etapa Gate não concluiu (${why('gate (2ª tentativa)')}).`)
  gate = { ok: false, head: '', problems: [`a etapa Gate não concluiu (${why('gate (2ª tentativa)')}): o HEAD final não foi conferido`], output_tail: '', commands: [] }
  needUser('action', 'Gate', 'Rodar os comandos do repositório no HEAD final antes do merge: a etapa Gate não concluiu, e ninguém conferiu o resultado depois das correções do code review e da documentação.')
} else if (!gate.ok) {
  log(`⚠️ Gate final vermelho em ${gate.head}: ${gate.problems.join('; ')}`)
  needUser('action', 'Gate', `Deixar o gate verde antes do merge: ele terminou vermelho em ${gate.head || 'HEAD'} (${gate.problems.join('; ')}).`, {
    recommendation: gateRepair ? `O reparo já tentou uma vez: ${gateRepair.summary}` : 'O reparo não concluiu e pode ter mudado o HEAD.',
  })
} else {
  log(`Gate verde em ${gate.head}`)
}

return await finish({
  build,
  review,
  review_on_disk: reviewOnDisk,
  fix,
  pr,
  code_review: codeReview,
  fixes,
  docs_audit: docsAudit,
  gate,
  gate_repair: gateRepair,
})
