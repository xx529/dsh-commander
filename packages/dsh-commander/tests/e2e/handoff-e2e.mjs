#!/usr/bin/env node
/**
 * 交接说明补投（[task-handoff]）隔离真实 Host e2e（tester，task_mxg7vdgl8f9be7）。
 *
 * 目标：验证 0.3.19 的 P2——下游已开工后上游才验收时，交接说明是否送达指挥官。
 * 覆盖：
 *  R1 可达性：set_dependencies 对 queued/running/review 下游是否放行；blocked(round1) 路径是否可行。
 *  S1 下游 running：先 dispatch 跑过一轮 → report(blocked) → set_dependencies → recoverTo running
 *     → 人 accept 上游（带 note）→ 恰好一条 [task-handoff]，含 acceptNote、状态不变、不重复派发。
 *  S2 下游 review：同路径 recoverTo review → 收 [task-handoff]。
 *  S3 acceptNote 优先 / reportSummary 兜底：上游同时有两者时只送 acceptNote；没有 note 时送 reportSummary。
 *  S4 回归：可派发后继仍收 [task-unblocked]；重复 accept 不重复投递（同材料不产生第二条）。
 *
 * 只写 tests/artifacts/handoff/e2e/**；不碰 live DSH、不改实现、不联网（stub 模型 + fake Jev）。
 * 注意：运行前需 `pnpm --filter dsh-commander build`（使用 lib/host 产物）。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../../..')
const OUT = path.join(REPO, 'tests/artifacts/handoff/e2e')
const PROBE = path.join(HERE, 'probes/m1-e2e-probe.mjs')
const checks = []
const logLines = []
const record = (line) => { logLines.push(line) }
const add = (id, ok, evidence, kind = 'check') => checks.push({ id, ok: Boolean(ok), evidence: String(evidence ?? ''), kind })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
fs.mkdirSync(OUT, { recursive: true })
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

function startFakeJev() {
  const okBody = () => ({
    model: 'fake-jev-1',
    answers: {
      workspace: { type: 'choice', choice: 'w_0', probabilities: { w_0: 0.91, w_1: 0.09 }, confidence: 0.86 },
      session: { type: 'choice', choice: 'new', probabilities: { new: 0.82, s_0: 0.18 }, confidence: 0.71 },
    },
    usage: { input_tokens: 120, output_tokens: 24 },
  })
  const server = http.createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(okBody())) })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })))
}

class Host {
  constructor(root, workspacePath) {
    this.root = root
    this.workspacePath = workspacePath
    this.child = null
    this.base = ''
    this.stdout = ''
    this.stderr = ''
  }
  get env() {
    const env = {
      ...process.env,
      DSH_COMMANDER_NATIVE_SHELL: '0',
      DSH_HOME: path.join(this.root, 'home'),
      DSH_AGENTS_HOME: path.join(this.root, 'agents'),
      COMMANDER_BOOT_LOG: 'warn',
      M1_FAKE_KEY: 'stub-key-handoff',
      COMMANDER_BOARD_MERGE_MS: '20',
    }
    for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_SESSION_ID', 'DSH_WEB_URL', 'DSH_SHELL', 'DSH_INSTALL_DIR', 'DSH_NODE_EXECUTABLE', 'DSH_USER_AGENT_SUFFIX']) delete env[key]
    return env
  }
  async setup() {
    fs.rmSync(this.root, { recursive: true, force: true })
    fs.mkdirSync(this.workspacePath, { recursive: true })
    const env = this.env
    record('$ dsh --profile handoffe2e --from-default-profile web --dump-default-config')
    try { execFileSync('dsh', ['--profile', 'handoffe2e', '--from-default-profile', 'web', '--dump-default-config'], { cwd: REPO, env, timeout: 120000, stdio: 'ignore' }) } catch { /* ignore */ }
    try {
      const which = execFileSync('bash', ['-lc', 'command -v dsh'], { encoding: 'utf8' }).trim()
      const text = fs.readFileSync(which, 'utf8')
      const match = text.match(/["']([^"']*lib\/node_modules\/@deepseek-ai\/dsh\/lib\/bin\.js)["']/)
      const dir = match ? path.dirname(path.dirname(match[1].replaceAll('$HOME', process.env.HOME))) : ''
      const chat = path.join(dir, 'node_modules/@deepseek-ai/dsh-client-ui-chat')
      if (dir && fs.existsSync(chat)) {
        const target = path.join(env.DSH_HOME, 'profiles/handoffe2e/node_modules/@deepseek-ai')
        fs.mkdirSync(target, { recursive: true })
        fs.symlinkSync(chat, path.join(target, 'dsh-client-ui-chat'))
      }
    } catch { /* ignore */ }
    record('$ dsh plugin --profile handoffe2e add file:packages/dsh-commander')
    try { execFileSync('dsh', ['plugin', '--profile', 'handoffe2e', 'add', `file:${REPO}/packages/dsh-commander`], { cwd: REPO, env, timeout: 120000, stdio: 'ignore' }) } catch { /* ignore */ }
    this.patch = path.join(this.root, 'handoff.patch.yml')
    fs.writeFileSync(this.patch, `- insert:
    - id: handoff-e2e-probe
      name: 'file://${PROBE}'
      config:
        workspacePath: '${this.workspacePath}'
        panelMode: 'thunk'
`)
  }
  async boot() {
    this.stdout = ''
    this.stderr = ''
    this.child = spawn('dsh', ['--profile', 'handoffe2e', '--patch', this.patch, '--port', '0', '--no-open'], { cwd: REPO, env: this.env, stdio: ['ignore', 'pipe', 'pipe'] })
    record('$ dsh --profile handoffe2e --patch handoff.patch.yml --port 0 --no-open')
    this.child.stdout.on('data', (chunk) => { this.stdout += chunk })
    this.child.stderr.on('data', (chunk) => { this.stderr += chunk })
    for (let i = 0; i < 300; i += 1) {
      const match = this.stdout.match(/^dsh web: (http:\/\/[^\s?]+)/m)
      if (match) { this.base = match[1].replace(/\/$/, ''); break }
      await sleep(150)
    }
    for (let i = 0; i < 300 && this.base !== ''; i += 1) {
      try { if ((await fetch(`${this.base}/commander/health`)).status === 200) return true } catch { /* retry */ }
      await sleep(150)
    }
    return false
  }
  async stop() {
    if (this.child === null || this.child.exitCode !== null) return
    this.child.kill('SIGTERM')
    for (let i = 0; i < 80; i += 1) { if (this.child.exitCode !== null) break; await sleep(100) }
    if (this.child.exitCode === null) this.child.kill('SIGKILL')
  }
  async get(pathname) { const res = await fetch(`${this.base}${pathname}`); return { status: res.status, body: await res.json().catch(() => null) } }
  async send(method, pathname, payload) { const res = await fetch(`${this.base}${pathname}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload ?? {}) }); return { status: res.status, body: await res.json().catch(() => null) } }
  async waitFor(fn, { timeoutMs = 30000, intervalMs = 200 } = {}) {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) { const value = await Promise.resolve().then(fn).catch(() => null); if (value !== null && value !== undefined && value !== false) return value; await sleep(intervalMs) }
    return null
  }
  async state() { return (await this.get('/commander/state')).body }
  async tasks() { return (await this.state())?.tasks ?? [] }
  async waitIdle(timeoutMs = 90000) {
    let stable = 0; const started = Date.now()
    while (Date.now() - started < timeoutMs) { const st = await this.state(); if (st?.commanderBusy === false) { stable += 1; if (stable >= 2) return true } else stable = 0; await sleep(300) }
    return false
  }
  async sessionEvents(sessionId) { return (await this.get(`/m1r/events?sessionId=${encodeURIComponent(sessionId)}`)).body?.events ?? [] }
}

// GET /commander/tasks/:id 的 body 是 { ok, task: <摘要>, ...详情顶层字段 }；合并成扁平对象便于断言。
const detailOf = async (host, taskId) => {
  const body = (await host.get(`/commander/tasks/${taskId}`)).body
  return body?.task ? { ...body.task, ...body } : body
}
const base64 = (value) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64')

/** 通过 stub 模型真实发起一次指挥官工具调用，并等工具结果与回合结束。 */
async function toolCall(host, name, args) {
  await host.waitIdle(60000)
  const before = host.stdout.length
  const marker = `M1E2E_TOOL:${base64({ name, args })}`
  const sent = await host.send('POST', '/commander/message', { text: `${marker} 执行 e2e 步骤`, requestId: `req_handoff_${Date.now()}_${Math.floor(Math.random() * 1e6)}` })
  const log = await host.waitFor(() => {
    const chunk = host.stdout.slice(before)
    const callIdx = chunk.lastIndexOf(`action=tool-call:${name}`)
    if (callIdx < 0) return null
    // 工具调用那一行末尾的 toolResult 是上一次工具的结果；必须等本回合第二步（结果回填）出现。
    const lineEnd = chunk.indexOf('\n', callIdx)
    if (lineEnd < 0) return null
    return chunk.slice(lineEnd + 1).includes('toolResult=') ? chunk : null
  }, { timeoutMs: 45000, intervalMs: 150 })
  await host.waitIdle(60000)
  return { sent, log: log ?? '' }
}

async function createTask(host, title, dependsOn) {
  const before = new Set((await host.tasks()).map((item) => item.id))
  const call = await toolCall(host, 'commander_task_create', {
    title,
    goal: `handoff e2e ${title}`,
    priority: 'normal',
    ...(Array.isArray(dependsOn) && dependsOn.length > 0 ? { dependsOn } : {}),
  })
  const task = await host.waitFor(async () => (await host.tasks()).find((item) => !before.has(item.id) && item.title === title) ?? null, { timeoutMs: 20000 })
  if (task === null) throw new Error(`create task ${title} failed; tool log: ${call.log.slice(-500)}`)
  add(`创建任务 ${title}`, true, `id=${task.id} status=${task.status}${Array.isArray(dependsOn) && dependsOn.length > 0 ? ` dependsOn=${dependsOn.join(',')}` : ''}`)
  return task
}

async function dispatchNew(host, taskId, wsId) {
  await host.waitIdle()
  await host.send('POST', '/commander/message', { text: `M1E2E_DISPATCH:${taskId} 请派发`, requestId: `req_handoff_dispatch_${Date.now()}` })
  const pending = await host.waitFor(async () => {
    const p = (await host.state())?.pendingDispatch ?? null
    return p !== null && String(p.taskId) === String(taskId) ? p : null
  }, { timeoutMs: 60000 })
  if (pending === null) throw new Error(`dispatch ${taskId} produced no confirmation card`)
  await host.waitIdle()
  await host.send('POST', '/commander/message', { text: `M1E2E_CONFIRM:${taskId}:${pending.decisionId}:${wsId}:new 确认`, requestId: `req_handoff_confirm_${Date.now()}` })
  await sleep(500)
  await host.waitIdle(60000)
  return pending
}

/** 等工作会话回合结束、任务自动进入 review+reportPending（保证 report 的 seq 窗口有事件）。 */
async function waitAutoReview(host, taskId) {
  let last = null
  const detail = await host.waitFor(async () => {
    last = await detailOf(host, taskId)
    return last?.status === 'review' ? last : null
  }, { timeoutMs: 60000 })
  if (detail === null) throw new Error(`task ${taskId} did not reach review after dispatch; last=${JSON.stringify(last)?.slice(0, 600)}`)
  return detail
}

async function reportTask(host, taskId, { outcome, summary, acceptance }) {
  const detail = await detailOf(host, taskId)
  if (!detail?.primarySessionId) throw new Error(`task ${taskId} has no primarySessionId for report`)
  const call = await toolCall(host, 'commander_task_report', {
    taskId,
    sessionId: detail.primarySessionId,
    seqFrom: 0,
    seqTo: 4,
    outcome,
    acceptance: acceptance ?? [],
    summary,
  })
  const after = await host.waitFor(async () => {
    const d = await detailOf(host, taskId)
    return d?.status !== 'running' && d?.status !== 'review' ? d : d?.status === 'review' && d?.reportPending === undefined ? d : null
  }, { timeoutMs: 20000 })
  if (call.log.includes('Rejected:')) throw new Error(`report ${taskId} rejected: ${call.log.slice(-600)}`)
  return after ?? (await detailOf(host, taskId))
}

async function updateTask(host, taskId, action, extra) {
  const detail = await detailOf(host, taskId)
  const call = await toolCall(host, 'commander_task_update', { taskId, expectedRevision: detail.version, action, ...extra })
  return { ...call, detail: await detailOf(host, taskId) }
}

// 注意：一次上下文注入在会话日志里会同时出现 agent/inbox/spliced 与 user/message（同一 message id）；
// 只数 user/message，避免把一次注入算成两条。
const detailInjectionTexts = async (host, commanderSid, marker) => (await host.sessionEvents(commanderSid))
  .filter((event) => event?.type === 'user/message')
  .map((event) => String(event?.text ?? ''))
  .filter((text) => text.includes(marker))

const summarizeInjection = (text) => {
  const match = text.match(/\[(?:task-handoff|task-unblocked)\][^"\r\n]*/)
  return match?.[0]?.slice(0, 240) ?? text.slice(0, 240)
}

let fakeJev = null
const root = path.join(OUT, 'host')
const wsPath = path.join(root, 'ws')
const host = new Host(root, wsPath)

try {
  fakeJev = await startFakeJev()
  await host.setup()
  const booted = await host.boot()
  add('隔离真实 Host boot', booted, booted ? `base=${host.base}` : host.stderr.slice(-400))
  if (!booted) throw new Error('host did not boot')

  const health = await host.get('/commander/health')
  writeJson(path.join(OUT, '01-health.json'), health)
  const diag = await host.waitFor(async () => { const d = (await host.get('/m1e2e/diag')).body; return (d?.workspaces ?? []).length >= 1 ? d : null }, { timeoutMs: 15000 })
  const wsId = (diag?.workspaces ?? [])[0]?.id ?? ''
  add('probe 工作区就绪', wsId !== '', `wsId=${wsId}`)
  await host.send('PUT', '/commander/workspaces', { workspaces: [{ id: wsId, allowed: true, summary: 'handoff e2e ws', policy: 'inherit' }] })
  await host.send('PUT', '/commander/config', {
    commander: { model: { provider: 'probe-stub', model: 'stub-1' } },
    jev: { endpoint: `http://127.0.0.1:${fakeJev.port}/v1/systemone`, model: 'fake-jev', apiKeyEnv: 'M1_FAKE_KEY', timeoutMs: 3000 },
  })
  const bind = await host.send('POST', '/commander/binding', { mode: 'new', workspaceId: wsId })
  const commanderSid = bind.body?.binding?.sessionId ?? ''
  add('绑定指挥官会话', bind.status === 200 && commanderSid !== '', `sid=${commanderSid}`)
  if (commanderSid === '') throw new Error('binding failed')

  // ================================================================ R1 可达性 / 构造路径
  const A = await createTask(host, 'HANDOFF-A')
  await dispatchNew(host, A.id, wsId)
  await waitAutoReview(host, A.id)
  await reportTask(host, A.id, {
    outcome: 'delivered',
    summary: 'HANDOFF-REPORT-A',
    acceptance: [{ text: 'A 交付完成', evidence: 'tests/artifacts/handoff/e2e', derivedFromSeq: 0 }],
  })
  const aReview = await detailOf(host, A.id)
  writeJson(path.join(OUT, '10-upstream-A-review.json'), aReview)
  add('上游 A 处于 review 且已有 reportSummary（尚无 acceptNote）', aReview?.status === 'review' && aReview?.reportSummary?.text === 'HANDOFF-REPORT-A' && aReview?.acceptNote === undefined, `status=${aReview?.status} reportSummary=${aReview?.reportSummary?.text ?? ''} acceptNote=${aReview?.acceptNote?.text ?? 'none'}`)

  // 下游 B：先真实跑过一轮（dispatch → 自动 review），再 report(blocked) 回 blocked。
  const B = await createTask(host, 'HANDOFF-B')
  await dispatchNew(host, B.id, wsId)
  await waitAutoReview(host, B.id)
  await reportTask(host, B.id, { outcome: 'blocked', summary: 'B 会话已跑过一轮，等待上游' })
  const bBlocked = await detailOf(host, B.id)
  writeJson(path.join(OUT, '11-downstream-B-blocked.json'), bBlocked)
  add('下游 B 已真实开工过（primarySessionId 非空）且现在 blocked', bBlocked?.status === 'blocked' && typeof bBlocked?.primarySessionId === 'string' && bBlocked.primarySessionId !== '', `status=${bBlocked?.status} session=${bBlocked?.primarySessionId ?? ''}`)
  const bSessionBeforeAccept = bBlocked?.primarySessionId ?? ''
  const bDispatchCountBefore = Array.isArray(bBlocked?.dispatches) ? bBlocked.dispatches.length : 0

  // 给 blocked(round1) 的下游补依赖：允许；给 running/review 补依赖：不允许。
  const setDepsBlocked = await updateTask(host, B.id, 'set_dependencies', { dependsOn: [A.id] })
  const bAfterDeps = setDepsBlocked.detail
  writeJson(path.join(OUT, '15-set-dependencies-blocked.json'), { log: setDepsBlocked.log.slice(-1600), detail: bAfterDeps })
  add('blocked(round1) 下游可以补依赖（唯一可行的补依赖入口）', Array.isArray(bAfterDeps?.dependsOn) && bAfterDeps.dependsOn.includes(A.id), `dependsOn=${JSON.stringify(bAfterDeps?.dependsOn ?? [])}`)
  const recoverB = await updateTask(host, B.id, 'recover', { recoverTo: 'running' })
  add('recoverTo running：下游 B 以已开工状态回到 running（保留 primarySessionId）', recoverB.detail?.status === 'running' && recoverB.detail?.primarySessionId === bSessionBeforeAccept, `status=${recoverB.detail?.status} session=${recoverB.detail?.primarySessionId ?? ''}`)

  const setDepsRunning = await updateTask(host, B.id, 'set_dependencies', { dependsOn: [] })
  const bAfterRunningAttempt = setDepsRunning.detail
  const runningRejected = /Rejected: invalid_status[^"\r\n]*set_dependencies is only allowed in draft\/proposed\/blocked\(round 1\), current running/.test(setDepsRunning.log)
  writeJson(path.join(OUT, '12-set-dependencies-running.json'), { log: setDepsRunning.log.slice(-1200), detail: bAfterRunningAttempt })
  add('set_dependencies 对 running 下游被拒绝（invalid_status），依赖未变', runningRejected && Array.isArray(bAfterRunningAttempt?.dependsOn) && bAfterRunningAttempt.dependsOn.includes(A.id), setDepsRunning.log.match(/Rejected:[^"\r\n]*/)?.[0] ?? setDepsRunning.log.slice(-200))

  // 下游 D：跑过一轮 → report(blocked, 带验收) → 补依赖 → recoverTo review（review 需要 acceptance）。
  const D = await createTask(host, 'HANDOFF-D')
  await dispatchNew(host, D.id, wsId)
  await waitAutoReview(host, D.id)
  await reportTask(host, D.id, {
    outcome: 'blocked',
    summary: 'D 会话已跑过一轮，等待上游',
    acceptance: [{ text: 'D 第一轮产出', evidence: 'tests/artifacts/handoff/e2e', derivedFromSeq: 0 }],
  })
  const dBlocked = await detailOf(host, D.id)
  const setDepsDBlocked = await updateTask(host, D.id, 'set_dependencies', { dependsOn: [A.id] })
  add('blocked(round1) 的 D 也可以补依赖', Array.isArray(setDepsDBlocked.detail?.dependsOn) && setDepsDBlocked.detail.dependsOn.includes(A.id), `dependsOn=${JSON.stringify(setDepsDBlocked.detail?.dependsOn ?? [])}`)
  const recoverD = await updateTask(host, D.id, 'recover', { recoverTo: 'review' })
  writeJson(path.join(OUT, '13-downstream-D-review.json'), recoverD.detail)
  add('recoverTo review：下游 D 处于 review 且有未满足依赖', recoverD.detail?.status === 'review' && Array.isArray(recoverD.detail?.dependsOn) && recoverD.detail.dependsOn.includes(A.id), `status=${recoverD.detail?.status} dependsOn=${JSON.stringify(recoverD.detail?.dependsOn ?? [])}`)
  add('D report(blocked) 带验收项（review 恢复要求 acceptance≥1）', Array.isArray(dBlocked?.acceptance) && dBlocked.acceptance.length >= 1, `acceptance=${dBlocked?.acceptance?.length ?? 0}`)

  const reviewSetDeps = await updateTask(host, D.id, 'set_dependencies', { dependsOn: [A.id] })
  writeJson(path.join(OUT, '16-set-dependencies-review.json'), { log: reviewSetDeps.log.slice(-1600), detail: reviewSetDeps.detail })
  add('set_dependencies 对 review 下游被拒绝（invalid_status）', /Rejected: invalid_status[^"\r\n]*set_dependencies is only allowed in draft\/proposed\/blocked\(round 1\), current review/.test(reviewSetDeps.log), reviewSetDeps.log.match(/Rejected:[^"\r\n]*/)?.[0] ?? reviewSetDeps.log.slice(-200))

  // 可派发后继 C（A 未 done 时只是 draft，不算 ready；A accept 后应收到 [task-unblocked]）。
  const C = await createTask(host, 'HANDOFF-C', [A.id])
  writeJson(path.join(OUT, '14-ready-dependent-C.json'), C)

  // ================================================================ S1/S2/S4 accept：running/review/ready 三类投递
  const pendingBeforeAccept = (await host.state())?.pendingDispatch ?? null
  const acceptedA = await host.send('POST', `/commander/tasks/${A.id}/accept`, { note: 'HANDOFF-NOTE-A', requestId: 'req_handoff_accept_a' })
  writeJson(path.join(OUT, '20-accept-A-response.json'), acceptedA)
  add('人 accept 上游 A（带交接说明）成功', acceptedA.status === 200 && acceptedA.body?.task?.status === 'done' && acceptedA.body?.task?.acceptNote?.text === 'HANDOFF-NOTE-A', `http=${acceptedA.status} status=${acceptedA.body?.task?.status} note=${acceptedA.body?.task?.acceptNote?.text ?? ''}`)

  const handoffs = await host.waitFor(async () => {
    const list = await detailInjectionTexts(host, commanderSid, '[task-handoff]')
    return list.length >= 2 ? list : null
  }, { timeoutMs: 20000 })
  const unblockedList = await host.waitFor(async () => {
    const list = await detailInjectionTexts(host, commanderSid, '[task-unblocked]')
    return list.length >= 1 ? list : null
  }, { timeoutMs: 20000 })
  await sleep(800)
  const allHandoffs = await detailInjectionTexts(host, commanderSid, '[task-handoff]')
  const allUnblocked = await detailInjectionTexts(host, commanderSid, '[task-unblocked]')
  writeJson(path.join(OUT, '21-injections-after-accept.json'), {
    handoffs: allHandoffs.map(summarizeInjection),
    unblocked: allUnblocked.map(summarizeInjection),
  })
  writeJson(path.join(OUT, '21-injections-raw.json'), { handoffs: allHandoffs, unblocked: allUnblocked })

  const bHandoff = allHandoffs.find((text) => text.includes(`task-handoff] taskId=${B.id}`) || text.includes(B.id))
  const dHandoff = allHandoffs.find((text) => text.includes(D.id))
  const cUnblocked = allUnblocked.find((text) => text.includes(C.id))
  add('S1 running 下游 B 收到一条 [task-handoff]（含 acceptNote，source.kind=commander-task-handoff）', bHandoff !== undefined && bHandoff.includes('HANDOFF-NOTE-A') && bHandoff.includes('status=running') && bHandoff.includes('commander-task-handoff'), summarizeInjection(bHandoff ?? ''))
  add('S2 review 下游 D 收到一条 [task-handoff]（含 acceptNote）', dHandoff !== undefined && dHandoff.includes('HANDOFF-NOTE-A') && dHandoff.includes('status=review') && dHandoff.includes('commander-task-handoff'), summarizeInjection(dHandoff ?? ''))
  add('S3 acceptNote 优先：A 同时有 reportSummary 时只送 acceptNote', bHandoff !== undefined && !bHandoff.includes('HANDOFF-REPORT-A'), bHandoff?.includes('HANDOFF-REPORT-A') === true ? 'leaked reportSummary' : 'acceptNote only')
  add('S4 可派发后继 C 仍收到 [task-unblocked]（含 acceptNote，source.kind=commander-task-unblocked）', cUnblocked !== undefined && cUnblocked.includes('HANDOFF-NOTE-A') && cUnblocked.includes('commander-task-unblocked'), summarizeInjection(cUnblocked ?? ''))
  add('S4 [task-unblocked] 只投一条（C 一个可派发后继）', allUnblocked.length === 1, `count=${allUnblocked.length}`)

  const bAfterAccept = await detailOf(host, B.id)
  const dAfterAccept = await detailOf(host, D.id)
  const cAfterAccept = await detailOf(host, C.id)
  writeJson(path.join(OUT, '22-downstreams-after-accept.json'), { B: bAfterAccept, D: dAfterAccept, C: cAfterAccept })
  add('S1 下游 B 状态不变（running）、未被重新派发', bAfterAccept?.status === 'running' && bAfterAccept?.primarySessionId === bSessionBeforeAccept && (Array.isArray(bAfterAccept?.dispatches) ? bAfterAccept.dispatches.length : 0) === bDispatchCountBefore, `status=${bAfterAccept?.status} sessionSame=${bAfterAccept?.primarySessionId === bSessionBeforeAccept} dispatches=${bAfterAccept?.dispatches?.length ?? 0}`)
  add('S2 下游 D 状态不变（review）', dAfterAccept?.status === 'review', `status=${dAfterAccept?.status}`)
  add('S4 下游 C 仍 draft，且只收到一条 [task-unblocked]', cAfterAccept?.status === 'draft' && allUnblocked.filter((text) => text.includes(C.id)).length === 1, `status=${cAfterAccept?.status} unblockedForC=${allUnblocked.filter((text) => text.includes(C.id)).length}`)
  add('accept 前没有未决确认卡，[task-handoff] 未被单卡门控阻塞', pendingBeforeAccept === null, JSON.stringify(pendingBeforeAccept))

  // 同材料再次触发（真实 API 路径：重复 accept 不再进入 notifier）。直接 afterHandoff 二次调用的去重见 unit/notifications。
  const duplicateA = await host.send('POST', `/commander/tasks/${A.id}/accept`, {})
  await sleep(1200)
  const afterDuplicateHandoffs = await detailInjectionTexts(host, commanderSid, '[task-handoff]')
  const afterDuplicateUnblocked = await detailInjectionTexts(host, commanderSid, '[task-unblocked]')
  writeJson(path.join(OUT, '23-duplicate-accept.json'), { duplicate: duplicateA.body, handoffs: afterDuplicateHandoffs.length, unblocked: afterDuplicateUnblocked.length })
  add('重复 accept 幂等（duplicate=true）', duplicateA.status === 200 && duplicateA.body?.duplicate === true, `http=${duplicateA.status} duplicate=${duplicateA.body?.duplicate}`)
  add('同材料再次触发不产生第二条 [task-handoff]/[task-unblocked]', afterDuplicateHandoffs.length === allHandoffs.length && afterDuplicateUnblocked.length === allUnblocked.length, `handoff ${allHandoffs.length}->${afterDuplicateHandoffs.length} unblocked ${allUnblocked.length}->${afterDuplicateUnblocked.length}`)

  // ================================================================ S3b reportSummary 兜底
  const A2 = await createTask(host, 'HANDOFF-A2')
  await dispatchNew(host, A2.id, wsId)
  await waitAutoReview(host, A2.id)
  await reportTask(host, A2.id, {
    outcome: 'delivered',
    summary: 'HANDOFF-REPORT-A2',
    acceptance: [{ text: 'A2 交付完成', evidence: 'tests/artifacts/handoff/e2e', derivedFromSeq: 0 }],
  })
  const B2 = await createTask(host, 'HANDOFF-B2')
  await dispatchNew(host, B2.id, wsId)
  await waitAutoReview(host, B2.id)
  await reportTask(host, B2.id, { outcome: 'blocked', summary: 'B2 会话已跑过一轮，等待上游' })
  const setDepsB2 = await updateTask(host, B2.id, 'set_dependencies', { dependsOn: [A2.id] })
  const recoverB2 = await updateTask(host, B2.id, 'recover', { recoverTo: 'running' })
  add('兜底场景：B2 补依赖并回到 running', Array.isArray(setDepsB2.detail?.dependsOn) && setDepsB2.detail.dependsOn.includes(A2.id) && recoverB2.detail?.status === 'running', `dependsOn=${JSON.stringify(recoverB2.detail?.dependsOn ?? [])} status=${recoverB2.detail?.status}`)

  const acceptedA2 = await host.send('POST', `/commander/tasks/${A2.id}/accept`, { requestId: 'req_handoff_accept_a2' })
  const a2Detail = await detailOf(host, A2.id)
  writeJson(path.join(OUT, '31-accept-A2.json'), { response: acceptedA2, detail: a2Detail })
  add('兜底场景：人 accept A2 且不写 acceptNote', acceptedA2.status === 200 && a2Detail?.acceptNote === undefined && a2Detail?.reportSummary?.text === 'HANDOFF-REPORT-A2', `http=${acceptedA2.status} acceptNote=${a2Detail?.acceptNote?.text ?? 'none'} reportSummary=${a2Detail?.reportSummary?.text ?? 'none'}`)
  const b2Handoff = await host.waitFor(async () => {
    const list = await detailInjectionTexts(host, commanderSid, '[task-handoff]')
    return list.find((text) => text.includes(B2.id) && text.includes('HANDOFF-REPORT-A2')) ?? null
  }, { timeoutMs: 20000 })
  writeJson(path.join(OUT, '30-report-summary-fallback.json'), { injection: b2Handoff === null ? null : summarizeInjection(b2Handoff), raw: b2Handoff, detail: await detailOf(host, B2.id) })
  // F1（2026-12-09 修复）：accept 无 note、上游已 done 时，报告兜底文案必须写「人验收未留说明」，
  // 不能再写「报告先到，尚未验收」（与 A2 已 done 的事实冲突）。
  add('F1 兜底文案：上游已 done →「人验收未留说明，沿用报告结论」', b2Handoff !== null && b2Handoff.includes('人验收未留说明') && b2Handoff.includes('HANDOFF-REPORT-A2') && !b2Handoff.includes('验收时留下的交接说明'), summarizeInjection(b2Handoff ?? ''))
  add('F1 兜底文案不再出现「报告先到，尚未验收」', !(b2Handoff !== null && b2Handoff.includes('尚未验收')), `labelHasNotAccepted=${b2Handoff !== null && b2Handoff.includes('尚未验收')}`)
  const b2After = await detailOf(host, B2.id)
  add('兜底场景下游 B2 状态不变（running）', b2After?.status === 'running', `status=${b2After?.status}`)
  const duplicateA2 = await host.send('POST', `/commander/tasks/${A2.id}/accept`, {})
  await sleep(1000)
  const handoffsAfterA2Duplicate = await detailInjectionTexts(host, commanderSid, '[task-handoff]')
  add('兜底场景重复 accept 也不产生第二条', duplicateA2.body?.duplicate === true && handoffsAfterA2Duplicate.filter((text) => text.includes(B2.id)).length === 1, `duplicate=${duplicateA2.body?.duplicate} b2HandoffCount=${handoffsAfterA2Duplicate.filter((text) => text.includes(B2.id)).length}`)

  // ================================================================ 依赖两档（done/report）真实 Host
  const E = await createTask(host, 'GATE-E')
  await dispatchNew(host, E.id, wsId)
  await waitAutoReview(host, E.id)
  await reportTask(host, E.id, {
    outcome: 'delivered',
    summary: 'GATE-REPORT-E',
    acceptance: [{ text: 'E 交付完成', evidence: 'tests/artifacts/handoff/e2e', derivedFromSeq: 0 }],
  })
  const eReview = await detailOf(host, E.id)
  add('GATE：上游 E 报告 delivered（review，reportPending 已清、summary 已写）', eReview?.status === 'review' && eReview?.reportSummary?.text === 'GATE-REPORT-E' && eReview?.reportPending === undefined, `status=${eReview?.status} summary=${eReview?.reportSummary?.text ?? 'none'} pending=${eReview?.reportPending === undefined ? 'none' : 'yes'}`)

  const F = await createTask(host, 'GATE-F', [E.id])
  const fBefore = await detailOf(host, F.id)
  add('GATE：新边缺省 done，F 未就绪', Array.isArray(fBefore?.dependsOn) && fBefore.dependsOn.includes(E.id) && fBefore?.unlock === undefined && fBefore?.ready === false, `dependsOn=${JSON.stringify(fBefore?.dependsOn ?? [])} unlock=${JSON.stringify(fBefore?.unlock ?? null)} ready=${String(fBefore?.ready)}`)

  const widen = await host.send('POST', `/commander/tasks/${F.id}/dependencies/${E.id}/unlock`, { unlock: 'report', expectedRevision: fBefore.version })
  const fWide = await detailOf(host, F.id)
  const fWideView = (await host.tasks()).find((item) => item.id === F.id)
  writeJson(path.join(OUT, '40-gate-widen.json'), { response: widen, detail: fWide, view: fWideView })
  add('GATE：人改档位 200 + unlock=report + timeline gate（actor=user）', widen.status === 200 && fWideView?.unlock?.[E.id] === 'report' && Array.isArray(fWide?.timeline) && fWide.timeline.some((item) => item.type === 'gate' && item.actor === 'user'), `http=${widen.status} unlock=${JSON.stringify(fWideView?.unlock ?? null)} gate=${String((fWide?.timeline ?? []).filter((item) => item.type === 'gate').length)}`)

  const fView = (await host.tasks()).find((item) => item.id === F.id)
  add('GATE：TaskView 暴露 dependencyEdges=report-ready、gatingWaitingFor 空、ready=true', fView?.dependencyEdges?.[0]?.mode === 'report' && fView?.dependencyEdges?.[0]?.state === 'report-ready' && (fView?.gatingWaitingFor ?? []).length === 0 && fView?.ready === true, `edges=${JSON.stringify(fView?.dependencyEdges ?? [])} gatingWaitingFor=${JSON.stringify(fView?.gatingWaitingFor ?? [])} ready=${String(fView?.ready)}`)

  const gateUnblocked = await host.waitFor(async () => {
    const list = await detailInjectionTexts(host, commanderSid, '[task-unblocked]')
    return list.find((text) => text.includes(F.id) && text.includes('报告档')) ?? null
  }, { timeoutMs: 20000 })
  writeJson(path.join(OUT, '41-gate-unblocked.json'), { injection: gateUnblocked === null ? null : summarizeInjection(gateUnblocked), raw: gateUnblocked })
  add('GATE：report 到达后放宽即投 [task-unblocked]（注明报告档）', gateUnblocked !== null, summarizeInjection(gateUnblocked ?? ''))

  const fBeforeTighten = await detailOf(host, F.id)
  const tighten = await host.send('POST', `/commander/tasks/${F.id}/dependencies/${E.id}/unlock`, { unlock: 'done', expectedRevision: fBeforeTighten.version })
  const fTight = (await host.tasks()).find((item) => item.id === F.id)
  writeJson(path.join(OUT, '42-gate-tighten.json'), { response: tighten, view: fTight })
  add('GATE：收紧响应 200', tighten.status === 200, `http=${tighten.status}`)
  add('GATE：收紧回 done 立即生效（等待验收、不再 ready）', tighten.status === 200 && fTight?.dependencyEdges?.[0]?.mode === 'done' && fTight?.dependencyEdges?.[0]?.state === 'waiting-accept' && fTight?.ready !== true, `http=${tighten.status} edge=${JSON.stringify(fTight?.dependencyEdges?.[0] ?? null)} ready=${String(fTight?.ready)}`)

  const fBeforeReset = await detailOf(host, F.id)
  const reset = await host.send('POST', `/commander/tasks/${F.id}/dependencies/${E.id}/unlock`, { unlock: 'done', reset: true, expectedRevision: fBeforeReset.version })
  const fReset = await detailOf(host, F.id)
  const fResetView = (await host.tasks()).find((item) => item.id === F.id)
  writeJson(path.join(OUT, '43-gate-reset.json'), { response: reset, detail: fReset, view: fResetView })
  add('GATE：reset 恢复默认（unlock 键删除、gate 审计继续追加）', reset.status === 200 && fResetView?.unlock?.[E.id] === undefined && (fReset?.timeline ?? []).filter((item) => item.type === 'gate').length >= 2, `http=${reset.status} unlock=${JSON.stringify(fResetView?.unlock ?? null)} gate=${String((fReset?.timeline ?? []).filter((item) => item.type === 'gate').length)}`)

  const invalidDep = await host.send('POST', `/commander/tasks/${F.id}/dependencies/${A.id}/unlock`, { unlock: 'report' })
  add('GATE：非 dependsOn 的边被拒绝（400）', invalidDep.status === 400, `http=${invalidDep.status} body=${JSON.stringify(invalidDep.body)?.slice(0, 160)}`)

  add('隔离 Host 未出现运行时错误', !/Unhandled|TypeError|ReferenceError/.test(host.stderr), host.stderr.slice(-300) || 'clean')
} catch (error) {
  record(`## FATAL ${String(error?.stack ?? error)}`)
  add('e2e 执行异常', false, String(error?.message ?? error).slice(0, 400))
} finally {
  try { fakeJev?.server?.close?.() } catch { /* ignore */ }
  try { await host.stop() } catch { /* ignore */ }
}

const counted = checks.filter((check) => check.kind !== 'info')
const failed = counted.filter((check) => !check.ok)
const summary = {
  generatedAt: new Date().toISOString(),
  task: 'task_mxg7vdgl8f9be7',
  checks,
  summary: { total: counted.length, pass: counted.length - failed.length, fail: failed.length, info: checks.length - counted.length },
}
fs.writeFileSync(path.join(OUT, 'summary.json'), `${JSON.stringify(summary, undefined, 2)}\n`)
fs.writeFileSync(path.join(OUT, 'commands.log'), `${logLines.join('\n')}\n`)
fs.writeFileSync(path.join(OUT, 'host.stdout.log'), host.stdout)
fs.writeFileSync(path.join(OUT, 'host.stderr.log'), host.stderr)
console.log(`[task-handoff] e2e（证据：tests/artifacts/handoff/e2e）`)
for (const check of checks) console.log(`  ${check.kind === 'info' ? (check.ok ? 'INFO' : 'FINDING') : check.ok ? 'PASS' : 'FAIL'} ${check.id} —— ${check.evidence}`)
console.log(`\n汇总：${counted.length - failed.length}/${counted.length} PASS，${failed.length} FAIL，${checks.length - counted.length} INFO`)
process.exit(failed.length === 0 ? 0 : 1)
