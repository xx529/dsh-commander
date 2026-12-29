/**
 * v0.5.42 · 「看板 / 回收站」视图切换移入筛选行最右侧。
 *
 * 用户反馈：顶部独占的「看板 10 / 回收站 752」一行白占垂直空间，希望移到下一行
 * （筛选/搜索/详细紧凑）最右侧，省出高度给任务板内容。这里锁住实现的结构不变量：
 *  - 顶部独立 header 行已删除（BoardPage / STYLES 均无 .dshc-board-header）；
 *  - 视图切换在筛选行内、是右侧尾组 filter-tail 的最后一项（DOM 最右）；
 *  - 回收站视图仍用同一个筛选行壳，只保留右侧切换（看板筛选控件不重复出现）；
 *  - 视图切换压到 24px 行高（与筛选/密度同高），焦点样式、aria、hover 提示保留；
 *  - ≤500px 尾组整组换第二行（刻意响应式，不是零散换行）。
 *
 * 行为/几何由 tests/client/harness/board-view-tabs.mjs（jsdom + Chrome）验证。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { STYLES } from '../../src/client/styles.ts'
import { DICTIONARIES, fallbackTranslate } from '../../src/client/locales.ts'

const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')

function block(css: string, selector: string): string {
  const head = `${selector} {`
  const start = css.indexOf(head)
  assert.ok(start >= 0, `missing block ${head}`)
  const open = start + head.length - 1
  const close = css.indexOf('}', open + 1)
  assert.ok(close > open, `unterminated block ${head}`)
  return css.slice(open + 1, close)
}

test('顶部独立视图切换行已删除，视图切换复用筛选行壳（BoardPage）', () => {
  assert.equal(SOURCE.includes('dshc-board-header'), false, 'the standalone top header row must stay removed')
  // 列头仍是 <header>（不改），但看板头部不再有独占一行的 header 容器。
  assert.equal(SOURCE.includes('className="dshc-board-header"'), false)
  const tabsAt = SOURCE.indexOf('function BoardViewTabs')
  assert.ok(tabsAt > 0, 'BoardViewTabs component exists')
  const tabsBlock = SOURCE.slice(tabsAt, SOURCE.indexOf('function BoardFilterBar'))
  assert.match(tabsBlock, /className="dshc-board-tabs" role="tablist" aria-label=\{t\('board\.title'\)\}/u)
  assert.equal((tabsBlock.match(/role="tab"/gu) ?? []).length, 2, 'exactly two tabs')
  assert.equal((tabsBlock.match(/aria-selected=\{tab === '(board|trash)'\}/gu) ?? []).length, 2)
  assert.match(tabsBlock, /title=\{t\('board\.tab\.boardHint'\)\}/u)
  assert.match(tabsBlock, /title=\{t\('board\.tab\.trashHint'\)\}/u)
  assert.match(tabsBlock, /className="dshc-board-tab-count">\{boardCount\}/u)
  assert.match(tabsBlock, /className="dshc-board-tab-count">\{trashTotal\}/u)
})

test('视图切换在筛选行右侧尾组的最后一项，看板视图保留筛选/搜索/详细紧凑', () => {
  const barAt = SOURCE.indexOf('function BoardFilterBar')
  const bar = SOURCE.slice(barAt, SOURCE.indexOf('/** Face the plugin injects into the board page entry. */'))
  const actionsAt = bar.indexOf('className="dshc-board-filter-actions"')
  const tailAt = bar.indexOf('className="dshc-board-filter-tail"')
  const tabsAt = bar.indexOf('<BoardViewTabs')
  assert.ok(actionsAt > 0 && tailAt > 0 && tabsAt > 0)
  assert.ok(tailAt < actionsAt && actionsAt < tabsAt, 'tail contains actions, tabs after actions (rightmost)')
  assert.match(bar, /dshc-board-filter-tail" key="filter-tail"/u)
  assert.match(bar, /<BoardViewTabs\s+key="view-tabs"/u)
  // 看板视图的筛选/搜索/密度仍渲染，回收站视图只留视图切换。
  assert.match(bar, /tab === 'board' \? \(\s*<React\.Fragment key="filter-controls">/u)
  assert.equal((bar.match(/key="filter-actions"/gu) ?? []).length, 1)
  assert.match(bar, /className="dshc-board-filter-toggle"/u)
  assert.match(bar, /className="dshc-board-filter-input"/u)
  assert.match(bar, /className="dshc-board-density"/u)
  // BoardPage 始终渲染同一个 BoardFilterBar（不再有 tab === 'board' ? <BoardFilterBar/> : null）。
  const usageAt = SOURCE.indexOf('<BoardFilterBar', barAt + bar.length)
  assert.ok(usageAt > 0)
  const usage = SOURCE.slice(usageAt, SOURCE.indexOf('/>', usageAt))
  assert.match(usage, /tab=\{tab\}/u)
  assert.match(usage, /onTabChange=\{setTab\}/u)
  assert.equal(SOURCE.includes("tab === 'board' ? (\n        <BoardFilterBar"), false)
})

test('筛选行尾部布局样式：nowrap 单行、尾组右对齐、≤500px 整组换第二行', () => {
  assert.match(STYLES, /\.dshc-board-filter-head \{ flex-wrap: nowrap; \}/u)
  const tail = block(STYLES, '.dshc-board-filter-tail')
  assert.match(tail, /display:\s*flex;/u)
  assert.match(tail, /align-items:\s*center;/u)
  assert.match(tail, /justify-content:\s*flex-end;/u)
  assert.match(tail, /flex:\s*none;/u)
  assert.match(tail, /margin-left:\s*auto;/u)
  assert.match(tail, /gap:\s*8px;/u)
  assert.match(STYLES, /\.dshc-board-filter-tail > \.dshc-board-filter-actions \{ flex: none; flex-wrap: nowrap; margin-left: 0; \}/u)
  const narrow = STYLES.slice(STYLES.indexOf("@container board-filters (max-width: 500px)"))
  assert.match(narrow, /\.dshc-board-filter-head \{ flex-wrap: wrap; \}/u)
  assert.match(narrow, /\.dshc-board-filter-tail \{ flex: 1 1 100%; margin-left: 0; \}/u)
  assert.match(STYLES, /\.dshc-board-filter-keyword \{ flex: 1 1 70px; min-width: 70px; max-width: 380px; \}/u)
  // 旧的「筛选展开 + ≤600px」actions 撑满规则仍留在历史层里，但必须被尾组规则中和。
  assert.match(STYLES, /\.dshc-board-filters\[data-open='true'\] \.dshc-board-filter-tail \.dshc-board-filter-actions \{\s*width: auto; margin-left: 0;/u)
})

test('视图切换压到 24px 行高：与筛选/密度/清空同高，且在样式里带 focus-visible 与 hover', () => {
  assert.equal(STYLES.includes('.dshc-board-header'), false, 'dead top-header CSS removed')
  const tabs = block(STYLES, '.dshc-board-tabs')
  assert.match(tabs, /height:\s*24px;/u)
  assert.match(tabs, /box-sizing:\s*border-box;/u)
  assert.match(tabs, /flex:\s*none;/u)
  assert.match(tabs, /border-radius:\s*7px;/u)
  assert.equal(/margin-right:\s*auto/u.test(tabs), false, 'no longer pushed left by auto margin')
  const tab = block(STYLES, '.dshc-board-tab')
  assert.match(tab, /height:\s*20px;/u)
  assert.match(tab, /border-radius:\s*5px;/u)
  assert.match(tab, /font-size:\s*12px;/u)
  assert.match(tab, /white-space:\s*nowrap;/u)
  assert.match(STYLES, /\.dshc-board-tab:hover \{ color: var\(--dsw-alias-label-primary\); background: var\(--dsw-alias-interactive-bg-hover\); \}/u)
  assert.match(STYLES, /\.dshc-board-tab\[data-active='true'\] \{/u)
  assert.match(STYLES, /\.dshc-board-tab:focus-visible \{ outline: 2px solid var\(--dsw-alias-border-selected\); outline-offset: 1px; \}/u)
  const count = block(STYLES, '.dshc-board-tab-count')
  assert.match(count, /min-width:\s*16px;/u)
  assert.match(count, /line-height:\s*14px;/u)
  // 24px 共用控件高度不变。
  assert.match(block(STYLES, '.dshc-board-filter-toggle'), /height:\s*24px;/u)
  assert.match(block(STYLES, '.dshc-board-density'), /height:\s*24px;/u)
  // 视图切换若回到独占行（旧 margin-right:auto / header）会立刻失败。
  assert.equal(STYLES.includes('.dshc-board-header {'), false)
})

test('视图切换的 hover 提示文案 zh/en 两份字典都有', () => {
  for (const dictionary of Object.values(DICTIONARIES)) {
    assert.equal(typeof dictionary['board.tab.boardHint'], 'string')
    assert.equal(typeof dictionary['board.tab.trashHint'], 'string')
  }
  assert.match(fallbackTranslate('board.tab.boardHint'), /看板/u)
  assert.match(fallbackTranslate('board.tab.trashHint'), /回收站/u)
  assert.equal(DICTIONARIES.en['board.tab.boardHint'], 'Board: current tasks by column')
  assert.equal(DICTIONARIES.en['board.tab.trashHint'], 'Trash: archived or cancelled tasks')
})
