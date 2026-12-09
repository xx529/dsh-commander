/**
 * 原生壳审批/提问对账同步的单测：首屏漏拉后必须能补回来，且不能误删请求在途期间新到的卡。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fetchNativeAttention,
  reconcileAttention,
  startNativeAttentionSync,
} from '../../src/client/native-attention.ts'

interface Row { id: string; at?: number; title?: string }

test('reconcileAttention keeps an item created while the request was in flight', () => {
  const previous: Row[] = [
    { id: 'old', at: 1000 },
    { id: 'new', at: 5000 },
  ]
  const next: Row[] = [{ id: 'fetched', at: 900 }]
  const merged = reconcileAttention(previous, next, 2000)
  assert.deepEqual(merged.map(item => item.id), ['fetched', 'new'])
})

test('reconcileAttention lets the fetched row override the same id', () => {
  const previous: Row[] = [{ id: 'a', at: 1000, title: 'old' }]
  const next: Row[] = [{ id: 'a', at: 1000, title: 'new' }]
  assert.equal(reconcileAttention(previous, next, 2000)[0]?.title, 'new')
})

test('reconcileAttention removes a stale row that is no longer pending', () => {
  const previous: Row[] = [{ id: 'resolved', at: 1000 }]
  assert.deepEqual(reconcileAttention(previous, [], 2000), [])
})

test('fetchNativeAttention parses both lists', async () => {
  const fetcher = (async (url: string) => ({
    ok: true,
    json: async () => url.includes('approvals') ? { approvals: [{ id: 'a' }] } : { questions: [{ id: 'q' }] },
  })) as unknown as typeof fetch
  assert.deepEqual(await fetchNativeAttention(fetcher), {
    approvals: [{ id: 'a' }],
    questions: [{ id: 'q' }],
  })
})

test('fetchNativeAttention returns null on transport or HTTP failure', async () => {
  const failing = (async () => { throw new Error('offline') }) as unknown as typeof fetch
  assert.equal(await fetchNativeAttention(failing), null)
  const notOk = (async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch
  assert.equal(await fetchNativeAttention(notOk), null)
})

test('startNativeAttentionSync retries a failed first fetch and then applies', async () => {
  let calls = 0
  const applied: string[][] = []
  const fetcher = (async (url: string) => {
    calls += 1
    if (calls <= 2) throw new Error('host not ready')
    return {
      ok: true,
      json: async () => url.includes('approvals') ? { approvals: [{ id: 'a1' }] } : { questions: [] },
    }
  }) as unknown as typeof fetch
  const handle = startNativeAttentionSync({
    fetcher,
    intervalMs: 10,
    retryDelays: [1, 1, 1],
    apply: (data) => { applied.push(data.approvals.map(item => (item as { id: string }).id)) },
  })
  // 全量测试并发时固定 40ms 会偶发超时；改为有限轮询，等重试真正落地。
  const deadline = Date.now() + 2_000
  while (applied.length === 0 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5))
  handle.stop()
  assert.ok(applied.length >= 1)
  assert.deepEqual(applied[0], ['a1'])
})

test('startNativeAttentionSync sync() forces an immediate refetch and stop() silences it', async () => {
  let calls = 0
  const fetcher = (async (url: string) => {
    calls += 1
    return {
      ok: true,
      json: async () => url.includes('approvals') ? { approvals: [] } : { questions: [] },
    }
  }) as unknown as typeof fetch
  let applied = 0
  const handle = startNativeAttentionSync({
    fetcher,
    intervalMs: 10_000,
    retryDelays: [10_000],
    apply: () => { applied += 1 },
  })
  await new Promise(resolve => setTimeout(resolve, 15))
  const before = applied
  handle.sync()
  await new Promise(resolve => setTimeout(resolve, 15))
  assert.ok(applied > before)
  handle.stop()
  const atStop = calls
  handle.sync()
  await new Promise(resolve => setTimeout(resolve, 15))
  assert.equal(calls, atStop)
})
