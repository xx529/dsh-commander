#!/usr/bin/env node
/**
 * 工作会话停止后的指挥官注入 · 隔离真实 Host 对照（task_mxj338po1c345a 第 1 轮）。
 *
 * 目的：在**隔离 profile + 真实 Host + stub 模型**里复现「工作会话已停止、任务仍 running」
 * （turn/end 未送达的断链），让 session-reconcile 补 review + reportPending，并验证指挥官
 * 收到一条 `[task-session-stopped]`（source.kind=commander-task-session-stopped，带 previewTitle）。
 *
 * 场景构造（不改生产语义）：
 *  1) 派发任务 → 工作会话回合结束自动 review（待报）；
 *  2) 指挥官 report(outcome=blocked) → 机器 block（report_blocked）并停止工作会话；
 *  3) 指挥官 recover(recoverTo=running) → 机器 block 保留「只改状态」语义，任务回到 running，
 *     但会话已 idle/已停 —— 正是「running 但会话不在跑回合」的死角；
 *  4) 真实停止会话：probe 路由调用 workspaceRegistry.archiveSession(stopActivity:true)（用户归档/停止会话）；
 *  5) 若 Host 内没有自动对账，则重启 Host 触发 startup 对账（覆盖宿主重启/会话消失）。
 *
 * 回归：
 *  - 停止前指挥官会话没有该注入；停止后恰好 1 条；
 *  - 再重启一次 Host，任务已 review，不再重复注入；
 *  - 第二张卡走看板「暂停」（human pause）从 running → blocked，不触发该注入。
 *
 * 只写 tests/artifacts/session-stopped/**，不触碰 live。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../../..')
const OUT = path.join(REPO, 'tests/artifacts/session-stopped/e2e')
const PROBE = path.join(HERE, 'probes/m1-e2e-probe.mjs')
fs.mkdirSync(OUT, { recursive: true })

const checks = []
const logLines = []
const add = (id, ok, evidence, kind = 'check') => {
  checks.push({ id, ok: Boolean(ok), evidence: String(evidence ?? ''), kind })
  logLines.push(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let requestSeq = 0
const reqId = (prefix) => `${prefix}_${Date.now()}_${(requestSeq += 1)}`
const writeJson = (name, value) => fs.writeFileSync(path.join(OUT, name), `${JSON.stringify(value, null, 2)}\n`)
const writeText = (name, text) => fs.writeFileSync(path.join(OUT, name), text)

function startFakeJev() {
  const server = http.createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ model: 'fake-jev-1', answers: { workspace: { type: 'choice', choice: 'w_0', probabilities: { w_0: 0.9 }, confidence: 0.9 }, session: { type: 'choice', choice: 'new', probabilities: { new: 0.9 }, confidence: 0.9 } }, usage: { input_tokens: 10, output_tokens: 5 } }))
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })))
}

const b64 = (value) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64')
const toolMessage = (name, args, note = '') => `M1E2E_TOOL:${b64({ name, args })}${note === '' ? '' : ` ${note}`}`

class Host {
  constructor(root, workspacePath) {
    this.root = root
    this.workspacePath = workspacePath
    this.child = null
    this.base = ''
    this.stdout = ''
    this.stderr = ''
    this.patch = path.join(this.root, 'session-stopped.patch.yml')
  }
  get env() {
    const env = {
      ...process.env,
      DSH_COMMANDER_NATIVE_SHELL: '0',
      DSH_HOME: path.join(this.root, 'home'),
      DSH_AGENTS_HOME: path.join(this.root, 'agents'),
      COMMANDER_BOOT_LOG: 'warn',
      M1_FAKE_KEY: 'stub-key-session-stopped',
      COMMANDER_BOARD_MERGE_MS: '20',
    }
    for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_SESSION_ID', 'DSH_WEB_URL', 'DSH_SHELL', 'DSH_INSTALL_DIR', 'DSH_NODE_EXECUTABLE', 'DSH_USER_AGENT_SUFFIX']) delete env[key]
    return env
  }
  async setup() {
    fs.rmSync(this.root, { recursive: true, force: true })
    fs.mkdirSync(this.workspacePath, { recursive: true })
    const env = this.env
    try { execFileSync('dsh', ['--profile', 'session-stopped-e2e', '--from-default-profile', 'web', '--dump-default-config'], { cwd: REPO, env, timeout: 180000, stdio: 'ignore' }) } catch { /* ignore */ }
    try { execFileSync('dsh', ['plugin', '--profile', 'session-stopped-e2e', 'add', `file:${REPO}/packages/dsh-commander`], { cwd: REPO, env, timeout: 180000, stdio: 'ignore' }) } catch { /* ignore */ }
    fs.writeFileSync(this.patch, `- insert:
    - id: session-stopped-e2e-probe
      name: 'file://${PROBE}'
      config:
        workspacePath: '${this.workspacePath}'
        panelMode: 'thunk'
`)
  }
  async boot(label = 'boot') {
    this.stdout = ''
    this.stderr = ''
    this.child = spawn('dsh', ['--profile', 'session-stopped-e2e', '--patch', this.patch, '--port', '0', '--no-open'], { cwd: REPO, env: this.env, stdio: ['ignore', 'pipe', 'pipe'] })
    fs.writeFileSync(path.join(OUT, `${label}.out`), '')
    fs.writeFileSync(path.join(OUT, `${label}.err`), '')
    this.child.stdout.on('data', (chunk) => { this.stdout += chunk; fs.appendFileSync(path.join(OUT, `${label}.out`), chunk) })
    this.child.stderr.on('data', (chunk) => { this.stderr += chunk; fs.appendFileSync(path.join(OUT, `${label}.err`), chunk) })
    this.base = ''
    for (let i = 0; i < 400; i += 1) {
      const match = this.stdout.match(/^dsh web: (http:\/\/[^\s?]+)/m)
      if (match) { this.base = match[1].replace(/\/$/, ''); break }
      await sleep(150)
    }
    for (let i = 0; i < 400 && this.base !== ''; i += 1) {
      try { if ((await fetch(`${this.base}/commander/health`)).status === 200) return true } catch { /* retry */ }
      await sleep(150)
    }
    return false
  }
  async stop() {
    if (this.child === null || this.child.exitCode !== null) return
    this.child.kill('SIGTERM')
    for (let i = 0; i < 100; i += 1) { if (this.child.exitCode !== null) break; await sleep(100) }
    if (this.child.exitCode === null) this.child.kill('SIGKILL')
    this.child = null
  }
  async get(pathname) { const res = await fetch(`${this.base}${pathname}`); return { status: res.status, body: await res.json().catch(() => null) } }
  async post(pathname, payload) {
    const res = await fetch(`${this.base}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload ?? {}) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  async send(method, pathname, payload) {
    const res = await fetch(`${this.base}${pathname}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload ?? {}) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  async waitFor(fn, { timeoutMs = 30000, intervalMs = 250 } = {}) {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) { const value = await fn().catch(() => null); if (value !== null && value !== undefined && value !== false) return value; await sleep(intervalMs) }
    return null
  }
  async state() { return (await this.get('/commander/state')).body }
  async tasks() { return (await this.state())?.tasks ?? [] }
  async task(taskId) { return (await this.get(`/commander/tasks/${encodeURIComponent(taskId)}`)).body }
  async waitIdle(timeoutMs = 90000) {
    let stable = 0
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      const st = await this.state()
      if (st?.commanderBusy === false) { stable += 1; if (stable >= 2) return true } else stable = 0
      await sleep(300)
    }
    return false
  }
  async events(sessionId) { return (await this.get(`/m1r/events?sessionId=${encodeURIComponent(sessionId)}`)).body?.events ?? [] }
}

/** 一条会话事件里的注入消息（兼容 user/message 与 inbox spliced）。 */
function messageInjectionsOfEvent(event) {
  const data = event?.data ?? {}
  const messages = []
  // user/message 的 data 就是消息本身；inbox spliced 在 data.inserted 里。
  if (data?.source !== undefined) messages.push(data)
  if (data?.message !== undefined && data.message !== null) messages.push(data.message)
  if (Array.isArray(data?.inserted)) messages.push(...data.inserted)
  const out = []
  for (const message of messages) {
    const source = message?.source ?? {}
    if (typeof source?.kind !== 'string' || !source.kind.startsWith('commander-')) continue
    const text = Array.isArray(message.content)
      ? message.content.filter((block) => block?.type === 'text').map((block) => block.text).join('\n')
      : ''
    out.push({ event, message, source, text })
  }
  return out
}

/**
 * 指挥官会话里所有 commander-* 注入（durable，Host 重启后仍可读；source.previewTitle 是投递时固化的）。
 * 按 message.id 去重（同一消息可能同时出现在 user/message 与 inbox spliced 事件里）。
 */
async function durableInjections(host, commanderSid) {
  const read = await host.get(`/m1r/read?sessionId=${encodeURIComponent(commanderSid)}`).catch(() => null)
  const durableEvents = read?.body?.events ?? []
  const out = []
  const seen = new Set()
  for (const event of durableEvents) {
    for (const found of messageInjectionsOfEvent(event)) {
      const id = String(found.message?.id ?? '')
      if (id !== '' && seen.has(id)) continue
      if (id !== '') seen.add(id)
      out.push(found)
    }
  }
  return out
}

/**
 * 指挥官会话里所有 [task-session-stopped] 注入。
 * 主路径：sessionQuery.readSession 的 durable 事件；兜底：probe 内存事件日志（仅本进程内）。
 */
async function stoppedInjections(host, commanderSid) {
  const durable = await durableInjections(host, commanderSid)
  const out = durable.filter((item) => item.source?.kind === 'commander-task-session-stopped')
  if (out.length > 0 || durable.length > 0) return out
  const events = await host.events(commanderSid)
  for (const event of events) {
    const text = String(event?.text ?? '')
    if (!text.includes('[task-session-stopped]') || !text.includes('commander-task-session-stopped')) continue
    out.push({ event, message: null, source: null, text })
  }
  return out
}

async function waitForNewTask(host, before, timeoutMs = 40000) {
  await host.waitIdle()
  const task = await host.waitFor(async () => (await host.tasks()).find((item) => !before.has(item.id)) ?? null, { timeoutMs })
  await host.waitIdle()
  return task
}

async function createTask(host, note) {
  await host.waitIdle()
  const before = new Set((await host.tasks()).map((item) => item.id))
  const sent = await host.post('/commander/message', { text: `M1E2E_CREATE ${note}`, requestId: reqId('req_ss_create') })
  const task = await waitForNewTask(host, before)
  return { task, sent }
}

async function dispatchNew(host, taskId, wsId) {
  await host.waitIdle()
  const sent = await host.post('/commander/message', { text: `M1E2E_DISPATCH:${taskId} 请派发`, requestId: reqId('req_ss_dispatch') })
  if (sent.status !== 200) logLines.push(`dispatch message http=${sent.status} body=${JSON.stringify(sent.body)?.slice(0, 300)}`)
  const pending = await host.waitFor(async () => {
    const p = (await host.state())?.pendingDispatch ?? null
    return p !== null && String(p.taskId) === String(taskId) ? p : null
  }, { timeoutMs: 60000 })
  if (pending === null) return null
  await host.waitIdle()
  await host.post('/commander/message', { text: `M1E2E_CONFIRM:${taskId}:${pending.decisionId}:${wsId}:new 确认`, requestId: reqId('req_ss_confirm') })
  await sleep(400)
  await host.waitIdle(60000)
  return pending
}

async function runTool(host, name, args, note) {
  await host.waitIdle()
  await host.post('/commander/message', { text: toolMessage(name, args, note), requestId: reqId('req_ss_tool') })
  await sleep(400)
  await host.waitIdle(60000)
}

/** 让工作会话「停止但任务仍 running」：review → report(blocked) → recover(running)。 */
async function makeRunningWithStoppedSession(host, taskId) {
  const detail = await host.waitFor(async () => {
    const body = await host.task(taskId)
    return body?.task?.status === 'review' && body?.task?.reportPending !== undefined ? body : null
  }, { timeoutMs: 60000 })
  if (detail === null) return null
  const sessionId = detail.task.primarySessionId ?? (detail.sessions ?? []).find((item) => item.role === 'work')?.sessionId ?? ''
  if (sessionId === '') return null
  const events = await host.events(sessionId)
  const seqs = events.map((event) => Number(event?.seq)).filter((value) => Number.isInteger(value))
  const seqTo = seqs.length > 0 ? Math.max(...seqs) : 0
  await runTool(host, 'commander_task_report', {
    taskId,
    sessionId,
    seqFrom: 0,
    seqTo,
    outcome: 'blocked',
    acceptance: [],
    summary: 'e2e：先把工作会话置为机器受阻，以便构造「会话已停但任务仍 running」对账场景',
  }, '机器 block')
  const blocked = await host.waitFor(async () => {
    const body = await host.task(taskId)
    return body?.task?.status === 'blocked' ? body : null
  }, { timeoutMs: 30000 })
  if (blocked === null) return null
  await runTool(host, 'commander_task_update', {
    taskId,
    expectedRevision: blocked.task.version,
    action: 'recover',
    recoverTo: 'running',
  }, '机器 block 恢复为 running（不唤醒会话）')
  const running = await host.waitFor(async () => {
    const body = await host.task(taskId)
    return body?.task?.status === 'running' ? body : null
  }, { timeoutMs: 30000 })
  if (running === null) return null
  return { sessionId, detail: running, blockedRevision: blocked.task.version }
}

/** 等对账完成：任务 review + reportPending，且出现 [task-session-stopped]。 */
async function waitReconciled(host, taskId, commanderSid, { restart = null, timeoutMs = 60000 } = {}) {
  const started = Date.now()
  let restarted = false
  while (Date.now() - started < timeoutMs) {
    const body = await host.task(taskId)
    if (body?.task?.status === 'review' && body?.task?.reportPending !== undefined) {
      const injections = await stoppedInjections(host, commanderSid)
      if (injections.length > 0) return { task: body.task, injections, restarted }
    }
    if (!restarted && restart !== null && Date.now() - started > restart.afterMs) {
      restarted = true
      await restart.run()
    }
    await sleep(500)
  }
  const body = await host.task(taskId)
  return { task: body?.task, injections: await stoppedInjections(host, commanderSid), restarted }
}

let fakeJev = null
const root = path.join(OUT, 'host')
const host = new Host(root, path.join(root, 'ws'))
const report = { startedAt: new Date().toISOString(), checks, hostLog: logLines }

try {
  fakeJev = await startFakeJev()
  await host.setup()
  const booted = await host.boot('01-boot-a')
  add('boot：隔离真实 Host（profile=session-stopped-e2e）', booted, booted ? `base=${host.base}` : host.stderr.slice(0, 300))
  if (!booted) throw new Error('host boot failed')

  const health = await host.get('/commander/health')
  add('health：panel=present', health.status === 200 && health.body?.panel === 'present', JSON.stringify(health.body))

  const diag = await host.waitFor(async () => { const body = (await host.get('/m1e2e/diag')).body; return (body?.workspaces ?? []).length >= 1 ? body : null }, { timeoutMs: 20000 })
  const wsId = (diag?.workspaces ?? [])[0]?.id ?? ''
  add('probe 工作区注册', wsId !== '', `wsId=${wsId}`)
  await host.send('PUT', '/commander/workspaces', { workspaces: [{ id: wsId, allowed: true, summary: 'session-stopped e2e ws', policy: 'inherit' }] })
  await host.send('PUT', '/commander/config', { commander: { model: { provider: 'probe-stub', model: 'stub-1' } }, jev: { endpoint: `http://127.0.0.1:${fakeJev.port}/v1/systemone`, model: 'fake-jev', apiKeyEnv: 'M1_FAKE_KEY', timeoutMs: 3000 } })
  const bind = await host.post('/commander/binding', { mode: 'new', workspaceId: wsId })
  const commanderSid = bind.body?.binding?.sessionId ?? ''
  add('绑定指挥官会话', bind.status === 200 && commanderSid !== '', `sid=${commanderSid}`)

  // ================================================================ 场景：task1 running + 会话已停
  const created1 = await createTask(host, '请在隔离实例创建一个会话停止注入验证任务')
  const task1 = created1.task
  const t1 = task1?.id ?? ''
  add('创建任务 T1', t1 !== '', `taskId=${t1} http=${created1.sent.status} body=${JSON.stringify(created1.sent.body)?.slice(0, 300)}`)
  const dispatched = await dispatchNew(host, t1, wsId)
  add('派发 T1（确认后创建新工作会话）', dispatched !== null, dispatched === null ? 'no pendingDispatch' : `decisionId=${dispatched.decisionId}`)
  const prepared = await makeRunningWithStoppedSession(host, t1)
  add('构造「会话已停 + 任务 running」：report(blocked) → recover(running)', prepared !== null,
    prepared === null ? 'precondition failed' : `sessionId=${prepared.sessionId} status=running`)
  if (prepared === null) throw new Error('could not prepare running-with-stopped-session')
  const workSid = prepared.sessionId
  writeJson('02-before-stop.json', {
    task: (await host.task(t1))?.task,
    agent: (await host.get(`/m1r/agent?sessionId=${encodeURIComponent(workSid)}`)).body,
    stoppedInjections: (await stoppedInjections(host, commanderSid)).length,
  })
  const beforeInjections = await stoppedInjections(host, commanderSid)
  add('停止前：指挥官会话里没有 [task-session-stopped] 注入', beforeInjections.length === 0, `count=${beforeInjections.length}`)

  // 真实停止：归档工作会话（stopActivity=true），等价于用户在会话层停止/归档。
  const archived = await host.post(`/m1r/archive?sessionId=${encodeURIComponent(workSid)}`, {})
  add('真实停止会话：workspaceRegistry.archiveSession(stopActivity=true)', archived.status === 200 && archived.body?.archived === true,
    `http=${archived.status} body=${JSON.stringify(archived.body)}`)
  await sleep(3000)

  // 若 Host 内没有自动对账（归档不产生可处理事件），重启 Host 触发 startup 对账。
  const reconciled = await waitReconciled(host, t1, commanderSid, {
    restart: {
      afterMs: 6000,
      run: async () => {
        add('Host 内未自动对账 → 重启触发 startup 对账（会话层停止/消失的真实路径）', true, 'restart')
        await host.stop()
        const rebooted = await host.boot('03-boot-b')
        add('重启 Host B', rebooted, rebooted ? `base=${host.base}` : host.stderr.slice(0, 300))
      },
    },
    timeoutMs: 80000,
  })
  writeJson('03-after-stop.json', {
    task: reconciled.task,
    restarted: reconciled.restarted,
    injections: reconciled.injections.map((item) => item.event),
  })
  add('停止后：任务补成「待验收 + 待报」', reconciled.task?.status === 'review' && reconciled.task?.reportPending !== undefined,
    `status=${reconciled.task?.status} reportPending=${reconciled.task?.reportPending !== undefined}`)
  add('停止后：指挥官恰好收到 1 条 [task-session-stopped]', reconciled.injections.length === 1, `count=${reconciled.injections.length}`)

  const injection = reconciled.injections[0] ?? null
  const injectionJson = JSON.stringify(injection ?? {})
  writeJson('04-injection-event.json', injection ?? {})
  add('注入 source.kind=commander-task-session-stopped', injectionJson.includes('commander-task-session-stopped'), injectionJson.slice(0, 200))
  add('注入含预览标题「工作会话停止 · <任务标题> · 第 1 轮」', injectionJson.includes('工作会话停止 · M1 e2e 任务 · 第 1 轮'), injectionJson.slice(0, 300))
  add('注入正文以 [task-session-stopped] 开头且标注背景同步 / 不是新指令',
    injectionJson.includes('[task-session-stopped]') && injectionJson.includes('背景同步') && injectionJson.includes('不是新的用户指令'),
    injectionJson.slice(0, 300))
  add('注入含「有产出 → report / 无产出不用 no_progress / 续派 / 取消先问人」与向用户提问',
    injectionJson.includes('commander_task_report') && injectionJson.includes('no_progress') && injectionJson.includes('commander_task_dispatch') &&
      injectionJson.includes('取消：这是人的动作') && injectionJson.includes('这张卡停了，要不要续派'),
    'body checked')

  // ================================================================ 回归：不重复注入
  await host.stop()
  const rebootedC = await host.boot('05-boot-c')
  add('重启 Host C（验证不重复注入）', rebootedC, rebootedC ? `base=${host.base}` : host.stderr.slice(0, 300))
  await sleep(14000)
  const afterOtherBoot = await stoppedInjections(host, commanderSid)
  writeJson('05-after-second-boot.json', { count: afterOtherBoot.length, events: afterOtherBoot.map((item) => item.event) })
  add('同一会话只发一次：再次启动 Host 后仍为 1 条（任务已 review，不再对账）', afterOtherBoot.length === 1, `count=${afterOtherBoot.length}`)

  // ================================================================ 回归：看板暂停不误触发
  const created2 = await createTask(host, '请创建第二张卡用于看板暂停回归')
  const task2 = created2.task
  const t2 = task2?.id ?? ''
  add('创建任务 T2', t2 !== '', `taskId=${t2} http=${created2.sent.status} body=${JSON.stringify(created2.sent.body)?.slice(0, 300)}`)
  const dispatched2 = await dispatchNew(host, t2, wsId)
  add('派发 T2', dispatched2 !== null, dispatched2 === null ? 'no pendingDispatch' : `decisionId=${dispatched2.decisionId}`)
  const prepared2 = await makeRunningWithStoppedSession(host, t2)
  add('T2 同样构造 running + 会话已停', prepared2 !== null, prepared2 === null ? 'precondition failed' : `sessionId=${prepared2.sessionId}`)
  const beforePause = (await stoppedInjections(host, commanderSid)).length
  const pause = await host.post(`/commander/tasks/${encodeURIComponent(t2)}/pause`, {})
  add('看板「暂停」成功（human pause → blocked）', pause.status === 200 && (pause.body?.task?.status ?? pause.body?.status) === 'blocked',
    `http=${pause.status} body=${JSON.stringify(pause.body)?.slice(0, 200)}`)
  await sleep(1500)
  const t2Detail = (await host.task(t2))?.task
  const afterPause = await stoppedInjections(host, commanderSid)
  writeJson('06-pause-regression.json', { task: t2Detail, beforePause, afterPause: afterPause.length })
  add('看板暂停后任务进入 blocked（不是 review）', t2Detail?.status === 'blocked', `status=${t2Detail?.status}`)
  add('看板暂停不触发 [task-session-stopped]（计数不变）', afterPause.length === beforePause, `before=${beforePause} after=${afterPause.length}`)

  // 人暂停的同步：不立刻唤醒，只在下一轮对话的第一个 pre-step 作为 [task-status] 注入。
  const pauseInjectionsNow = (await durableInjections(host, commanderSid)).filter((item) => item.source?.kind === 'commander-task-status')
  add('暂停后不立刻唤醒指挥官（无立即 task-status 注入、commanderBusy=false）',
    pauseInjectionsNow.length === 0 && (await host.state())?.commanderBusy === false,
    `immediate=${pauseInjectionsNow.length}`)
  const nextTurnSent = await host.post('/commander/message', { text: '收到，开始下一轮', requestId: reqId('req_ss_next_turn') })
  add('下一轮消息已投递给指挥官', nextTurnSent.status === 200 && nextTurnSent.body?.accepted !== false,
    `http=${nextTurnSent.status} body=${JSON.stringify(nextTurnSent.body)?.slice(0, 200)}`)
  await host.waitIdle(60000)
  const pauseInjections = await host.waitFor(async () => {
    const list = (await durableInjections(host, commanderSid))
      .filter((item) => item.source?.kind === 'commander-task-status' && String(item.source?.previewTitle ?? '').startsWith('任务暂停'))
    return list.length > 0 ? list : null
  }, { timeoutMs: 30000 }) ?? []
  writeJson('07-pause-next-turn.json', { count: pauseInjections.length, injections: pauseInjections.map((item) => ({ source: item.source, text: item.text })) })
  add('下一轮对话开始：指挥官收到 1 条 [task-status] 人暂停同步', pauseInjections.length === 1, `count=${pauseInjections.length}`)
  const pauseText = String(pauseInjections[0]?.text ?? '')
  add('暂停同步标题=任务暂停 · <任务标题> · 第 1 轮', pauseInjections[0]?.source?.['previewTitle'] === '任务暂停 · M1 e2e 任务 · 第 1 轮',
    String(pauseInjections[0]?.source?.['previewTitle'] ?? ''))
  add('暂停同步正文：背景同步不是新指令 + 人暂停 + 受阻 + 可恢复 + 第 N 轮',
    pauseText.includes('背景同步，不是新指令') && pauseText.includes('用户从看板暂停') && pauseText.includes('当前状态=受阻，可恢复运行') && pauseText.includes('第 1 轮'),
    pauseText.slice(0, 300))
  add('暂停同步不是 task-session-stopped（两条路径不混）', !pauseText.includes('[task-session-stopped]'), 'body checked')
  await host.post('/commander/message', { text: '再来一轮，确认不重复', requestId: reqId('req_ss_next_turn_2') })
  await host.waitIdle(60000)
  await sleep(3000)
  const pauseAgain = (await durableInjections(host, commanderSid))
    .filter((item) => item.source?.kind === 'commander-task-status' && String(item.source?.previewTitle ?? '').startsWith('任务暂停'))
  add('同一暂停事件只投一次（下一轮不重复）', pauseAgain.length === 1, `count=${pauseAgain.length}`)
} catch (error) {
  add('e2e 执行未抛出异常', false, String(error?.stack ?? error).slice(0, 1200), 'fatal')
} finally {
  await host.stop().catch(() => undefined)
  fakeJev?.server?.close?.()
  report.finishedAt = new Date().toISOString()
  report.summary = { total: checks.length, pass: checks.filter((item) => item.ok).length, fail: checks.filter((item) => !item.ok).length }
  writeJson('REPORT.json', report)
  writeText('REPORT.md', `# 工作会话停止注入 e2e\n\n- 开始：${report.startedAt}\n- 结束：${report.finishedAt}\n- 结果：${report.summary.pass}/${report.summary.total} PASS\n\n` + logLines.map((line) => `- ${line}`).join('\n') + '\n')
  for (const check of checks) console.log(`${check.ok ? 'PASS' : 'FAIL'} ${check.id} — ${check.evidence}`)
  console.log(`\n${report.summary.pass}/${report.summary.total} PASS`)
  if (report.summary.fail > 0) process.exitCode = 1
}
