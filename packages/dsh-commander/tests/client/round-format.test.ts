/**
 * 回归测试：外壳看板的轮次文案曾渲染成「第 {round} 轮」占位符。
 *
 * 根因有两层：
 *   1. 壳内 t（BubbleApp/WindowApp）只接受 key，忽略第二个 vars 参数，模板原样进 DOM；
 *   2. 轮次缺失时用 `round ?? 1` 兜底，没有降级文案。
 * 现在统一经 formatRound / roundNumber，且 t 自己负责插值。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  createTranslate, fallbackTranslate, formatRound, interpolate, roundNumber, wrapTranslate,
} from '../../src/client/locales.ts'

const zh = createTranslate('zh')
const en = createTranslate('en')

test('createTranslate 插值 {round}，不再把占位符当字面量', () => {
  const text = zh('board.round.badge', { round: 3 })
  assert.equal(text, '第 3 轮')
  assert.equal(text.includes('{round}'), false)
  assert.equal(en('board.round.badge', { round: 3 }), 'Round 3')
  assert.equal(zh('board.drawer.roundAcceptance', { round: 3 }), '第 3 轮验收')
  assert.equal(zh('board.drawer.continueRound', { round: 4 }), '继续派发 · 第 4 轮')
})

test('formatRound 有轮次显示真实数字，无轮次降级为「第 — 轮」', () => {
  assert.equal(formatRound(zh, 1), '第 1 轮')
  assert.equal(formatRound(zh, 3), '第 3 轮')
  assert.equal(formatRound(en, 2), 'Round 2')
  assert.equal(roundNumber(1), '1')
  for (const unknown of [undefined, null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, '3', {}, []]) {
    const text = formatRound(zh, unknown)
    assert.equal(text, '第 — 轮', `round=${String(unknown)}`)
    assert.equal(text.includes('{round}'), false, `round=${String(unknown)} 泄漏占位符`)
  }
})

test('roundNumber 未知轮次统一降级，不做隐式默认 1', () => {
  assert.equal(roundNumber(3), '3')
  assert.equal(roundNumber(3.9), '3')
  assert.equal(roundNumber(undefined), '—')
  assert.equal(roundNumber(null), '—')
  assert.equal(roundNumber(0), '—')
  assert.equal(roundNumber(Number.NaN), '—')
})

test('wrapTranslate 让忽略 vars 的壳内 t 也能插值（壳内根因）', () => {
  // 旧壳内 t 的真实形状：只吃 key，第二个参数被丢弃。
  const ignoring = (key: string): string => ({ 'board.round.badge': '第 {round} 轮' } as Record<string, string>)[key] ?? key
  const t = wrapTranslate(ignoring)
  assert.equal(t('board.round.badge', { round: 7 }), '第 7 轮')
  // 已经插值过的实现保持幂等，不会二次替换。
  assert.equal(wrapTranslate(zh)('board.round.badge', { round: 7 }), '第 7 轮')
})

test('fallbackTranslate 支持插值，headless 路径也不会漏占位符', () => {
  assert.equal(fallbackTranslate('board.round.badge', { round: 5 }), '第 5 轮')
  assert.equal(fallbackTranslate('board.round.badge', { round: '—' }), '第 — 轮')
})

test('interpolate 只替换已知变量，缺失变量保留原样供测试发现', () => {
  assert.equal(interpolate('第 {round} 轮', { round: 2 }), '第 2 轮')
  assert.equal(interpolate('第 {round} 轮', {}), '第 {round} 轮')
  assert.equal(interpolate('第 {round} 轮'), '第 {round} 轮')
  assert.equal(interpolate('{a}-{b}', { a: 1, b: 2 }), '1-2')
})

test('看板组件统一经 formatRound/roundNumber，不再把轮次直接丢给裸 t', () => {
  const dir = fileURLToPath(new URL('../../src/client/', import.meta.url))
  for (const file of ['BoardPage.tsx', 'ArchivePane.tsx', 'DispatchCard.tsx']) {
    const text = readFileSync(`${dir}${file}`, 'utf8')
    assert.equal(text.includes("'board.round.badge'"), false, `${file} 仍直接调用 board.round.badge`)
    // data-current 只做视觉高亮判断，允许保留 `round ?? 1`；展示文案不允许。
    const fallbackLines = text.split('\n').filter(line => (/round\s*\?\?\s*1/u.test(line) && !line.includes('data-current=')))
    assert.deepEqual(fallbackLines, [], `${file} 展示文案仍有 round ?? 1 兜底`)
  }
})
