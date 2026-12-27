// 「截断最大字符数」配置：默认不变、范围校验、头尾预算与省略数、注入/投递联动。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INJECTION_HEAD_MAX,
  INJECTION_TEXT_MAX,
  INJECTION_TEXT_MAX_LIMIT,
  INJECTION_TEXT_MAX_MIN,
  PROMPT_TEXT_MAX,
  resolveInjectionMaxChars,
} from '../../src/host/config.ts'
import { buildInjectionText, createTurnReplyInjector, truncateInjectionText } from '../../src/host/trigger/injection.ts'
import { createDeliverer, DeliverError } from '../../src/host/session/deliver.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeAgents, createFakeCtx, createFakeStorageDomain } from '../fakes/fakes.ts'
import {
  INJECTION_TEXT_MAX_DEFAULT as CLIENT_DEFAULT,
  INJECTION_TEXT_MAX_LIMIT as CLIENT_LIMIT,
  INJECTION_TEXT_MAX_MIN as CLIENT_MIN,
  INJECTION_TEXT_MAX_RECOMMENDED_MAX as CLIENT_RECOMMENDED_MAX,
  INJECTION_TEXT_MAX_RECOMMENDED_MIN as CLIENT_RECOMMENDED_MIN,
} from '../../src/client/state.ts'

const charLen = (text: string): number => Array.from(text).length
const omittedOf = (text: string): number => {
  const match = /\[truncated (\d+) chars\]/u.exec(text)
  assert.ok(match !== null, `missing truncation marker in: ${text.slice(0, 120)}`)
  return Number(match[1])
}

test('resolveInjectionMaxChars: 默认 8192、接受 1024..32768 的整数、非法回退默认', () => {
  assert.equal(INJECTION_TEXT_MAX, 8192)
  assert.equal(INJECTION_TEXT_MAX_MIN, 1024)
  assert.equal(INJECTION_TEXT_MAX_LIMIT, 32768)
  assert.equal(resolveInjectionMaxChars(undefined), 8192)
  assert.equal(resolveInjectionMaxChars({}), 8192)
  for (const value of [1024, 2000, 8192, 16384, 32768]) {
    assert.equal(resolveInjectionMaxChars({ maxChars: value }), value)
  }
  for (const value of [0, 1023, 32769, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '2000', null]) {
    assert.equal(resolveInjectionMaxChars({ maxChars: value }), 8192, String(value))
  }
})

test('Client 设置页常量与 Host 校验范围一致（防止两端漂移）', () => {
  assert.equal(CLIENT_DEFAULT, INJECTION_TEXT_MAX)
  assert.equal(CLIENT_MIN, INJECTION_TEXT_MAX_MIN)
  assert.equal(CLIENT_LIMIT, INJECTION_TEXT_MAX_LIMIT)
  assert.equal(CLIENT_RECOMMENDED_MIN, 2048)
  assert.equal(CLIENT_RECOMMENDED_MAX, 16384)
})

test('truncateInjectionText: 默认 8192 仍是头 6144 + 剩余预算给尾', () => {
  const input = `${'H'.repeat(9000)}${'T'.repeat(9000)}`
  const result = truncateInjectionText(input, 8192)
  assert.equal(result.truncated, true)
  assert.equal(INJECTION_HEAD_MAX, 6144)
  const headLen = 6144
  const tailLen = 8192 - headLen - 32
  assert.equal(tailLen, 2016)
  assert.ok(result.text.startsWith('H'.repeat(headLen)))
  assert.ok(result.text.endsWith(`\n${'T'.repeat(tailLen)}`))
  assert.equal(omittedOf(result.text), input.length - headLen - tailLen)
  assert.ok(charLen(result.text) <= 8192)
})

test('truncateInjectionText: 改小到 2000 时头 1968、尾 0、整段不超 2000，省略数准确', () => {
  const input = `${'H'.repeat(3000)}${'T'.repeat(3000)}`
  const result = truncateInjectionText(input, 2000)
  assert.equal(result.truncated, true)
  const headLen = Math.min(INJECTION_HEAD_MAX, 2000 - 32)
  const tailLen = Math.max(0, 2000 - headLen - 32)
  assert.equal(headLen, 1968)
  assert.equal(tailLen, 0)
  assert.equal(omittedOf(result.text), 6000 - headLen - tailLen)
  assert.equal(omittedOf(result.text), 4032)
  assert.equal(result.text, `${'H'.repeat(1968)}\n…[truncated 4032 chars]…`)
  assert.ok(charLen(result.text) <= 2000)
})

test('truncateInjectionText: 改大到 16384 时头 6144、尾 10208，省略数与长度准确', () => {
  const input = `${'H'.repeat(12000)}${'T'.repeat(12000)}`
  const result = truncateInjectionText(input, 16384)
  const headLen = 6144
  const tailLen = 16384 - headLen - 32
  assert.equal(tailLen, 10208)
  assert.equal(omittedOf(result.text), 24000 - headLen - tailLen)
  assert.ok(result.text.startsWith('H'.repeat(headLen)))
  assert.ok(result.text.endsWith(`\n${'T'.repeat(tailLen)}`))
  assert.ok(charLen(result.text) <= 16384)
})

test('buildInjectionText: 整条（正文 + 元数据行）按 maxChars 截断，头尾预算与省略数正确', () => {
  const ids = { taskId: 'task_1', sessionId: 'session-work-1', turnId: '7', seq: 10 }
  const text = 'a'.repeat(30000)
  const body = `[session-reply] ${text}`
  const trailer = `\n---\ntaskId=${ids.taskId} sessionId=${ids.sessionId} turnId=${ids.turnId} seq=${ids.seq} truncated=true`
  for (const maxChars of [2000, 8192, 16384]) {
    const built = buildInjectionText({ ...ids, text, maxChars })
    assert.equal(built.truncated, true)
    assert.ok(charLen(built.text) <= maxChars, `maxChars=${maxChars} len=${charLen(built.text)}`)
    const bodyMax = maxChars - charLen(trailer)
    const headLen = Math.min(INJECTION_HEAD_MAX, bodyMax - 32)
    const tailLen = Math.max(0, bodyMax - headLen - 32)
    assert.equal(omittedOf(built.text), charLen(body) - headLen - tailLen, `maxChars=${maxChars}`)
    assert.ok(built.text.startsWith(`[session-reply] ${'a'.repeat(headLen - '[session-reply] '.length)}`))
    assert.ok(built.text.endsWith(`${'a'.repeat(tailLen)}${trailer}`))
  }
})

test('buildInjectionText: 未传 maxChars 时保持默认 8192 行为', () => {
  const ids = { taskId: 'task_1', sessionId: 'session-work-1', turnId: '7', seq: 10 }
  const text = 'b'.repeat(9000)
  const implicit = buildInjectionText({ ...ids, text })
  const explicit = buildInjectionText({ ...ids, text, maxChars: INJECTION_TEXT_MAX })
  assert.deepEqual(implicit, explicit)
  assert.ok(charLen(implicit.text) <= 8192)
})

test('turn/end 注入每次读取当前配置：改小到 2000 生效，再改大到 16384 下一轮生效', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.sessions.upsert({ v: 1, sessionId: 'session-work-1', workspaceId: 'ws-a', taskId: 'task_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
  await stores.tasks.put({
    v: 1, id: 'task_1', title: 'T', goal: '', status: 'running', workspaceId: 'ws-a', priority: 'normal', commandId: '',
    assignments: ['session-work-1'], acceptance: [], timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  })
  let maxChars = 2000
  const delivered: string[] = []
  const events: unknown[] = []
  const injector = createTurnReplyInjector({
    stores,
    deliver: async (text) => { delivered.push(text); return { accepted: true } },
    getSessionEvents: () => events,
    getProjection: () => ({}),
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    getInjectionTextMax: () => maxChars,
  })
  const long = `${'头'.repeat(12000)}${'尾'.repeat(12000)}`
  const turnEnd = (turn: number, seq: number) => ({ seq, type: 'turn/end', data: { turn, reason: { kind: 'completed' } } })
  events.push(
    { seq: 5, type: 'turn/start', data: { turn: 7 } },
    { seq: 8, type: 'assistant/message', data: { turn: 7, message: { content: [{ type: 'text', text: long }] } } },
    turnEnd(7, 12),
  )
  const small = await injector.handle({ id: 'session-work-1' }, turnEnd(7, 12))
  assert.equal(small.status, 'injected')
  if (small.status === 'injected') assert.equal(small.truncated, true)
  assert.ok(charLen(delivered[0] as string) <= 2000)
  assert.ok(delivered[0]?.includes('truncated=true'))

  maxChars = 16384
  events.length = 0
  events.push(
    { seq: 15, type: 'turn/start', data: { turn: 8 } },
    { seq: 18, type: 'assistant/message', data: { turn: 8, message: { content: [{ type: 'text', text: long }] } } },
    turnEnd(8, 22),
  )
  const big = await injector.handle({ id: 'session-work-1' }, turnEnd(8, 22))
  assert.equal(big.status, 'injected')
  assert.ok(charLen(delivered[1] as string) <= 16384)
  assert.ok(charLen(delivered[1] as string) > 2000)
  assert.ok(delivered[1]?.includes('truncated=true'))
  assert.ok(delivered[1]?.startsWith('[session-reply] 头'))
  assert.ok(delivered[1]?.includes('尾\n---\ntaskId='))
})

test('投递准入：上下文注入上限 = max(8192, maxChars)，用户消息始终 8192', async () => {
  const makeDeliverer = (getMax?: () => number) => {
    const agents = createFakeAgents()
    agents.add('cmd-1')
    const ctx = createFakeCtx({ services: { agents } })
    const binding = {
      view: () => ({ status: 'bound' as const, binding: { sessionId: 'cmd-1' } }),
      getStatus: () => 'bound' as const,
      markBroken: () => {},
    }
    const deliverer = createDeliverer({
      ctx: ctx as never,
      binding: binding as never,
      isBusy: () => false,
      ...(getMax === undefined ? {} : { getInjectionMaxChars: getMax }),
    })
    return { deliverer, agents }
  }

  const base = makeDeliverer()
  await assert.rejects(
    base.deliverer.deliverContextMessage('x'.repeat(PROMPT_TEXT_MAX + 1), 'ctx-default', { kind: 'test' }),
    (error: unknown) => error instanceof DeliverError && error.code === 'invalid_request' && /8192/u.test(error.message),
  )

  const raised = makeDeliverer(() => 16384)
  const ok = await raised.deliverer.deliverContextMessage('x'.repeat(10000), 'ctx-raised', { kind: 'test' })
  assert.equal(ok.accepted, true)
  await assert.rejects(
    raised.deliverer.deliverContextMessage('x'.repeat(16385), 'ctx-too-long', { kind: 'test' }),
    (error: unknown) => error instanceof DeliverError && /text exceeds 16384 characters/u.test(error.message),
  )
  // 调大配置只放宽上下文注入；指挥官聊天手动消息仍卡 PROMPT_TEXT_MAX。
  await assert.rejects(
    raised.deliverer.deliverUserMessage('x'.repeat(PROMPT_TEXT_MAX + 1), 'user-still-8192'),
    (error: unknown) => error instanceof DeliverError && /text exceeds 8192 characters/u.test(error.message),
  )

  // 调小配置不会收紧上下文投递底限。
  const lowered = makeDeliverer(() => 2000)
  const stillOk = await lowered.deliverer.deliverContextMessage('y'.repeat(5000), 'ctx-lowered', { kind: 'test' })
  assert.equal(stillOk.accepted, true)
})
