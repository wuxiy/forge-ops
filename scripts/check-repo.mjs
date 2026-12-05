#!/usr/bin/env node
// 仓库级规则检查。这里的每一条都对应一条原本只写在文档里、现在由检查强制的约定；
// 想知道某条规则为什么存在，看 check() 的第三个参数（说明），不要另写文档。
//
//   node scripts/check-repo.mjs                              全部检查（提交前、CI）
//   node scripts/check-repo.mjs --range=<base>..<head>       追加检查这段提交的标题
//   node scripts/check-repo.mjs --range=<base>..<head> --on-main   main 上只接受 merge: dev → main
//   node scripts/check-repo.mjs --message=<file>                   commit-msg 钩子：检查这一条提交的标题
//
// 退出码：0 全部通过；1 有失败。
// 可选的本地补充：scripts/check-repo.local.json（已 gitignore），格式
//   {"forbidden": ["不得出现在入库文件里的内部标识"], "allow": ["允许出现的字符串"]}
// 检查输出只报告文件、行号和类别，不回显命中的内容。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true] }))
const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' } }
const files = git('ls-files').split('\n').filter(Boolean)
// 已跟踪但在工作区里删掉了的文件按空内容处理：提交钩子在删除还没暂存时也会运行
const read = (rel) => { const p = path.join(ROOT, rel); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '' }

const results = []
const check = (id, title, problems) => { results.push({ id, title, problems }); return problems.length === 0 }

const V2_ROOTS = [
  'gateway/forgeops-gateway/src/main/java/com/company/forgeops/v2/', 'gateway/forgeops-gateway/src/test/java/com/company/forgeops/v2/',
  'runtime/forgeops-paseo-runtime/src/', 'runtime/forgeops-paseo-runtime/test/',
  'sdk/forgeops-feedback-core/src/', 'sdk/forgeops-feedback-dom/src/', 'sdk/forgeops-tracing-fastify/src/',
  'scripts/verify-v2-e2e.sh', 'scripts/verify-v2-recovery.sh', 'scripts/verify-v2-security.sh', 'scripts/verify-v2-paseo-real.sh',
]
const inV2 = (f) => V2_ROOTS.some(r => f.startsWith(r))
const AGENT_DOCS = () => ['AGENTS.md', 'README.md', ...files.filter(f => f.startsWith('docs/agents/') || f.startsWith('docs/evidence/'))]

// --- 包管理与版本（原：工具链表、"不要用 npm"）---
{
  const problems = []
  for (const lock of ['package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock']) if (files.includes(lock)) problems.push(`存在 ${lock}：本仓库只用 pnpm`)
  const pkg = JSON.parse(read('package.json'))
  if (!/^pnpm@\d+\.\d+\.\d+$/.test(pkg.packageManager ?? '')) problems.push('package.json 的 packageManager 必须锁定到 pnpm 的精确版本')
  if (!/>=?\s*22/.test(pkg.engines?.node ?? '')) problems.push('package.json 的 engines.node 必须 >=22')
  if (!/^engine-strict=true$/m.test(fs.existsSync(path.join(ROOT, '.npmrc')) ? read('.npmrc') : '')) problems.push('.npmrc 必须有 engine-strict=true')
  const pom = read('gateway/forgeops-gateway/pom.xml')
  if (!/<java.version>21<\/java.version>/.test(pom) || !/maven-enforcer-plugin/.test(pom)) problems.push('pom.xml 必须 java.version=21 并用 maven-enforcer-plugin 锁定 JDK/Maven 版本')
  check('toolchain', '工具链版本由配置锁定：pnpm、Node、JDK、Maven', problems)
}

// --- 测试分层（原：单元测试是 *Test，集成测试是 *IT）---
{
  const problems = []
  const NEEDS_INFRA = /@SpringBootTest|DataSource|jdbc:|PostgreSQL|"docker"/
  const TEST_CLASS = /@(?:Test|ParameterizedTest|RepeatedTest|TestFactory|TestTemplate)\b/ // 测试辅助类（如集成测试隔离）不在此列
  for (const f of files.filter(f => f.startsWith('gateway/forgeops-gateway/src/test/java/') && f.endsWith('.java'))) {
    const src = read(f), needs = NEEDS_INFRA.test(src)
    if (f.endsWith('IT.java') && !needs) problems.push(`${f}：以 IT 结尾却不依赖外部环境，应是 *Test`)
    if (!f.endsWith('IT.java') && needs && TEST_CLASS.test(src)) problems.push(`${f}：依赖数据库或 Spring 上下文，必须以 IT 结尾交给 failsafe`)
  }
  check('test-layering', 'Gateway 测试分层：*Test 不依赖外部环境，*IT 由 failsafe 运行', problems)
}

// --- 数据库迁移（原：迁移只前向、ddl-auto validate）---
{
  const problems = []
  const dir = 'gateway/forgeops-gateway/src/main/resources/db/migration/'
  const versions = []
  for (const f of files.filter(f => f.startsWith(dir))) {
    const m = /^V(\d+)__[A-Za-z0-9_]+\.sql$/.exec(f.slice(dir.length))
    if (!m) { problems.push(`${f}：迁移必须命名为 V<n>__<描述>.sql，只前向、不降级`); continue }
    versions.push(Number(m[1]))
  }
  if (new Set(versions).size !== versions.length) problems.push('迁移版本号重复')
  if (!/ddl-auto: validate/.test(read('gateway/forgeops-gateway/src/main/resources/application.yml'))) problems.push('application.yml 必须 ddl-auto: validate，结构变更只能走迁移')
  check('migrations', '迁移只前向且命名规范；Hibernate 只校验结构', problems)
}

// --- 2.0 与 V0.1 隔离（原：v0.1-legacy 清单）---
{
  const problems = []
  const LEGACY = ['Multica', '/api/v1/', 'registry/projects', 'schemas/context-pack', 'forgeops-feedback-vue', 'forgeops-spring-boot-starter', 'ContextPack', ':18091', ':18092']
  // tracing-fastify 的头注释把 starter 作为"Spring Boot 侧的等价能力"提及，是唯一允许的引用
  const EXEMPT = new Set(['sdk/forgeops-tracing-fastify/src/index.ts:forgeops-spring-boot-starter'])
  for (const f of files.filter(inV2)) for (const needle of LEGACY) if (read(f).includes(needle) && !EXEMPT.has(`${f}:${needle}`)) problems.push(`${f}：引用了 V0.1 的 ${needle}`)
  check('v2-isolation', '2.0 源码与验证脚本不引用 V0.1 的组件、接口、路径和端口', problems)
}

// --- 术语与版本口径（原：CONTEXT.md 的"避免"列、"V0.2"已废弃）---
{
  const problems = []
  const IDENT = /QualityGate|ContextPack|TestPlan|SelfHeal|RunnerSpi|QualityGraph|EngineeringTraceId/
  for (const f of files.filter(f => inV2(f) && /\.(?:java|ts|tsx|mjs)$/.test(f))) {
    read(f).split('\n').forEach((line, i) => { if (IDENT.test(line)) problems.push(`${f}:${i + 1}：使用了已废弃的标识符（${IDENT.exec(line)[0]}）`) })
  }
  for (const f of files.filter(f => /^(?:docs\/[^/]+\.md|docs\/evidence\/.*\.md)$/.test(f) || f === 'README.md')) {
    read(f).split('\n').forEach((line, i) => { if (/V0\.2/.test(line) && !/废弃/.test(line)) problems.push(`${f}:${i + 1}：不使用"V0.2"，统一说 2.0`) })
  }
  check('terms', '术语口径：不用废弃的标识符，不把验证层叫 V0.2', problems)
}

// --- 证据与验收清单（原：实跑验证并留证、内容放在哪）---
{
  const problems = []
  const ENUM = new Set(['PASS', 'FAIL', 'SKIPPED', 'ENV_BLOCKED', 'MANUAL_PENDING'])
  const checklist = 'docs/forgeops-2.0-acceptance-checklist.md'
  read(checklist).split('\n').forEach((line, i) => {
    const cells = line.split('|').map(s => s.trim())
    if (/^(?:S|WF|REL|SEC|EDGE|AGT|DEL|VER|OPS|Q|VAL)-\d+$/.test(cells[1] ?? '') && !ENUM.has(cells.at(-2) ?? '')) problems.push(`${checklist}:${i + 1}：结果只能是五个枚举之一`)
  })
  const evidenceDir = 'docs/evidence/v2.0/'
  const index = read(`${evidenceDir}README.md`)
  for (const f of files.filter(f => f.startsWith(evidenceDir) && f.endsWith('.md') && !f.endsWith('README.md'))) {
    if (!index.includes(path.basename(f))) problems.push(`${f}：未在 ${evidenceDir}README.md 登记`)
    if (!/20\d\d-\d\d-\d\d/.test(read(f).split('\n').slice(0, 15).join('\n'))) problems.push(`${f}：前 15 行内没有执行日期`)
  }
  for (const f of AGENT_DOCS()) {
    read(f).split('\n').forEach((line, i) => {
      if (/验收完成|验收通过/.test(line) && !/不写|不宣称|不能写|才能写|之前|未签收|不得|不得写/.test(line)) problems.push(`${f}:${i + 1}：所有 P0 项 PASS、Owner 决议、独立复核关闭之前，不写验收完成`)
    })
  }
  check('evidence', '证据已登记并带日期；验收结果只用五个枚举；未签收不写验收完成', problems)
}

// --- 验证脚本契约（原：退出码表、端口说明、http_proxy 排障）---
{
  const problems = []
  const ports = {}, containers = {}
  for (const name of ['e2e', 'recovery', 'security', 'paseo-real']) {
    const f = `scripts/verify-v2-${name}.sh`
    const src = read(f)
    if (!/--noproxy/.test(src)) problems.push(`${f}：curl 必须带 --noproxy，否则设了代理的 shell 访问 127.0.0.1 会被拦截`)
    for (const code of name === 'paseo-real' ? ['0', '1', '3'] : ['0', '1', '2']) if (!new RegExp(`exit ${code}\\b`).test(src)) problems.push(`${f}：退出码契约缺少 exit ${code}`)
    if (/SKIPPED/.test(src) && !/exit 3\b/.test(src)) problems.push(`${f}：会记录 SKIPPED 的脚本必须以 3 退出`)
    for (const m of src.matchAll(/^(?:GATEWAY_PORT|RUNTIME_PORT)=(\d+)$/gm)) { if (ports[m[1]]) problems.push(`${f}：端口 ${m[1]} 已被 ${ports[m[1]]} 使用，脚本要能并行`); ports[m[1]] = f }
    for (const m of src.matchAll(/DB_PORT="\$\{FORGEOPS_VERIFY_DB_PORT:-(\d+)\}"/g)) { if (ports[m[1]]) problems.push(`${f}：端口 ${m[1]} 已被 ${ports[m[1]]} 使用，脚本要能并行`); ports[m[1]] = f }
    for (const m of src.matchAll(/DB_CONTAINER="([^"]+)"/g)) { if (containers[m[1]]) problems.push(`${f}：容器名 ${m[1]} 重复`); containers[m[1]] = f }
  }
  check('verify-scripts', '验证脚本：curl 绕过代理，退出码 0/1/2/3，端口与容器名互不冲突', problems)
}

// --- 文档链接（原：按任务阅读的路由表）---
{
  const problems = []
  const routed = files.filter(f => ['AGENTS.md', 'README.md', 'docs/adr/README.md', 'docs/evidence/v2.0/README.md'].includes(f) || f.startsWith('docs/agents/'))
  for (const f of routed) {
    for (const m of read(f).matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].split('#')[0]
      if (!target || /^[a-z]+:/i.test(target) || target.startsWith('//')) continue
      const resolved = path.normalize(path.join(path.dirname(f), decodeURIComponent(target)))
      if (!fs.existsSync(path.join(ROOT, resolved))) problems.push(`${f}：链接不存在 → ${target}`)
    }
  }
  check('doc-links', 'agent 会顺着找的文档，相对链接必须有效', problems)
}

// --- V0.1 历史材料（原：v0.1-legacy 的"现在怎么对待"）---
{
  const problems = []
  for (const f of files.filter(f => f.startsWith('legacy/') && f.endsWith('.md'))) {
    if (!/V0\.1/.test(read(f).split('\n').slice(0, 8).join('\n'))) problems.push(`${f}：legacy/ 下的文档开头 8 行内必须标明 V0.1`)
  }
  if (/legacy\//.test(read('pnpm-workspace.yaml'))) problems.push('legacy/ 不得进入 pnpm workspace')
  check('legacy-marked', 'V0.1 历史材料集中在 legacy/ 并自我标明，不进入 2.0 的构建', problems)
}

// --- 环境信息（原：没有默认秘密，环境信息只放本地）---
// 提交说明与入库文件同一口径：清理时把原值写进 commit message，只是换了个地方入库。
const PLACEHOLDER = /^(?:change-me|xxx+|your-|placeholder|redacted|example|sample|dummy|\*+$|-+$)/i
const PATTERNS = [
  ['私有地址', /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/g],
  ['ssh 登录', /\b(?:ssh|scp|sftp)\s+(?:-\S+\s+)*[a-z][\w.-]*@[\w.-]+/gi],
  ['账号@主机', /\broot@[\w.-]+|\b[a-z][\w.-]*:[^\s:@/]{3,}@[a-z0-9][\w.-]+/gi],
  ['口令字面量', /(?:password|passwd|pwd|口令|密码)(?:[（(][^）)\n]{0,12}[）)])?\s*(?:[:=：]|为|是)\s*["'`]?([^\s"'`<>$|,;)\]}]{6,})/gi],
  ['令牌形态', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b|\bglpat-[A-Za-z0-9_-]{20,}\b|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bsk-[A-Za-z0-9]{32,}\b|\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['内网域名', /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:internal|lan|local|corp|intra|home|lab)\b/gi],
]
const ALLOW = new Set(['host.docker.internal', 'example.internal', 'forgeops.local', 'verify.local', 'forgeops.internal', 'check-repo.local']) // 末项是本地补充规则的文件名
const localRulesFile = path.join(ROOT, 'scripts/check-repo.local.json') // 本地补充规则（gitignore 已排除）：{"forbidden":["内部标识或内部账号名"],"allow":["要放行的占位域名后缀"]}
let localRules = { forbidden: [], allow: [] }
let localRulesProblem = '' // 这个文件靠手工编辑；解析失败不让整个检查器崩溃，进 privacy 的结果列表
if (fs.existsSync(localRulesFile)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(localRulesFile, 'utf8'))
    if (Array.isArray(parsed.forbidden) && parsed.forbidden.every(x => typeof x === 'string')
        && Array.isArray(parsed.allow) && parsed.allow.every(x => typeof x === 'string')) localRules = parsed
    else localRulesProblem = '格式应为 {"forbidden":["…"],"allow":["…"]}，两个数组里都只能是字符串'
  } catch (broken) {
    localRulesProblem = '不是合法 JSON：' + broken.message
  }
}
const allowed = (text) => [...ALLOW, ...localRules.allow].some(a => text.endsWith(a)) // 占位域名按后缀放行
/** 扫描文本行，返回 [{ line, kind }]；不返回命中的原文。 */
const privacyHits = (lines) => {
  const hits = []
  lines.forEach((line, i) => {
    if (line.length > 2000) return
    for (const [kind, re] of PATTERNS) {
      re.lastIndex = 0
      let m
      while ((m = re.exec(line)) !== null) {
        const text = kind === '口令字面量' ? m[1] : m[0]
        const literal = kind !== '口令字面量' || (!PLACEHOLDER.test(text) && !/^(?:\$|\?|<|\{|\.{1,2}\/|\/|\\)/.test(text) && !line.includes('$(') && !/[\u3400-\u9fff]/.test(text) && !/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(text) && !/^[A-Za-z_][\w.]*\($/.test(text) && !/-$/.test(text)) // 末尾两条：变量、调用表达式（System.getenv(）不是字面量
        if (literal && !allowed(text)) hits.push({ line: i + 1, kind })
        if (m.index === re.lastIndex) re.lastIndex++
      }
    }
    for (const needle of localRules.forbidden) if (line.includes(needle)) hits.push({ line: i + 1, kind: '内部标识' })
  })
  return hits
}
{
  const problems = []
  if (localRulesProblem) problems.push(`scripts/check-repo.local.json：${localRulesProblem}`)
  const TEXT_FILE = /\.(?:md|txt|ya?ml|json|ts|tsx|js|mjs|vue|java|sql|sh|conf|example|html|css|toml|xml|properties)$/i
  const SKIP = /^(?:pnpm-lock\.yaml|examples\/demo-app\/.*\.vite\/|sdk\/forgeops-feedback-bundle\/|assets\/)/
  for (const f of files) {
    if (!TEXT_FILE.test(f) || SKIP.test(f)) continue
    for (const h of privacyHits(read(f).split('\n'))) problems.push(h.kind === '内部标识' ? `${f}:${h.line}：命中本地补充规则里的内部标识` : `${f}:${h.line}：疑似环境信息（${h.kind}）`)
  }
  if (/^环境要求\.md$/m.test(git('ls-files', '环境要求.md'))) problems.push('环境要求.md 是本地文件，不得入库')
  check('privacy', '入库文件不含环境信息：地址、登录、口令、令牌、内网域名；内部标识可用本地 check-repo.local.json 补充', problems)
}

// --- 提交标题与分支规则（原：Git 一节）---
const TYPE = /^(?:feat|fix|docs|build|chore|refactor|test|ci|perf|style)(?:\([^)]*\))?: \S+/
if (args.message) { // commit-msg 钩子：提交还不存在，检查暂存的这条说明
  const lines = read(path.relative(ROOT, path.resolve(args.message))).split('\n').filter(l => l.trim() && !l.startsWith('#'))
  const subject = lines[0]?.trim() ?? ''
  const merge = /^merge: dev → main — \S+/.test(subject) || /^Merge /.test(subject)
  if (!merge && !TYPE.test(subject)) {
    console.error(`提交标题不符合约定：${subject || '(空)'}
  <类型>(范围): 摘要    类型取 feat|fix|docs|build|chore|refactor|test|ci|perf|style
  merge: dev → main — <摘要>    从 dev 合并到 main`)
    process.exit(1)
  }
  const leaks = privacyHits(lines)
  if (leaks.length) {
    console.error(`提交说明第 ${leaks[0].line} 行疑似环境信息（${leaks[0].kind}），提交被拒绝。
  说明里只写改了什么；被清理的地址、账号、口令、内网域名只放本地 环境要求.md。`)
    process.exit(1)
  }
  process.exit(0)
}
if (args.range) {
  const problems = []
  // on-main 时范围按第一父链算：dev 的普通提交在 dev 推送时已查过标题，main 上只看新增的合并提交
  for (const row of git('log', ...(args['on-main'] ? ['--first-parent'] : []), '--format=%H%x09%P%x09%s', args.range).split('\n').filter(Boolean)) {
    const [sha, parents, subject] = row.split('\t')
    const short = sha.slice(0, 7)
    if (parents.split(' ').length > 1) {
      if (!/^merge: dev → main — \S+/.test(subject)) problems.push(`${short}：合并提交的标题应为 merge: dev → main — <摘要>`)
    } else if (args['on-main']) problems.push(`${short}：main 只接收从 dev 来的合并`)
    else if (!TYPE.test(subject)) problems.push(`${short}：提交标题应为 <类型>(范围): 摘要`)
  }
  for (const sha of git('rev-list', args.range).split('\n').filter(Boolean)) {
    for (const h of privacyHits(git('log', '-1', '--format=%B', sha).split('\n'))) problems.push(`${sha.slice(0, 7)}：提交说明第 ${h.line} 行疑似环境信息（${h.kind}）`)
  }
  check('commit-messages', '提交说明：标题为 <类型>(范围): 摘要，合并写 merge: dev → main — <摘要>；正文不含环境信息', problems)
}

// --- 根指令预算（防止把可自动化的内容再写回 AGENTS.md）---
{
  const bytes = fs.statSync(path.join(ROOT, 'AGENTS.md')).size
  check('agents-budget', '根指令不超过 1.8 KB：能自动化的规则写进本文件，不写进 AGENTS.md', bytes <= 1800 ? [] : [`AGENTS.md 现在 ${bytes} 字节`])
}

let failed = 0
for (const r of results) {
  if (r.problems.length) failed++
  console.log(`${r.problems.length ? 'FAIL' : 'PASS'}  ${r.id.padEnd(16)} ${r.title}`)
  for (const p of r.problems.slice(0, 12)) console.log(`       ${p}`)
  if (r.problems.length > 12) console.log(`       … 另有 ${r.problems.length - 12} 处`)
}
console.log(failed ? `\n${failed} 项检查未通过` : `\n全部 ${results.length} 项检查通过`)
process.exit(failed ? 1 : 0)
