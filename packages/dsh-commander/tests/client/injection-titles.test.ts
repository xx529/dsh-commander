import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INJECTION_TITLE_ATTRIBUTE,
  collectInjectionTitles,
  titleInjectionCards,
} from '../../src/client/injection-titles.ts'

const commanderNode = (key: string, title: string) => ({
  key,
  data: { source: { kind: 'commander-task-continue', previewTitle: title } },
})

test('collectInjectionTitles reads the nodes.values() snapshot shape', () => {
  const titles = collectInjectionTitles({
    nodes: {
      values: () => [
        commanderNode('k1', '任务续派 · 优化登录重试'),
        { key: 'k2', data: { source: { kind: 'user' } } },
        { key: 'k3', data: { source: { kind: 'commander-session-reply', previewTitle: '任务回报 · 第 1 轮 · 登录重试' } } },
        { key: 'k4', data: { source: { kind: 'commander-task-status', previewTitle: '   ' } } },
        { key: 'k5', data: { source: { kind: 'commander-task-status', previewTitle: 42 } } },
        // 旧消息没有 previewTitle：必须保持 DSH 默认标题，不能被回填。
        { key: 'k6', data: { source: { kind: 'commander-task-continue' } } },
      ],
    },
  })
  assert.deepEqual([...titles.entries()], [
    ['k1', '任务续派 · 优化登录重试'],
    ['k3', '任务回报 · 第 1 轮 · 登录重试'],
  ])
})

test('collectInjectionTitles also reads the order + nodes.get() shape', () => {
  const rows = new Map<string, unknown>([
    ['a', commanderNode('a', '依赖解锁 · 数据导出联调')],
    ['b', { key: 'b', data: { source: { kind: 'diff-comment' } } }],
  ])
  const titles = collectInjectionTitles({
    order: ['a', 'b', 'missing'],
    nodes: { get: (key: string) => rows.get(key) },
  })
  assert.deepEqual([...titles.keys()], ['a'])
  assert.equal(titles.get('a'), '依赖解锁 · 数据导出联调')
})

test('collectInjectionTitles tolerates malformed snapshots', () => {
  for (const snapshot of [undefined, null, {}, { nodes: null }, { nodes: { values: () => 'nope' } }]) {
    assert.equal(collectInjectionTitles(snapshot).size, 0)
  }
})

interface FakeTitleSpan {
  tagName: string
  textContent: string | null
  querySelector: (selector: string) => unknown
}

interface FakeCard {
  getAttribute: (name: string) => string | null
  setAttribute: (name: string, value: string) => void
  querySelector: (selector: string) => unknown
  titleSpan: FakeTitleSpan
  attributes: Map<string, string>
}

function fakeCard(key: string | undefined, title: string): FakeCard {
  const titleSpan: FakeTitleSpan = { tagName: 'SPAN', textContent: title, querySelector: () => null }
  const iconSpan = { tagName: 'SPAN', textContent: '', querySelector: () => ({ tagName: 'svg' }) }
  const header = { children: [iconSpan, titleSpan, { tagName: 'TIME' }, { tagName: 'SPAN' }] }
  const attributes = new Map<string, string>()
  if (key !== undefined) attributes.set('data-chat-node-key', key)
  return {
    attributes,
    titleSpan,
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => { attributes.set(name, value) },
    querySelector: (selector) => (selector === 'button[aria-expanded]' ? header : null),
  }
}

const fakeDocument = (cards: readonly FakeCard[]): Document => ({
  querySelectorAll: () => cards,
}) as unknown as Document

test('titleInjectionCards rewrites only cards with a published commander title', () => {
  const ours = fakeCard('k1', '收到执行请求')
  const other = fakeCard('k2', '收到执行请求')
  const noKey = fakeCard(undefined, '收到执行请求')
  const titles = new Map([['k1', '任务续派 · 优化登录重试']])

  assert.equal(titleInjectionCards(fakeDocument([ours, other, noKey]), titles), 1)
  assert.equal(ours.titleSpan.textContent, '任务续派 · 优化登录重试')
  assert.equal(ours.attributes.get(INJECTION_TITLE_ATTRIBUTE), '')
  assert.equal(other.titleSpan.textContent, '收到执行请求')
  assert.equal(other.attributes.has(INJECTION_TITLE_ATTRIBUTE), false)
  assert.equal(noKey.titleSpan.textContent, '收到执行请求')

  // 幂等：聊天重渲染后可以反复调用；标题一致就不再次改文本。
  assert.equal(titleInjectionCards(fakeDocument([ours]), titles), 1)
  assert.equal(ours.titleSpan.textContent, '任务续派 · 优化登录重试')
})

test('titleInjectionCards does not touch unknown keys or empty maps', () => {
  const card = fakeCard('k1', '收到执行请求')
  assert.equal(titleInjectionCards(fakeDocument([card]), new Map()), 0)
  assert.equal(titleInjectionCards(fakeDocument([card]), new Map([['k9', '别的']])), 0)
  assert.equal(card.titleSpan.textContent, '收到执行请求')
})
