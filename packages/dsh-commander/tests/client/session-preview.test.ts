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

function fakeSessions(options: { fail?: boolean } = {}): {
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
