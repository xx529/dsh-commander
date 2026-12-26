/**
 * ```dsh-ui 围栏解析/校验（纯函数）。
 *
 * 这些用例在旧实现上必然失败：旧版 commander 的聊天渲染（WindowMarkdown /
 * MarkdownText）根本不认识 dsh-ui 语言，围栏只会作为普通代码块输出。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DSH_UI_MAX_CHARS, DSH_UI_MAX_DEPTH, DSH_UI_SUPPORTED_TYPES,
  parseDshUi, validateRoot,
} from '../../src/client/dsh-ui-spec.ts'

const fullSpec = {
  title: '季度看板',
  gap: 10,
  items: [
    { type: 'callout', tone: 'success', title: '结论', content: '全部通过' },
    { type: 'table', columns: ['指标', '数值'], rows: [['营收', '¥128,430'], ['订单', 1024]], types: ['text', 'num'] },
    { type: 'keyvalue', pairs: [{ key: '负责人', value: 'Hang' }] },
    { type: 'steps', current: 1, steps: [{ title: '调研', desc: '读代码' }, { title: '实现' }] },
    { type: 'list', items: ['第一条', { title: '第二条', desc: '说明' }] },
    { type: 'card', title: '卡片', items: [{ type: 'badge', label: 'OK', tone: 'success' }] },
    { type: 'stat', label: '总营收', value: '¥128,430', delta: '+12.4%', spark: [1, 2, 3] },
    { type: 'badge', label: '进行中', tone: 'accent' },
    { type: 'progress', label: '完成率', value: 82, variant: 'bar', target: 90 },
    { type: 'progress', label: '环形', value: 60, variant: 'ring' },
    { type: 'chart', kind: 'bars', data: [{ label: '一月', value: 98 }, { label: '二月', value: 112 }] },
    { type: 'chart', kind: 'line', data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }], series: [{ label: 'S1', data: [{ label: 'A', value: 3 }] }] },
    { type: 'chart', kind: 'donut', data: [{ label: 'A', value: 40 }, { label: 'B', value: 60 }] },
    { type: 'row', items: [{ type: 'text', content: '左' }, { type: 'text', content: '右' }] },
    { type: 'grid', cols: 2, items: [{ type: 'divider' }, { type: 'hero', title: '英雄', value: '99%' }] },
  ],
}

test('parses the full supported component vocabulary', () => {
  const result = parseDshUi(JSON.stringify(fullSpec))
  assert.equal(result.ok, true, result.ok ? '' : JSON.stringify(result))
  if (!result.ok) return
  assert.equal(result.spec.title, '季度看板')
  assert.equal(result.spec.gap, 10)
  assert.equal(result.spec.items.length, fullSpec.items.length)
  for (const type of ['callout', 'table', 'keyvalue', 'steps', 'list', 'card', 'stat', 'badge', 'progress', 'chart']) {
    assert.ok(DSH_UI_SUPPORTED_TYPES.includes(type as never), type)
    assert.ok(result.spec.items.some(node => node.type === type), type)
  }
})

test('accepts a bare array root and a single node root', () => {
  const arrayRoot = validateRoot([{ type: 'badge', label: 'A' }])
  assert.equal(arrayRoot.ok, true)
  const single = validateRoot({ type: 'callout', content: 'single' })
  assert.equal(single.ok, true)
  if (single.ok) assert.equal(single.spec.items.length, 1)
})

test('invalid JSON degrades with a readable detail instead of throwing', () => {
  const result = parseDshUi('{ "items": [ { "type": "callout", "content": "x" } ')
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.reason, 'invalid-json')
  assert.ok((result.detail ?? '').length > 0)
})

test('whitespace-only / empty body is invalid JSON, not a crash', () => {
  for (const raw of ['', '   \n  ']) {
    const result = parseDshUi(raw)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.reason, 'invalid-json')
  }
})

test('unknown component types are rejected with the offending type name', () => {
  const top = parseDshUi(JSON.stringify({ items: [{ type: 'hologram', foo: 1 }] }))
  assert.equal(top.ok, false)
  if (!top.ok) {
    assert.equal(top.reason, 'unknown-type')
    assert.equal(top.type, 'hologram')
  }
  const nested = parseDshUi(JSON.stringify({ items: [{ type: 'card', items: [{ type: 'callout', content: 'ok' }, { type: 'mystery' }] }] }))
  assert.equal(nested.ok, false)
  if (!nested.ok) {
    assert.equal(nested.reason, 'unknown-type')
    assert.equal(nested.type, 'mystery')
  }
})

test('oversized bodies are rejected before JSON.parse', () => {
  const big = `{"items":[{"type":"callout","content":"${'x'.repeat(DSH_UI_MAX_CHARS)}"}]}`
  assert.ok(big.length > DSH_UI_MAX_CHARS)
  const result = parseDshUi(big)
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.reason, 'too-large')
})

test('too-deep and too-many-node trees degrade instead of blowing the stack', () => {
  let deep: unknown = { type: 'callout', content: 'leaf' }
  for (let i = 0; i < DSH_UI_MAX_DEPTH + 2; i += 1) deep = { type: 'card', items: [deep] }
  const deepResult = parseDshUi(JSON.stringify({ items: [deep] }))
  assert.equal(deepResult.ok, false)
  if (!deepResult.ok) assert.equal(deepResult.reason, 'too-deep')

  const many = Array.from({ length: 320 }, () => ({ type: 'badge', label: 'x' }))
  const manyResult = parseDshUi(JSON.stringify({ items: many }))
  assert.equal(manyResult.ok, false)
  if (!manyResult.ok) assert.equal(manyResult.reason, 'too-large')
})

test('missing or malformed fields are rejected with a field path', () => {
  const cases: Array<[unknown, string]> = [
    [{ items: [{ type: 'callout' }] }, 'content'],
    [{ items: [{ type: 'table', columns: ['a'], rows: 'nope' }] }, 'rows'],
    [{ items: [{ type: 'keyvalue', pairs: [{ key: 'a' }] }] }, 'pairs'],
    [{ items: [{ type: 'steps', steps: [{}] }] }, 'steps'],
    [{ items: [{ type: 'list', items: [42] }] }, 'items[0]'],
    [{ items: [{ type: 'card' }] }, 'items'],
    [{ items: [{ type: 'stat', label: 'x' }] }, 'value'],
    [{ items: [{ type: 'badge' }] }, 'label'],
    [{ items: [{ type: 'progress', value: '82%' }] }, 'value'],
    [{ items: [{ type: 'chart', data: [{ label: 'a', value: 'x' }] }] }, 'data[0]'],
    [{ items: [{ type: 'chart', kind: 'bars' }] }, 'data'],
    [{ items: [{ type: 'text' }] }, 'content'],
  ]
  for (const [value, needle] of cases) {
    if (needle === '') continue
    const result = validateRoot(value)
    assert.equal(result.ok, false, JSON.stringify(value))
    if (!result.ok) {
      assert.equal(result.reason, 'invalid-shape', JSON.stringify(value))
      assert.ok((result.detail ?? '').includes(needle), `${result.detail} should mention ${needle}`)
    }
  }
})

test('non-object roots and empty item lists are invalid shapes', () => {
  for (const value of [null, 42, 'text', {}, { items: 'x' }, { items: [] }, [null]]) {
    const result = validateRoot(value)
    assert.equal(result.ok, false, JSON.stringify(value))
    if (!result.ok) assert.equal(result.reason, 'invalid-shape')
  }
})

test('parser never throws for arbitrary input strings', () => {
  for (const raw of ['{', ']', 'null', 'true', '"str"', '[]', '{"items":[null]}', '{"items":[{"type":1}]}']) {
    assert.doesNotThrow(() => parseDshUi(raw), raw)
  }
})
