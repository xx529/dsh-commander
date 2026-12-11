#!/usr/bin/env node
/**
 * 注入消息预览标题的「改前 / 改后」对照截图。
 *
 * 标题直接用 Host 的 `buildInjectionPreviewTitle` / `buildTaskStatusPreviewTitle`
 * 生成（含统一截断规则），再套进 DSH turn-trigger 的真实 DOM 结构与 CSS 里；
 * 截图由 `board-a2-prod-shot.mjs`（无头 Chrome）完成。
 *
 * 用法：
 *   node tools/dev/injection-titles-shot.mjs
 * 只写 docs/validation/injection-preview-titles-2026-12-11/ 下的 HTML/PNG。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildInjectionPreviewTitle,
  buildTaskReplyPreviewTitle,
  buildTaskStatusPreviewTitle,
} from '../../packages/dsh-commander/src/host/session/preview-title.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../..')
const outDir = resolve(repo, 'docs/validation/injection-preview-titles-2026-12-11')
mkdirSync(outDir, { recursive: true })

const longTaskTitle = '优化登录失败重试提示并补充网络异常与验证码过期时的兜底文案同时覆盖多语言环境和弱网重试策略'
const cards = [
  {
    title: buildInjectionPreviewTitle('task-continue', { title: '优化登录失败重试提示' }),
    time: '15:26',
    duration: '18s',
  },
  {
    title: buildInjectionPreviewTitle('task-unblocked', { title: '数据导出接口联调' }),
    time: '15:31',
    duration: '26s',
  },
  {
    title: buildTaskStatusPreviewTitle([{ taskId: 'task_perm', title: '权限配置', at: 1, from: 'review', to: 'done' }]),
    time: '15:34',
    duration: '9s',
  },
  {
    // 故意用长标题：展示统一截断规则，卡片仍不横向撑破。
    title: buildTaskReplyPreviewTitle({ title: longTaskTitle }, 1),
    time: '15:38',
    duration: '41s',
  },
  {
    title: buildInjectionPreviewTitle('dispatch-confirm', { title: '权限配置' }, ' · 第2轮'),
    time: '15:42',
    duration: '7s',
  },
  {
    title: buildInjectionPreviewTitle('task-upstream-reopened', { title: '广告投放报表' }),
    time: '16:02',
    duration: '12s',
  },
]

const escapeHtml = (text) => String(text)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')

const icon = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
  <rect x="2.5" y="1.8" width="8.4" height="11.4" rx="1.6" stroke="currentColor" stroke-width="1.15"/>
  <path d="M6.7 5.2h4.8M6.7 7.6h4.8M6.7 10h3" stroke="currentColor" stroke-width="1.15" stroke-linecap="round"/>
  <path d="M11.2 10.2v3.1M9.9 12.1l1.3 1.3 1.3-1.3" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`
const chevron = `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`

function card(title, time, duration) {
  return `<div class="card">
  <button class="header" type="button" aria-expanded="false">
    <span class="icon">${icon}</span>
    <span class="title">${escapeHtml(title)}</span>
    <time class="time">${time}</time>
    <span class="chevron">${chevron}</span>
  </button>
</div>
<div class="process"><span>已完成，用时 ${duration}</span><span class="process-chevron">${chevron}</span></div>`
}

const column = (heading, note, titleOf) => `<section class="col">
  <div class="col-head"><h2>${heading}</h2><p>${note}</p></div>
  ${cards.map((item) => card(titleOf(item), item.time, item.duration)).join('\n')}
</section>`

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>注入消息预览标题 · 改前 / 改后</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #1b1f27;
    --card: #262b34;
    --border: #3a404a;
    --text: #c3c9d2;
    --muted: #8f97a3;
    --faint: #7d8592;
    --accent: #6ea8ff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 30px 34px;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI", sans-serif;
  }
  .page-title { margin: 0 0 4px; font-size: 18px; font-weight: 650; color: #eef1f5; letter-spacing: -.01em; }
  .page-sub { margin: 0 0 22px; font-size: 12px; line-height: 1.6; color: var(--muted); }
  .compare { display: flex; gap: 28px; align-items: flex-start; }
  .col { width: 560px; }
  .col-head { display: flex; align-items: baseline; gap: 10px; margin: 0 0 12px; }
  .col-head h2 { margin: 0; font-size: 13px; font-weight: 650; color: #eef1f5; }
  .col-head p { margin: 0; font-size: 11.5px; color: var(--muted); }
  .card {
    border: .5px solid var(--border);
    border-radius: 14px;
    background: var(--card);
    overflow: hidden;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 12px 16px;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .icon { display: inline-flex; flex: none; color: inherit; }
  .title { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 14px; line-height: 20px; color: var(--text); }
  .time { flex: none; margin-left: auto; color: var(--faint); font-size: 11px; }
  .chevron, .process-chevron { flex: none; color: var(--faint); }
  .process {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 2px 0 16px;
    padding-left: 2px;
    color: var(--muted);
    font-size: 13px;
    line-height: 20px;
  }
  .process-chevron { display: inline-flex; margin-left: 1px; }
  .col.after .card { border-color: #4a5565; }
  .col.after .title { color: #e2e7ee; }
  .col.after .icon { color: var(--accent); }
  .legend { margin-top: 10px; font-size: 11px; line-height: 1.6; color: var(--faint); }
</style>
</head>
<body>
  <h1 class="page-title">会话里的注入消息 · 预览标题对照</h1>
  <p class="page-sub">DSH turn-trigger 卡片的真实结构与样式；改后标题由 Host 在投递时生成并固定（对象优先任务标题，统一截断；取不到标题退回短 id）。</p>
  <div class="compare">
    ${column('改前', '全部显示「收到执行请求」', () => '收到执行请求')}
    ${column('改后', '按注入类型与对象区分', (item) => item.title)}
  </div>
  <p class="legend">同一批注入、同一时间线位置；改后第 4 条故意使用长任务标题，展示 40 码点统一截断后仍不横向撑破卡片。</p>
</body>
</html>`

const htmlPath = resolve(outDir, 'before-after.html')
writeFileSync(htmlPath, html)
console.log(`wrote ${htmlPath}`)

const shot = spawnSync(process.execPath, [
  resolve(here, 'board-a2-prod-shot.mjs'),
  '--html', htmlPath,
  '--out', resolve(outDir, 'before-after.png'),
  '--width', '1240',
  '--height', '760',
  '--full', '1',
  '--dark', '1',
], { stdio: 'inherit' })
if (shot.status !== 0) process.exit(shot.status ?? 1)
