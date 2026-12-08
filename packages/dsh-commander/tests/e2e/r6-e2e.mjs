#!/usr/bin/env node
/**
 * R6 换任后旧会话提问 e2e（隔离 profile；不碰 live）。
 *
 * 场景：
 *  1) 换任前：在旧（当时还是当前）会话提问 → 正常回复，无接管 context；
 *  2) 换任后 + 新会话尚无对话：在旧会话提问 → 问题转投新会话成为开场，
 *     旧会话拿到 `source.kind=commander-rotation-redirect` 的「已转到新会话」context；
 *  3) 换任后 + 新会话已有对话：再在旧会话提问 → **不转投**，旧会话拿到
 *     `source.kind=commander-rotation-notice` 的「已换任」context，新会话无这条问题。
 *
 * 只写 tests/artifacts/r6/e2e/**。
 * 用法：node packages/dsh-commander/tests/e2e/r6-e2e.mjs
 * 退出码：0=全 PASS；1=有 FAIL；2=环境/产物缺失。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../../..')
const OUT = path.join(REPO, 'tests/artifacts/r6/e2e')
const PROBE_ROOT = path.join(OUT, 'probe-root')
const DSH_HOME = path.join(PROBE_ROOT, 'home')
const DSH_AGENTS_HOME = path.join(PROBE_ROOT, 'agents')
const PROFILE = 'r6e2e'
const WS_PATH = path.join(PROBE_ROOT, 'ws-r6e2e')
const checks = []
const add = (id, ok, evidence) => checks.push({ id, ok: Boolean(ok), evidence: String(evidence ?? '') })
const cmdLog = []
const record = (line) => cmdLog.push(line)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SAFE_UNSET = ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_SESSION_ID', 'DSH_WEB_URL', 'DSH_SHELL', 'DSH_INSTALL_DIR', 'DSH_NODE_EXECUTABLE', 'DSH_USER_AGENT_SUFFIX']
const childEnv = () => {
  const env = { ...process.env, DSH_COMMANDER_NATIVE_SHELL: '0', DSH_HOME, DSH_AGENTS_HOME }
  for (const key of SAFE_UNSET) delete env[key]
  return env
}
const run = (bin, args, opts = {}) => {
  record(`$ ${bin} ${args.join(' ')}`)
  try {
    const stdout = execFileSync(bin, args, { cwd: REPO, env: childEnv(), encoding: 'utf8', timeout: opts.timeout ?? 180000, stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, stdout }
  } catch (error) {
    record(`  -> exit=${error?.status ?? '?'} stderr=${String(error?.stderr ?? '').slice(0, 400)}`)
    return { ok: false, stdout: String(error?.stdout ?? ''), stderr: String(error?.stderr ?? '') }
  }
}
const getJson = async (base, pathname) => {
  const res = await fetch(`${base}${pathname}`)
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}
const postJson = async (base, pathname, payload) => {
  const res = await fetch(`${base}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}
const putJson = async (base, pathname, payload) => {
  const res = await fetch(`${base}${pathname}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}
const waitFor = async (fn, timeoutMs = 30000, intervalMs = 250) => {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await fn().catch(() => null)
    if (value !== null && value !== undefined && value !== false) return value
    await sleep(intervalMs)
  }
  return null
}
const boot = async (name) => {
  const out = path.join(OUT, `boot-${name}.out`)
  const err = path.join(OUT, `boot-${name}.err`)
  const child = spawn('dsh', ['--profile', PROFILE, '--patch', PATCH, '--port', '0', '--no-open'], { cwd: REPO, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] })
  record(`$ dsh --profile ${PROFILE} --patch ${path.basename(PATCH)} --port 0 --no-open   # boot ${name}`)
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => { stdout += chunk; fs.appendFileSync(out, chunk) })
  child.stderr.on('data', (chunk) => { stderr += chunk; fs.appendFileSync(err, chunk) })
  let base = ''
  for (let i = 0; i < 300; i += 1) {
    const match = stdout.match(/^dsh web: (http:\/\/[^\s?]+)/m)
    if (match) { base = match[1].replace(/\/$/, ''); break }
    await sleep(150)
  }
  if (!base) return { child, base: '', stdout, stderr }
  const ready = await waitFor(async () => (await getJson(base, '/commander/health')).status === 200, 45000)
  record(`## boot ${name} ready=${ready === true} base=${base}`)
  return { child, base, stdout, stderr, ready: ready === true }
}
const stop = async (child) => {
  if (child === null || child.exitCode !== null) return
  child.kill('SIGTERM')
  for (let i = 0; i < 80; i += 1) {
    if (child.exitCode !== null) break
    await sleep(100)
  }
  if (child.exitCode === null) child.kill('SIGKILL')
}

const PATCH = path.join(OUT, 'r6.patch.yml')
const sourceKindOf = (event) => event?.data?.source?.kind
const messageText = (event) => {
  const data = event?.data ?? {}
  const message = data.message ?? data
  const content = Array.isArray(message?.content) ? message.content : []
  return content.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('').trim()
}
const userTexts = (events, kind) => events
  .filter((event) => event.type === 'user/message')
  .filter((event) => kind === undefined || sourceKindOf(event) === kind)
  .map(messageText)
  .filter((text) => text !== '')
const eventsOf = async (base, sessionId) => {
  const response = await getJson(base, `/r6/events?sessionId=${encodeURIComponent(sessionId)}`)
  return Array.isArray(response.body?.events) ? response.body.events : []
}

const writeJson = (name, value) => fs.writeFileSync(path.join(OUT, name), `${JSON.stringify(value, null, 2)}\n`)

let host = null
try {
  fs.mkdirSync(OUT, { recursive: true })
  fs.mkdirSync(WS_PATH, { recursive: true })
  const libHost = path.join(REPO, 'packages/dsh-commander/lib/host/index.js')
  if (!fs.existsSync(libHost)) {
    console.error('missing build artifact packages/dsh-commander/lib/host/index.js（先 pnpm --filter dsh-commander build）')
    process.exit(2)
  }
  fs.rmSync(DSH_HOME, { recursive: true, force: true })
  fs.rmSync(DSH_AGENTS_HOME, { recursive: true, force: true })
  fs.mkdirSync(DSH_HOME, { recursive: true })
  fs.mkdirSync(DSH_AGENTS_HOME, { recursive: true })
  const init = run('dsh', ['--profile', PROFILE, '--from-default-profile', 'web', '--dump-default-config'])
  add('env init isolated web profile', init.ok, `exit=${init.ok ? 0 : 'non-zero'}`)
  const install = run('dsh', ['plugin', '--profile', PROFILE, 'add', `file:${REPO}/packages/dsh-commander`], { timeout: 240000 })
  add('env install local package into isolated profile', install.ok, install.ok ? 'dsh plugin add exit=0' : 'dsh plugin add failed')
  const r6Probe = path.join(HERE, 'probes/r6-e2e-probe.mjs')
  fs.writeFileSync(PATCH, `- insert:
    - id: r6-e2e-probe
      name: 'file://${r6Probe}'
      config: {}
`)

  host = await boot('one')
  if (host.ready !== true || host.base === '') {
    add('R6 boot with commander + stub model', false, `host boot 失败；stderr=${host.stderr.slice(0, 400)}`)
    throw new Error('boot failed')
  }
  add('R6 boot with commander + stub model', true, `base=${host.base}`)
  const base = host.base

  const putCfg = await putJson(base, '/commander/config', {
    requestId: 'req_r6_config',
    commander: { model: { provider: 'probe-stub', model: 'stub-1' }, rotation: { enabled: true, periodDays: 1, includeUserTail: true, toolAudit: false } },
  })
  add('R6 配置 stub 模型 + 开启换任', putCfg.status === 200 && putCfg.body?.config?.commander?.model?.provider === 'probe-stub', `http=${putCfg.status}`)

  const bind = await postJson(base, '/commander/binding', { mode: 'new', cwd: WS_PATH, requestId: 'req_r6_bind' })
  const oldSessionId = bind.body?.binding?.sessionId ?? ''
  writeJson('binding.json', bind)
  add('R6 绑定第 1 任会话', bind.status === 200 && oldSessionId !== '', `http=${bind.status} session=${oldSessionId}`)

  // 矩阵 1：换任前，旧（当时当前）会话正常对话，不被接管。
  const beforePrompt = await postJson(base, '/r6/prompt', { sessionId: oldSessionId, text: 'R6E2E_BEFORE_ROTATION 换任前的问题' })
  add('R6 换任前：可向当前会话投递', beforePrompt.status === 200 && beforePrompt.body?.result?.accepted === true, `http=${beforePrompt.status} accepted=${beforePrompt.body?.result?.accepted}`)
  const beforeReply = await waitFor(async () => {
    const events = await eventsOf(base, oldSessionId)
    return events.some((event) => event.type === 'assistant/message') ? events : null
  })
  const beforeEvents = beforeReply ?? []
  add('R6 换任前：旧会话正常回复', userTexts(beforeEvents, 'user').some((text) => text.includes('R6E2E_BEFORE_ROTATION')), `user=${userTexts(beforeEvents, 'user').length} assistant=${beforeEvents.filter((event) => event.type === 'assistant/message').length}`)
  add('R6 换任前：不注入换任 context', !beforeEvents.some((event) => ['commander-rotation-redirect', 'commander-rotation-notice'].includes(sourceKindOf(event))), `kinds=${beforeEvents.map(sourceKindOf).filter(Boolean).join(',')}`)
  // turn/end 落定后再换任（换任门控要求 commander 不 busy）。
  await waitFor(async () => (await eventsOf(base, oldSessionId)).some((event) => event.type === 'turn/end'), 15000)
  await sleep(500)

  const rotate = await postJson(base, '/commander/rotation', { requestId: 'req_r6_rotate', force: true })
  const newSessionId = rotate.body?.sessionId ?? ''
  writeJson('rotation.json', rotate)
  add('R6 force 换任成功', rotate.status === 200 && rotate.body?.rotated === true && newSessionId !== '' && newSessionId !== oldSessionId, `http=${rotate.status} from=${oldSessionId} to=${newSessionId} generation=${rotate.body?.generation}`)
  const stateAfter = await getJson(base, '/commander/state')
  writeJson('state-after-rotation.json', stateAfter)
  add('R6 快照绑定已指向新会话', stateAfter.body?.binding?.sessionId === newSessionId && stateAfter.body?.rotation?.generation === 2, `binding=${stateAfter.body?.binding?.sessionId} generation=${stateAfter.body?.rotation?.generation}`)
  // 换任提交后旧会话的 turn 已经结束；留一点时间让新会话注入落地。
  await sleep(500)

  // 矩阵 2：新会话尚无对话 → 旧会话问题成为新会话开场。
  const scenario2 = await postJson(base, '/r6/prompt', { sessionId: oldSessionId, text: 'R6E2E_SCENARIO2 换任后旧会话提问' })
  add('R6 场景 2：可向旧会话投递问题', scenario2.status === 200 && scenario2.body?.result?.accepted === true, `http=${scenario2.status}`)
  const redirectContext = await waitFor(async () => {
    const events = await eventsOf(base, oldSessionId)
    return events.find((event) => sourceKindOf(event) === 'commander-rotation-redirect') ?? null
  })
  writeJson('scenario2-old-events.json', await eventsOf(base, oldSessionId))
  writeJson('scenario2-new-events.json', await eventsOf(base, newSessionId))
  const scenario2Old = await eventsOf(base, oldSessionId)
  const scenario2New = await eventsOf(base, newSessionId)
  add('R6 场景 2：旧会话注入 commander-rotation-redirect', redirectContext !== null, `kind=${sourceKindOf(redirectContext)}`)
  add('R6 场景 2：旧会话提醒含新会话 ID/任次', redirectContext !== null && messageText(redirectContext).includes(newSessionId) && messageText(redirectContext).includes('第 2 任') && messageText(redirectContext).includes('已转到新会话'), redirectContext === null ? 'no context' : messageText(redirectContext).slice(0, 220))
  add('R6 场景 2：旧会话保留用户原话', userTexts(scenario2Old, 'user').some((text) => text.includes('R6E2E_SCENARIO2')), `userTexts=${JSON.stringify(userTexts(scenario2Old, 'user'))}`)
  add('R6 场景 2：新会话收到原话作为开场', userTexts(scenario2New, 'user').some((text) => text.includes('R6E2E_SCENARIO2')), `userTexts=${JSON.stringify(userTexts(scenario2New, 'user'))}`)
  add('R6 场景 2：新会话正常回复', scenario2New.some((event) => event.type === 'assistant/message' && messageText(event) !== ''), `assistant=${scenario2New.filter((event) => event.type === 'assistant/message').length}`)
  add('R6 场景 2：旧会话也回复了提醒', scenario2Old.some((event) => event.type === 'assistant/message' && messageText(event) !== ''), `assistant=${scenario2Old.filter((event) => event.type === 'assistant/message').length}`)
  add('R6 场景 2：旧会话模型回复「已转到新会话」', scenario2Old.some((event) => event.type === 'assistant/message' && messageText(event).includes('已转到新会话')), `assistant=${scenario2Old.filter((event) => event.type === 'assistant/message').map(messageText).join(' | ').slice(0, 200)}`)

  // 矩阵 3：新会话已有对话 → 不转投，只提醒换任。
  const newUserCountBefore = userTexts(await eventsOf(base, newSessionId), 'user').length
  const scenario3 = await postJson(base, '/r6/prompt', { sessionId: oldSessionId, text: 'R6E2E_SCENARIO3 新会话已有对话后的问题' })
  add('R6 场景 3：可向旧会话投递问题', scenario3.status === 200 && scenario3.body?.result?.accepted === true, `http=${scenario3.status}`)
  const noticeContext = await waitFor(async () => {
    const events = await eventsOf(base, oldSessionId)
    return events.find((event) => sourceKindOf(event) === 'commander-rotation-notice') ?? null
  })
  await sleep(1500)
  writeJson('scenario3-old-events.json', await eventsOf(base, oldSessionId))
  writeJson('scenario3-new-events.json', await eventsOf(base, newSessionId))
  const scenario3Old = await eventsOf(base, oldSessionId)
  const scenario3New = await eventsOf(base, newSessionId)
  add('R6 场景 3：旧会话注入 commander-rotation-notice', noticeContext !== null, `kind=${sourceKindOf(noticeContext)}`)
  add('R6 场景 3：提醒含新会话 ID/时间/跳转提示', noticeContext !== null && messageText(noticeContext).includes(newSessionId) && messageText(noticeContext).includes('请打开上面的新会话继续') && messageText(noticeContext).includes('没有转投'), noticeContext === null ? 'no context' : messageText(noticeContext).slice(0, 240))
  add('R6 场景 3：新会话没有收到这条问题', !userTexts(scenario3New, 'user').some((text) => text.includes('R6E2E_SCENARIO3')), `newUserCountBefore=${newUserCountBefore} now=${userTexts(scenario3New, 'user').length}`)
  add('R6 场景 3：旧会话回复了换任提醒', scenario3Old.some((event) => event.type === 'assistant/message' && messageText(event) !== ''), `assistant=${scenario3Old.filter((event) => event.type === 'assistant/message').length}`)
  add('R6 场景 3：旧会话模型回复的是换任提醒（不是再次转投）', scenario3Old.some((event) => event.type === 'assistant/message' && messageText(event).includes('已换任，请到新会话继续')), `assistant=${scenario3Old.filter((event) => event.type === 'assistant/message').map(messageText).join(' | ').slice(0, 240)}`)

  const fatal = /(FATAL|did not activate|Cannot find module|uncaught)/i.test(host.stderr)
  add('R6 host stderr 无致命错误', !fatal && host.child.exitCode === null, `stderr_bytes=${host.stderr.length} fatal=${fatal}`)
} catch (error) {
  record(`## FATAL ${String(error?.stack ?? error)}`)
} finally {
  if (host !== null) await stop(host.child)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'commands.log'), `${cmdLog.join('\n')}\n`)
}

const failed = checks.filter((check) => !check.ok)
const summary = { generatedAt: new Date().toISOString(), role: 'R6 e2e', checks, summary: { total: checks.length, pass: checks.length - failed.length, fail: failed.length } }
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'summary.json'), `${JSON.stringify(summary, undefined, 2)}\n`)
console.log(`R6 换任旧会话提问 e2e（证据：${path.relative(REPO, OUT)}）`)
for (const check of checks) console.log(`  ${check.ok ? 'PASS' : 'FAIL'} ${check.id} —— ${check.evidence}`)
console.log(`\n汇总：${checks.length - failed.length}/${checks.length} PASS，${failed.length} FAIL`)
process.exit(failed.length === 0 ? 0 : 1)
