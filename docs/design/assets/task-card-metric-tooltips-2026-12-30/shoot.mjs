#!/usr/bin/env node
/** 用真实 Chrome 打开 review / running 两份预览，在深色主题 1440×1000 下截图。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome } from '../../../../docs/validation/task-card-round-label-2026-12-29/scripts/cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const shotsDir = resolve(here, 'shots')
const rawDir = '/tmp/dshc-metric-tooltip-raw'
mkdirSync(shotsDir, { recursive: true })
mkdirSync(rawDir, { recursive: true })

const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
const VIEWPORT = { width: 1440, height: 1000 }

const shots = [
  {
    id: '00-board-overview-context',
    page: 'review',
    task: 't-review-research',
    kind: 'context',
    overview: true,
    title: '看板整体 · 上下文浮窗',
    note: '下方展开：保留卡片标题，悬停 review 卡 68% chip（本轮主推观感）',
  },
  {
    id: '00b-board-overview-context-top',
    page: 'review',
    task: 't-review-research',
    kind: 'context',
    overview: true,
    placement: 'top',
    title: '看板整体 · 上下文浮窗（上方优先对照）',
    note: '上一轮规格的上方优先：会遮住本卡标题，供对比 placement',
  },
  {
    id: '04-context',
    page: 'review',
    task: 't-review-research',
    kind: 'context',
    title: '上下文占用浮窗',
    note: '68% 来自截图；used/window 按真实 128,000 窗口推导',
  },
  {
    id: '05-agents',
    page: 'review',
    task: 't-review-research',
    kind: 'agents',
    title: '智能体浮窗',
    note: '3 个真实子 agent：adk-beeai / ms-openai / lang-crew-platform；任务板为空时显示委托说明',
  },
  {
    id: '06-capability',
    page: 'review',
    task: 't-review-research',
    kind: 'capability',
    title: '能力浮窗',
    note: '24 项逐行：MCP 5 · SKILL 19 · 全部全局；当前任务无 Plugin',
  },
  {
    id: '06b-capability-scrolled',
    page: 'review',
    task: 't-review-research',
    kind: 'capability',
    scrollCapability: true,
    title: '能力浮窗 · 滚动到底部',
    note: '同一 24 项列表滚动到底部；剩余 SKILL 行与标签继续显示',
  },
  {
    id: '07-priority',
    page: 'review',
    task: 't-review-research',
    kind: 'priority',
    title: '优先级浮窗',
    note: 'P2 来自截图可见值；无 priorityReason 字段',
  },
  {
    id: '01-duration',
    page: 'running',
    task: 't-research-run',
    kind: 'duration',
    title: '运行时长浮窗',
    note: '同一任务第 3 轮 running 态 · 时长/步数为预览夹具，token 为真实证据',
  },
  {
    id: '02-steps',
    page: 'running',
    task: 't-research-run',
    kind: 'steps',
    title: '步数浮窗',
    note: '同一张 running 卡 · 90 步（本轮全部 turn）',
  },
  {
    id: '03-tokens',
    page: 'running',
    task: 't-research-run',
    kind: 'tokens',
    title: '本轮 Token 浮窗',
    note: '主会话 38.2M + 3 个真实子 agent 16.0M = 总计 54.2M；数值来自本轮真实证据',
  },
  {
    id: '05b-agents-many',
    page: 'running',
    task: 't-run-qwen',
    kind: 'agents',
    title: '智能体浮窗 · Agent Team 多成员',
    note: '8 个真实名字与任务标题；working/任务状态为预览夹具；更多成员时列表可滚动',
  },
  {
    id: '06c-capability-mixed',
    page: 'running',
    task: 't-cap-mixed',
    kind: 'capability',
    title: '能力浮窗 · 混合态示意',
    note: '真实名称跨来源拼合：MCP/SKILL/Plugin × 全局/项目/外部',
  },
]

const chrome = await launchChrome({ port: 9460 })
try {
  await chrome.setTheme('dark')
  await chrome.setMetrics({ width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 2 })
  let currentPage = ''
  const go = async page => {
    if (currentPage === page) return
    const file = page === 'running' ? 'preview-running.html' : 'preview.html'
    await chrome.navigate(pathToFileURL(resolve(here, file)).href)
    await sleep(900)
    currentPage = page
    const chipSummary = await chrome.evaluate(`(() => [...document.querySelectorAll('.dshc-board-card')].map(card => ({ id: card.dataset.taskId, status: card.dataset.status, chips: [...card.querySelectorAll('.dshc-card-metric[data-metric]')].map(el => el.dataset.metric) })))()`)
    console.log('chips:', page, JSON.stringify(chipSummary))
  }

  const manifest = []
  let detailDprSet = false
  for (const shot of shots) {
    if (!shot.overview && !detailDprSet) {
      await chrome.setMetrics({ width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 3 })
      detailDprSet = true
      await sleep(120)
    }
    await go(shot.page)
    await chrome.evaluate(`window.__previewHide(); window.__previewPlacement(${JSON.stringify(shot.placement ?? 'bottom')}); window.__previewShow(${JSON.stringify(shot.task)}, ${JSON.stringify(shot.kind)})`)
    await sleep(350)
    if (shot.scrollCapability) {
      await chrome.evaluate(`(() => { const el = document.querySelector('.dshc-preview-tooltip-capability-list'); if (el) el.scrollTop = el.scrollHeight; })()`)
      await sleep(100)
    }
    const rects = await chrome.evaluate(`window.__previewRects(${JSON.stringify(shot.task)}, ${JSON.stringify(shot.kind)})`)
    if (!rects) throw new Error(`no rects for ${shot.id}`)
    let clip
    if (shot.overview) {
      clip = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }
    } else {
      const margin = 28
      const left = Math.max(0, Math.floor(Math.min(rects.card.left, rects.tooltip.left) - margin))
      const top = Math.max(0, Math.floor(Math.min(rects.card.top, rects.tooltip.top) - margin))
      const right = Math.min(VIEWPORT.width, Math.ceil(Math.max(rects.card.right, rects.tooltip.right) + margin))
      const bottom = Math.min(VIEWPORT.height, Math.ceil(Math.max(rects.card.bottom, rects.tooltip.bottom) + margin))
      clip = { x: left, y: top, width: right - left, height: bottom - top }
    }
    const rawPath = resolve(rawDir, `${shot.id}.png`)
    writeFileSync(rawPath, await chrome.screenshot({ clip }))
    manifest.push({ ...shot, clip, dpr: shot.overview ? 2 : 3, rawPath, output: resolve(shotsDir, `${shot.id}.png`) })
    console.log(shot.id, JSON.stringify(clip), JSON.stringify(rects.tooltip))
  }
  writeFileSync(resolve(rawDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  console.log('wrote manifest and', manifest.length, 'raw screenshots')
} finally {
  await chrome.close()
}
