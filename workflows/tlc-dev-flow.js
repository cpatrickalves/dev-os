export const meta = {
  name: 'tlc-dev-flow',
  version: '2.4.0',
  description: 'Fluxo de desenvolvimento a partir de um plano aprovado da tlc-plan: tlc-implement → Verifier independente → PR → code review com o plano → correções pela tlc-implement → auditoria de docs → Verifier dos checks novos e round 2 das telas → gate final → logbook',
  whenToUse:
    'Quando existir um .specs/features/<feature>/plan.md aprovado pela tlc-plan (linha **Approved**) para executar de ponta a ponta. Sem plano tlc, use dev-flow. Uso: Workflow({name: "tlc-dev-flow", args: "/path/.specs/features/<feature>/plan.md"}) ou args: {plan, issue?, base?, review_tier?}; review_tier: "full" força os 4 revisores no code review',
  phases: [
    { title: 'Implement', detail: 'uma etapa própria confere a árvore limpa fora de .specs/ e para o fluxo se ela não estiver; depois, tlc-implement sobre o plano aprovado: checks, build e check_proofs.py verde; só commits locais', model: 'opus' },
    { title: 'Verify', detail: 'Verifier (verify.md) e, quando um critério cita uma captura, o sub-agente de telas (verify-screens.md), como agentes novos do workflow', model: 'opus' },
    { title: 'Verify Fixes', detail: 'a tlc-implement fecha os achados com o commit em Closed; um Verifier novo julga o check acrescentado e rejulga o check reprovado que foi corrigido; round 2 das telas quando o código mudou', model: 'opus' },
    { title: 'PR', detail: 'roda check_proofs.py de novo quando as telas foram julgadas, confere o gate com validate_verification.py, faz push e abre o PR com as capturas que o repo pede, comenta o link do PR na issue; com o gate vermelho, a tlc-implement repara uma vez e o reparo verde tira o PR do draft, e o fluxo só para se o gate continuar vermelho (PR em draft)', model: 'sonnet' },
    { title: 'Code Review', detail: 'roda o code-review-flow sobre o PR, com o plano e a issue' },
    { title: 'PR Fixes', detail: 'a tlc-implement retoma a feature e aplica os achados procedentes do relatório final; se ela cair, uma leitura do repositório diz o que já entrou', model: 'opus' },
    { title: 'Docs Audit', detail: 'a skill docs-generator, no modo commit-scoped, sincroniza a documentação com os commits da feature', model: 'opus' },
    { title: 'Re-verify', detail: 'um Verifier novo julga só os checks que a PR Fixes acrescentou, e as telas ganham o round 2 quando a PR Fixes ou a Docs Audit mudaram código (documentação que nenhum check cita não conta); a tlc-implement fecha o que eles acharem', model: 'opus' },
    { title: 'Gate', detail: 'check_proofs.py (em segundo plano, até 20 minutos) e validate_verification.py no HEAD final, resultado comentado no PR; com o gate vermelho, a tlc-implement repara uma vez e o gate roda de novo; com o gate verde, um agente grava uma lição por achado do Verifier', model: 'sonnet' },
    { title: 'Logbook', detail: 'sempre, em qualquer saída do fluxo: grava o relatório do run em .claude/runs/ e registra o run com a skill logbook', model: 'sonnet' },
  ],
}

// O input é o path do plan.md aprovado (string) ou {plan, issue?, base?}.
// - issue: ID da issue (ex.: "DEV-322"). Sem ele, a fase Implement procura no plano.
// - base: branch alvo do PR. Padrão: a branch que o CONTRIBUTING.md, o AGENTS.md ou o
//   CLAUDE.md do repositório indicam para PRs; sem regra escrita, a branch padrão (origin/HEAD).
const input = typeof args === 'string' ? { plan: args } : args ?? {}
const planPath = String(input.plan ?? '').trim()
if (!planPath) {
  throw new Error('Informe o path do plan.md aprovado em args, ex.: args: ".specs/features/minha-feature/plan.md"')
}
const issueArg = String(input.issue ?? '').trim()
const base = String(input.base ?? '').trim()
// Vai para o code-review-flow como tier: "full" força os 4 revisores num diff pequeno.
const reviewTier = input.review_tier ?? 'auto'
// O script não roda git: sem base, o agente lê a branch alvo nas convenções do repositório.
// A branch padrão do remoto nem sempre recebe os PRs (ex.: padrão prod, PRs para dev).
const baseRef = base
  ? `"${base}"`
  : 'a branch alvo de PRs que o CONTRIBUTING.md, o AGENTS.md ou o CLAUDE.md do repositório indicam; ' +
    'sem regra escrita, a branch padrão do repositório (`git symbolic-ref --short refs/remotes/origin/HEAD`, sem o prefixo `origin/`)'

// Os scripts da tlc-implement ficam no diretório da skill. O agente resolve o path,
// porque a skill pode estar instalada no projeto ou no home.
// Depois da Implement, que devolve o path absoluto em skill_dir, os prompts levam o path pronto.
let scripts =
  'Os scripts citados são os da skill tlc-implement: rode `python3 <skill-dir>/scripts/<nome>.py`, ' +
  'onde <skill-dir> é o diretório do SKILL.md da tlc-implement instalada. '
let skillDir = '<skill-dir>'

// agent() aguardado direto lança quando o agente trava em todas as tentativas, quando a saída não
// valida no schema em cinco tentativas e quando o budget acaba; só parada manual e erro de API
// devolvem null. Um throw encerraria o run sem passar por finish(): sem user_actions, sem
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
// Toda pendência que só o usuário resolve entra aqui, na hora em que o script a descobre, e sai
// em user_actions, o primeiro campo do resultado. Um workflow não pergunta nada no meio do run,
// e o texto de log() não chega ao orquestrador depois que o run termina.
// kind: decision (pergunta de produto ou do plano), judgement (um julgamento que os agentes não
// podem mais fazer, como as telas depois do round 2) ou action (algo a executar à mão).
const userActions = []
// As pendências que o script já sabe que deixam o gate vermelho (blocksGate). O reparo do gate
// não as conserta, e a pendência "deixar o gate verde" aponta para elas em vez de repetir a causa.
const gateBlockers = []
const needUser = (kind, source, what, { scenario = '', recommendation = '', blocksGate = false } = {}) => {
  // A mesma pendência nasce em mais de um round (ex.: telas sem round 3); uma basta.
  if (userActions.some(a => a.kind === kind && a.what === what)) return
  userActions.push({ kind, what, scenario, recommendation, source })
  if (blocksGate) gateBlockers.push({ what, source })
}
// O fim da pendência "deixar o gate verde" quando o script já conhece a causa.
const dependeDe = () =>
  gateBlockers.length
    ? ` Ele depende das pendências já listadas de: ${[...new Set(gateBlockers.map(b => b.source))].join(', ')}.`
    : ''
// Os itens que um agente devolveu. A documentação não diz se minLength é validado no schema,
// então o caso concreto é conferido aqui.
const needUserItems = (kind, source, items) => {
  for (const item of items ?? []) {
    const from = item.finding_id ? `${source}, ${item.finding_id}` : source
    if (!String(item.scenario ?? '').trim()) log(`⚠️ Pendência do usuário sem caso concreto (${from}): ${item.what}`)
    needUser(kind, from, item.what, item)
  }
}
const USER_ITEMS_SCHEMA = {
  type: 'array',
  description: 'O que só o usuário pode decidir ou julgar; vazio quando não há',
  items: {
    type: 'object',
    properties: {
      finding_id: { type: 'string', description: 'ID do achado de origem (ex.: "F03"), ou ""' },
      what: { type: 'string', minLength: 10, description: 'Uma linha: o que o usuário precisa decidir ou julgar' },
      scenario: {
        type: 'string',
        minLength: 40,
        description: 'Um caso concreto, com valores de entrada, e o resultado de cada opção (ex.: "formulário aberto às 23:50 do dia 25 e salvo às 00:10 do dia 26: com a opção A a venda fica no dia 25; com a B, no dia 26")',
      },
      recommendation: { type: 'string', minLength: 10, description: 'A opção que você escolheria e o motivo, em uma frase' },
    },
    required: ['what', 'scenario', 'recommendation'],
  },
}

// ── Relatório do run ────────────────────────────────────────────────────────
// O resultado inteiro não cabe na notificação que o orquestrador recebe (ela corta por volta de
// 13 mil caracteres), e o arquivo de saída da tarefa fica num diretório temporário. O detalhe de
// cada fase vai para um markdown no repositório, e o resultado leva só o que o orquestrador
// repassa. O script não escreve arquivo: ele monta o texto, e um agente o grava como está.
const runsDir = '.claude/runs'
const featureFromPlan = planPath.split('/').filter(Boolean).slice(-2, -1)[0] || 'run'
const bullets = (items, empty) => (items?.length ? items.map(item => `- ${item}`) : [`- ${empty}`])
const fenced = text => ['```', String(text).replace(/```/g, "'''"), '```']
const KIND_LABEL = { decision: 'Decisão', judgement: 'Julgamento', action: 'Ação' }

const buildReport = (result, d) => {
  const impl = d.implement
  const review = d.code_review
  const verdicts = review?.final_review?.verdicts ?? []
  const count = verdict => verdicts.filter(v => v.verdict === verdict).length
  // A saída só interessa quando o último gate ficou vermelho; num run verde, o reparo já a resolveu.
  const lastGate = d.gate ?? d.pr_repair ?? d.pr
  const failedGate = lastGate && !lastGate.gate_ok ? [d.gate, d.pr_repair, d.pr].find(g => g && !g.gate_ok && g.gate_output) : null
  const actions = result.user_actions.flatMap((a, i) => [
    `### ${i + 1}. ${KIND_LABEL[a.kind] ?? a.kind}: ${a.what}`,
    '',
    ...(a.scenario ? [`- **Caso:** ${a.scenario}`] : []),
    ...(a.recommendation ? [`- **Recomendação:** ${a.recommendation}`] : []),
    `- **Origem:** ${a.source}`,
    '',
  ])
  return [
    `# tlc-dev-flow: ${impl?.feature || featureFromPlan}`,
    '',
    `- **Plano:** ${planPath}`,
    `- **Estado:** ${result.stopped ? `parou: ${result.stopped}` : 'o fluxo foi até o fim'}`,
    `- **PR:** ${result.pr_url || 'não foi aberto'}`,
    `- **Gate:** ${
      !result.gate
        ? 'não rodou'
        : d.gate_stage && !d.gate
          ? result.gate.last_line
          : `${result.gate.ok ? 'verde' : 'vermelho'} em ${result.gate.head || 'HEAD não informado'}: ${result.gate.last_line}`
    }`,
    ...(result.incomplete.length ? [`- **Etapas sem resultado:** ${result.incomplete.join(', ')}`] : []),
    '',
    '## O que depende de você',
    '',
    ...(actions.length ? actions : ['Nada pendente.', '']),
    '## Implement',
    '',
    ...(impl
      ? [`- Status: ${impl.status}`, `- Branch: ${impl.branch || 'n/d'}, HEAD ${impl.head || 'n/d'}`, `- Issue: ${impl.issue || 'nenhuma'}`, '', impl.summary]
      : ['Não concluiu.']),
    '',
    '## Verify',
    '',
    `- HEAD verificado: ${d.verified_head || 'n/d'}`,
    `- Checks sem Verifier independente: ${d.unverified?.length ? d.unverified.join('; ') : 'nenhum'}`,
    '',
    '## PR',
    '',
    ...(d.pr
      ? [
          `- Link: ${d.pr.pr_url}`,
          `- Gate na abertura: ${d.pr.gate_ok ? 'verde' : 'vermelho'} (${d.pr.gate_last_line})`,
          `- Capturas: ${d.pr.captures || 'n/d'}`,
          `- Comentário na issue: ${d.pr.issue_comment || 'n/d'}`,
          ...(d.pr_repair ? [`- Reparo do gate: ${d.pr_repair.gate_ok ? 'verde' : 'vermelho'} em ${d.pr_repair.head}. ${d.pr_repair.summary}`] : []),
        ]
      : ['Não rodou.']),
    '',
    '## Code Review',
    '',
    ...(review
      ? [
          `- Relatório final: ${review.final_review?.markdown_path || 'a Final Review não concluiu'}`,
          `- HTML: ${review.final_review?.html_path || 'n/d'}`,
          `- Relatório consolidado: ${review.consolidated_report || 'n/d'}`,
          `- Avaliação dos revisores: ${review.reviewers_evaluation || 'n/d'}`,
          `- Vereditos: ${count('procedente')} procedente(s), ${count('improcedente')} improcedente(s), ${count('nao_verificavel')} não verificável(is)`,
          '',
          review.final_review?.summary || '',
        ]
      : ['Não rodou.']),
    '',
    '## PR Fixes',
    '',
    ...(d.fixes
      ? [
          'Aplicadas:',
          ...bullets(d.fixes.applied, 'nenhuma'),
          '',
          'Não aplicadas:',
          ...bullets(d.fixes.rejected, 'nenhuma'),
          '',
          `Checks acrescentados: ${d.fixes.checks_added?.length ? d.fixes.checks_added.join(', ') : 'nenhum'}. HEAD ${d.fixes.head || 'n/d'}.`,
          '',
          d.fixes.summary,
        ]
      : ['Não rodou ou não concluiu.']),
    '',
    '## Docs Audit',
    '',
    ...(d.docs_audit
      ? [
          'Documentos criados ou atualizados:',
          ...bullets([...(d.docs_audit.docs_updated ?? []), ...(d.docs_audit.adrs_created ?? [])], 'nenhum'),
          '',
          d.docs_audit.summary,
        ]
      : ['Não rodou ou não concluiu.']),
    '',
    '## Gate',
    '',
    ...(d.gate
      ? [`- ${d.gate.gate_ok ? 'Verde' : 'Vermelho'} em ${d.gate.head || 'n/d'}: ${d.gate.gate_last_line}`]
      : ['- O gate final não rodou ou não concluiu.']),
    ...(d.gate_repair ? [`- Reparo: ${d.gate_repair.gate_ok ? 'verde' : 'vermelho'} em ${d.gate_repair.head}. ${d.gate_repair.summary}`] : []),
    ...(d.lessons ? [`- Lições: ${d.lessons.recorded.join(', ') || 'nenhuma gravada'}${d.lessons.skipped.length ? `. Sem lição: ${d.lessons.skipped.join('; ')}` : ''}`] : []),
    ...(failedGate ? ['', 'Saída do script que falhou:', '', ...fenced(failedGate.gate_output)] : []),
    '',
    '## Rodar o gate de novo',
    '',
    ...(result.gate_commands.length
      ? ['Na raiz do repositório. O argumento é o nome da feature, não um path:', '', ...fenced(result.gate_commands.join('\n'))]
      : ['A feature não chegou a ser criada.']),
    '',
  ].join('\n')
}

const writeReport = (result, detail, label = 'run-report') => {
  const head = detail.gate?.head || detail.verified_head || detail.implement?.head || ''
  const path = `${runsDir}/${detail.implement?.feature || featureFromPlan}${head ? `-${head}` : ''}.md`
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
    'Invoque a skill logbook (via Skill tool) e registre este run do workflow tlc-dev-flow. ' +
      `Você não tem a conversa: use o resumo do run abaixo, o git log do dia e, para o detalhe de cada fase, ` +
      `${outcome.report_path ? `o relatório do run em ${outcome.report_path}` : 'só o resumo (o relatório do run não foi gravado)'}. Plano: ${planPath}.\n\n` +
      `${JSON.stringify(outcome, null, 2)}\n\n` +
      'Não commite o logbook.',
    {
      label: 'logbook',
      phase: 'Logbook',
      model: 'sonnet',
      effort: 'low',
      schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path do logbook.md escrito, ou ""' },
          summary: { type: 'string', description: 'Em uma frase: o que foi registrado, ou por que nada foi' },
        },
        required: ['path', 'summary'],
      },
    },
  )
  if (!entry) log('⚠️ A etapa Logbook não concluiu — rodar /logbook manualmente.')
  else log(entry.path ? `Logbook atualizado em ${entry.path}` : `⚠️ Logbook não atualizado: ${entry.summary}`)
  return entry
}

// Toda saída do fluxo passa por aqui e devolve a mesma forma: o que depende do usuário primeiro,
// depois o link do PR, o gate, o path do relatório e os comandos do gate. `detail` leva o
// resultado de cada fase e só vai para o relatório.
const finish = async (detail, stopped = '') => {
  phase('Logbook')
  const impl = detail.implement
  // gate_stage: o fluxo chegou à etapa Gate. Dali em diante só o gate final vale: se ele não
  // concluiu, o resultado diz isso, em vez de repetir o gate verde da abertura do PR.
  const prGate = detail.pr_repair
    ? { gate_ok: detail.pr_repair.gate_ok, gate_last_line: detail.pr_repair.gate_last_line, head: detail.pr_repair.head }
    : detail.pr
  const lastGate = detail.gate_stage
    ? detail.gate ?? {
        gate_ok: false,
        gate_last_line:
          'o gate final não concluiu' +
          (detail.gate_repair?.gate_ok ? `; o reparo relatou verde em ${detail.gate_repair.head}, sem o gate rodar de novo sobre ele` : ''),
        head: '',
      }
    : prGate
  const userSkillDir = impl?.skill_dir || '<diretório do SKILL.md da tlc-implement>'
  const review = detail.code_review
  // Com etapa sem resultado, o caminho é retomar o run, e ele vem antes das pendências manuais
  // dessas etapas, que ficam para outra sessão. `incomplete` impede que um run sem PR Fixes ou sem
  // Gate seja repassado como concluído.
  const incomplete = dropped.filter(label => !label.endsWith('(2ª tentativa)'))
  if (incomplete.length) {
    userActions.unshift({
      kind: 'action',
      what:
        'Retomar este run nesta mesma sessão: relançar o workflow tlc-dev-flow com os mesmos args e `resumeFromRunId` igual ao runId deste run. ' +
        `As etapas concluídas antes de "${firstFailed}" voltam do cache; ela e as seguintes rodam de novo.`,
      scenario: `Etapas sem resultado neste run: ${incomplete.join(', ')}.`,
      recommendation: 'Retomar antes de resolver à mão as pendências dessas etapas, listadas abaixo: elas servem para outra sessão, onde o resume não funciona.',
      source: 'Workflow',
    })
  }
  const result = {
    user_actions: userActions,
    status: stopped ? 'stopped' : 'completed',
    incomplete,
    ...(stopped ? { stopped } : {}),
    pr_url: detail.pr?.pr_url ?? '',
    gate: lastGate
      ? { ok: !!lastGate.gate_ok, last_line: lastGate.gate_last_line ?? '', head: lastGate.head || (detail.gate_stage && !detail.gate ? '' : detail.verified_head) || '' }
      : null,
    report_path: '',
    // As linhas exatas: o argumento é o nome da feature. Com um path, check_proofs.py procura
    // .specs/features/.specs/features/<feature>; sem argumento, validate_verification.py valida
    // todas as features concluídas do repositório.
    gate_commands: impl?.feature
      ? [`python3 ${userSkillDir}/scripts/check_proofs.py ${impl.feature}`, `python3 ${userSkillDir}/scripts/validate_verification.py ${impl.feature}`]
      : [],
    review_reports: review
      ? {
          final: review.final_review?.markdown_path ?? '',
          html: review.final_review?.html_path ?? '',
          consolidated: review.consolidated_report ?? '',
          reviewers_evaluation: review.reviewers_evaluation ?? '',
        }
      : null,
    captures: detail.pr ? { published: !!detail.pr.captures_published, detail: detail.pr.captures || '' } : null,
    unverified: detail.unverified ?? [],
  }
  const pendingAtReport = userActions.length
  const report = await writeReport(result, detail)
  if (report?.report_path) {
    result.report_path = report.report_path
    log(`Relatório do run: ${report.report_path}`)
  } else {
    log('⚠️ O relatório do run não foi gravado.')
    needUser('action', 'Relatório', 'O relatório do run não foi gravado: o detalhe de cada fase está só no journal.jsonl do run, na pasta da sessão em ~/.claude/projects/.')
  }
  const entry = await writeLogbook(result)
  if (!entry?.path) needUser('action', 'Logbook', `Rodar /logbook: o run não foi registrado${entry?.summary ? ` (${entry.summary})` : ''}.`)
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
const fail = (message, detail = {}) => {
  log(`⛔ ${message}`)
  return finish(detail, message)
}

// check_proofs.py roda o check inteiro do repo e o e2e, e passa do limite de 10 minutos de um
// comando em primeiro plano: morto no meio, o validador nem roda e o gate sai vermelho sem motivo.
// O processo em segundo plano morre quando o subagente encerra o turno, então a espera fica no mesmo
// turno, num laço em primeiro plano. Um agente que só armou o Monitor encerrou antes do fim.
const PROOFS_EM_SEGUNDO_PLANO =
  '`check_proofs.py` pode levar até 20 minutos: rode-o em segundo plano (Bash com `run_in_background: true`), ' +
  'com a saída e o exit code gravados num arquivo que termina com a linha `EXIT=<código>`. ' +
  'Depois espere no mesmo turno: rode em primeiro plano `until grep -q \'^EXIT=\' <arquivo>; do sleep 10; done` ' +
  'com `timeout: 600000`, e repita até a linha `EXIT=` aparecer ou até completar 20 minutos. ' +
  'O passo seguinte e o resultado só vêm depois dessa linha. ' +
  'Só trate como falha por tempo o que passar de 20 minutos, e diga isso no resultado. '
// Toda etapa que roda check_proofs.py leva a mesma instrução. `fim` diz o que fazer com o resultado.
const rodarProofs = (nome, fim = '') => `Rode \`check_proofs.py ${nome}\`. ` + PROOFS_EM_SEGUNDO_PLANO + fim
// O autor não fecha a prova `browser`: ela fica vermelha até o sub-agente de telas escrever o screens.md.
const PROOFS_FIM_AUTOR =
  'Repita depois de cada correção até ficar verde, ou até sobrar vermelho só em prova `browser` com `(screens.md)`: ' +
  'essa linha é do sub-agente de telas, que o workflow manda, e o screens.md é só dele. ' +
  'Outra linha vermelha que você não fecha vai em summary. '

// ── Etapa 1: Implement ──────────────────────────────────────────────────────
// A tlc-implement roda sem exceção à regra 8: o plano aprovado autoriza só
// edições e commits locais. Push e PR são da etapa PR, depois do gate.
// Os agentes de um workflow não têm a ferramenta Agent (nem com agentType), então a
// tlc-implement não consegue despachar o Verifier e o sub-agente de telas: sem aviso,
// ela cai no modo degradado e grava self-verified. Por isso ela para no check_proofs.py
// verde, e o Verifier e as telas são etapas agent() deste script, que já começam sem o
// contexto do autor, como a regra 5 pede.
phase('Implement')
log(`Implementando o plano: ${planPath}`)

const IMPLEMENT_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['built', 'proofs_red', 'refused'],
      description: 'built: o build terminou e check_proofs.py saiu com 0; proofs_red: o build terminou e check_proofs.py não ficou verde; refused: a tlc-implement recusou o plano (sem **Approved**, pergunta blocks em aberto, ou trabalho que precisa voltar para a tlc-plan)',
    },
    feature: { type: 'string', description: 'Nome da pasta em .specs/features/' },
    branch: { type: 'string', description: 'Branch local com os commits da feature' },
    base_sha: { type: 'string', description: 'SHA do commit de onde a feature partiu (git merge-base da branch com a base)' },
    head: { type: 'string', description: 'SHA curto do HEAD em que check_proofs.py rodou' },
    screens_owed: { type: 'boolean', description: 'true quando algum critério do plano cita uma captura (o sub-agente de telas é devido)' },
    red_only_screens: {
      type: 'boolean',
      description:
        'true quando check_proofs.py saiu vermelho e toda linha vermelha é um check de tela que espera o screens.md (ex.: "not judged (screens.md)"); false em qualquer outro caso, inclusive com check_proofs.py verde',
    },
    issue: { type: 'string', description: 'ID da issue (do args ou do plano), ou "" quando não há' },
    skill_dir: { type: 'string', description: 'Path absoluto do diretório do SKILL.md da tlc-implement instalada (o <skill-dir> dos scripts), ou "" se a skill não foi carregada' },
    refusal: {
      type: 'string',
      enum: ['', 'not_approved', 'open_question', 'contradicts_repo_rule', 'needs_replan'],
      description:
        'A causa da recusa: not_approved (plan.md sem a linha **Approved**), open_question (pergunta blocks em aberto), contradicts_repo_rule (critério que contradiz uma regra do repositório), needs_replan (outro trabalho que volta para a tlc-plan). "" quando status não é refused',
    },
    needs_user: USER_ITEMS_SCHEMA,
    summary: { type: 'string', description: 'Resumo curto do que foi implementado. Na recusa: o critério ou a regra que impede o build e o que precisa mudar no plano' },
  },
  required: ['status', 'feature', 'branch', 'base_sha', 'head', 'screens_owed', 'red_only_screens', 'issue', 'skill_dir', 'refusal', 'needs_user', 'summary'],
}

// Uma mudança do usuário já presente na árvore entra nos commits da feature e suja o
// proofs.md (validate_verification.py recusa proofs.md gerado sobre mudança sem commit).
// O fluxo para antes de qualquer commit, em vez de guardar a mudança com git stash: se o
// run cair no meio, um stash automático esconderia o trabalho do usuário.
// A conferência é uma etapa própria: o resultado dela não se refaz quando a Implement recomeça
// depois de um stall, nem num resume. Dentro do prompt da Implement, ela dispararia contra as
// sobras da tentativa anterior da própria Implement.
const planDir = planPath.replace(/\/[^/]*$/, '')
const TREE_SCHEMA = {
  type: 'object',
  properties: {
    clean: { type: 'boolean', description: 'true quando `git status --porcelain` não lista arquivo fora de .specs/' },
    files: { type: 'array', items: { type: 'string' }, description: 'Cada arquivo fora de .specs/ que o git status listou, ou vazio' },
    branch: { type: 'string', description: 'Branch atual' },
    head: { type: 'string', description: 'SHA curto do HEAD' },
    has_checks: { type: 'boolean', description: `true quando ${planDir}/checks.md existe` },
  },
  required: ['clean', 'files', 'branch', 'head', 'has_checks'],
}
const treePrompt =
  'Esta etapa só lê o estado do repositório. Na raiz dele, rode `git status --porcelain`, `git rev-parse --abbrev-ref HEAD` e ' +
  `\`git rev-parse --short HEAD\`, e confira se o arquivo ${planDir}/checks.md existe. Retorne o que encontrou.`
const treeOpts = { label: 'tree-check', phase: 'Implement', model: 'sonnet', effort: 'low', schema: TREE_SCHEMA }
const tree = await fresh(treePrompt, treeOpts)
if (!tree) {
  const motivo = why('tree-check (2ª tentativa)')
  needUser('action', 'Implement', `Rodar o tlc-dev-flow de novo sobre ${planPath}: a conferência da árvore de trabalho não concluiu (${motivo}) e nada foi feito.`)
  return await fail(`A conferência da árvore de trabalho não concluiu (${motivo}).`)
}
if (!tree.clean) {
  const files = tree.files.join(', ')
  needUser(
    'action',
    'Implement',
    tree.has_checks
      ? `Commitar como WIP na branch ${tree.branch} as mudanças fora de .specs/ que forem de uma tentativa anterior desta feature (${planDir}/checks.md já existe) ` +
          `e rodar o workflow de novo, que retoma a partir delas; o que for mudança sua, commite ou guarde à parte: ${files}`
      : `Commitar ou guardar com git stash as mudanças fora de .specs/ e rodar o workflow de novo: ${files}`,
  )
  return await fail(`A árvore de trabalho tem mudanças fora de .specs/: ${files}. Nada foi feito.`)
}

const impl = await run(
  `Invoque a skill tlc-implement (via Skill tool) e implemente o plano aprovado em ${planPath}: as fases Checks e Build. ` +
    `A etapa anterior deste workflow conferiu a árvore limpa fora de .specs/ em ${tree.head}, na branch ${tree.branch}. ` +
    'Mudança sem commit, branch de feature ou checks.md que você encontrar agora vêm de uma tentativa anterior desta etapa: ' +
    'retome a partir deles pela tabela "Resuming work" de references/memory.md da skill, mantendo o que já foi feito. ' +
    'Antes de escrever os checks, confira cada critério do plano contra o CONTRIBUTING.md do repositório. ' +
    'Um critério que contradiz uma regra dele (por exemplo, citar ID de issue onde o CONTRIBUTING.md não permite) é trabalho da tlc-plan. ' +
    'Nesse caso, ou se a skill recusar o plano, pare e retorne status "refused": a causa em refusal, o motivo em summary e, em needs_user, ' +
    'um item por pergunta em aberto ou critério recusado, com o que o usuário decide, um caso concreto com o resultado de cada opção e a opção que você escolheria. ' +
    'Sem recusa, refusal fica "" e needs_user fica vazio. ' +
    `Antes do primeiro commit, se a branch atual for ${baseRef} ou a branch padrão do repositório, crie uma branch de feature a partir de ${baseRef} ` +
    'seguindo a convenção de nomes do repositório. ' +
    'Faça só commits locais: o push e o PR são de uma etapa seguinte do workflow, depois do gate. ' +
    'A fase Verify e o gate também são do workflow: o Verifier, o sub-agente de telas e o validate_verification.py são etapas seguintes, ' +
    'porque aqui você não tem como criar sub-agentes. Escreva isso na linha `**Dispatched:**` do `## Handoff` de checks.md: o Verifier ' +
    '(e o sub-agente de telas, round 1, quando devido) é despachado pela etapa Verify do workflow tlc-dev-flow no HEAD em que check_proofs.py rodou. ' +
    'verification.md e screens.md são escritos por esses agentes; o `self-verified` da skill não se aplica aqui. ' +
    'Quando um critério cita uma captura, salve os `<capture>.running.png` como a regra 9 manda antes de retornar. ' +
    rodarProofs('<feature>', PROOFS_FIM_AUTOR) +
    'Você termina quando `check_proofs.py <feature>` rodou no HEAD final do build. Com exit 0, retorne built. ' +
    'Quando toda linha vermelha é prova `browser` com `(screens.md)`, retorne proofs_red com red_only_screens true. ' +
    'Se sobrar outra linha vermelha, retorne proofs_red com red_only_screens false e a linha em summary. ' +
    (issueArg ? `A issue é ${issueArg}. ` : 'Se o plano citar o ID de uma issue, retorne-o; senão retorne "". ') +
    'Retorne em skill_dir o path absoluto do <skill-dir>. ' +
    scripts,
  { label: 'implement', phase: 'Implement', model: 'opus', effort: 'medium', schema: IMPLEMENT_SCHEMA },
)
if (!impl) {
  needUser('action', 'Implement', `Rodar o tlc-dev-flow de novo sobre ${planPath}: a etapa Implement não concluiu (${why('implement')}) e nada foi entregue.`)
  return await fail(`A etapa Implement não concluiu (${why('implement')}).`)
}
if (impl.status === 'refused') {
  // Cada pergunta em aberto ou critério recusado sai como uma decisão com caso concreto; o
  // próximo passo depende da causa.
  needUserItems('decision', 'Implement', impl.needs_user)
  const REFUSAL = {
    not_approved: `Aprovar o plano ${planPath} na tlc-plan: falta a linha **Approved** com as suas palavras.`,
    open_question: `Responder na tlc-plan as perguntas blocks em aberto do plano ${planPath}.`,
    contradicts_repo_rule: `Mudar na tlc-plan o critério do plano ${planPath} que contradiz uma regra do repositório.`,
  }
  needUser('action', 'Implement', REFUSAL[impl.refusal] ?? `Mudar o plano ${planPath} na tlc-plan: a tlc-implement o recusou.`, {
    scenario: impl.needs_user?.length ? '' : impl.summary,
    recommendation: 'Aprovar o plano corrigido na tlc-plan e rodar o workflow de novo.',
  })
  return await fail(`A tlc-implement recusou o plano${impl.refusal ? ` (${impl.refusal})` : ''}: o motivo está em user_actions. Volte para a tlc-plan.`, { implement: impl })
}
const issue = issueArg || impl.issue || ''
const feature = impl.feature
// O path que a Implement devolveu vai pronto nos prompts seguintes, com a saída para quando ele não serve.
const implSkillDir = String(impl.skill_dir ?? '').trim().replace(/\/+$/, '')
if (implSkillDir) {
  skillDir = implSkillDir
  scripts =
    `Os scripts da skill tlc-implement ficam em ${skillDir}/scripts/: rode \`python3 ${skillDir}/scripts/<nome>.py\`. ` +
    'Se esse diretório não existir, use o do SKILL.md da tlc-implement instalada. '
}
log(`Feature ${feature} na branch ${impl.branch} em ${impl.head} (status: ${impl.status})`)

// Cadeia de autorização explícita: cada subagente é avaliado pelo prompt que recebe, isolado.
// Sem esta ligação branch ↔ pedido original do usuário, o push autônomo é classificado
// como escrita externa não autorizada e o subagente é bloqueado.
const contextoAutorizado = (etapa, prUrl) =>
  `Você executa a etapa "${etapa}" do workflow tlc-dev-flow, que o usuário pediu para rodar de ` +
  `ponta a ponta sobre o plano aprovado em ${planPath} (feature "${feature}"). A branch ${impl.branch} ` +
  'foi criada pela etapa Implement deste mesmo workflow, a partir desse plano. ' +
  'Fazem parte do escopo já autorizado pelo usuário, inclusive para a regra 8 da tlc-implement: push NESSA branch; ' +
  (prUrl ? `edição do corpo e comentários no PR ${prUrl}; ` : `a criação de um PR dela para ${baseRef}; `) +
  'e o push de capturas de tela para a branch que as convenções de PR do repositório reservam a elas, quando reservam. ' +
  'Fora de escopo (não faça): merge do PR, push para qualquer outra branch, criar outros PRs, ' +
  'alterar outros repositórios, commitar os relatórios pr-review-* que o code review deixa em .claude/reviews/, ' +
  'commitar .specs/ quando o repositório não rastreia essa pasta. '

// ── Verifier, telas e fechamento dos achados ────────────────────────────────
// Os prompts do Verifier e das telas nomeiam a feature, os arquivos e o intervalo do diff,
// e nada sobre o que aceitar (verify.md, "The round", passo 2). Nenhum dos dois lê o
// `## Handoff`: ele carrega o raciocínio do autor.
const featureDir = `.specs/features/${feature}`

const VERIFIER_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'FAIL'], description: 'O **Verdict** escrito em verification.md' },
    head: { type: 'string', description: 'SHA curto do HEAD julgado' },
    checks_judged: { type: 'array', items: { type: 'string' }, description: 'IDs dos checks que ganharam linha em ## Checks nesta rodada' },
    findings: {
      type: 'array',
      description: 'Achados desta rodada, como em ## Findings; vazio com PASS',
      items: {
        type: 'object',
        properties: { finding: { type: 'string' }, evidence: { type: 'string' }, fix: { type: 'string' } },
        required: ['finding', 'evidence', 'fix'],
      },
    },
  },
  required: ['verdict', 'head', 'checks_judged', 'findings'],
}

const SCREENS_SCHEMA = {
  type: 'object',
  properties: {
    round: { type: 'integer', description: 'O **Round** escrito em screens.md' },
    head: { type: 'string', description: 'SHA curto do HEAD julgado' },
    diverges: { type: 'boolean', description: 'true quando alguma imagem tem uma linha differs' },
    differs: { type: 'array', items: { type: 'string' }, description: 'Cada linha differs, com a imagem e o que ela desenha' },
  },
  required: ['round', 'head', 'diverges', 'differs'],
}

// O que derruba o veredito das telas: validate_verification.py, na cópia da tlc-implement do Dev-OS,
// mantém o screens.md quando só mudou documentação que nenhum check cita.
const CODE_RULE = 'fora de .specs/, um arquivo que não é documentação (`*.md` ou sob `docs/`) ou uma documentação que o checks.md da feature cita'
const CODE_CHANGED = `true quando algum commit desta etapa mudou, ${CODE_RULE}`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    closed: { type: 'array', items: { type: 'string' }, description: 'Cada achado fechado, com o commit e o check que agora o prova' },
    checks_added: { type: 'array', items: { type: 'string' }, description: 'Só os IDs dos checks acrescentados em checks.md nesta passada (ex.: "C42"), ou vazio' },
    checks_refixed: { type: 'array', items: { type: 'string' }, description: 'Só os IDs dos checks que já existiam, que o Verifier reprovou e que esta passada corrigiu no teste ou no código (ex.: "C44"), ou vazio' },
    code_changed: { type: 'boolean', description: CODE_CHANGED },
    proofs_green: { type: 'boolean', description: 'true quando check_proofs.py saiu com 0 no HEAD final' },
    head: { type: 'string', description: 'SHA curto do HEAD final' },
    summary: { type: 'string' },
  },
  required: ['closed', 'checks_added', 'checks_refixed', 'code_changed', 'proofs_green', 'head', 'summary'],
}

// Um check que o autor acrescenta ao fechar um achado ainda não tem linha em `## Checks`,
// e o gate a exige. Um Verifier novo julga esses checks, e o autor fecha o que ele achar.
// O check que já existia e foi reprovado também volta a um Verifier novo depois da correção:
// quando o achado é "o teste não prova o que o check afirma", o teste estava verde antes e
// continua verde depois, e a prova verde não diz se a correção bastou.
// O limite corta o ciclo em que cada correção cria um check que o Verifier seguinte recusa.
const MAX_EXTRA_VERIFIER_ROUNDS = 2

// O Verifier e as telas não corrigem nada; a árvore tem que voltar como estava fora de .specs/,
// porque check_proofs.py e o gate leem o HEAD. O critério compara com o estado inicial, para o
// Verifier não limpar o que é de outro.
const verifierSoJulga =
  'Você não corrige nada, não commita e não faz push. Rode `git status --porcelain` ao começar e ao terminar: ' +
  'fora de .specs/, a saída final é igual à inicial; apague só os exemplos que você criou. '

const verifierPrompt = (range, newChecks, rejudge) =>
  'Você é o Verifier da skill tlc-implement: um agente novo, que não escreveu este código. ' +
  scripts +
  `Leia ${skillDir}/references/verify.md e faça o que as seções "What the Verifier does" e "Report" mandam, para a feature "${feature}". ` +
  `Arquivos: ${featureDir}/plan.md, ${featureDir}/checks.md (sem ler o \`## Handoff\`) e ${featureDir}/proofs.md. ` +
  `Intervalo do diff: ${range}. ` +
  (newChecks?.length || rejudge?.length
    ? `Outro Verifier já julgou os demais checks em ${featureDir}/verification.md. Julgue só os checks nomeados a seguir. ` +
      (newChecks?.length
        ? `${newChecks.join(', ')} entraram depois daquele julgamento: acrescente uma linha de cada um ao \`## Checks\`. `
        : '') +
      (rejudge?.length
        ? `${rejudge.join(', ')} foram reprovados e o autor os corrigiu neste intervalo: rejulgue cada um contra o critério, ` +
          'lendo o teste como está agora, e reescreva a linha dele em `## Checks` com o veredito novo. ' +
          'O achado antigo fica em `## Findings` com o `Closed` que o autor escreveu; se a correção não basta, escreva um achado novo. '
        : '') +
      'Acrescente os seus achados ao `## Findings`, sem mudar as outras linhas, e atualize **Verdict** e **Proofs**. ' +
      'Seus exemplos próprios vão nas regras que esse intervalo tocou. '
    : `Escreva ${featureDir}/verification.md. `) +
  // validate_verification.py divide a linha da tabela em todo `|`, inclusive no `\|` escapado.
  'Em célula de tabela do verification.md, escreva comandos sem o caractere `|`; um comando com pipe vai num bloco de código abaixo da tabela. ' +
  verifierSoJulga

const screensPrompt = round =>
  'Você é o sub-agente de telas da skill tlc-implement: um agente novo, que não construiu estas telas. ' +
  // O prompt das telas não cita script; o texto só entra para dizer o que é o <skill-dir> quando o path não veio.
  (implSkillDir ? '' : scripts) +
  `Leia ${skillDir}/references/verify-screens.md e julgue as imagens da feature "${feature}" como ele manda: ` +
  `${featureDir}/plan.md, cada captura em ${featureDir}/captures/ e o \`<capture>.running.png\` ao lado dela. ` +
  (round === 1
    ? `Este é o round 1: escreva ${featureDir}/screens.md com o HEAD atual. `
    : `Este é o round 2, o último: faça o que a seção "The second round" manda, a partir do ${featureDir}/screens.md do round 1 ` +
      'e das imagens salvas de novo no HEAD atual. Grave `**Round**: 2` e o `**HEAD**` novo mesmo sem linha differs. ') +
  `Seu único write é ${featureDir}/screens.md. `

// A tlc-implement fecha o que o Verifier e as telas acharam, numa passada (build.md, "Then stop").
const fixFindings = (contexto, phaseTitle, label, since, verifier, screens) =>
  run(
    contexto +
      `Invoque a skill tlc-implement (via Skill tool) e retome a feature "${feature}" a partir dos arquivos em ${featureDir}/. ` +
      'Você é o autor: o Verifier e o sub-agente de telas, agentes novos deste workflow, já devolveram os relatórios. ' +
      (verifier?.findings?.length
        ? `Achados do Verifier, também em ${featureDir}/verification.md: ${JSON.stringify(verifier.findings)}. `
        : '') +
      (screens?.differs?.length ? `Linhas differs das telas, também em ${featureDir}/screens.md: ${JSON.stringify(screens.differs)}. ` : '') +
      `Esta passada pode estar recomeçando depois de uma queda: parta do que já está commitado desde ${since}. ` +
      'Corrija tudo isso numa passada, como a skill manda, e commite cada correção. ' +
      'Um achado que mostra uma obrigação que nenhum check cobre ganha um check com teste (regra 4). ' +
      rodarProofs(feature, PROOFS_FIM_AUTOR) +
      'Escreva em `Closed` de cada achado do verification.md o commit que o fecha e o check que agora o prova. ' +
      'Quando a correção mudou código e a feature tem telas, salve de novo cada `<capture>.running.png` no HEAD novo; ' +
      'o julgamento das telas é do round 2, que o workflow manda, e o validate_verification.py é de uma etapa seguinte. ' +
      `O resultado descreve o intervalo ${since}..HEAD inteiro, inclusive o que uma tentativa anterior desta passada commitou. ` +
      'closed: os achados com commit do intervalo em `Closed`. ' +
      'checks_added: os IDs dos checks de checks.md sem linha na tabela `## Checks` do verification.md (vazio quando o verification.md não existe); ' +
      'você os acrescenta sem julgar, porque um Verifier novo do workflow faz isso. ' +
      'checks_refixed: os IDs dos checks que o Verifier reprovou e cujo achado tem em `Closed` um commit do intervalo; ' +
      'a linha deles em `## Checks` fica como o Verifier escreveu, porque um Verifier novo os rejulga. ' +
      'code_changed: pelo `git diff --name-only` do intervalo. ' +
      scripts,
    { label, phase: phaseTitle, model: 'opus', effort: 'medium', schema: FIX_SCHEMA },
  )

let screensRound = 0
// As telas têm no máximo dois rounds. Código que muda depois do último fica sem julgamento de tela.
const telasSemRound = (source, motivo) =>
  needUser('judgement', source, `Rever as telas da feature: o código mudou depois do último julgamento das telas e ${motivo}.`, {
    recommendation: `Comparar cada captura de ${featureDir}/captures/ com o .running.png ao lado dela, salvo no HEAD novo.`,
    blocksGate: true,
  })
// Linhas differs que o round 2 deixou: nenhum round pode rejulgar uma correção, então vão para o usuário.
const telasDivergem = (source, differs) =>
  needUser('judgement', source, `Julgar ${differs.length} tela(s) que ainda divergem da captura do plano depois do round 2, o último.`, {
    scenario: differs.join(' | '),
    recommendation: `Abrir cada captura de ${featureDir}/captures/ ao lado do .running.png dela e aceitar a diferença ou pedir a correção.`,
    blocksGate: true,
  })
let head = impl.head
const unverified = []
// Os achados que os Verifiers devolveram no run inteiro: com o gate verde, cada um vira uma lição.
let findingsTotal = 0

// Uma rodada de verificação: Verifier e/ou telas em paralelo no mesmo HEAD, depois o autor
// fecha o que eles acharam, depois o round 2 das telas se o código mudou e ainda há round.
// Quando o autor acrescenta checks ou corrige um check reprovado, a função chama a si mesma para
// um Verifier novo julgá-los, até MAX_EXTRA_VERIFIER_ROUNDS vezes.
// Devolve o HEAD final; `fixContext` é o prefixo do prompt do autor (autorização de push ou não).
const verifyRound = async ({ phaseTitle, fixPhase, labelPrefix, range, newChecks, rejudge, withVerifier, withScreens, fixContext, extraRound = 0 }) => {
  const wantScreens = withScreens && impl.screens_owed && screensRound < 2
  const [verifier, screens] = await parallel([
    () =>
      withVerifier
        ? fresh(verifierPrompt(range, newChecks, rejudge), {
            label: `${labelPrefix}verifier`,
            phase: phaseTitle,
            model: 'opus',
            effort: 'high',
            schema: VERIFIER_SCHEMA,
          })
        : Promise.resolve(null),
    () =>
      wantScreens
        ? fresh(screensPrompt(screensRound + 1), {
            label: `${labelPrefix}screens-r${screensRound + 1}`,
            phase: phaseTitle,
            model: 'opus',
            effort: 'high',
            schema: SCREENS_SCHEMA,
          })
        : Promise.resolve(null),
  ])
  if (withVerifier && !verifier) {
    // O check rejulgado já tem linha em `## Checks`: sem o Verifier, o gate não o acusa.
    if (newChecks?.length || !rejudge?.length) unverified.push(newChecks?.length ? newChecks.join(', ') : 'todos os checks')
    if (rejudge?.length) log(`⚠️ ${rejudge.join(', ')} corrigido(s) sem rejulgamento: o veredito antigo fica no verification.md e a decisão fica com o usuário.`)
    log(`⚠️ O Verifier não concluiu em duas tentativas (${range}); o gate vai acusar e o PR fica draft.`)
    needUser(
      'judgement',
      phaseTitle,
      `O Verifier independente não concluiu em duas tentativas (${range}): ${[...(newChecks ?? []), ...(rejudge ?? [])].join(', ') || 'todos os checks'} ficaram sem julgamento.`,
      {
        recommendation: `Rodar um Verifier novo (verify.md da tlc-implement) sobre a feature "${feature}" antes do merge.`,
        // O check rejulgado já tem linha em `## Checks`; só o check sem linha deixa o gate vermelho.
        blocksGate: !!newChecks?.length || !rejudge?.length,
      },
    )
  } else if (verifier) {
    findingsTotal += verifier.findings.length
    log(`Verifier: ${verifier.verdict}, ${verifier.findings.length} achado(s) em ${verifier.head}`)
  }
  if (screens) {
    screensRound = screens.round
    log(`Telas, round ${screens.round}: ${screens.diverges ? `${screens.differs.length} linha(s) differs` : 'matches'}`)
  } else if (wantScreens) {
    log('⚠️ O sub-agente de telas não concluiu em duas tentativas; o gate vai acusar falta de screens.md.')
    needUser('judgement', phaseTitle, `As telas não foram julgadas: o sub-agente de telas não concluiu em duas tentativas e ${featureDir}/screens.md está faltando ou desatualizado.`, {
      recommendation: `Comparar cada captura de ${featureDir}/captures/ com o .running.png ao lado dela.`,
      blocksGate: true,
    })
  }

  // O round 2 que roda aqui (Re-verify) é o último: o que ele deixou differs vai para o usuário, e
  // o autor não recebe essas linhas, porque nenhum round rejulgaria a correção.
  const lastRoundDiffers = !!screens && screens.round >= 2 && screens.diverges
  if (lastRoundDiffers) {
    log(`⚠️ Telas, round 2 (o último): ${screens.differs.length} linha(s) ainda differs; a revisão vai para o usuário.`)
    telasDivergem(phaseTitle, screens.differs)
  }
  const fixable = lastRoundDiffers ? null : screens
  const open = (verifier?.findings?.length ?? 0) + (fixable?.differs?.length ?? 0)
  if (!open) return verifier?.head ?? head

  const headBeforeFix = verifier?.head ?? head
  if (fixPhase !== phaseTitle) phase(fixPhase)
  const fix = await fixFindings(fixContext, fixPhase, `${labelPrefix}fix`, headBeforeFix, verifier, fixable)
  if (!fix) {
    log(`⚠️ O fechamento dos achados não concluiu: ${open} item(ns) abertos em ${featureDir}/.`)
    needUser('action', fixPhase, `Fechar ${open} achado(s) do Verifier e das telas que ficaram abertos em ${featureDir}/ (verification.md e screens.md): a correção não concluiu.`, {
      blocksGate: true,
    })
    return head
  }
  log(`Achados fechados: ${fix.closed.length}, check_proofs.py ${fix.proofs_green ? 'verde' : 'vermelho'} em ${fix.head}`)

  // O round 2 julga o HEAD novo quando o código mudou, mesmo sem linha differs no round 1.
  if (fix.code_changed && screensRound === 1) {
    const r2 = await fresh(screensPrompt(2), {
      label: `${labelPrefix}screens-r2`,
      phase: fixPhase,
      model: 'opus',
      effort: 'high',
      schema: SCREENS_SCHEMA,
    })
    if (r2) {
      screensRound = 2
      if (r2.diverges) {
        log(`⚠️ Telas, round 2 (o último): ${r2.differs.length} linha(s) ainda differs; a revisão vai para o usuário.`)
        telasDivergem(fixPhase, r2.differs)
      }
    } else {
      log('⚠️ O round 2 das telas não concluiu; o gate vai acusar que o código mudou depois do HEAD julgado.')
      telasSemRound(fixPhase, 'o round 2 das telas não concluiu')
    }
  } else if (fix.code_changed && screensRound === 2 && impl.screens_owed) {
    log('⚠️ O código mudou depois do round 2 das telas: não há round 3, a revisão das telas vai para o usuário.')
    telasSemRound(fixPhase, 'não há round 3')
  }

  const added = fix.checks_added ?? []
  const refixed = (fix.checks_refixed ?? []).filter(id => !added.includes(id))
  if (!added.length && !refixed.length) return fix.head
  if (extraRound >= MAX_EXTRA_VERIFIER_ROUNDS) {
    if (added.length) {
      unverified.push(`${added.join(', ')} (o limite de ${MAX_EXTRA_VERIFIER_ROUNDS} rounds extras do Verifier acabou)`)
      log(`⚠️ O autor acrescentou ${added.join(', ')} depois do último round extra do Verifier; o gate vai acusar e a decisão fica com o usuário.`)
    }
    if (refixed.length) {
      log(`⚠️ O autor corrigiu ${refixed.join(', ')} depois do último round extra do Verifier: o veredito antigo fica no verification.md e a decisão fica com o usuário.`)
    }
    needUser(
      'judgement',
      fixPhase,
      `Julgar ${[...added, ...refixed].join(', ')}: o autor os acrescentou ou corrigiu depois do último dos ${MAX_EXTRA_VERIFIER_ROUNDS} rounds extras do Verifier, e nenhum agente independente os julgou.`,
      {
        recommendation: `Ler cada check em ${featureDir}/checks.md contra o critério do plano e o teste, ou rodar um Verifier novo só para eles.`,
        blocksGate: added.length > 0,
      },
    )
    return fix.head
  }
  log(
    `Um Verifier novo julga ${[
      added.length ? `${added.join(', ')} (acrescentado(s) pelo autor)` : '',
      refixed.length ? `${refixed.join(', ')} (reprovado(s) e corrigido(s))` : '',
    ]
      .filter(Boolean)
      .join(' e ')} (round extra ${extraRound + 1} de ${MAX_EXTRA_VERIFIER_ROUNDS}).`,
  )
  return verifyRound({
    phaseTitle: fixPhase,
    fixPhase,
    labelPrefix: `${labelPrefix}x${extraRound + 1}-`,
    range: `${headBeforeFix}..HEAD`,
    newChecks: added,
    rejudge: refixed,
    withVerifier: true,
    withScreens: false,
    fixContext,
    extraRound: extraRound + 1,
  })
}

// ── Etapas 2 e 3: Verify e Verify Fixes ────────────────────────────────────────────────────
// Sem proofs verdes o Verifier não tem o que julgar: verify.md manda o autor corrigir antes.
// O PR sai como draft com a saída do gate. A exceção é o check de tela: ele só fica verde
// depois que o sub-agente de telas escreve o screens.md, e esse sub-agente roda aqui. Sem a
// exceção, todo plano com captura cairia em proofs_red e pularia o Verifier.
const readyToVerify =
  impl.status === 'built' || (impl.status === 'proofs_red' && impl.screens_owed && impl.red_only_screens)
if (readyToVerify) {
  phase('Verify')
  head = await verifyRound({
    phaseTitle: 'Verify',
    fixPhase: 'Verify Fixes',
    labelPrefix: '',
    range: `${impl.base_sha}..HEAD`,
    newChecks: null,
    withVerifier: true,
    withScreens: true,
    fixContext:
      'Você executa a etapa "Verify Fixes" do workflow tlc-dev-flow, que o usuário pediu para rodar sobre o plano aprovado em ' +
      `${planPath}, na branch ${impl.branch}. Faça só commits locais: o push é de uma etapa seguinte. `,
  })
} else {
  log(`⚠️ check_proofs.py vermelho em ${impl.head}: o Verifier não roda e o PR sai como draft.`)
  needUser('action', 'Verify', `Deixar check_proofs.py verde: ele saiu vermelho em ${impl.head}, o Verifier não rodou e o PR sai como draft.`, { blocksGate: true })
}

// ── Reparo do gate ──────────────────────────────────────────────────────────
// Um gate vermelho costuma vir de registro, não de código: tabela do verification.md que
// o validador lê errado, proofs.md de outro HEAD ou gerado sobre mudança sem commit,
// commit faltando em `Closed`. A tlc-implement, como autora, recebe a saída do validador
// e tenta uma vez. Julgar um check é do Verifier: o reparo não escreve veredito em
// `## Checks`, e um erro que pede julgamento novo continua vermelho e vai para o usuário.
const GATE_REPAIR_SCHEMA = {
  type: 'object',
  properties: {
    gate_ok: { type: 'boolean', description: 'true quando validate_verification.py saiu com 0 depois do reparo' },
    gate_last_line: { type: 'string', description: 'Última linha de validate_verification.py depois do reparo' },
    gate_output: { type: 'string', description: 'Saída inteira de validate_verification.py depois do reparo quando o exit code não foi 0, ou ""' },
    head: { type: 'string', description: 'SHA curto do HEAD final' },
    summary: { type: 'string', description: 'Curto: o que causou cada erro e o que foi corrigido, ou por que não deu' },
    pr_draft: { type: 'boolean', description: 'true quando o PR está em draft ao final desta etapa; false quando está pronto para revisão' },
    needs_user: USER_ITEMS_SCHEMA,
  },
  required: ['gate_ok', 'gate_last_line', 'gate_output', 'head', 'summary', 'pr_draft', 'needs_user'],
}

const repairGate = (etapa, gateOutput, prUrl) =>
  run(
    contextoAutorizado(`${etapa} (reparo do gate)`, prUrl) +
      scripts +
      `Invoque a skill tlc-implement (via Skill tool) e retome a feature "${feature}" a partir dos arquivos em ${featureDir}/. ` +
      `O \`validate_verification.py ${feature}\` saiu vermelho com esta saída:\n\n${gateOutput}\n\n` +
      // O que o script já entregou ao usuário não gasta o reparo nem volta repetido.
      (gateBlockers.length
        ? `O workflow já registrou para o usuário estas pendências, que ficam fora do seu reparo e de needs_user: ${gateBlockers.map(b => b.what).join('; ')}. ` +
          'Se a saída do validador só acusa isso, retorne gate_ok false sem mudar nada. '
        : '') +
      'Ache a causa de cada erro antes de corrigir. Um erro de registro se corrige no arquivo que o validador lê: ' +
      'tabela que o parser lê errado (um `|` dentro de célula parte a linha; reescreva a célula sem ele), ' +
      'proofs.md de outro HEAD ou gerado sobre mudança sem commit (rode `check_proofs.py` de novo com a árvore limpa fora de .specs/), ' +
      'commit faltando em `Closed`. Um erro de código se corrige com commit, como a skill manda. ' +
      'Em `## Checks` do verification.md, mantenha os vereditos como o Verifier os escreveu: um erro que pede um julgamento novo ' +
      'fica vermelho e vai em needs_user: o que o usuário precisa julgar, o caso concreto (o check ou a imagem, o que o validador acusa e o que cada escolha muda) ' +
      'e o que você recomenda. Sem nada para o usuário, needs_user fica vazio. ' +
      `Depois, se algum commit mudou o HEAD: ${rodarProofs(feature)}Por fim rode \`validate_verification.py ${feature}\`. ` +
      `Faça push dos commits para ${impl.branch}. ` +
      // O PR nasceu draft porque o gate estava vermelho; com o gate verde ele deixa de ser.
      (etapa === 'PR'
        ? `Com o gate verde, tire o PR ${prUrl} do draft (\`gh pr ready\`, ou o equivalente do servidor Git; ` +
          'isso também é escopo autorizado pelo usuário) e troque no corpo a saída antiga do gate pela última linha nova do validador. ' +
          'Com o gate ainda vermelho, o PR fica em draft e o corpo leva a saída nova inteira. '
        : 'Com o gate ainda vermelho, comente no PR a saída nova do validador. ') +
      'Retorne em pr_draft o estado do PR ao final, lido do servidor Git, e em gate_output a saída inteira do validador quando ele terminou vermelho. ',
    { label: `gate-repair-${etapa.toLowerCase()}`, phase: etapa, model: 'opus', effort: 'medium', schema: GATE_REPAIR_SCHEMA },
  )

// ── Etapa 4: PR ─────────────────────────────────────────────────────────────
// O gate decide o tipo do PR pelo exit code do script, não pelo relato da etapa Implement.
// validate_verification.py só lê arquivos e já falha quando proofs.md não é do HEAD atual,
// então check_proofs.py só roda de novo aqui quando as telas foram julgadas: a prova `browser`
// fica "not judged (screens.md)" no proofs.md até check_proofs.py rodar depois do screens.md, e
// sem isso todo plano com captura abriria o PR em draft.
phase('PR')

const PR_SCHEMA = {
  type: 'object',
  properties: {
    pr_url: { type: 'string', description: 'URL do PR criado' },
    draft: { type: 'boolean', description: 'true quando o PR foi criado como draft' },
    gate_ok: { type: 'boolean', description: 'true quando validate_verification.py saiu com 0' },
    gate_last_line: { type: 'string', description: 'Última linha da saída de validate_verification.py' },
    gate_output: { type: 'string', description: 'Saída inteira de validate_verification.py quando o exit code não foi 0, ou ""' },
    captures: { type: 'string', description: 'Capturas publicadas no corpo, ou por que o PR não leva capturas' },
    captures_published: { type: 'boolean', description: 'true quando o corpo do PR leva pelo menos uma captura de tela' },
    issue_comment: { type: 'string', description: 'URL do comentário com o link do PR na issue, ou por que não foi comentado ("" sem issue)' },
  },
  required: ['pr_url', 'draft', 'gate_ok', 'gate_last_line', 'gate_output', 'captures', 'captures_published', 'issue_comment'],
}

const pr = await run(
  contextoAutorizado('PR') +
    scripts +
    'Passos, nesta ordem. ' +
    '1. Gate. ' +
    (screensRound > 0
      ? `O sub-agente de telas escreveu ${featureDir}/screens.md depois da última rodada das provas, e o proofs.md precisa ler esse julgamento. ` +
        `Na raiz do repositório, com a árvore limpa fora de .specs/: ${rodarProofs(feature)}Depois rode \`validate_verification.py ${feature}\` `
      : `Na raiz do repositório, rode \`validate_verification.py ${feature}\` `) +
    'e guarde a saída e o exit code. ' +
    '2. Título e corpo. Carregue a skill `pr-description` (ferramenta Skill) e escreva os dois; onde ela e as convenções de PR do repositório divergem, valem as convenções. ' +
    `O corpo é texto para quem revisa: resume a feature (resumo da implementação: ${impl.summary}) e cita o plano ${planPath}. ` +
    (issue
      ? `Cite a issue ${issue} no título e no corpo, só neles; o PR fica sem vínculo com work items do servidor Git (ex.: sem \`--work-items\` no Azure DevOps). `
      : 'O PR sai sem referência a issue. ') +
    (unverified.length
      ? `Diga no corpo que o Verifier independente não concluiu (${unverified.join('; ')}) e que por isso o gate está vermelho. `
      : '') +
    `3. PR. Faça push da branch ${impl.branch} e crie o PR dela para ${baseRef}, seguindo as convenções de PR do repositório: ` +
    'pronto para revisão com o exit code 0; draft, com a saída inteira do validador no corpo, com outro exit code. ' +
    'Se a branch já tem um PR aberto, criado por uma tentativa anterior desta etapa, atualize o título e o corpo dele e devolva esse link. ' +
    '4. Capturas. Se o diff cria ou muda uma tela, ponha capturas no corpo. ' +
    `As telas que o plano cita já têm captura: use cada \`<capture>.running.png\` de ${featureDir}/captures/, salvo no HEAD verificado. ` +
    'As convenções do repositório dizem onde publicá-las; quando não dizem, siga a seção de screenshots da `pr-description`. ' +
    'Sem capturas, o corpo e o campo captures dizem por quê. ' +
    // O comentário na issue faz parte do escopo autorizado desta etapa, além do que contextoAutorizado lista.
    (issue
      ? `5. Issue. Comente na issue ${issue}, no tracker do projeto, com o link do PR (e "draft" quando ele saiu como draft); ` +
        'esse comentário também é escopo autorizado pelo usuário. Se a issue já tem um comentário com o link deste PR, devolva o link desse comentário. ' +
        'Descubra o tracker pelo formato do ID e pelos sinais do projeto ' +
        '(CLAUDE.md, AGENTS.md, .mcp.json, o remote do git e as ferramentas MCP disponíveis: procure com ToolSearch por "linear", "plane", "jira" e "github"); ' +
        '"#45" num repositório GitHub é GitHub Issues (`gh issue comment 45`). Status, responsável e os outros campos da issue ficam como estão. ' +
        'Sem acesso ao tracker, explique em issue_comment por que não comentou. '
      : '') +
    'Você termina com o PR aberto, o corpo atualizado e todo campo do resultado preenchido; com o exit code 0, o resultado do gate volta só em gate_last_line. ',
  { label: 'pr', phase: 'PR', model: 'sonnet', effort: 'medium', schema: PR_SCHEMA },
)
if (!pr?.pr_url) {
  needUser('action', 'PR', `Abrir o PR da branch ${impl.branch}: a etapa PR não devolveu o link (${why('pr')}). Os commits da feature estão na branch local.`)
  return await fail('A etapa PR não retornou o link do PR.', { implement: impl, verified_head: head, unverified })
}
log(`PR criado: ${pr.pr_url}`)
if (pr.captures) log(`Capturas: ${pr.captures}`)
// O PR sem capturas numa feature com telas é decisão do usuário, não do agente: o aviso precisa chegar a ele.
if (impl.screens_owed && !pr.captures_published) {
  log(`⚠️ PR sem capturas de tela, embora a feature tenha telas: ${pr.captures || 'sem motivo informado'}`)
  needUser('action', 'PR', `Publicar as capturas de tela no corpo do PR ou aceitar o PR sem elas: ${pr.captures || 'a etapa PR não informou o motivo'}.`)
}
if (pr.issue_comment) log(`Issue ${issue}: ${pr.issue_comment}`)
let prRepair = null
if (!pr.gate_ok) {
  log(`⚠️ Gate vermelho: ${pr.gate_last_line}. A tlc-implement tenta um reparo.`)
  const repair = await repairGate('PR', pr.gate_output || pr.gate_last_line, pr.pr_url)
  needUserItems('judgement', 'PR (reparo do gate)', repair?.needs_user)
  if (!repair?.gate_ok) {
    log(
      `⚠️ Gate ainda vermelho depois do reparo: ${repair?.gate_last_line ?? 'o reparo não concluiu'}. ` +
        'PR aberto como draft; o code review não roda sobre trabalho incompleto.',
    )
    needUser(
      'action',
      'PR',
      `Deixar o gate verde: ele continua vermelho depois do reparo (${repair?.gate_last_line ?? 'o reparo não concluiu'}). O PR está em draft e o code review não rodou.${dependeDe()}`,
      { recommendation: 'Corrigir o que o validador acusa, rodar as linhas de gate_commands e rodar o workflow code-review-flow sobre o PR.' },
    )
    return await fail('Gate vermelho depois do reparo: PR em draft, sem code review.', { implement: impl, verified_head: head, unverified, pr, pr_repair: repair })
  }
  head = repair.head
  prRepair = repair
  log(`Gate verde depois do reparo em ${repair.head}: ${repair.summary}`)
}
// Gate verde e PR em draft: o reparo não o tirou do draft, ou a etapa PR o abriu assim sem o gate pedir.
if (prRepair ? prRepair.pr_draft : pr.draft) {
  log('⚠️ O gate está verde e o PR continua em draft.')
  needUser('action', 'PR', `Tirar o PR ${pr.pr_url} do draft: o gate está verde e o PR continua em draft.`)
}

// ── Etapa 5: Code Review ────────────────────────────────────────────────────
// O plano vai direto para o code-review-flow, sem a busca "auto": o path já é conhecido.
phase('Code Review')

let review = null
let reviewError = 'não devolveu resultado'
try {
  review = await workflow('code-review-flow', {
    pr: pr.pr_url,
    issue,
    plan: planPath,
    tier: reviewTier,
    called_by: 'tlc-dev-flow',
  })
} catch (err) {
  reviewError = String(err?.message ?? err)
}
if (!review) {
  dropped.push('code-review-flow')
  firstFailed = firstFailed || 'code-review-flow'
  needUser('action', 'Code Review', `Rodar o workflow code-review-flow sobre ${pr.pr_url}: ele falhou (${reviewError}), e as etapas PR Fixes, Docs Audit e Gate não rodaram.`)
  return await fail(`O code-review-flow falhou: ${reviewError}. Rode-o de novo sobre ${pr.pr_url}.`, {
    implement: impl,
    verified_head: head,
    unverified,
    pr,
    pr_repair: prRepair,
  })
}
const finalReport = review.final_review?.markdown_path
const reviewQuestions = review.user_questions ?? []
needUserItems('decision', 'Code Review (Final Review)', reviewQuestions)
// Sem a Final Review, ninguém verificou os achados contra o código antes da PR Fixes.
if (!finalReport) {
  needUser(
    'judgement',
    'Code Review',
    `Conferir os achados do code review de ${pr.pr_url}: a Final Review não concluiu, e a etapa PR Fixes julgou sozinha os achados do relatório consolidado (${review.consolidated_report}).`,
    { recommendation: 'Rodar o workflow code-review-flow de novo sobre o PR antes do merge.' },
  )
}

// ── Etapa 6: PR Fixes ───────────────────────────────────────────────────────
// A tlc-implement retoma a mesma feature: o ciclo dela para achados do Verifier serve para
// os achados do code review. A tlc-plan não roda aqui, porque ela para à espera da aprovação
// do usuário. O "There is no second Verifier" do verify.md não vale para os checks que esta
// etapa acrescenta: nenhum Verifier os julgou, e o gate exige uma linha de cada um em
// `## Checks`. Eles vão para a etapa Re-verify.
const headBeforeFixes = head
phase('PR Fixes')

const fixesSource = finalReport
  ? `O relatório final do code review em ${finalReport} lista só os achados procedentes, já julgados contra o código. ` +
    'Os itens das seções "Não verificáveis" e "Decisões a rever" não são aplicados: registre-os entre os rejeitados, com a seção de origem. '
  : `A Final Review do code review não concluiu. Julgue você os achados do relatório consolidado em ${review.consolidated_report}, ` +
    'verificando cada um contra o código antes de aceitar: premissa que não procede, correção que quebraria funcionalidade existente, ' +
    'overengineering e item fora do escopo do plano são improcedentes. '

const fixes = await run(
  contextoAutorizado('PR Fixes', pr.pr_url) +
    `Invoque a skill tlc-implement (via Skill tool) e retome a feature "${feature}" a partir dos arquivos em ${featureDir}/. ` +
    fixesSource +
    `Esta etapa pode estar recomeçando depois de uma queda: parta do que já está commitado desde ${headBeforeFixes}. ` +
    'Para cada achado procedente: se ele aponta uma obrigação que nenhum check cobre, acrescente um check com teste (regra 4 da skill); ' +
    'se ele corrige código que um check existente já cobre, corrija sem mudar o teste. ' +
    'Um achado que só pede mudança de documentação (CHANGELOG, docs/, README, docstring ou comentário) é corrigido sem ganhar check: ' +
    'a etapa Docs Audit confere a documentação depois. ' +
    'Um achado que contradiz uma decisão do plano, ou que pede uma decisão de produto, não é aplicado: registre-o entre os rejeitados. ' +
    'Na dúvida entre correção e decisão de produto, não aplique. ' +
    'Cada item que você deixou de aplicar porque depende de uma decisão do usuário vai também em user_decisions: o que decidir em uma linha, ' +
    'um caso concreto com valores de entrada e o resultado de cada opção, e a opção que você escolheria com o motivo. ' +
    'Quem lê a pergunta não viu o código nem o relatório. ' +
    (reviewQuestions.length
      ? `A Final Review já levantou as perguntas de ${reviewQuestions.map(q => q.finding_id).join(', ')}: não as repita em user_decisions. `
      : '') +
    'Sem decisão para o usuário, user_decisions fica vazio. ' +
    'Commite cada correção. ' +
    rodarProofs(feature, PROOFS_FIM_AUTOR) +
    `Faça push para a branch ${impl.branch} e comente no PR listando somente as correções aplicadas e suas justificativas; ` +
    'se o PR já tem esse comentário, de uma tentativa anterior desta etapa, edite-o em vez de criar outro. ' +
    'Se uma correção muda uma tela que aparece nas capturas do corpo do PR, publique capturas novas como a etapa PR publicou (convenções do repositório; sem elas, a seção de screenshots da `pr-description`) e atualize o corpo. ' +
    'Quando uma correção muda código e a feature tem telas, salve de novo cada `<capture>.running.png` no HEAD novo. ' +
    'O verification.md e o screens.md são escritos só pelo Verifier e pelo sub-agente de telas, em etapas seguintes, que também julgam os checks novos. ' +
    `O resultado descreve o intervalo ${headBeforeFixes}..HEAD inteiro, inclusive o que uma tentativa anterior desta etapa commitou. ` +
    'applied: o que esses commits corrigiram. ' +
    'checks_added: os IDs dos checks de checks.md sem linha na tabela `## Checks` do verification.md (vazio quando o verification.md não existe). ' +
    'code_changed: pelo `git diff --name-only` do intervalo. ' +
    scripts,
  {
    label: 'pr-fixes',
    phase: 'PR Fixes',
    model: 'opus',
    effort: 'medium',
    schema: {
      type: 'object',
      properties: {
        applied: { type: 'array', items: { type: 'string' }, description: 'Correções aplicadas, ou vazio' },
        checks_added: { type: 'array', items: { type: 'string' }, description: 'Só os IDs dos checks acrescentados em checks.md (ex.: "C42"), ou vazio' },
        rejected: { type: 'array', items: { type: 'string' }, description: 'Itens não aplicados e o motivo, ou vazio' },
        user_decisions: USER_ITEMS_SCHEMA,
        code_changed: { type: 'boolean', description: CODE_CHANGED },
        head: { type: 'string', description: 'SHA curto do HEAD final' },
        summary: { type: 'string', description: 'Resumo curto do ciclo de correção' },
      },
      required: ['applied', 'checks_added', 'rejected', 'user_decisions', 'code_changed', 'head', 'summary'],
    },
  },
)
// A PR Fixes pode cair depois de commitar. O que entrou ainda precisa do Verifier e das telas, e a
// pendência diz o que já foi feito em vez de mandar aplicar tudo de novo.
let fixState = null
if (!fixes) {
  fixState = await run(
    `Esta etapa só lê o estado do repositório. A etapa PR Fixes do workflow tlc-dev-flow parou sem devolver resultado e pode ter deixado commits na branch ${impl.branch}. ` +
      `Na raiz do repositório, rode \`git status --porcelain\`, \`git rev-parse --short HEAD\`, \`git log --oneline ${headBeforeFixes}..HEAD\` e ` +
      `\`git diff --name-only ${headBeforeFixes}..HEAD\`, e leia ${featureDir}/checks.md e ${featureDir}/verification.md. Retorne o que encontrou.`,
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
          checks_added: { type: 'array', items: { type: 'string' }, description: 'Só os IDs dos checks de checks.md sem linha na tabela `## Checks` do verification.md; vazio quando o verification.md não existe' },
          code_changed: { type: 'boolean', description: `true quando o diff do intervalo mudou, ${CODE_RULE}` },
          dirty_tree: { type: 'boolean', description: 'true quando o git status lista arquivo fora de .specs/' },
        },
        required: ['head', 'commits', 'checks_added', 'code_changed', 'dirty_tree'],
      },
    },
  )
  const source = finalReport ?? review.consolidated_report
  const landed = fixState ? (fixState.commits.length ? ` Ela já commitou: ${fixState.commits.join('; ')}.` : ' Ela não deixou commit.') : ''
  log(`⚠️ Etapa PR Fixes não concluiu (${why('pr-fixes')}).${landed}`)
  needUser('action', 'PR Fixes', `Aplicar no PR as correções de ${source} que ainda faltam: a etapa PR Fixes não concluiu (${why('pr-fixes')}).${landed}`)
  if (fixState?.dirty_tree) {
    needUser('action', 'PR Fixes', 'Commitar ou descartar as mudanças sem commit fora de .specs/ que a etapa PR Fixes deixou ao parar no meio de uma edição: o gate não roda sobre a árvore suja.', {
      blocksGate: true,
    })
  }
  if (fixState?.head) head = fixState.head
} else {
  needUserItems('decision', 'PR Fixes', fixes.user_decisions)
  head = fixes.head
}
// O que a Re-verify lê: o resultado da PR Fixes ou, sem ele, o que a leitura achou numa árvore limpa.
const fixesDone = fixes ?? (fixState && !fixState.dirty_tree ? fixState : null)

// ── Etapa 7: Docs Audit ─────────────────────────────────────────────────────
// Roda antes da Re-verify: a auditoria só deveria mudar documentação, que não derruba o veredito
// das telas, mas pode tocar um arquivo que o validador conta como código (ver CODE_CHANGED).
// Com a auditoria antes, o round 2 das telas julga o HEAD que já tem os commits dela.
phase('Docs Audit')

const docsAudit = await run(
  contextoAutorizado('Docs Audit', pr.pr_url) +
    `Invoque a skill docs-generator (via Skill tool) no "Commit-scoped update mode", com o escopo ${impl.base_sha}..HEAD. ` +
    'Não há usuário neste run: no passo Approve, aplique todos os itens, e escreva você mesmo os arquivos, porque aqui não há sub-agentes. ' +
    `Uma decisão de arquitetura do plano (${planPath}) ou de .specs/STATE.md que o código passou a seguir e não está em doc versionada vira ADR, ` +
    'ou entra no doc de arquitetura quando o repositório não tem pasta de ADRs; o texto se lê sem abrir .specs/ nem a issue. ' +
    'Doc e código citam só docs versionadas, sem ID de issue do tracker (ex.: "DEV-88"), que deixa de ser acessível depois da entrega. ' +
    'Arquivo git-ignored em docs/ é temporário: o que importa dele vai para doc versionada. ' +
    'Edite só documentação; um achado que pede mudança de código, de teste ou fora desta branch vai no resumo. ' +
    `Você termina quando cada commit do escopo tem doc atualizada ou skip com motivo, e os docs estão commitados e enviados para ${impl.branch}. `,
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
        code_changed: { type: 'boolean', description: CODE_CHANGED },
        summary: { type: 'string', description: 'Resumo da auditoria de documentação' },
      },
      required: ['docs_updated', 'adrs_created', 'code_changed', 'summary'],
    },
  },
)
if (!docsAudit) {
  log(`⚠️ Etapa Docs Audit não concluiu (${why('docs-audit')}) — rodar docs-generator manualmente sobre a branch.`)
  needUser('action', 'Docs Audit', `Rodar a skill docs-generator sobre a branch ${impl.branch}: a auditoria de documentação não concluiu (${why('docs-audit')}).`)
}

// ── Etapa 8: Re-verify ──────────────────────────────────────────────────────
// Um Verifier novo julga só os checks que a PR Fixes acrescentou, no intervalo commitado desde
// antes dela. As telas têm round 2 quando a PR Fixes ou a Docs Audit mudaram código (CODE_CHANGED)
// e o round 2 ainda não rodou; por isso a decisão das telas não depende de a PR Fixes ter concluído.
const added = fixesDone?.checks_added ?? []
const movedBy = [fixesDone?.code_changed ? 'PR Fixes' : '', docsAudit?.code_changed ? 'Docs Audit' : ''].filter(Boolean)
const screensAgain = impl.screens_owed && movedBy.length > 0 && screensRound === 1
// Com o round 2 já gasto, a revisão das telas vai para o usuário, rode ou não o Verifier dos checks novos.
if (impl.screens_owed && movedBy.length > 0 && screensRound === 2) {
  log(`⚠️ ${movedBy.join(' e ')} mudou código depois do round 2 das telas: não há round 3, a revisão das telas vai para o usuário.`)
  telasSemRound(movedBy.join(' e '), 'não há round 3')
}
if (added.length || screensAgain) {
  phase('Re-verify')
  head = await verifyRound({
    phaseTitle: 'Re-verify',
    fixPhase: 'Re-verify',
    labelPrefix: 're-',
    range: `${headBeforeFixes}..HEAD`,
    newChecks: added,
    withVerifier: added.length > 0,
    withScreens: screensAgain,
    fixContext: contextoAutorizado('Re-verify', pr.pr_url) + `Ao final, faça push para a branch ${impl.branch}. `,
  })
}

// ── Etapa 9: Gate ───────────────────────────────────────────────────────────
// Os commits da PR Fixes, da Docs Audit e da Re-verify mudam o HEAD, e validate_verification.py
// falha quando proofs.md não é do HEAD atual. Só o HEAD final interessa ao merge.
phase('Gate')

const runGate = label =>
  run(
    contextoAutorizado('Gate', pr.pr_url) +
      scripts +
      `Na branch ${impl.branch}, com a árvore limpa fora de .specs/: ${rodarProofs(feature)}Depois rode \`validate_verification.py ${feature}\`, ` +
      'e guarde a saída e o exit code de cada um. Esta etapa só roda os scripts e relata: código, testes e checks ficam como estão. ' +
      `Se houver commit local sem push, faça push para ${impl.branch}. ` +
      'Comente no PR o resultado: o commit verificado, a última linha de cada script e, se algum falhou, a saída dele. ' +
      'Se o PR já tem um comentário do gate para este HEAD com o mesmo resultado, mantenha esse; com outro resultado, comente de novo. ' +
      (impl.screens_owed
        ? 'Se o validador acusar "screens.md judged ... code changed since", diga no comentário que a revisão das telas vai para o usuário: este run não tem outro round. '
        : '') +
      (unverified.length ? `Diga também no comentário que o Verifier independente não concluiu para: ${unverified.join('; ')}. ` : ''),
    {
      label,
      phase: 'Gate',
      model: 'sonnet',
      effort: 'medium',
      schema: {
        type: 'object',
        properties: {
          head: { type: 'string', description: 'SHA curto do HEAD verificado' },
          gate_ok: { type: 'boolean', description: 'true quando os dois scripts saíram com 0' },
          gate_last_line: { type: 'string', description: 'Última linha da saída de validate_verification.py' },
          gate_output: { type: 'string', description: 'Saída inteira do script que falhou (check_proofs.py ou validate_verification.py), ou ""' },
        },
        required: ['head', 'gate_ok', 'gate_last_line', 'gate_output'],
      },
    },
  )

let gate = await runGate('gate')
let gateRepair = null
let repairDropped = false
if (gate && !gate.gate_ok) {
  log(`⚠️ Gate final vermelho: ${gate.gate_last_line}. A tlc-implement tenta um reparo.`)
  gateRepair = await repairGate('Gate', gate.gate_output || gate.gate_last_line, pr.pr_url)
  needUserItems('judgement', 'Gate (reparo)', gateRepair?.needs_user)
  if (gateRepair?.gate_ok) {
    log(`Reparo do gate em ${gateRepair.head}: ${gateRepair.summary}. O gate roda de novo e comenta no PR.`)
    gate = await runGate('gate (depois do reparo)')
  } else if (gateRepair) {
    // O reparo terminou vermelho e pode ter commitado: o resultado é o de depois dele, no HEAD novo.
    gate = { gate_ok: false, head: gateRepair.head, gate_last_line: gateRepair.gate_last_line, gate_output: gateRepair.gate_output || gate.gate_output }
  } else {
    repairDropped = true
  }
}
if (!gate) {
  const afterRepair = gateRepair?.gate_ok ? ` O reparo relatou verde em ${gateRepair.head}, mas o gate não rodou de novo sobre ele.` : ''
  const label = gateRepair?.gate_ok ? 'gate (depois do reparo)' : 'gate'
  log(`⚠️ Etapa Gate não concluiu (${why(label)}) — rodar check_proofs.py e validate_verification.py manualmente.${afterRepair}`)
  needUser('action', 'Gate', `Rodar o gate à mão com as linhas de gate_commands: a etapa Gate não concluiu (${why(label)}), e o HEAD final não foi verificado.${afterRepair}`)
} else if (!gate.gate_ok) {
  log(`⚠️ Gate final vermelho: ${gate.gate_last_line}`)
  needUser(
    'action',
    'Gate',
    `Deixar o gate verde antes do merge: ele terminou vermelho em ${gate.head || 'HEAD'} (${gate.gate_last_line}).` +
      (repairDropped ? ` O reparo não concluiu (${why('gate-repair-gate')}) e pode ter mudado o HEAD.` : '') +
      dependeDe() +
      ' A saída inteira está no relatório do run e no comentário do PR.',
  )
}

// ── Lições ──────────────────────────────────────────────────────────────────
// A tlc-implement grava uma lição por achado depois que o gate passa (memory.md, "Lessons"). É
// julgamento, não conferência: tem agente e resultado próprios, e uma feature sem achado não o gasta.
let lessons = null
if (gate?.gate_ok && findingsTotal > 0) {
  lessons = await run(
    scripts +
      `O gate da feature "${feature}" passou. Leia ${skillDir}/references/memory.md, seção "Lessons", e grave com \`lessons.py\` uma lição por achado de ${featureDir}/verification.md. ` +
      'O HEAD que o gate verificou fica como está: as lições ficam em .specs/, sem commit. ' +
      'Você termina quando cada achado tem uma lição gravada ou um motivo para ficar sem. ',
    {
      label: 'lessons',
      phase: 'Gate',
      model: 'sonnet',
      effort: 'medium',
      schema: {
        type: 'object',
        properties: {
          recorded: { type: 'array', items: { type: 'string' }, description: 'IDs das lições gravadas (ex.: "L-012"), ou vazio' },
          skipped: { type: 'array', items: { type: 'string' }, description: 'Cada achado que ficou sem lição, com o motivo, ou vazio' },
        },
        required: ['recorded', 'skipped'],
      },
    },
  )
  if (!lessons) {
    needUser('action', 'Gate', `Gravar as lições dos achados de ${featureDir}/verification.md com lessons.py (memory.md da tlc-implement, seção Lessons): a etapa não concluiu (${why('lessons')}).`)
  } else {
    log(`Lições: ${lessons.recorded.length} gravada(s)${lessons.skipped.length ? `; sem lição: ${lessons.skipped.join('; ')}` : ''}`)
  }
}

return await finish({
  gate_stage: true,
  implement: impl,
  verified_head: head,
  unverified,
  pr,
  pr_repair: prRepair,
  code_review: review,
  fixes,
  docs_audit: docsAudit,
  gate,
  gate_repair: gateRepair,
  lessons,
})
