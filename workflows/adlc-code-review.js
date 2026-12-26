export const meta = {
  name: 'adlc-code-review',
  version: '3.3.0',
  description: 'Code review de um PR por um painel de revisores Opus do tamanho do diff (thermos + matt-code-review num diff pequeno; mais /code-review + the-judge nos demais), com a descrição e os comentários do PR, a issue do PR (e o plano da feature, se houver) como contexto, e consolidação dos relatórios',
  whenToUse:
    'Quando quiser revisar um PR existente sem implementar nada. A issue do PR e o tracker são descobertos sozinhos; para fixar a issue ou passar o plano: args: {pr, issue, plan}. Sem plan, o plano da feature é procurado em .specs/features/*/plan.md; passe plan com o path do plan.md para fixá-lo, ou plan: "none" para revisar sem plano. O painel sai das linhas de produção alteradas; tier: "full" força os 4 revisores e tier: "small", os 2; html: false dispensa a versão HTML do relatório. Uso: Workflow({name: "adlc-code-review", args: "<PR url ou número>"})',
  phases: [
    { title: 'Setup', detail: 'resolve o PR uma única vez: branches, commits base/head fixados, diff salvo, uma cópia do head, as linhas de produção alteradas, o estado da CI, os padrões de código do repositório, a descrição e os comentários do PR, a issue (com os comentários e as relacionadas) lida do tracker do projeto e o plano da feature, compartilhados com todos os revisores', model: 'sonnet' },
    { title: 'Code Review', detail: 'os revisores do painel em paralelo (2 num diff pequeno, 4 nos demais, todos Opus), e consolidação dos relatórios' },
    { title: 'Final Review', detail: 'verificadores em paralelo julgam os achados contra o código do PR, em lotes de até 10, e um redator gera o relatório final em markdown e, salvo com html: false, em HTML (vistas da show-me, identidade visual da tlc-plan-view) em .claude/reviews/', model: 'opus' },
    { title: 'Review Eval', detail: 'cruza os vereditos com os achados de cada revisor e grava o relatório de avaliação (eficácia das skills de review)', model: 'sonnet' },
  ],
}

// O input é o PR a ser revisado: string com a URL/número, ou {pr, issue?, plan?, tier?, html?, called_by?}.
// - issue: ID da issue do PR (ex.: "DEV-322", "#45"). Sem ele, o Setup procura no PR.
// - plan: path do plano da feature, "auto" (o padrão) para procurar em .specs/features/*/plan.md
//   (tlc-spec-lean), ou "none" para revisar sem plano.
// - tier: "auto" (o padrão) escolhe o painel pelas linhas de produção alteradas; "full" força os
//   4 revisores; "small" força os 2 do painel pequeno.
// - html: false dispensa a versão HTML do relatório final, para o chamador que só usa o markdown.
// - called_by: nome do workflow que chamou este, registrado no relatório de avaliação.
// O adlc-implement não chama este workflow: o primeiro run dele para depois do PR e devolve esta
// chamada, que a sessão principal faz, e o segundo run recebe o resultado em args.code_review.
// Por isso o fim do resultado precisa manter final_review e consolidated_report.
const input = typeof args === 'string' ? { pr: args } : args ?? {}
const prRef = String(input.pr ?? '').trim()
if (!prRef) {
  throw new Error('Informe o PR a revisar em args, ex.: args: "https://github.com/org/repo/pull/123" ou args: {pr: "123", issue: "DEV-322"}')
}
const issueArg = String(input.issue ?? '').trim()
const planArg = String(input.plan ?? '').trim()
// Sem plan, procura o plano como no "auto": um revisor sem o plano reporta como defeito o que o
// plano decidiu. "none" desliga a busca.
const findPlan = planArg === '' || planArg === 'auto'
const TIERS = ['auto', 'full', 'small']
const tierArg = String(input.tier ?? 'auto').trim().toLowerCase() || 'auto'
if (!TIERS.includes(tierArg)) {
  throw new Error(`tier inválido em args: "${input.tier}". Use ${TIERS.map((t) => `"${t}"`).join(', ')}.`)
}
const wantHtml = !(input.html === false || String(input.html).trim().toLowerCase() === 'false')
const workflowName = input.called_by ? `adlc-code-review (chamado pelo ${input.called_by})` : 'adlc-code-review'

// Sufixo dos relatórios: número do PR — Azure DevOps (.../pullrequest/1234),
// GitHub (.../pull/1234), GitLab (.../-/merge_requests/1234) ou o número solto.
// Fallback: última sequência de dígitos.
const prId = prRef.match(/\/(?:pullrequest|pull|merge_requests)\/(\d+)/i)?.[1] ?? prRef.match(/\d+/g)?.pop() ?? 'pr'

// Os relatórios finais ficam em .claude/reviews/, ignorada pelo git. Na raiz do projeto
// eles sujavam o git status (o check_proofs.py que a tlc-spec-lean tinha na época recusou a árvore no
// PR #70 do personal-site) e disparavam o hook de design do impeccable no HTML.
const reviewDir = '.claude/reviews'

// ── Setup ────────────────────────────────────────────────────────────────────
// Fixa o snapshot do PR uma única vez. Sem isso, cada revisor resolvia o PR por
// conta própria (refs diferentes, 5x o mesmo fetch) e o autor podia publicar
// commits no meio da revisão: os achados ficavam presos a um head antigo.
// A issue entra no snapshot pelo mesmo motivo: lida uma vez, igual para todos.
// Pelo mesmo motivo o Setup cria a cópia do head (no PR #22 do setur-observatorio-turismo,
// cada revisor criou a sua, e dois usaram a mesma pasta, um com rm -rf), lê o estado
// da CI (o the-judge subiu a pilha inteira para repetir checks que a CI já aprovara)
// e lista os padrões de código (só 1 de 4 revisores leu o CODING_STANDARDS.md, e só
// ele achou a violação de uma regra escrita ali).
phase('Setup')
log(`Revisando o PR: ${prRef}`)

const workDir = `/tmp/pr-${prId}`
const diffPath = `${workDir}/diff.patch`
const issuePath = `${workDir}/issue.md`
const prPath = `${workDir}/pr.md`
const ciPath = `${workDir}/ci.md`
const headTree = `${workDir}/head`

// Linhas de produção = adicionadas + removidas fora de testes, docs, snapshots e lockfiles.
// A conta é um comando fixo, e não o julgamento do agente: o script não lê o diff, e o número
// precisa ser o mesmo que mediu os PRs da série histórica (ver SMALL_TIER_MAX).
const PROD_EXCLUDES = [
  '**/test/**', '**/tests/**', '**/__tests__/**', '**/e2e/**', '**/__snapshots__/**', '**/doc/**', '**/docs/**',
  '**/.specs/**', '**/.plans/**', '**/.claude/**', '**/*.test.*', '**/*.spec.*', '**/*_test.*', '**/test_*.py',
  '**/conftest.py', '**/*.md', '**/*.mdx', '**/*.snap', '**/*.lock', '**/package-lock.json', '**/pnpm-lock.yaml',
]
const prodLinesCmd =
  'git diff --numstat <merge_base> <head_sha> -- . ' +
  PROD_EXCLUDES.map((glob) => `':(exclude,glob,icase)${glob}'`).join(' ') +
  ` | awk '$1 != "-" { n += $1 + $2 } END { print n + 0 }'`

const PLAN_PROPERTIES = {
  plan_path: { type: 'string', description: 'Path absoluto do plan.md da feature, ou "" quando nenhum corresponde ao PR' },
  plan_match: { type: 'string', description: 'Como o plano foi associado ao PR (ex.: "DEV-322 no título do plano"), ou o motivo de não haver plano' },
}

const SETUP_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Título do PR' },
    repo_name: { type: 'string', description: 'Último segmento de `git remote get-url origin`, sem ".git"' },
    review_date: { type: 'string', description: 'Saída de `date +%Y-%m-%d`' },
    base_branch: { type: 'string', description: 'Branch alvo, sem refs/heads/' },
    head_branch: { type: 'string', description: 'Branch de origem, sem refs/heads/' },
    base_sha: { type: 'string', description: 'SHA completo de origin/<base_branch>' },
    head_sha: { type: 'string', description: 'SHA completo do head do PR' },
    merge_base: { type: 'string', description: 'SHA completo de git merge-base base_sha head_sha' },
    diff_path: { type: 'string', description: 'Path absoluto do diff salvo' },
    prod_lines: { type: 'integer', description: 'O número que o comando de contagem do passo (4) imprimiu' },
    head_tree: { type: 'string', description: 'Path absoluto do worktree destacado no head_sha' },
    standards_files: {
      type: 'array',
      items: { type: 'string' },
      description: 'Paths, relativos à raiz do repositório, dos arquivos de instruções e padrões de código no head; [] quando não há',
    },
    ci_path: { type: 'string', description: 'Path absoluto do estado da CI no head salvo, ou "" quando não foi possível lê-lo' },
    ci_note: { type: 'string', description: 'Resumo do estado da CI no head (ex.: "7 jobs, todos aprovados"), ou o motivo de não haver' },
    pr_path: { type: 'string', description: 'Path absoluto da descrição e dos comentários do PR salvos, ou "" quando não foi possível lê-los' },
    pr_note: { type: 'string', description: 'O que foi salvo (ex.: "descrição, 6 comentários, 2 reviews, 9 em linha"), ou o motivo de não haver' },
    issue_id: { type: 'string', description: 'ID da issue do PR (ex.: DEV-322, #45), ou "" quando não há' },
    issue_tracker: { type: 'string', description: 'Tracker da issue (ex.: Linear, Plane, GitHub Issues, Jira, Azure Boards), ou "" quando não foi identificado' },
    issue_url: { type: 'string', description: 'URL da issue, ou ""' },
    issue_path: { type: 'string', description: 'Path absoluto da issue salva com os comentários, ou "" quando não foi possível lê-la' },
    issue_note: { type: 'string', description: 'Como a issue e o tracker foram identificados, ou o motivo de não haver issue' },
    ...(findPlan ? PLAN_PROPERTIES : {}),
  },
  required: [
    'title', 'repo_name', 'review_date', 'base_branch', 'head_branch', 'base_sha', 'head_sha', 'merge_base', 'diff_path', 'prod_lines',
    'head_tree', 'standards_files', 'ci_path', 'ci_note', 'pr_path', 'pr_note', 'issue_id', 'issue_tracker', 'issue_path', 'issue_note',
    ...(findPlan ? Object.keys(PLAN_PROPERTIES) : []),
  ],
}

const pr = await agent(
  `Fixe o escopo da revisão do PR ${prRef}, a partir do repositório atual. ` +
    'O host do repositório sai da URL do PR ou de `git remote get-url origin`; use a CLI dele, e num host sem exemplo abaixo, a CLI ou a API equivalente. ' +
    '(1) Leia os metadados do PR: no GitHub `gh pr view <PR> --json title,body,baseRefName,headRefName,headRefOid`; ' +
    'no Azure DevOps `az repos pr show --id <número> --org <org da URL> --query ' +
    '"{title:title,body:description,base:targetRefName,head:sourceRefName,headSha:lastMergeSourceCommit.commitId}"` (tire o prefixo refs/heads/ das branches); ' +
    'no GitLab `glab mr view <iid> -R <projeto da URL> --output json` (campos title, description, target_branch, source_branch e sha). ' +
    `Salve em "${prPath}" a descrição e a discussão do PR: cabeçalho com número, URL, título, autor e status; a descrição completa; ` +
    'e os comentários em ordem cronológica, com autor e data: os gerais, as reviews (com o estado: aprovado, mudanças pedidas, comentário) ' +
    'e os comentários em linha (com arquivo:linha e, quando o host informa, se o thread foi resolvido), cada resposta abaixo do comentário que ela responde. ' +
    'No GitHub `gh pr view <PR> --json number,url,author,state,body,comments,reviews` e, para os comentários em linha, ' +
    '`gh api "repos/{owner}/{repo}/pulls/<número>/comments" --paginate`; ' +
    'no Azure DevOps `az devops invoke --area git --resource pullRequestThreads --route-parameters project=<projeto> repositoryId=<repositório> ' +
    'pullRequestId=<número> --org <org> --api-version 7.1` (ignore os comentários com commentType system); ' +
    'no GitLab `glab api "projects/:id/merge_requests/<iid>/discussions" --paginate` (ignore as notas com system: true). ' +
    'Marque o autor que é bot. Liste os links de anexos e imagens, sem baixá-los. Resuma em pr_note o que foi salvo. ' +
    'Sem acesso aos comentários, salve só a descrição e diga isso em pr_note; sem acesso nem à descrição, retorne pr_path = "" e explique em pr_note. ' +
    '(2) Rode `git fetch --no-tags origin <base> <head>`: atualiza origin/<base> e origin/<head> sem trocar de branch nem tocar no working tree. ' +
    '(3) head_sha = o commit de head informado pelo PR (confirme com `git cat-file -t <sha>`); base_sha = `git rev-parse origin/<base>`; ' +
    'merge_base = `git merge-base <base_sha> <head_sha>`. ' +
    `(4) Salve \`git diff <merge_base> <head_sha>\` em "${diffPath}" (crie o diretório). ` +
    `Conte as linhas de produção alteradas com este comando, copiado como está, e retorne em prod_lines o número que ele imprime: \`${prodLinesCmd}\`. ` +
    `(5) Crie a cópia do head que todos os revisores vão ler: \`git worktree remove --force "${headTree}" 2>/dev/null; git worktree prune; ` +
    `git worktree add --detach "${headTree}" <head_sha>\`, e retorne o path em head_tree. ` +
    '(6) Liste em standards_files os arquivos que dizem como o código deste repositório deve ser, como existem no head: ' +
    'os de instruções para agentes (AGENTS.md, CLAUDE.md, na raiz e em subpastas que o diff toca), ' +
    'o de padrões de código (CODING_STANDARDS.md ou equivalente) e os documentos que esses arquivos apontam como padrão de código ou de revisão. ' +
    `(7) Leia o estado da CI no head_sha e salve em "${ciPath}": no GitHub \`gh pr checks <PR>\` ` +
    '(confira com `gh run list --commit <head_sha>` que as execuções são desse commit); ' +
    'no GitLab `glab ci status -R <projeto> --branch <head>` ou `glab api "projects/:id/merge_requests/<iid>/pipelines"` (campo sha); ' +
    'no Azure DevOps `az repos pr policy list --id <número> --org <org>` (as policies de build) e ' +
    '`az pipelines runs list --org <org> --project <projeto> --branch refs/pull/<número>/merge --top 5` ' +
    '(o commit do PR fica em triggerInfo."pr.sourceSha"). ' +
    'Fique só com execuções do head_sha. Leia o estado uma vez e siga: o job que ainda roda entra como "em andamento". Para cada job, registre o nome, o resultado (aprovado, falhou, em andamento, pulado) ' +
    'e os comandos que ele roda, lidos na definição da pipeline no head (.github/workflows/, .gitlab-ci.yml, azure-pipelines.yml ou a do host). ' +
    'Resuma em ci_note. Sem CI, sem execução no head_sha ou com a CLI inacessível, retorne ci_path = "" e explique em ci_note. ' +
    '(8) Identifique a issue que originou o PR. ' +
    (issueArg
      ? `O ID foi informado: "${issueArg}". `
      : 'Procure o ID (ex.: DEV-322, #45, AB#123) ou o link da issue no título, na branch, no corpo do PR e nas mensagens dos commits (`git log --format=%B <merge_base>..<head_sha>`). ') +
    'Descubra qual tracker o projeto usa. Um link no PR já diz (linear.app, github.com/<org>/<repo>/issues, dev.azure.com/.../_workitems, atlassian.net, Plane). ' +
    'Sem link, cruze o formato do ID com os sinais do projeto: CLAUDE.md, AGENTS.md e docs que citem o tracker, .mcp.json, o remote do git e as ferramentas MCP disponíveis ' +
    '(procure com ToolSearch por "linear", "plane", "jira" e "github"). "#45" num repositório GitHub é GitHub Issues (`gh issue view 45 --comments`); "AB#123" é Azure Boards; ' +
    '"ABC-123" pode ser Linear, Plane ou Jira: consulte o ID nos trackers acessíveis e fique com o que o encontrar. ' +
    `Leia a issue e TODOS os comentários e salve em "${issuePath}": cabeçalho com ID, tracker, URL, título e status; a descrição completa; ` +
    'e os comentários em ordem cronológica, com autor e data. Liste os links de anexos, sem baixá-los. ' +
    'Para cada issue relacionada (pai, filhas, bloqueios e as citadas na descrição), acrescente ID, título, status e a descrição: ' +
    'os revisores consultam esse trecho para saber o que ficou para outra issue, sem voltar ao tracker. ' +
    'Sem issue, ou com o tracker inacessível, retorne issue_path = "" e explique em issue_note (informe o ID e o tracker se os encontrou). ' +
    (findPlan
      ? '(9) Localize o plano da feature (tlc-spec-lean) em `.specs/features/*/plan.md` na raiz do repositório. ' +
        '`.specs/` costuma estar no .gitignore: procure no working tree, não no git. ' +
        'Associe pelo ID da issue do passo (8): `grep -l "<ID>" .specs/features/*/plan.md`. ' +
        'Sem ID, ou com 0 ou 2+ candidatos, compare o nome da pasta da feature com a branch e o título. ' +
        'Retorne o path absoluto em plan_path só quando a associação for inequívoca; senão plan_path = "" e explique em plan_match. '
      : '') +
    'Retorne em repo_name o último segmento de `git remote get-url origin`, sem ".git", e em review_date a saída de `date +%Y-%m-%d`. ' +
    'Use SHAs completos (40 caracteres). Não troque de branch, não altere o working tree (o worktree do passo 5 fica fora dele) e não comente no PR nem na issue. Retorne os campos pedidos.',
  { label: 'pr-setup', phase: 'Setup', model: 'sonnet', effort: 'low', schema: SETUP_SCHEMA },
)

const SHA_RE = /^[0-9a-f]{40}$/
if (!pr || ![pr.base_sha, pr.head_sha, pr.merge_base].every((sha) => SHA_RE.test(String(sha)))) {
  throw new Error(`Setup não fixou os commits do PR ${prRef}: ${JSON.stringify(pr)}`)
}
const short = (sha) => sha.slice(0, 7)
const reviewRange = `${pr.base_sha}...${pr.head_sha}`
log(`Escopo fixado: ${pr.head_branch} → ${pr.base_branch} | head ${short(pr.head_sha)} | merge-base ${short(pr.merge_base)} | diff ${pr.diff_path}`)
log(`Cópia do head: ${pr.head_tree} | padrões: ${pr.standards_files.length ? pr.standards_files.join(', ') : 'nenhum'} | CI: ${pr.ci_note}`)
log(pr.pr_path ? `Descrição e comentários do PR: ${pr.pr_path} (${pr.pr_note})` : `⚠️ Sem a descrição do PR: ${pr.pr_note}.`)
log(pr.issue_path ? `Issue: ${pr.issue_id} (${pr.issue_tracker}) em ${pr.issue_path}` : `⚠️ Sem issue: ${pr.issue_note}. Os revisores trabalham sem o pedido original.`)

const plan = findPlan
  ? { path: pr.plan_path, match: pr.plan_match }
  : planArg === 'none'
    ? { path: '', match: '' }
    : { path: planArg, match: 'informado em args' }
if (plan.path) log(`Plano da feature: ${plan.path} (${plan.match})`)
else if (findPlan) log(`⚠️ Sem plano da feature: ${plan.match}. Os revisores trabalham sem o contrato.`)

// A issue (com os comentários) é o pedido original: diz o que o PR precisa entregar
// e registra as mudanças de escopo combinadas depois da descrição. O ID e o tracker
// vão junto do arquivo para o revisor que precisar de algo além dele.
const issueContext = pr.issue_path
  ? `O PR atende a issue ${pr.issue_id} (${pr.issue_tracker}${pr.issue_url ? `, ${pr.issue_url}` : ''}). ` +
    `Antes de revisar, leia INTEIRA a issue e todos os comentários, salvos em "${pr.issue_path}" (leia do disco). ` +
    'Os comentários podem mudar o escopo da descrição: quando divergirem, vale o mais recente. ' +
    'Requisito ou critério de aceite da issue não atendido, ou atendido em parte, é achado, citando o trecho da issue; ' +
    'o que a issue ou um comentário deixou para depois não é achado. ' +
    'O arquivo já traz as issues relacionadas, com título, status e descrição. ' +
    `Se precisar de algo além dele (um anexo), consulte a issue ${pr.issue_id} direto no ${pr.issue_tracker}, só para leitura. `
  : ''

// O plano é o contrato da feature: o que ela precisa garantir, as decisões já tomadas
// (com a alternativa rejeitada) e o que ficou fora do escopo. Sem ele, os revisores
// reabrem decisões tomadas e reportam trabalho de outras issues, ruído que a Final
// Review depois descarta (no PR #12 do setur-observatorio-turismo, 23 de 28).
// Issue e plano vão por path, e não inline: o script não lê arquivos, e os dois são lidos inteiros.
//
// Num plano da tlc-spec-lean, o contrato não é só o corpo do plan.md: a linha
// **Settled mid-build:** do próprio plano guarda o que o usuário decidiu durante o build, e as
// decisões AD-NNN ficam em .specs/STATE.md. Sem eles, o revisor reporta como divergência o
// que o usuário já mudou, e a Final Review confirma. A seção Human tasks, que a /adlc-plan
// escreve, guarda o que só uma pessoa cumpre: sem a frase, o revisor reporta a tarefa como
// critério não implementado, e ninguém consegue corrigir (setur, DEV-364). O trecho só entra para um plano
// em .../features/<feature>/plan.md; um plano qualquer passado em args segue como antes.
const tlcPlan = plan.path.match(/^(.*)\/features\/[^/]+\/plan\.md$/)
const tlcContext = tlcPlan
  ? 'A linha "**Settled mid-build:**" do plano traz o que o usuário decidiu durante o build: quando contradiz o resto do plano, vale ela. ' +
    `Leia também, se existir, "${tlcPlan[1]}/STATE.md": as decisões AD-NNN que o plano cita. ` +
    'A seção Human tasks, quando o plano tem uma, lista o que uma pessoa faz à mão, fora do PR: uma tarefa dali ainda por fazer é esperada, e não é achado. '
  : ''

const planContext = plan.path
  ? `Antes de revisar, leia INTEIRO o plano da feature em "${plan.path}" (leia do disco, não com git show: o plano pode estar fora do git). ` +
    'Ele é o contrato do PR: o que precisa valer, as decisões já tomadas (cada uma com a alternativa rejeitada) e o que fica fora do escopo. ' +
    'Num plano da tlc-spec-lean, são as seções Criteria, Must never (o que não pode acontecer), Surface, Landing (portas de mão única), ' +
    'Out of scope, Assumptions, Answers (as respostas do usuário, literais) e Differences from the source (desvios de uma captura já aprovados pelo usuário). ' +
    tlcContext +
    'Use o plano para classificar cada achado antes de reportá-lo: ' +
    '(a) o código diverge do plano, ou um item ou critério do plano não está implementado (ou está só em parte): achado, citando o item; ' +
    '(b) bug, falha de segurança ou risco que o plano não decidiu: achado; ' +
    '(c) a correção sugerida é a alternativa que o plano rejeitou, ou o item está fora do escopo do plano: não reporte; ' +
    'se você discordar de uma decisão, reporte UM achado "decisão do plano a rever", citando a decisão e o argumento novo que o plano não considerou. '
  : ''

// A descrição do PR é o que o autor diz entregar, e a discussão traz as explicações dele,
// os defeitos que outros já apontaram e o que foi combinado deixar para outro PR. O Setup
// a salva junto do resto do snapshot, então os revisores não consultam o PR.
const prContext = pr.pr_path
  ? `Antes de revisar, leia INTEIRO o arquivo "${pr.pr_path}" (leia do disco): a descrição do PR e a discussão nele, ` +
    `com os comentários gerais, as reviews e os comentários em linha (${pr.pr_note}). ` +
    'O que a descrição diz que o PR faz e o diff não faz, ou faz só em parte, é achado, citando o trecho. ' +
    'A descrição e os comentários não substituem a issue nem o plano: quando divergirem deles, vale o que a issue e o plano pedem. ' +
    'O que a discussão combinou deixar para outro PR não é achado. ' +
    'Um defeito apontado num comentário só é achado se ainda estiver no head: confira no código e, se estiver, reporte-o citando o comentário. ' +
    'A explicação do autor para uma escolha pesa no julgamento, mas não transforma um bug em decisão. '
  : ''

// Os padrões de código são a régua da revisão: regra escrita e violada é achado, sem
// depender de a skill do revisor ir atrás do arquivo.
const standardsContext = pr.standards_files.length
  ? `Antes de revisar, leia os padrões de código do repositório, na cópia do head: ${pr.standards_files.map((f) => `"${f}"`).join(', ')}. ` +
    'O diff que viola uma regra escrita neles é achado, citando a regra e o arquivo onde ela está. '
  : ''

// O estado da CI diz o que já foi checado mecanicamente nesse commit.
const ciContext = pr.ci_path
  ? `O estado da CI no head, lido antes da revisão: o resultado de cada job e os comandos que ele roda estão em "${pr.ci_path}" (${pr.ci_note}). ` +
    'Não rode de novo um check que a CI aprovou ou que ainda está rodando nesse commit; um job que falhou é achado, e um job em andamento não é. '
  : `Sem estado da CI no head (${pr.ci_note}). `

// Contexto comum a todos os revisores: a mesma issue, o mesmo plano, o mesmo commit, o mesmo diff, a mesma cópia.
const scopeContext =
  issueContext +
  planContext +
  prContext +
  `Escopo fixo desta revisão: PR ${prRef} ("${pr.title}"), ${pr.head_branch} → ${pr.base_branch}. ` +
  `Revise exatamente o commit ${pr.head_sha} contra o merge-base ${pr.merge_base}. ` +
  `O diff completo está em "${pr.diff_path}" e os commits já estão no repositório local, então não é preciso consultar o PR nem rodar fetch. ` +
  `Leia, liste e busque os arquivos do PR na cópia do head em "${pr.head_tree}" (worktree destacado no commit ${short(pr.head_sha)}): ` +
  'o working tree principal não está no PR. A cópia é compartilhada com os outros revisores: só leia, e não crie outra cópia do repositório. ' +
  standardsContext +
  ciContext +
  // Dos 370 achados improcedentes de 47 PRs (até 2026-11-27), 115 eram fora do escopo, quase
  // sempre código anterior ao PR, e 127 eram overengineering.
  'Achado é o que este diff introduziu ou mudou, incluindo o efeito dele em código que ele não toca. ' +
  'O defeito que já existia no merge-base vai numa seção "Pré-existentes" do relatório, fora da lista de achados. ' +
  'O achado que sugere refatorar, extrair ou generalizar cita o consumidor que existe hoje no código (arquivo:linha). ' +
  'Commits publicados depois desse head são tratados na etapa Final Review. '

// ── Code Review ──────────────────────────────────────────────────────────────
phase('Code Review')

const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    report_path: { type: 'string', description: 'Path absoluto do relatório gerado' },
  },
  required: ['report_path'],
}

// A /code-review embutida no Claude Code não aceita uma "tarefa": recebe só argumentos
// (nível de esforço, alvo) e devolve os achados; o agente que a invoca recebe o range
// fixado no Setup e grava o relatório. Sem --fix. Nível "high" amplia a cobertura;
// os falsos positivos caem nos vereditos.
// Sem revisor só de segurança: em 22 PRs (set–out/2026) a claude-security-review não
// trouxe nenhum achado procedente que os outros revisores não tivessem apontado
// (~/.claude/review-evals/analise-revisores-2026-10-26.md).
// A ce-code-review saiu em 2026-10-26: a skill foi removida do Dev-OS.
// A key é a identidade do revisor na série histórica de ~/.claude/review-evals:
// trocar a skill não muda a key.
// A /code-review embutida tem o mesmo nome da skill do plugin mattpocock, por isso
// a do plugin é referenciada com o namespace.
// note: instruções extras só para aquele revisor, anexadas ao prompt.
// parts: os sub-agentes que a skill lançaria, rodados aqui como agentes do workflow. Em 31
// execuções até 2026-11-27 nenhum revisor abriu sub-agente, e uma sonda de 2026-12-01 (Claude
// Code 2.1.333) confirmou que um agente de workflow não tem a ferramenta: thermos e
// matt-code-review, que mandam lançar dois em paralelo, rodavam as duas passadas num contexto
// só. Cada parte grava o seu relatório, e as duas contam como o revisor da key na série
// histórica. A /code-review embutida segue num agente só: as partes dela não são legíveis.
// Ao trocar um revisor, atualize o meta deste arquivo (description e detail da fase
// Code Review) e a nota de dependências da seção Workflows do README.
// A the-judge (tlc-skills) foi feita para rodar sozinha no GitHub: busca o PR com gh
// (Step 0) e publica a review (Step 7). Aqui o Setup já resolveu o PR (GitHub ou
// Azure DevOps), então a nota pula as duas pontas e mantém o resto da skill.
// Os checks do Step 1 que a CI não cobre rodam num worktree próprio no head do PR: eles
// escrevem arquivos, e a cópia do head é só de leitura, compartilhada com os outros revisores.
// brief: como a parte lê a entrada e o que executa do roteiro dela.
// O agente da thermos espera o diff e os arquivos colados no prompt; aqui ele recebe os paths,
// porque o script não lê arquivos.
const THERMOS_BRIEF =
  `O que o seu roteiro espera nas seções "### Git / diff output" e "### Changed file contents" está no disco: o diff em "${pr.diff_path}" ` +
  `e os arquivos na cópia do head em "${pr.head_tree}". `
// A matt-code-review não tem tipo de agente por eixo: a parte carrega a skill e executa um eixo.
const MATT_BRIEF =
  `O ponto fixo do passo 1 é o merge-base ${pr.merge_base}, e o diff já está em "${pr.diff_path}". ` +
  'O agregador da skill não roda aqui: o seu relatório é a entrega do eixo. '
const judgeWorktree = `/tmp/the-judge-${prId}`
const REVIEWERS = [
  {
    key: 'thermos',
    skill: 'thermos:thermos',
    parts: [
      { key: 'thermos-bugs', agentType: 'thermos:thermo-nuclear-review-subagent', focus: 'bugs, quebras, segurança e regressões', brief: THERMOS_BRIEF },
      { key: 'thermos-quality', agentType: 'thermos:thermo-nuclear-code-quality-review-subagent', focus: 'qualidade e estrutura do código', brief: THERMOS_BRIEF },
    ],
  },
  {
    key: 'matt-code-review',
    skill: 'matt-code-review',
    parts: [
      {
        key: 'matt-standards',
        focus: 'Standards',
        brief:
          'Invoque a skill "matt-code-review" (via Skill tool) e execute você mesmo só o eixo Standards: ' +
          'o passo 3 (as fontes de padrões e a smell baseline) e o brief do "Standards sub-agent" do passo 4. ' +
          MATT_BRIEF,
      },
      // A skill pula o eixo Spec quando não há spec; aqui a spec é a issue ou o plano.
      ...(pr.issue_path || plan.path
        ? [
            {
              key: 'matt-spec',
              focus: 'Spec',
              brief:
                'Invoque a skill "matt-code-review" (via Skill tool) e execute você mesmo só o eixo Spec: ' +
                'o brief do "Spec sub-agent" do passo 4, com a issue e o plano acima como a spec do passo 2. ' +
                MATT_BRIEF,
            },
          ]
        : []),
    ],
  },
  { key: 'claude-code-review', skill: 'code-review', args: `high ${reviewRange}` },
  {
    key: 'tlc-the-judge',
    skill: 'the-judge',
    note:
      'Adaptações da the-judge a este fluxo (valem sobre o SKILL.md): ' +
      '(1) pule o Step 0: o PR já está resolvido acima, use o diff salvo e trate a revisão sempre como round 1, sem consultar o PR: as reviews e os comentários anteriores estão só no arquivo do PR acima, como contexto; ' +
      `(2) no Step 1, rode o scan com \`python3 <diretório da skill>/scripts/scan_bypasses.py < "${pr.diff_path}"\`. ` +
      (pr.ci_path
        ? `Os checks do repo que a CI rodou nesse head estão em "${pr.ci_path}": use o resultado registrado, sem rodá-los de novo; ` +
          'rode só os que a CI não cobre (o que ainda está em andamento na CI fica com ela), '
        : 'Rode os checks do repo, ') +
      'só se rodarem sem instalar dependências e sem atualizar snapshots. Esses checks e as reproduções do Step 4 escrevem arquivos: ' +
      `rode-os num worktree próprio (\`git worktree add --detach "${judgeWorktree}" ${pr.head_sha}\`), criado só quando houver o que rodar, ` +
      `e ao final remova-o com \`git worktree remove --force "${judgeWorktree}"\`; ` +
      `(3) grave o findings.json em "/tmp/the-judge-findings-${prId}.json" e rode o gate (Step 6) até exit 0; ` +
      '(4) NÃO execute o Step 7 nem nada que publique no PR: o relatório pedido substitui a review postada, ' +
      'com o veredito, a tabela de achados (severidade, arquivo:linha, evidência e correção sugerida), o research log e os checks rodados. ',
  },
]

// O painel acompanha o tamanho do diff. Nos 47 PRs revisados pelos 4 revisores entre 2026-10-28
// e 2026-11-27 (~/.claude/review-evals), thermos + matt-code-review foi o melhor par em todo
// corte testado. Nos 15 PRs com menos de 200 linhas de produção, o par apontou 87 dos 94
// achados procedentes (92%), e os 7 que só /code-review ou the-judge apontaram eram todos de
// severidade baixa ou nit. De 200 a 499 linhas (7 PRs) o par perderia 10 de 75, também todos
// baixa ou nit; a partir de 500 linhas ele perderia achados de severidade média e alta
// (2 em 10 PRs de 500 a 999 linhas, 11 em 15 PRs com 1000+), então o painel completo fica.
// Um relatório de painel pequeno não mede os outros dois revisores: para rever o corte, use
// os relatórios de painel completo.
const SMALL_TIER_MAX = 200
const SMALL_TIER_KEYS = ['thermos', 'matt-code-review']
const prodLines = Number.isInteger(pr.prod_lines) && pr.prod_lines >= 0 ? pr.prod_lines : null
const tier = tierArg !== 'auto' ? tierArg : prodLines !== null && prodLines < SMALL_TIER_MAX ? 'small' : 'full'
const tierReason =
  tierArg !== 'auto'
    ? 'tier informado em args'
    : prodLines === null
      ? 'o Setup não contou as linhas de produção'
      : `${prodLines} linhas de produção alteradas, corte em ${SMALL_TIER_MAX}`
const PANEL = tier === 'small' ? REVIEWERS.filter((r) => SMALL_TIER_KEYS.includes(r.key)) : REVIEWERS
const REVIEWER_KEYS = PANEL.map((r) => r.key)
const panelLine = `${tier} (${tierReason}): ${REVIEWER_KEYS.join(', ')}`
log(`Painel ${panelLine}`)

// Relatórios de avaliação dos revisores ficam fora do projeto e fora de /tmp: são
// dados sobre as skills de review (Dev-OS), acumulados entre projetos para medir
// no longo prazo quais revisores realmente acertam.
// O nome do repositório sai da URL do PR, e não da pasta do checkout: num worktree a pasta
// tem outro nome (o PR 1575 do acai-rag-api ficou gravado como "argonaut-pr-1575").
const EVAL_DIR = '~/.claude/review-evals'
const repoName =
  (
    prRef.match(/\/_git\/([^/?#]+)\/pullrequest\//i)?.[1] ??
    prRef.match(/\/([^/?#]+)\/(?:-\/merge_requests|pull)\/\d+/i)?.[1] ??
    String(pr.repo_name ?? '')
  )
    .replace(/\.git$/, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-') || 'repo'
const evalPath = `${EVAL_DIR}/${repoName}-pr-${prId}.md`

const reportTail = (key) =>
  'Não troque de branch nem altere o working tree: outros revisores rodam em paralelo no mesmo checkout. ' +
  `Arquivos temporários seus (scripts, saídas, reproduções) vão em "${workDir}/${key}/", uma pasta só sua. ` +
  'Como resultado, retorne o path do relatório gerado.'

const reviewPrompt = (r) => {
  const reportPath = `/tmp/relatorio-${r.key}-${prId}.md`
  const invoke = r.args
    ? `Invoque a skill "${r.skill}" (via Skill tool) com os argumentos "${r.args}". ` +
      `Ela apenas devolve a lista de achados, sem gravar arquivo: escreva-os em "${reportPath}" detalhando, ` +
      'para cada um, arquivo, trecho, problema e correção sugerida. ' +
      (pr.issue_path || plan.path || pr.pr_path
        ? 'A skill não recebe a issue, o plano nem a discussão do PR: antes de gravar, filtre os achados dela pelo contexto acima. '
        : '') +
      'Não altere o código nem comente no PR — apenas gere o relatório. '
    : `Invoque a skill "${r.skill}" (via Skill tool) com a seguinte tarefa: ` +
      `revise o PR ${prRef} no commit ${pr.head_sha} (merge-base ${pr.merge_base}, diff em "${pr.diff_path}") ` +
      `e gere um relatório detalhando os achados e possíveis correções em "${reportPath}". `
  return scopeContext + invoke + (r.note ?? '') + reportTail(r.key)
}

// Uma parte é um dos sub-agentes da skill, rodado direto pelo script.
const partPrompt = (r, part) =>
  scopeContext +
  `Você é a passada "${part.focus}" da revisão ${r.key}; a outra passada roda em paralelo, em outro agente. ` +
  part.brief +
  `Grave o relatório em "/tmp/relatorio-${part.key}-${prId}.md", com arquivo:linha, evidência e correção sugerida em cada achado. ` +
  'O relatório é a sua entrega: nada é publicado no PR. ' +
  reportTail(part.key)

const reviewOpts = (key, extra = {}) => ({
  label: `review:${key}`,
  phase: 'Code Review',
  model: 'opus',
  effort: 'high',
  schema: REPORT_SCHEMA,
  ...extra,
})

// Devolve as fontes de um revisor: [{key, reviewer, report_path}]. Um revisor com parts gera um
// relatório por parte. Se nenhuma parte concluir (tipo de agente ausente, erro), a skill inteira
// roda num agente só, como até a 1.3.0.
const runReviewer = async (r) => {
  if (r.parts) {
    const done = (
      await parallel(
        r.parts.map((part) => async () => {
          const res = await agent(partPrompt(r, part), reviewOpts(part.key, part.agentType ? { agentType: part.agentType } : {}))
          return res?.report_path ? { key: part.key, reviewer: r.key, report_path: res.report_path } : null
        }),
      )
    ).filter(Boolean)
    if (done.length < r.parts.length) log(`⚠️ ${r.key}: ${done.length}/${r.parts.length} partes concluíram.`)
    if (done.length) return done
    log(`⚠️ ${r.key}: nenhuma parte concluiu; rodando a skill "${r.skill}" num agente só.`)
  }
  const res = await agent(reviewPrompt(r), reviewOpts(r.key))
  return res?.report_path ? [{ key: r.key, reviewer: r.key, report_path: res.report_path }] : []
}

// Barreira proposital: a consolidação precisa de TODOS os relatórios juntos.
const sources = (await parallel(PANEL.map((r) => () => runReviewer(r)))).filter(Boolean).flat()

if (sources.length === 0) throw new Error('Nenhum revisor retornou relatório.')
const reviewersDone = [...new Set(sources.map((s) => s.reviewer))]
if (reviewersDone.length < PANEL.length) log(`Atenção: apenas ${reviewersDone.length}/${PANEL.length} revisores concluíram.`)

const reportPaths = sources.map((s) => s.report_path)
const SOURCE_KEYS = sources.map((s) => s.key)
const reviewerOf = Object.fromEntries(sources.map((s) => [s.key, s.reviewer]))
log(`Relatórios de revisão: ${reportPaths.join(' | ')}`)

// Severidade e categoria são enums: como texto livre, os 48 relatórios até 2026-11-27 tinham
// mais de 40 grafias de severidade, e a análise de 2026-11-30 precisou de regex para lê-las.
const SEVERITIES = ['alta', 'media', 'baixa']
const SEVERITY_LABEL = { alta: 'Alta', media: 'Média', baixa: 'Baixa' }

const CONSOLIDATED_SCHEMA = {
  type: 'object',
  properties: {
    report_path: { type: 'string', description: 'Path absoluto do relatório consolidado' },
    findings: {
      type: 'array',
      description: 'Um item por achado do relatório consolidado, com os mesmos IDs usados no relatório',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID do achado no relatório consolidado, ex.: F01' },
          title: { type: 'string', description: 'Título curto do achado' },
          severity: { type: 'string', enum: SEVERITIES },
          file: { type: 'string', description: 'Arquivo principal do achado, relativo à raiz do repositório' },
          reviewers: {
            type: 'array',
            description: 'Relatórios de origem que apontaram este achado',
            items: { type: 'string', enum: SOURCE_KEYS },
          },
        },
        required: ['id', 'title', 'severity', 'file', 'reviewers'],
      },
    },
  },
  required: ['report_path', 'findings'],
}

const consolidated = await agent(
  `Consolide em um único relatório os relatórios de code review do PR ${prRef}: ` +
    sources.map((s) => `${s.key} em "${s.report_path}"`).join('; ') +
    '. ' +
    'Preserve todos os achados, agrupe os duplicados e mantenha as correções sugeridas. ' +
    'Atribua a cada achado consolidado um ID sequencial (F01, F02, ...) e registre em cada um os relatórios que o apontaram, pelas chaves acima. ' +
    'Dê a cada achado uma severidade, pelo efeito descrito e não pelo rótulo do relatório de origem: ' +
    'alta = bloqueia o merge (perda ou corrupção de dados, falha de segurança, fluxo principal quebrado, CI vermelha); ' +
    'media = defeito de comportamento fora do fluxo principal, ou requisito da issue ou do plano não atendido; ' +
    'baixa = qualidade de código, testes, documentação e nits. ' +
    'O que os relatórios listam como pré-existente (defeito que já existia no merge-base) vai numa seção "Pré-existentes" no fim do relatório, ' +
    'sem ID e fora da lista de achados. ' +
    `Salve o relatório consolidado em "/tmp/relatorio-consolidado-${prId}.md", com o commit revisado (head ${short(pr.head_sha)}, merge-base ${short(pr.merge_base)}) no cabeçalho. ` +
    'Como resultado, retorne o path do relatório e a lista de achados (id, título, severidade, arquivo e relatórios de origem) com os mesmos IDs do relatório.',
  { label: 'consolidate', phase: 'Code Review', model: 'sonnet', effort: 'medium', schema: CONSOLIDATED_SCHEMA },
)
if (!consolidated?.report_path) throw new Error('A consolidação não retornou o path do relatório.')

// Cada achado guarda as fontes (sources) e os revisores (reviewers): duas partes do mesmo
// revisor contam como um revisor só, para "único" e "comum" seguirem a série histórica.
const findings = consolidated.findings.map((f) => ({
  ...f,
  sources: f.reviewers,
  reviewers: [...new Set(f.reviewers.map((key) => reviewerOf[key]).filter(Boolean))],
}))
log(`Relatório consolidado: ${consolidated.report_path} (${findings.length} achados)`)

// ── Final Review ─────────────────────────────────────────────────────────────
// Verificadores em paralelo julgam os achados em lotes, e um redator monta o relatório final.
// Um agente só levava 6,1 min (mediana de 31 execuções até 2026-11-27), a etapa mais lenta do fluxo.
phase('Final Review')

const CATEGORIES = ['falso_positivo', 'premissa_incorreta', 'overengineering', 'fora_do_escopo']
const CATEGORY_LABEL = {
  falso_positivo: 'falso positivo',
  premissa_incorreta: 'premissa incorreta',
  overengineering: 'overengineering',
  fora_do_escopo: 'fora do escopo',
}

const VERDICTS_SCHEMA = {
  type: 'array',
  description: 'Um veredito para cada achado do lote, identificado pelo ID (F01, F02, ...)',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'ID do achado no relatório consolidado' },
      verdict: { type: 'string', enum: ['procedente', 'improcedente', 'nao_verificavel'] },
      category: { type: 'string', enum: CATEGORIES, description: 'Só para improcedente: por que foi descartado' },
      reason: { type: 'string', description: 'Motivo curto, com a evidência que decidiu o veredito' },
      fix: {
        type: 'string',
        description: 'Só para procedente: o que corrigir, já ajustado pelo que a verificação mostrou (escopo reduzido, correção validada ou trocada)',
      },
      plan_decision: { type: 'boolean', description: 'true quando o achado é uma "decisão do plano a rever", e não um item a corrigir' },
    },
    required: ['id', 'verdict', 'reason'],
  },
}

// Uma pergunta que só o usuário responde sai num array próprio, com um caso concreto e uma
// recomendação: dentro de summary ou do motivo de um veredito ela se perde, e sem o caso o
// usuário não consegue responder. `current` diz o que o código do PR faz hoje nesse caso: sem ele
// a pergunta parece pedir uma mudança quando a recomendação só confirma o que já está commitado
// (setur, DEV-340). `criterion` é a chave com que o adlc-implement junta esta pergunta à pendência
// que outra etapa dele abriu sobre o mesmo critério. A documentação não diz se minLength é
// validado, então o script confere os campos depois.
const USER_QUESTIONS_SCHEMA = {
  type: 'array',
  description: 'Perguntas que só o usuário responde (decisão de produto ou do plano); vazio quando não há',
  items: {
    type: 'object',
    properties: {
      finding_id: { type: 'string', minLength: 1, description: 'ID do achado que levantou a pergunta (F01, ...)' },
      criterion: { type: 'string', description: 'O número do critério do plano de que a pergunta trata, só o número (ex.: "24" ou "4a"); "" sem plano ou quando ela não vem de um critério' },
      what: { type: 'string', minLength: 10, description: 'Uma linha: o que o usuário precisa decidir' },
      scenario: {
        type: 'string',
        minLength: 40,
        description: 'Um caso concreto, com valores de entrada, e o resultado de cada opção (ex.: "formulário aberto às 23:50 do dia 25 e salvo às 00:10 do dia 26: com a opção A a venda fica no dia 25; com a B, no dia 26")',
      },
      current: {
        type: 'string',
        minLength: 10,
        description:
          'O que o código do PR faz hoje no caso de scenario, com o commit curto quando uma das opções já está commitada ' +
          '(ex.: "O id fica, a consulta sai com ele, e o seletor mostra Carregando… (df22817)")',
      },
      recommendation: {
        type: 'string',
        minLength: 10,
        description: 'A opção que você escolheria e o motivo, em uma frase, e o que ela muda em relação a current, ou "nada" quando ela confirma o que o código já faz',
      },
    },
    required: ['finding_id', 'criterion', 'what', 'scenario', 'current', 'recommendation'],
  },
}

// agent() aguardado direto lança quando o agente trava em todas as tentativas ou a saída não valida
// no schema; só parada manual e erro de API devolvem null. Na Final Review e na Review Eval um
// throw jogaria fora os relatórios já produzidos, então as duas trocam o throw por null.
const softAgent = async (prompt, opts) => {
  try {
    return await agent(prompt, opts)
  } catch (err) {
    log(`⚠️ ${opts.label}: ${err?.message ?? err}`)
    return null
  }
}

// Lotes de até 10 achados, ordenados por arquivo: achados do mesmo arquivo costumam depender um
// do outro (a correção de um resolve o outro) e ficam com o mesmo verificador.
const BATCH_MAX = 10
const sorted = [...findings].sort((a, b) => String(a.file).localeCompare(String(b.file)) || String(a.id).localeCompare(String(b.id)))
const batchCount = Math.ceil(sorted.length / BATCH_MAX)
const batchSize = batchCount ? Math.ceil(sorted.length / batchCount) : 0
const batches = Array.from({ length: batchCount }, (_, i) => sorted.slice(i * batchSize, (i + 1) * batchSize))

const verifyPrompt = (batch) =>
  `Você é um verificador da etapa "Final Review" do workflow ${workflowName}, que o usuário pediu para rodar sobre o PR ${prRef}. ` +
  `${PANEL.length} revisores independentes produziram o relatório consolidado em ${consolidated.report_path}. ` +
  `Julgue estes ${batch.length} achados dele: ${batch.map((f) => f.id).join(', ')}. ` +
  (batches.length > 1 ? 'Os outros achados estão com outros verificadores, em paralelo. ' : '') +
  `Os revisores analisaram o commit ${pr.head_sha} (merge-base ${pr.merge_base}; diff em "${pr.diff_path}"). ` +
  (pr.issue_path
    ? `Leia INTEIRA a issue ${pr.issue_id} com os comentários em "${pr.issue_path}" antes de julgar: requisito da issue não atendido é procedente; ` +
      'o que a issue ou um comentário deixou para depois é improcedente (fora_do_escopo); quando os comentários divergirem da descrição, vale o mais recente. '
    : '') +
  (pr.pr_path
    ? `A descrição e a discussão do PR estão em "${pr.pr_path}": o que a discussão combinou deixar para outro PR é improcedente (fora_do_escopo), ` +
      'salvo quando a issue ou o plano pedem o item neste PR; o que a descrição promete e o código não faz é procedente. '
    : '') +
  (plan.path
    ? `Leia INTEIRO o plano da feature em "${plan.path}" antes de julgar: a alternativa que o plano rejeitou ou um item fora do escopo do plano é improcedente (fora_do_escopo); ` +
      'código que diverge do plano é procedente' +
      (tlcPlan
        ? ', salvo a divergência que o usuário já aprovou (em Differences from the source, no Settled mid-build ou numa decisão AD-NNN). ' + tlcContext
        : '. ') +
      'Um achado "decisão do plano a rever" é procedente com plan_decision = true, e o argumento vai em reason. '
    : '') +
  (pr.standards_files.length
    ? `Os padrões de código do repositório estão em ${pr.standards_files.map((f) => `"${f}"`).join(', ')}: violar uma regra escrita neles é procedente. `
    : '') +
  'Antes de julgar, consulte o head atual do PR (`gh pr view --json headRefOid`, `az repos pr show` no campo lastMergeSourceCommit.commitId, ' +
  '`glab mr view <iid> --output json` no campo sha, ou o equivalente do host). ' +
  `Se ainda for ${short(pr.head_sha)}, julgue contra ele, lendo os arquivos na cópia do head em "${pr.head_tree}". ` +
  `Se o PR avançou, rode \`git fetch --no-tags origin ${pr.head_branch}\`, liste os commits novos (\`git log ${short(pr.head_sha)}..<novo head>\`) ` +
  'e julgue cada achado contra o head novo, lendo os arquivos com `git show <novo head>:<path>`: o achado que um commit novo resolveu é procedente, com o motivo "já corrigido em <commit>". ' +
  'Retorne em judged_sha o commit contra o qual julgou. ' +
  'Verifique cada achado contra o código real antes de aceitar: ' +
  '(1) abra o diff e os arquivos referenciados e confira se a premissa procede no código real; ' +
  '(2) confira se a correção sugerida quebraria funcionalidade existente ou ignora uma razão legítima da implementação atual; ' +
  '(3) para sugestões de "implementar direito" ou generalizar, grep no codebase: se nada usa, é improcedente (overengineering, YAGNI); ' +
  '(4) o achado que o código disponível não permite verificar é nao_verificavel. ' +
  'Para um improcedente, escolha a category: falso_positivo, premissa_incorreta, overengineering ou fora_do_escopo. ' +
  'Para um procedente, escreva em fix o que corrigir, já ajustado pelo que a verificação mostrou. ' +
  'Esta etapa só lê: nenhum commit, push, comentário ou arquivo no repositório. ' +
  'Quando um achado depende de uma decisão que só o usuário pode tomar (o critério não define o caso, uma decisão do plano a rever, uma escolha de produto), ' +
  'retorne-o também em "user_questions": o que decidir em uma linha, um caso concreto com valores de entrada e o resultado de cada opção, ' +
  'o que o código do PR faz hoje nesse caso, com o commit, e a opção que você escolheria, com o motivo e com o que ela muda em relação a hoje ' +
  '("nada" quando ela confirma o que o código já faz). ' +
  (plan.path ? 'Quando a pergunta vem de um critério do plano, o número dele vai em criterion. ' : '') +
  'Quem lê a pergunta não viu o código nem o relatório: sem o caso concreto e sem o estado de hoje ela não tem como ser respondida. ' +
  'Sem pergunta para o usuário, retorne "user_questions" vazio. ' +
  `Você termina quando "verdicts" tem um veredito para cada um dos ${batch.length} IDs do seu lote.`

const verified = (
  await parallel(
    batches.map((batch, i) => () =>
      softAgent(verifyPrompt(batch), {
        label: batches.length > 1 ? `verify:${i + 1}/${batches.length}` : 'verify',
        phase: 'Final Review',
        model: 'opus',
        effort: 'high',
        schema: {
          type: 'object',
          properties: {
            judged_sha: { type: 'string', description: 'SHA completo do commit contra o qual os achados foram julgados' },
            verdicts: VERDICTS_SCHEMA,
            user_questions: USER_QUESTIONS_SCHEMA,
          },
          required: ['judged_sha', 'verdicts', 'user_questions'],
        },
      }),
    ),
  )
).filter(Boolean)
if (verified.length < batches.length) log(`⚠️ Final Review: ${verified.length}/${batches.length} verificadores concluíram; os achados dos outros ficam sem veredito.`)

const normId = (id) => String(id).trim().toUpperCase().replace(/^F0+(\d)/, 'F$1')
// O motivo de um improcedente começa pela categoria, como nos relatórios anteriores à 2.0.0.
const verdicts = verified.flatMap((v) => v.verdicts ?? []).map((v) => {
  const label = CATEGORY_LABEL[v.category]
  const reason = String(v.reason ?? '')
  return label && v.verdict === 'improcedente' && !reason.toLowerCase().startsWith(label) ? { ...v, reason: `${label}: ${reason}` } : v
})
const judgedShas = [...new Set(verified.map((v) => v.judged_sha).filter(Boolean))]
if (judgedShas.length > 1) log(`⚠️ O PR avançou durante a Final Review: verificadores julgaram contra ${judgedShas.map(short).join(' e ')}.`)

const userQuestions = verified.flatMap((v) => v.user_questions ?? [])
for (const q of userQuestions) {
  if (!String(q.scenario ?? '').trim() || !String(q.current ?? '').trim() || !String(q.recommendation ?? '').trim()) {
    log(`⚠️ Pergunta ao usuário sem caso concreto, sem o que o código faz hoje ou sem recomendação (${q.finding_id}): ${q.what}`)
  }
}
if (userQuestions.length) log(`Perguntas para o usuário: ${userQuestions.map((q) => `${q.finding_id}: ${q.what}`).join(' | ')}`)

// O HTML do relatório tem uma identidade fixa, a da tlc-plan-view (paleta Gelo, placas retas,
// Outfit e Martian Mono). Com a skill html-anything o estilo era escolhido a cada execução, entre
// 17 sistemas, e dois relatórios saíam com caras diferentes. O CSS abaixo é uma cópia proposital
// do skeleton.html daquela skill: uma mudança lá não deve quebrar esta página.
const REPORT_CSS = `
:root { color-scheme: light dark;
  --background: light-dark(#e8edf1, #0e1822); --card: light-dark(#f7f9fb, #152230); --foreground: light-dark(#13212f, #f3f3ec);
  --muted-foreground: light-dark(#4e596c, #9ca6b8); --muted: light-dark(#d9e1e8, #1d2d3f); --border: light-dark(#c5d0da, #26384b);
  --accent: light-dark(#9edcf1, #a8e4f5); --accent-foreground: light-dark(#13212f, #0e1822); --accent-ink: light-dark(#0b6688, #a8e4f5);
  --accent-soft: light-dark(color-mix(in oklab, #9edcf1 35%, #f7f9fb), color-mix(in oklab, #a8e4f5 14%, #152230));
  --shadow: light-dark(rgb(19 33 47 / .85), rgb(243 243 236 / .28));
  --box-line: light-dark(color-mix(in oklab, #4e596c 70%, #c5d0da), color-mix(in oklab, #9ca6b8 50%, #26384b));
  --warning: light-dark(#8a4b00, #f2b45a); --danger: light-dark(#b42318, #ff8f85);
  --sans: Outfit, ui-sans-serif, system-ui, sans-serif; --mono: "Martian Mono", ui-monospace, SFMono-Regular, Menlo, monospace; }
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--sans); font-size: 16px; line-height: 1.55; font-variant-numeric: tabular-nums; color: var(--foreground); background: var(--background); }
a { color: var(--accent-ink); text-underline-offset: 3px; }
code { font-family: var(--mono); font-size: .8em; background: var(--muted); padding: 1px 5px; overflow-wrap: anywhere; }
pre { font-family: var(--mono); font-size: 13px; background: var(--card); border: 1.5px solid var(--border); padding: 12px 14px; overflow-x: auto; margin: 10px 0; }
pre code { background: none; padding: 0; font-size: inherit; }
#rv-header { position: sticky; top: 0; z-index: 5; display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap; padding: 12px 28px; background: var(--card); border-bottom: 2px solid var(--border); }
#rv-header h1 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
#rv-header .meta { color: var(--muted-foreground); font-size: 13px; }
main { padding: 28px 44px 80px; max-width: 920px; margin: 0 auto; }
section { margin: 0 0 48px; }
h2 { font-size: 28px; font-weight: 600; letter-spacing: -.03em; line-height: 1.15; margin: 0 0 14px; }
h3 { font-size: 18px; font-weight: 600; letter-spacing: -.01em; margin: 0; }
.summary { background: var(--card); border: 2px solid var(--foreground); box-shadow: 4px 4px 0 0 var(--shadow); padding: 20px 24px; }
.tiles { display: flex; gap: 12px; flex-wrap: wrap; margin: 12px 0 0; }
.tile { border: 1.5px solid var(--box-line); padding: 8px 14px; min-width: 110px; }
.tile b { display: block; font-size: 26px; font-weight: 600; line-height: 1.1; }
.tile span { font-family: var(--mono); font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted-foreground); }
.finding { background: var(--card); border: 1.5px solid var(--box-line); padding: 14px 16px; margin: 0 0 16px; scroll-margin-top: 70px; }
.finding > header { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin: 0 0 8px; }
.finding .id { font-family: var(--mono); font-size: 12px; font-weight: 600; color: var(--accent-ink); }
.finding .file { margin-left: auto; }
.finding p { margin: 0 0 8px; max-width: 76ch; }
.sev { font-family: var(--mono); font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; padding: 2px 7px; border: 1.5px solid currentColor; }
.sev.alta { color: var(--danger); } .sev.media { color: var(--warning); } .sev.baixa { color: var(--muted-foreground); }
.fix { background: var(--accent-soft); border: 1.5px dashed var(--accent-ink); padding: 10px 14px; margin-top: 10px; font-size: 15px; }
.fix > strong:first-child { font-family: var(--mono); font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--accent-ink); display: block; margin-bottom: 4px; }
figure.view { margin: 10px 0; padding: 10px 14px; background: var(--card); border: 1.5px dashed var(--box-line); }
figure.view figcaption { font-size: 14px; font-weight: 500; margin: 0 0 8px; }
figure.view pre { border: 0; padding: 0; margin: 0; background: none; }
figure.view pre.mermaid { text-align: center; }
.add { color: light-dark(#116329, #7ee2a8); } .del { color: var(--danger); }
.attention { border: 1.5px solid var(--warning); border-left-width: 5px; background: var(--card); padding: 12px 16px; margin: 0 0 14px; }
.attention > strong:first-child { color: var(--warning); }
table { width: 100%; border-collapse: collapse; font-size: 14px; margin: 10px 0; background: var(--card); }
th, td { text-align: left; vertical-align: top; padding: 8px 10px; border: 1.5px solid var(--border); }
th { font-weight: 600; background: var(--muted); }
@media (max-width: 860px) { main { padding: 20px 16px 60px; } #rv-header { padding: 10px 16px; } .finding .file { margin-left: 0; } }
`
const REPORT_MARKUP =
  '<header id="rv-header"><h1>Review do PR …</h1><span class="meta">commit revisado … · data …</span></header>\n' +
  '<main>\n' +
  '<section class="summary"><h2>Resumo</h2><p>…</p><div class="tiles"><div class="tile"><b>7</b><span>a corrigir</span></div>…</div></section>\n' +
  '<section><h2>Itens a corrigir</h2>\n' +
  '  <article class="finding" id="f01"><header><span class="sev alta">Alta</span><span class="id">F01</span><h3>Título</h3><code class="file">src/x.py:42</code></header>\n' +
  '    <p>O problema.</p><pre><code>trecho</code></pre>\n' +
  '    <figure class="view"><figcaption>O que a vista mostra, em uma frase.</figcaption><pre><span class="del">- linha de hoje</span>\n<span class="add">+ linha corrigida</span></pre></figure>\n' +
  '    <div class="fix"><strong>Correção</strong>O que mudar.</div></article>\n' +
  '</section>\n' +
  '<section><h2>Perguntas para o usuário</h2><div class="attention"><strong>F03: o que decidir</strong><p>caso concreto</p><p><b>Hoje:</b> o que o código faz</p><p>recomendação</p></div></section>\n' +
  '</main>\n' +
  '<!-- só quando a página tem pre.mermaid -->\n' +
  '<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"; mermaid.initialize({ startOnLoad: true, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "neutral", fontFamily: "Outfit, ui-sans-serif, system-ui, sans-serif" });</script>'
// As fontes ficam embutidas quando a tlc-plan-view está instalada; sem ela, a página usa a pilha de fallback.
const htmlPath = `${reviewDir}/pr-review-${prId}.html`
const embedFontsCmd =
  'for d in .claude/skills ~/.claude/skills; do f="$d/tlc-plan-view/assets/fonts"; [ -f "$f/outfit-variable-latin.woff2" ] && ' +
  `F="$f" node -e 'const fs=require("fs");const p=process.argv[1];const face=(n,f,w)=>"@font-face{font-family:\\""+n+"\\";src:url(data:font/woff2;base64,"+fs.readFileSync(process.env.F+"/"+f).toString("base64")+") format(\\"woff2\\");font-weight:"+w+";font-display:swap}";` +
  `fs.writeFileSync(p,fs.readFileSync(p,"utf8").replace("/*FONTS*/",()=>face("Outfit","outfit-variable-latin.woff2","100 900")+face("Martian Mono","martian-mono-variable-latin.woff2","100 800")))' "${htmlPath}" && break; done`

const htmlTask =
  `Em seguida grave a versão HTML em "${htmlPath}": um arquivo só, com as mesmas seções do markdown, para quem vai ler e não viu o código. ` +
  'Invoque a skill "show-me" (via Skill tool) e, para cada item a corrigir de severidade alta ou média, escolha com ela a menor vista que mostra o defeito e a correção ' +
  '(diff do antes e depois, árvore de chamadas, pseudocódigo ou Mermaid), tirada do código real: ' +
  `leia o trecho na cópia do head em "${pr.head_tree}" antes de desenhar. ` +
  'Um item de severidade baixa ganha vista só quando duas frases não bastam. Sem a skill disponível, escolha você a vista, pelos mesmos tipos. ' +
  'Da skill valem as vistas; o passo dela de gravar e abrir um arquivo HTML fica de fora, porque a página é esta. ' +
  'Cada vista vai num `figure.view`, com a legenda antes: texto e diff em `<pre>` (linhas de diff em `span.add` e `span.del`), Mermaid em `<pre class="mermaid">`. ' +
  'O Mermaid é o único recurso que a página carrega da rede, e só quando ela tem um diagrama. ' +
  'O arquivo é: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>…</title><style>/*FONTS*/` ' +
  'seguido do CSS do bloco REPORT_CSS abaixo, copiado como está, `</style></head><body>`, o corpo no formato do bloco REPORT_MARKUP abaixo e `</body></html>`. ' +
  'O corpo usa só as classes do REPORT_MARKUP: um `article.finding` por item a corrigir, com a severidade em `.sev`, o trecho de código em `<pre><code>` e a correção em `.fix`; ' +
  '`.attention` para cada decisão a rever, pergunta e não verificável; uma tabela para os pré-existentes. Escape `<` e `&` no texto. ' +
  `Depois de gravar, embuta as fontes com este comando, copiado como está: \`${embedFontsCmd}\`. `

// O redator não julga: recebe os vereditos prontos e escreve os dois arquivos.
const verdictById = new Map(verdicts.map((v) => [normId(v.id), v]))
const judgedRows = findings.map((f) => {
  const v = verdictById.get(normId(f.id))
  return {
    id: f.id,
    title: f.title,
    severity: f.severity,
    file: f.file,
    reviewers: f.reviewers,
    verdict: v?.verdict ?? 'sem_veredito',
    reason: v?.reason ?? '',
    fix: v?.fix ?? '',
    plan_decision: Boolean(v?.plan_decision),
  }
})

const written =
  verified.length || !findings.length
    ? await softAgent(
        `Escreva o relatório final do code review do PR ${prRef} ("${pr.title}"), do workflow ${workflowName}. ` +
          `Os achados do relatório consolidado em ${consolidated.report_path} já foram julgados; os vereditos estão no JSON ao final. ` +
          `Gere o markdown em "${reviewDir}/pr-review-${prId}.md", a partir da raiz do projeto, criando a pasta se faltar, com: ` +
          `(1) cabeçalho com o PR, o commit revisado (${short(pr.head_sha)})` +
          (judgedShas.length && judgedShas[0] !== pr.head_sha ? ` e o commit julgado (${judgedShas.map(short).join(', ')})` : '') +
          '; ' +
          '(2) "Itens a corrigir": cada achado procedente sem plan_decision, da severidade alta para a baixa, com ID, arquivo, o problema e a correção do campo fix, ' +
          'completada com o detalhe do relatório consolidado (trecho, arquivo:linha); ' +
          '(3) "Decisões a rever": os procedentes com plan_decision, com o argumento; ' +
          '(4) "Não verificáveis": os achados nao_verificavel e sem_veredito, com o motivo; ' +
          '(5) "Perguntas para o usuário": cada pergunta do JSON, com o caso concreto, o que o código faz hoje (o campo current, numa linha que começa com "**Hoje:**") e a recomendação, nessa ordem; ' +
          '(6) "Pré-existentes (fora deste PR)": a seção "Pré-existentes" do relatório consolidado, copiada. ' +
          'Omita a seção que ficar vazia. Os achados improcedentes ficam fora do relatório. ' +
          `Se o git não ignora "${reviewDir}/" (git check-ignore -q ${reviewDir}/x falha), acrescente a linha "${reviewDir}/" ao arquivo indicado por git rev-parse --git-path info/exclude, que vale só neste clone. ` +
          (wantHtml ? htmlTask : '') +
          'Este workflow não altera o PR: nenhum commit, push ou comentário — apenas o relatório. ' +
          'Retorne os paths.\n\n' +
          JSON.stringify({ findings: judgedRows, user_questions: userQuestions }, null, 1) +
          (wantHtml ? `\n\nREPORT_CSS:\n${REPORT_CSS}\nREPORT_MARKUP:\n${REPORT_MARKUP}` : ''),
        {
          label: 'final-report',
          phase: 'Final Review',
          model: 'sonnet',
          effort: 'medium',
          schema: {
            type: 'object',
            properties: {
              markdown_path: { type: 'string', description: 'Path do relatório final em markdown em .claude/reviews/' },
              html_path: { type: 'string', description: 'Path da versão HTML do relatório, quando pedida' },
            },
            required: ['markdown_path'],
          },
        },
      )
    : null
// As contagens do resumo saem dos vereditos, aqui em JS. Pedidas ao redator, vinham erradas
// (PR 40 da setur, 2026-12-09: "6 improcedentes", corrigido para 5 no meio do texto).
const judgedSummary = (rows) => {
  const by = (pred) => rows.filter(pred)
  const fix = by((r) => r.verdict === 'procedente' && !r.plan_decision)
  const decide = by((r) => r.verdict === 'procedente' && r.plan_decision)
  const rejected = by((r) => r.verdict === 'improcedente')
  const open = by((r) => r.verdict === 'nao_verificavel' || r.verdict === 'sem_veredito')
  const high = by((r) => r.verdict === 'procedente' && r.severity === 'alta')
  const ids = (list) => (list.length ? ` (${list.map((r) => r.id).join(', ')})` : '')
  return (
    `${rows.length} achados: ${fix.length} a corrigir${ids(fix)}, ${decide.length} decisões do plano a rever${ids(decide)}, ` +
    `${rejected.length} improcedentes${ids(rejected)}, ${open.length} não verificáveis${ids(open)}; ` +
    `${high.length} procedentes de severidade alta${ids(high)}.`
  )
}
// O mesmo formato que os chamadores liam do agente único da Final Review até a 1.3.0.
// Sem verificador concluído, final_review é null, e os chamadores julgam o consolidado.
const finalReview = verified.length || !findings.length
  ? {
      markdown_path: written?.markdown_path,
      html_path: written?.html_path,
      summary: judgedSummary(judgedRows),
      judged_sha: judgedShas[0] ?? null,
      verdicts,
      user_questions: userQuestions,
    }
  : null
// Sem throw: se a Final Review falhar, os relatórios já produzidos continuam no resultado.
if (!finalReview?.markdown_path) {
  log('⚠️ Etapa Final Review não concluiu (bloqueio ou erro) — julgar o relatório consolidado manualmente.')
} else {
  log(`Relatório final: ${finalReview.markdown_path}${finalReview.html_path ? ` | HTML: ${finalReview.html_path}` : ''}`)
}

// ── Review Eval ──────────────────────────────────────────────────────────────
// O relatório de avaliação inteiro é montado aqui, em JS, a partir dos achados e dos vereditos:
// cabeçalho, tabelas e contas saem iguais em toda execução. Escrito por um agente, o cabeçalho
// variava (30 de 48 relatórios sem o merge-base), e a análise de 2026-11-30 teve de reconstruí-lo.
// O agente só grava o texto pronto.
phase('Review Eval')

const VERDICT_LABEL = { procedente: 'Procedente', improcedente: 'Improcedente', nao_verificavel: 'Não verificável' }
const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/d')

function buildEvaluation() {
  const newStats = () => ({ total: 0, common: 0, unique: 0, uniqueAccepted: 0, uniqueAcceptedMajor: 0, procedente: 0, improcedente: 0, nao_verificavel: 0 })
  const stats = Object.fromEntries(PANEL.map((r) => [r.key, newStats()]))
  const partKeys = sources.filter((s) => s.key !== s.reviewer).map((s) => s.key)
  const partStats = Object.fromEntries(partKeys.map((key) => [key, { total: 0, procedente: 0, improcedente: 0, aloneAccepted: 0 }]))
  const findingRows = []
  const verdictRows = []
  for (const f of findings) {
    const v = verdictById.get(normId(f.id))
    const unique = f.reviewers.length === 1
    const type = unique ? 'único' : 'comum'
    for (const key of f.reviewers) {
      const s = stats[key]
      if (!s) continue
      s.total++
      if (unique) s.unique++
      else s.common++
      if (v && v.verdict in VERDICT_LABEL) s[v.verdict]++
      if (unique && v?.verdict === 'procedente') {
        s.uniqueAccepted++
        if (f.severity !== 'baixa') s.uniqueAcceptedMajor++
      }
    }
    for (const key of f.sources) {
      const s = partStats[key]
      if (!s) continue
      s.total++
      if (v?.verdict === 'procedente') s.procedente++
      if (v?.verdict === 'improcedente') s.improcedente++
      if (f.sources.length === 1 && v?.verdict === 'procedente') s.aloneAccepted++
    }
    const severity = SEVERITY_LABEL[f.severity] ?? f.severity
    findingRows.push(`| ${cell(f.id)} | ${cell(f.title)} | ${severity} | \`${cell(f.file)}\` | ${f.reviewers.join(', ')} | ${type} | ${f.sources.join(', ')} |`)
    const verdict = v ? VERDICT_LABEL[v.verdict] ?? v.verdict : 'sem veredito'
    verdictRows.push(
      `| ${cell(f.id)} | ${cell(f.title)} | ${f.reviewers.join(', ')} | ${type} | ${verdict} | ${cell(v?.reason)} | ${severity} | ${CATEGORY_LABEL[v?.category] ?? ''} |`,
    )
  }
  const missing = findings.filter((f) => !verdictById.has(normId(f.id))).map((f) => f.id)
  const statRows = PANEL.map((r) => {
    const s = stats[r.key]
    return `| ${r.key} | ${s.total} | ${s.common} | ${s.unique} | ${s.procedente} | ${s.improcedente} | ${s.nao_verificavel} | ${pct(s.procedente, s.procedente + s.improcedente)} | ${s.uniqueAccepted} | ${s.uniqueAcceptedMajor} |`
  })
  const markdown = [
    `# Avaliação dos revisores: ${repoName} PR ${prId}`,
    '',
    `- PR: ${prRef}`,
    `- Título: ${pr.title}`,
    `- Commit revisado: ${short(pr.head_sha)} (merge-base ${short(pr.merge_base)})`,
    `- Commit julgado: ${judgedShas.length ? judgedShas.map(short).join(', ') : 'nenhum'}`,
    `- Data: ${pr.review_date}`,
    `- Workflow: ${workflowName}`,
    `- Issue: ${pr.issue_id || 'nenhuma'}`,
    `- Plano: ${plan.path || 'nenhum'}`,
    `- Linhas de produção alteradas: ${prodLines ?? 'não contadas'}`,
    `- Painel: ${tier} (${tierReason})`,
    `- Revisores: ${REVIEWER_KEYS.join(', ')}`,
    '- Relatórios de origem:',
    ...sources.map((s) => `  - ${s.key}: ${s.report_path}`),
    `- Relatório consolidado: ${consolidated.report_path}`,
    '',
    '## Achados',
    '',
    'Severidade: Alta = bloqueia o merge; Média = defeito de comportamento ou requisito não atendido; Baixa = qualidade, testes, docs e nits. ' +
      'Tipo: comum = apontado por 2+ revisores; único = por 1. Fontes = relatórios de origem (um revisor com partes tem um por parte).',
    '',
    '| ID | Título | Severidade | Arquivo | Revisores | Tipo | Fontes |',
    '|---|---|---|---|---|---|---|',
    ...findingRows,
    '',
    '## Julgamento (etapa Final Review)',
    '',
    '| ID | Achado | Revisores | Tipo | Veredito | Motivo | Severidade | Categoria |',
    '|---|---|---|---|---|---|---|---|',
    ...verdictRows,
    ...(missing.length ? ['', `Sem veredito registrado: ${missing.join(', ')}.`] : []),
    '',
    '## Eficácia por revisor',
    '',
    'Precisão = procedentes / (procedentes + improcedentes); não verificáveis ficam fora da conta. ' +
      '"Únicos procedentes" = achados que só esse revisor apontou e foram aceitos (o que se perderia sem ele); ' +
      '"Únicos procedentes média+" = os de severidade média ou alta entre eles.' +
      (PANEL.length < REVIEWERS.length
        ? ` Painel de ${PANEL.length} revisores: "único" aqui é único entre ${PANEL.length}, e não se compara com o do painel de ${REVIEWERS.length}.`
        : ''),
    '',
    '| Revisor | Achados | Em comum | Únicos | Procedentes | Improcedentes | Não verificáveis | Precisão | Únicos procedentes | Únicos procedentes média+ |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...statRows,
    '',
    ...(partKeys.length
      ? [
          '## Partes de um revisor',
          '',
          '"Só desta parte" = procedentes que nenhuma outra fonte apontou, nem a outra parte do mesmo revisor.',
          '',
          '| Parte | Achados | Procedentes | Improcedentes | Precisão | Só desta parte |',
          '|---|---|---|---|---|---|',
          ...partKeys.map((key) => {
            const s = partStats[key]
            return `| ${key} | ${s.total} | ${s.procedente} | ${s.improcedente} | ${pct(s.procedente, s.procedente + s.improcedente)} | ${s.aloneAccepted} |`
          }),
          '',
        ]
      : []),
  ].join('\n')
  return { markdown, stats, missing }
}

const evaluation = buildEvaluation()
if (evaluation.missing.length) log(`⚠️ Achados sem veredito: ${evaluation.missing.join(', ')}`)

// A cópia do head sai aqui, quando nenhum agente precisa mais dela. Se o workflow parar
// antes, o Setup da próxima rodada a recria do zero.
const evalReport = await softAgent(
  `Grave em "${evalPath}" (crie o diretório se faltar; substitua o arquivo se existir) o markdown abaixo da linha "---8<---", exatamente como está, ` +
    'sem reformatar nem resumir. ' +
    `Depois remova a cópia do head com \`git worktree remove --force "${pr.head_tree}"; git worktree prune\`. ` +
    'Como resultado, retorne o path absoluto do arquivo.\n---8<---\n' +
    evaluation.markdown,
  { label: 'review-eval', phase: 'Review Eval', model: 'sonnet', effort: 'low', schema: REPORT_SCHEMA },
)
if (!evalReport?.report_path) {
  log(`⚠️ Não foi possível gravar o relatório de avaliação em ${evalPath}.`)
} else {
  log(`Avaliação dos revisores: ${evalReport.report_path}`)
  log(
    'Eficácia: ' +
      PANEL.map((r) => {
        const s = evaluation.stats[r.key]
        return `${r.key} ${s.procedente}/${s.total} procedentes (${s.unique} únicos, ${s.uniqueAccepted} únicos procedentes)`
      }).join(' | '),
  )
}

return {
  pr: prRef,
  // Logo no começo: a notificação corta o fim de um resultado longo.
  user_questions: userQuestions,
  // Os argumentos do segundo run do adlc-implement, antes dos campos longos.
  code_review_args: {
    final_review: {
      markdown_path: finalReview?.markdown_path ?? '',
      html_path: finalReview?.html_path ?? '',
      summary: finalReview?.summary ?? '',
    },
    consolidated_report: consolidated.report_path,
    reviewers_evaluation: evalReport?.report_path ?? null,
    user_questions: userQuestions,
  },
  pr_snapshot: {
    base_branch: pr.base_branch,
    head_branch: pr.head_branch,
    base_sha: pr.base_sha,
    head_sha: pr.head_sha,
    merge_base: pr.merge_base,
    diff_path: pr.diff_path,
    ci_path: pr.ci_path || null,
    pr_path: pr.pr_path || null,
    standards_files: pr.standards_files,
    issue_id: pr.issue_id || null,
    issue_tracker: pr.issue_tracker || null,
    issue_url: pr.issue_url || null,
    issue_path: pr.issue_path || null,
    plan_path: plan.path || null,
    judged_sha: finalReview?.judged_sha ?? null,
  },
  review_panel: { tier, reason: tierReason, prod_lines: prodLines, reviewers: REVIEWER_KEYS },
  review_reports: reportPaths,
  consolidated_report: consolidated.report_path,
  final_review: finalReview,
  reviewers_evaluation: evalReport?.report_path ?? null,
  reviewers_stats: evaluation.stats,
}
