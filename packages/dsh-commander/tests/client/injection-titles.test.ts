import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INJECTION_TITLE_ATTRIBUTE,
  collectInjectionTitles,
  injectionTitlesEqual,
  publishInjectionTitles,
  subscribeInjectionTitles,
  titleInjectionCards,
  withdrawInjectionTitles,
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
        { key: 'k3', data: { source: { kind: 'commander-session-reply', previewTitle: '任务回报 · 登录重试 · 第 1 轮' } } },
        { key: 'k4', data: { source: { kind: 'commander-task-status', previewTitle: '   ' } } },
        { key: 'k5', data: { source: { kind: 'commander-task-status', previewTitle: 42 } } },
        { key: 'k7', data: { source: { kind: 'task-comment', previewTitle: '任务评论 · 登录重试' } } },
        // 旧消息没有 previewTitle：必须保持 DSH 默认标题，不能被回填。
        { key: 'k6', data: { source: { kind: 'commander-task-continue' } } },
      ],
    },
  })
  assert.deepEqual([...titles.entries()], [
    ['k1', '任务续派 · 优化登录重试'],
    ['k3', '任务回报 · 登录重试 · 第 1 轮'],
    ['k7', '任务评论 · 登录重试'],
  ])
})

test('task-comment previewTitle reaches the rendered card title instead of the DSH default', () => {
  const titles = collectInjectionTitles({
    nodes: { values: () => [{ key: 'c1', data: { source: { kind: 'task-comment', previewTitle: '任务评论 · 续派联调' } } }] },
  })
  const card = fakeCard('c1', '收到执行请求')
  titleInjectionCards(fakeDocument([card]), titles)
  assert.equal(card.titleSpan.textContent, '任务评论 · 续派联调')
  assert.equal(card.titleSpan.textContent === '收到执行请求', false)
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
  hasAttribute: (name: string) => boolean
  querySelector: (selector: string) => unknown
  titleSpan: FakeTitleSpan
  attributes: Map<string, string>
  writes: string[]
}

function fakeCard(key: string | undefined, title: string): FakeCard {
  const titleSpan: FakeTitleSpan = { tagName: 'SPAN', textContent: title, querySelector: () => null }
  const iconSpan = { tagName: 'SPAN', textContent: '', querySelector: () => ({ tagName: 'svg' }) }
  const header = { children: [iconSpan, titleSpan, { tagName: 'TIME' }, { tagName: 'SPAN' }] }
  const attributes = new Map<string, string>()
  const writes: string[] = []
  if (key !== undefined) attributes.set('data-chat-node-key', key)
  return {
    attributes,
    writes,
    titleSpan,
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => { writes.push(name); attributes.set(name, value) },
    hasAttribute: (name) => attributes.has(name),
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

test('injectionTitlesEqual compares content, not map identity', () => {
  assert.equal(injectionTitlesEqual(new Map(), new Map()), true)
  assert.equal(injectionTitlesEqual(new Map([['k1', '甲']]), new Map([['k1', '甲']])), true)
  assert.equal(injectionTitlesEqual(new Map([['k1', '甲']]), new Map([['k1', '乙']])), false)
  assert.equal(injectionTitlesEqual(new Map([['k1', '甲']]), new Map([['k2', '甲']])), false)
  assert.equal(injectionTitlesEqual(new Map([['k1', '甲']]), new Map()), false)
})

test('titleInjectionCards marks a card once and writes no DOM when already titled', () => {
  const card = fakeCard('k1', '收到执行请求')
  const titles = new Map([['k1', '任务续派 · 优化登录重试']])
  assert.equal(titleInjectionCards(fakeDocument([card]), titles), 1)
  const afterFirst = card.writes.length
  for (let index = 0; index < 20; index += 1) titleInjectionCards(fakeDocument([card]), titles)
  // 第二轮起标题已一致：既不再改文本，也不再重复写标记属性。
  assert.equal(card.writes.length, afterFirst)
  assert.equal(card.writes.filter((name) => name === INJECTION_TITLE_ATTRIBUTE).length, 1)
})

test('titleInjectionCards preserves the existing text node instead of replacing textContent', () => {
  const text = { nodeType: 3, nodeValue: '收到执行请求' }
  const span = {
    tagName: 'SPAN',
    get textContent(): string { return text.nodeValue },
    set textContent(value: string) { text.nodeValue = value },
    firstChild: text,
    lastChild: text,
    querySelector: () => null,
  }
  const icon = { tagName: 'SPAN', textContent: '', querySelector: () => ({ tagName: 'svg' }) }
  const header = { children: [icon, span, { tagName: 'TIME' }, { tagName: 'SPAN' }] }
  const attributes = new Map<string, string>([['data-chat-node-key', 'k1']])
  const card = {
    attributes,
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attributes.set(name, value) },
    hasAttribute: (name: string) => attributes.has(name),
    querySelector: (selector: string) => (selector === 'button[aria-expanded]' ? header : null),
  }
  titleInjectionCards(fakeDocument([card as unknown as FakeCard]), new Map([['k1', '任务续派 · 优化登录重试']]))
  assert.equal(span.firstChild, text)
  assert.equal(text.nodeValue, '任务续派 · 优化登录重试')
})

test('titleInjectionCards circuit-breaks a card that keeps being reset by another writer', () => {
  const card = fakeCard('k1', '收到执行请求')
  const titles = new Map([['k1', '任务续派 · 优化登录重试']])
  for (let index = 0; index < 12; index += 1) {
    card.titleSpan.textContent = '收到执行请求' // 模拟另一个观察者/React 每次重置
    titleInjectionCards(fakeDocument([card]), titles)
    assert.equal(card.titleSpan.textContent, '任务续派 · 优化登录重试')
  }
  // 第 13 次仍在 1s 窗口内：熔断，保持最后写下的标题，不再参与互相改写。
  card.titleSpan.textContent = '收到执行请求'
  titleInjectionCards(fakeDocument([card]), titles)
  assert.equal(card.titleSpan.textContent, '收到执行请求')
  // 发布新标题会重置预算，新标题仍能写进去。
  const next = new Map([['k1', '任务续派 · 另一个标题']])
  card.titleSpan.textContent = '收到执行请求'
  titleInjectionCards(fakeDocument([card]), next)
  assert.equal(card.titleSpan.textContent, '任务续派 · 另一个标题')
})


test('publishInjectionTitles notifies only when the title map changes', () => {
  let calls = 0
  const unsubscribe = subscribeInjectionTitles(() => { calls += 1 })
  try {
    withdrawInjectionTitles()
    assert.equal(calls, 1)
    publishInjectionTitles({ nodes: { values: () => [commanderNode('k1', '任务续派 · 甲')] } })
    assert.equal(calls, 2)
    // 流式输出会让快照对象每帧都变，但标题映射内容不变：不能再通知 DOM 桥。
    publishInjectionTitles({ nodes: { values: () => [commanderNode('k1', '任务续派 · 甲')] } })
    assert.equal(calls, 2)
    publishInjectionTitles({ nodes: { values: () => [commanderNode('k1', '任务续派 · 乙')] } })
    assert.equal(calls, 3)
  } finally {
    unsubscribe()
    withdrawInjectionTitles()
  }
})
