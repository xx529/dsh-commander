// R6：换任后旧会话提问（转投开场 / 换任提醒）的纯逻辑单测。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeCtx } from '../fakes/fakes.ts'
import { defaultConfigRecord, type ConfigRecord, type SessionLinkRecord } from '../../src/host/schema.ts'
import {
  ROTATION_NOTICE_KIND,
  ROTATION_REDIRECT_KIND,
  createRotationRedirector,
  hasUserConversation,
  type PreStepDecisionLike,
} from '../../src/host/rotation/redirect.ts'

const NOW = Date.UTC(2026, 11, 9, 0, 0, 0) // 2026-12-09 08:00 (Asia/Shanghai)
const t = (offsetMs = 0): number => NOW + offsetMs

function config(overrides: { sessionId?: string; generation?: number; startedAt?: number; enabled?: boolean } = {}): ConfigRecord {
  const base = defaultConfigRecord(NOW)
  return {
    ...base,
    commander: {
      ...base.commander,
      workspaceId: 'ws-a',
      workspacePath: '/tmp/a',
      sessionId: overrides.sessionId ?? 'session-new',
      model: { provider: 'deepseek', model: 'deepseek-chat' },
      rotation: {
        enabled: overrides.enabled ?? true,
        periodDays: 1,
        includeUserTail: true,
        toolAudit: true,
        generation: overrides.generation ?? 3,
        generationStartedAt: overrides.startedAt ?? NOW,
      },
    },
  }
}

function link(sessionId: string, generation: number, status: SessionLinkRecord['status'] = 'retired'): SessionLinkRecord {
  return {
    v: 1,
    sessionId,
    workspaceId: 'ws-a',
    taskId: '',
    role: 'commander',
    mode: 'new',
    createdAt: t(-86_400_000),
    generation,
    status,
    ...(status === 'retired' ? { retiredAt: t(-1000) } : {}),
  }
}

function userMessage(text: string, id = 'msg-1'): Record<string, unknown> {
  return { id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

function event(sourceKind: string, text: string): Record<string, unknown> {
  return { type: 'user/message', data: { source: { kind: sourceKind }, message: { content: [{ type: 'text', text }] } } }
}

interface HarnessOptions {
  cfg?: ConfigRecord
  links?: SessionLinkRecord[]
  events?: Record<string, Array<Record<string, unknown>>>
  archived?: boolean
  deliverError?: Error
  titles?: Record<string, string>
  pendingUserInput?: boolean
}

function harness(options: HarnessOptions = {}) {
  const prompts: Array<{ text: string; requestId: string }> = []
  const cfg = options.cfg ?? config()
  const links = options.links ?? [link('session-old', 2), link('session-new', 3, 'idle')]
  const events = options.events ?? {}
  const state = {
    deliverError: options.deliverError,
    archived: options.archived ?? false,
  }
  const redirector = createRotationRedirector({
    ctx: createFakeCtx(),
    getConfig: () => cfg,
    listSessionLinks: () => links,
    deliverUserMessage: async (text, requestId) => {
      if (state.deliverError !== undefined) throw state.deliverError
      prompts.push({ text, requestId })
      return { accepted: true }
    },
    getSessionEvents: async (sessionId) => (events[sessionId] ?? []) as never,
    readTitles: async (ids) =>
      new Map(ids.map((id) => [id, { title: options.titles?.[id] ?? '' }])),
    isArchived: () => state.archived,
    hasPendingUserInput: () => options.pendingUserInput === true,
  })
  return { redirector, prompts, state }
}

const enter = (messages: unknown[]): (() => Promise<PreStepDecisionLike>) => async () => ({ kind: 'enter', messages })

test('redirect: 新会话尚无用户消息 → 原话转投 + 旧会话注入「已转到新会话」', async () => {
  const host = harness()
  const message = userMessage('帮我看下导出开关')
  const decision = await host.redirector.handlePreStep(
    { agent: { id: 'session-old' }, messages: [message] },
    enter([message]),
  )
  assert.equal(host.prompts.length, 1)
  assert.equal(host.prompts[0]?.text, '帮我看下导出开关')
  assert.match(host.prompts[0]?.requestId ?? '', /^req_rot_msg-1$/)

  const messages = decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>
  assert.equal(messages.length, 2)
  assert.equal(messages[0], message)
  const context = messages[1]!
  assert.equal(context.source.kind, ROTATION_REDIRECT_KIND)
  assert.equal(context.source.generation, 2)
  assert.equal(context.source.newSessionId, 'session-new')
  assert.equal(context.source.newGeneration, 3)
  assert.match(String(context.source.summary), /已换任.*已转到新会话/)
  const text = context.content[0]!.text
  assert.match(text, /^<system-reminder>/)
  assert.match(text, /\[commander-rotation\] 已换任：这条消息已转到新会话/)
  assert.match(text, /第 2 任指挥官会话（旧会话，已退役）/)
  assert.match(text, /第 3 任/)
  assert.match(text, /ID：session-new/)
  assert.match(text, /已转到新会话/)
  assert.match(text, /不要回答用户问题本身/)
  assert.match(text, /<\/system-reminder>$/)
})

test('redirect: 新会话已有对话 → 不转投，只注入「请到新会话继续」', async () => {
  const host = harness({ events: { 'session-new': [event('user', '先看任务看板')] } })
  const message = userMessage('再问一个')
  const decision = await host.redirector.handlePreStep({ agent: { id: 'session-old' }, messages: [message] }, enter([message]))
  assert.equal(host.prompts.length, 0)
  const context = (decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, ROTATION_NOTICE_KIND)
  assert.match(String(context.source.summary), /请到新会话继续/)
  assert.match(context.content[0]!.text, /当前会话已经有对话，这条消息没有转投/)
  assert.match(context.content[0]!.text, /请提醒用户：换任已生效，请打开上面的新会话继续/)
})

test('redirect: 新会话只有交接简报（commander-handoff）不算已有对话', async () => {
  const host = harness({ events: { 'session-new': [event('commander-handoff', '第 2 任交接简报')] } })
  const message = userMessage('开场问题')
  await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([message]))
  assert.equal(host.prompts.length, 1)
  assert.equal(hasUserConversation([event('commander-handoff', 'brief')] as never), false)
  assert.equal(hasUserConversation([event('user', 'hi')] as never), true)
})

test('redirect: 新会话已有排队中的用户输入（首条事件未落盘）→ 不转投', async () => {
  const host = harness({ pendingUserInput: true })
  const message = userMessage('用户已在新会话里输入')
  const decision = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([message]))
  assert.equal(host.prompts.length, 0)
  const context = (decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, ROTATION_NOTICE_KIND)
  assert.match(context.content[0]!.text, /当前会话已经有对话，这条消息没有转投/)
})

test('redirect: 新会话已归档 → 不转投，提醒恢复会话', async () => {
  const host = harness({ archived: true })
  const message = userMessage('归档后提问')
  const decision = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([message]))
  assert.equal(host.prompts.length, 0)
  const context = (decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, ROTATION_NOTICE_KIND)
  assert.match(context.content[0]!.text, /当前会话已被归档，无法接收这条消息/)
  assert.match(context.content[0]!.text, /先在侧栏恢复该会话/)
})

test('redirect: 转投失败 → 提醒失败原因；下一次提问仍可重试', async () => {
  const host = harness({ deliverError: new Error('session is archived') })
  const message = userMessage('失败一次')
  const first = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([message]))
  assert.equal(host.prompts.length, 0)
  const context = (first.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, ROTATION_NOTICE_KIND)
  assert.match(context.content[0]!.text, /转投到当前会话，但失败了（session is archived）/)

  host.state.deliverError = undefined
  const second = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([userMessage('重试', 'msg-2')]))
  assert.equal(host.prompts.length, 1)
  const retried = (second.messages as Array<{ source: Record<string, unknown> }>)[1]!
  assert.equal(retried.source.kind, ROTATION_REDIRECT_KIND)
})

test('redirect: 多个旧会话同时提问 → 串行判定，只有第一条成为开场', async () => {
  const host = harness({ links: [link('session-old-a', 2), link('session-old-b', 2), link('session-new', 3, 'idle')] })
  const [a, b] = await Promise.all([
    host.redirector.handlePreStep({ agent: { id: 'session-old-a' } }, enter([userMessage('第一个旧会话', 'msg-a')])),
    host.redirector.handlePreStep({ agent: { id: 'session-old-b' } }, enter([userMessage('第二个旧会话', 'msg-b')])),
  ])
  assert.equal(host.prompts.length, 1)
  const kinds = [a, b].map((decision) => (decision.messages as Array<{ source: Record<string, unknown> }>)[1]!.source.kind)
  assert.deepEqual([...kinds].sort(), [ROTATION_NOTICE_KIND, ROTATION_REDIRECT_KIND].sort())
  assert.match(host.prompts[0]?.text ?? '', /第一个旧会话|第二个旧会话/)
})

test('redirect: 换任前 / 当前会话 / 非 retired / 旧代际不高于当前 → 一切照旧', async () => {
  const cases: Array<{ name: string; cfg: ConfigRecord; links: SessionLinkRecord[]; agentId: string }> = [
    { name: '当前会话', cfg: config(), links: [link('session-old', 2), link('session-new', 3, 'idle')], agentId: 'session-new' },
    { name: '未退役', cfg: config(), links: [link('session-old', 2, 'idle')], agentId: 'session-old' },
    { name: '同代', cfg: config({ generation: 2 }), links: [link('session-old', 2), link('session-new', 2, 'idle')], agentId: 'session-old' },
    { name: '未绑定', cfg: config({ sessionId: '' }), links: [link('session-old', 2)], agentId: 'session-old' },
  ]
  for (const item of cases) {
    const host = harness({ cfg: item.cfg, links: item.links })
    const message = userMessage(item.name)
    const decision = await host.redirector.handlePreStep({ agent: { id: item.agentId } }, enter([message]))
    assert.equal(host.prompts.length, 0, item.name)
    assert.equal((decision.messages as unknown[]).length, 1, item.name)
    assert.equal((decision.messages as unknown[])[0], message, item.name)
  }
})

test('redirect: 注入/系统消息、空文本、reject decision 不接管', async () => {
  const host = harness()
  const injected = { id: 'ctx-1', role: 'user', source: { kind: 'commander-session-reply' }, content: [{ type: 'text', text: '工作会话回复' }] }
  const first = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([injected]))
  assert.equal((first.messages as unknown[]).length, 1)
  const second = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([userMessage('   ')]))
  assert.equal((second.messages as unknown[]).length, 1)
  const reject = await host.redirector.handlePreStep({ agent: { id: 'session-old' } }, async () => ({ kind: 'reject' }))
  assert.equal(reject.kind, 'reject')
  assert.equal(host.prompts.length, 0)
})

test('redirect: 新会话事件读取失败 → 按「无法确认空会话」处理，不转投', async () => {
  const redirector = createRotationRedirector({
    ctx: createFakeCtx(),
    getConfig: () => config(),
    listSessionLinks: () => [link('session-old', 2), link('session-new', 3, 'idle')],
    deliverUserMessage: async () => ({ accepted: true }),
    getSessionEvents: async () => {
      throw new Error('cold session unreadable')
    },
  })
  const message = userMessage('读不到事件')
  const decision = await redirector.handlePreStep({ agent: { id: 'session-old' } }, enter([message]))
  const context = (decision.messages as Array<{ source: Record<string, unknown> }>)[1]!
  assert.equal(context.source.kind, ROTATION_NOTICE_KIND)
})
