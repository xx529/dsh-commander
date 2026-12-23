// 回归：任务卡「预览会话」的只读 SessionReference 生命周期与二次跳转。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SESSION_PREVIEW_SOURCE, createSessionPreview,
} from '../../src/client/session-preview.ts'
import type { SessionsServiceLike } from '../../src/client/types.ts'

interface RetainCall {
  target: string
  source: string
  released: boolean
}

function fakeSessions(options: { fail?: boolean; ready?: () => Promise<unknown> } = {}): {
  service: SessionsServiceLike
  calls: RetainCall[]
} {
  const calls: RetainCall[] = []
  const service: SessionsServiceLike = {
    retain(target, { source }) {
      if (options.fail === true) throw new Error('gone')
      const call: RetainCall = { target, source, released: false }
      calls.push(call)
      return {
        sessionId: target,
        binding: {},
        ...(options.ready === undefined ? {} : { ready: options.ready() }),
        release() { call.released = true },
      }
    },
  }
  return { service, calls }
}

test('预览 retain 当前轮主会话，并标独立 source；关闭释放引用', () => {
  const { service, calls } = fakeSessions()
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => 'failed',
  })
  let notified = 0
  preview.subscribe(() => { notified += 1 })

  assert.equal(preview.open({ sessionId: 'sess_new', title: '新会话', subtitle: '任务' }), true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.target, 'sess_new', '只认调用方给出的当前轮主会话')
  assert.equal(calls[0]?.source, SESSION_PREVIEW_SOURCE)
  assert.equal(notified, 1)
  assert.equal(preview.getSnapshot().open, true)

  preview.close()
  assert.equal(calls[0]?.released, true)
  assert.equal(preview.getSnapshot().open, false)
  assert.equal(notified, 2)
})

test('重复打开同一会话不重复 retain；切换目标先释放旧引用', () => {
  const { service, calls } = fakeSessions()
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => 'failed',
  })
  preview.open({ sessionId: 'sess_new' })
  preview.open({ sessionId: 'sess_new' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.released, false)

  preview.open({ sessionId: 'sess_old' })
  assert.equal(calls[0]?.released, true, '打开新目标前释放旧引用')
  assert.equal(calls.length, 2)
  preview.dispose()
  assert.equal(calls[1]?.released, true)
  assert.equal(preview.getSnapshot().open, false)
})

test('sessions 服务缺席时 open 返回 false，调用方退回直接打开', () => {
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => undefined,
    failureMessage: () => 'failed',
  })
  assert.equal(preview.open({ sessionId: 'sess_new' }), false)
  assert.equal(preview.getSnapshot().open, false)
})

test('retain 失败（会话不存在）时弹层进入错误态而不是崩溃', () => {
  const { service } = fakeSessions({ fail: true })
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => '无法预览该会话',
  })
  assert.equal(preview.open({ sessionId: 'sess_gone' }), true)
  const state = preview.getSnapshot()
  assert.equal(state.open, true)
  assert.equal(state.open && state.error, '无法预览该会话')
  preview.close()
  assert.equal(preview.getSnapshot().open, false)
})

test('「打开会话」先关预览并释放引用，再调用 uiWorkspace.openSession', () => {
  const { service, calls } = fakeSessions()
  const opened: string[] = []
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    openSession: (sessionId) => { opened.push(sessionId) },
    failureMessage: () => 'failed',
  })
  preview.open({ sessionId: 'sess_new' })
  preview.jump()
  assert.equal(calls[0]?.released, true)
  assert.equal(preview.getSnapshot().open, false)
  assert.deepEqual(opened, ['sess_new'])
})

test('composer 链只为当前预览目标选举；普通会话/关闭后返回 null', () => {
  const { service } = fakeSessions()
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => 'failed',
  })
  assert.equal(preview.selectComposer('sess_new'), null)
  preview.open({ sessionId: 'sess_new' })
  assert.deepEqual(preview.selectComposer('sess_new'), { sessionId: 'sess_new' })
  assert.equal(preview.selectComposer('sess_old'), null)
  assert.equal(preview.selectComposer(undefined), null)
  preview.close()
  assert.equal(preview.selectComposer('sess_new'), null)
})

test('空 sessionId 不 retain；sessions 通过 ctx.get 惰性解析', () => {
  const { service, calls } = fakeSessions()
  const ctx = { get: (name: string) => (name === 'sessions' ? service : undefined) }
  const preview = createSessionPreview(ctx as never, { failureMessage: () => 'failed' })
  assert.equal(preview.open({ sessionId: '   ' }), false)
  assert.equal(calls.length, 0)
  assert.equal(preview.open({ sessionId: 'sess_new' }), true)
  assert.equal(calls.length, 1)
})


test('ready 被拒绝时进入 failed（保留引用供 fallback），关闭后清理', async () => {
  const { service, calls } = fakeSessions({ ready: () => Promise.reject(new Error('boom')) })
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => 'retain failed',
    loadFailureMessage: () => '加载失败',
  })
  preview.open({ sessionId: 'sess_new' })
  await new Promise(resolve => setTimeout(resolve, 0))
  const state = preview.getSnapshot()
  assert.equal(state.open, true)
  assert.equal(state.open && state.phase, 'failed')
  assert.equal(state.open && state.failure, '加载失败')
  assert.equal(state.open && state.reference !== undefined, true)
  preview.close()
  assert.equal(calls[0]?.released, true)
})

test('首屏历史打开超过阈值会标记 slow / timedOut，close 会清掉定时器', async () => {
  const never = new Promise<never>(() => {})
  const { service, calls } = fakeSessions({ ready: () => never })
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => 'failed',
    slowAfterMs: 5,
    timeoutAfterMs: 20,
  })
  preview.open({ sessionId: 'sess_new' })
  await new Promise(resolve => setTimeout(resolve, 12))
  assert.equal(preview.getSnapshot().open && preview.getSnapshot().slow, true)
  await new Promise(resolve => setTimeout(resolve, 20))
  const state = preview.getSnapshot()
  assert.equal(state.open && state.timedOut, true)
  assert.equal(state.open && state.phase, 'loading')
  preview.close()
  assert.equal(calls[0]?.released, true)
  await new Promise(resolve => setTimeout(resolve, 15))
  assert.equal(preview.getSnapshot().open, false)
})

test('reload 释放旧引用并重新 retain，attempt 递增；reload 可独立调用', async () => {
  const ready: Array<Promise<void>> = []
  const { service, calls } = fakeSessions({ ready: () => new Promise<void>(resolve => { ready.push(resolve) }) })
  const preview = createSessionPreview({} as never, {
    resolveSessions: () => service,
    failureMessage: () => 'failed',
  })
  preview.open({ sessionId: 'sess_new', title: 'T' })
  const first = preview.getSnapshot()
  assert.equal(first.open && first.attempt, 1)
  const reloaded = preview.reload()
  assert.equal(reloaded, true)
  assert.equal(calls[0]?.released, true)
  assert.equal(calls.length, 2)
  const second = preview.getSnapshot()
  assert.equal(second.open && second.attempt, 2)
  ready[0]?.()
  await Promise.resolve()
  assert.equal(preview.getSnapshot().open && preview.getSnapshot().phase, 'loading')
  ready[1]?.()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(preview.getSnapshot().open && preview.getSnapshot().phase, 'ready')
  preview.close()
})
