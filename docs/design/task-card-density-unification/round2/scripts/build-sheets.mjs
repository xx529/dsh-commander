#!/usr/bin/env node
/**
 * 第 2 轮返工：生成 03–07 设计说明图（HTML 版，嵌入 round2/evidence/raw 的实测截图）。
 * 之后由 shot-sheets.mjs 用隔离 Chrome 按 1440 宽、整页高截图到 round2/shots/。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const raw = join(root, 'evidence/raw')
const outDir = join(root, 'prototype/sheets')
mkdirSync(outDir, { recursive: true })
const geom = JSON.parse(readFileSync(join(root, 'evidence/geometry.json'), 'utf8'))
const align = JSON.parse(readFileSync(join(root, 'evidence/alignment.json'), 'utf8'))

const b64 = name => 'data:image/png;base64,' + readFileSync(join(raw, name)).toString('base64')
const img = (name, attrs = '') => `<img src="${b64(name)}" ${attrs}>`
const cards1440 = page => geom[`${page}@1440-dark`].cards
const card1440 = (page, id) => cards1440(page).find(c => c.id === id)
const heights = page => cards1440(page).map(c => Math.round(c.rect.h))
const mean = a => a.reduce((x, y) => x + y, 0) / a.length

const BASE_CSS = `
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#0a0e13;color:#e7edf5}
body{font-family:"PingFang SC","Hiragino Sans GB","Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
.sheet{width:1440px;background:#0a0e13;padding:52px 56px 48px;position:relative;overflow:hidden}
.eyebrow{display:flex;align-items:center;gap:9px;font:600 11px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;color:#7f92a8;text-transform:uppercase}
.eyebrow .dot{width:6px;height:6px;border-radius:50%;background:#ff5c5c}
h1{font-size:36px;line-height:1.2;font-weight:650;letter-spacing:-.014em;margin:16px 0 0}
.lead{font-size:14px;line-height:1.75;color:#8fa0b4;margin:12px 0 0;max-width:1160px}
.lead b{color:#d3deea;font-weight:600}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
.dim{color:#74879c}
.pill{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:5px;font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;white-space:nowrap}
.pill.red{background:rgba(255,92,92,.14);color:#ff8e8e;border:1px solid rgba(255,92,92,.36)}
.pill.green{background:rgba(95,224,164,.10);color:#73e3b0;border:1px solid rgba(95,224,164,.30)}
.pill.blue{background:rgba(108,182,255,.10);color:#8ec6ff;border:1px solid rgba(108,182,255,.28)}
.pill.mute{background:rgba(255,255,255,.04);color:#9bafc4;border:1px solid rgba(255,255,255,.10)}
h2{font-size:20px;line-height:1.3;margin:12px 0 0;font-weight:600}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.panel{border:1px solid #1f2a36;border-radius:16px;padding:22px 22px 20px;background:#0e141b}
.panel.before{border-color:#34242a}
.panel.after{border-color:#1d3a31}
.panelhead{display:flex;flex-direction:column;align-items:flex-start;gap:10px}
.sectionlabel{display:flex;align-items:center;gap:10px;margin:30px 0 12px;font:600 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;color:#8fa0b4}
.sectionlabel::after{content:"";flex:1;height:1px;background:#1b2632}
.footnote{margin-top:26px;padding-top:16px;border-top:1px solid #1a2531;font-size:11.5px;line-height:1.75;color:#74879c}
.footnote b{color:#9fb1c5;font-weight:600}
`

/* ----------------------------------------------------------------------------
 * 03 · 关键交互：密度按钮统一锚点 before / after（第 2 轮：标题行右端锚点）
 * -------------------------------------------------------------------------- */
function build03() {
  const bd = card1440('beforeDetailed', 't-running')
  const bc = card1440('beforeCompact', 't-running')
  const ad = card1440('afterDetailed', 't-running')
  const ac = card1440('afterCompact', 't-running')

  const stateRow = ({ name, imgName, c, btn, pos, note }) => {
    const a = c.anchor
    const H = Math.round(c.rect.h)
    const box = `<div class="redbox" style="left:${(a.x / c.rect.w * 100).toFixed(3)}%;top:${(a.y / c.rect.h * 100).toFixed(3)}%;width:${(a.w / c.rect.w * 100).toFixed(3)}%;height:${(a.h / c.rect.h * 100).toFixed(3)}%"></div>`
    return `<div class="staterow">
      <div class="cardwrap" style="width:252px;height:${H}px">
        ${img(imgName, `width="252" height="${H}"`)}
        ${box}
      </div>
      <div class="stateinfo">
        <div class="sh"><b>${name}</b><span class="mono dim">252 × ${H}</span></div>
        <div class="kv"><span>按钮</span><b>${btn}</b></div>
        <div class="kv"><span>相对卡片</span><b class="mono">${pos}</b></div>
        <div class="snote">${note}</div>
      </div>
    </div>`
  }

  const beforeDelta = { dx: +(bc.anchor.cx - bd.anchor.cx).toFixed(1), dy: +(bc.anchor.cy - bd.anchor.cy).toFixed(1) }
  const afterDelta = { dx: +(ac.anchor.cx - ad.anchor.cx).toFixed(1), dy: +(ac.anchor.cy - ad.anchor.cy).toFixed(1) }
  const bdLeft = Math.min(...cards1440('beforeDetailed').map(c => c.anchor.x))
  const bdLeftMax = Math.max(...cards1440('beforeDetailed').map(c => c.anchor.x))
  const bdTop = Math.min(...cards1440('beforeDetailed').map(c => c.anchor.top))
  const bdTopMax = Math.max(...cards1440('beforeDetailed').map(c => c.anchor.top))

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}
  .stateinfo{flex:1;min-width:0;padding-top:4px}
  .sh{display:flex;align-items:baseline;gap:10px;margin-bottom:14px}
  .sh b{font-size:17px;font-weight:600}
  .sh .mono{font-size:11.5px}
  .kv{display:flex;gap:10px;font-size:12px;line-height:1.7;margin-top:4px}
  .kv span{flex:none;width:64px;color:#74879c}
  .kv b{font-weight:500;color:#cbd8e6}
  .snote{margin-top:10px;font-size:11.5px;line-height:1.7;color:#74879c}
  .staterow{display:flex;gap:20px;margin-top:18px}
  .staterow + .staterow{margin-top:16px;padding-top:16px;border-top:1px dashed #1b2632}
  .cardwrap{position:relative;flex:none;border-radius:10px;background:#1b1e23;box-shadow:0 0 0 1px #1a2531}
  .cardwrap img{display:block;border-radius:10px;width:252px}
  .redbox{position:absolute;border:2px solid #ff5c5c;border-radius:4px;box-shadow:0 0 0 3px rgba(255,92,92,.20);pointer-events:none}
  .delta{display:flex;flex-direction:column;gap:4px;margin-top:18px;padding:12px 14px;border-radius:10px}
  .delta.red{background:rgba(255,92,92,.075);border:1px solid rgba(255,92,92,.28)}
  .delta.green{background:rgba(95,224,164,.065);border:1px solid rgba(95,224,164,.26)}
  .dlabel{font-size:10.5px;letter-spacing:.08em;color:#8fa0b4;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .dnum{font-size:22px;line-height:1.3;font-weight:600}
  .delta.red .dnum{color:#ff8e8e}
  .delta.green .dnum{color:#73e3b0}
  .dnum small{font-size:12px;font-weight:500;margin-left:2px}
  .dnum i{font-style:normal;opacity:.6;margin:0 4px}
  .dnote{font-size:12px;color:#9bafc4}
  .legend{display:flex;gap:18px;margin-top:16px;font-size:12px;color:#8fa0b4}
  .legend i{display:inline-block;width:16px;height:10px;border:2px solid #ff5c5c;border-radius:2px;vertical-align:-1px;margin-right:6px}
  </style></head><body><div class="sheet">
    <div class="eyebrow"><span class="dot"></span>DSH-COMMANDER · 任务卡密度统一 · 第 2 轮 · 关键交互</div>
    <h1>密度按钮，同一个锚点（改挂标题行右端）</h1>
    <p class="lead">同一张运行中任务卡（1440 桌面看板 · 卡宽 <b>252px</b> · 暗色 · 基于 <b>v0.5.41</b>）。上=现状（真实 <span class="mono">lib/client.js</span> 渲染）；下=第 2 轮提案（隔离静态原型）。v1 的「顶行右侧 24px 槽位」已撤销：按钮从顶行撤下、挂到<b>标题行右端</b>，顶行状态徽标回到无按钮时的右对齐线（距外框 13px）。三个红框 = 密度按钮的实测 rect。</p>
    <div class="grid2" style="margin-top:26px">
      <section class="panel before">
        <div class="panelhead"><span class="pill red">BEFORE · 现状 v0.5.41</span><h2>详细 ⇄ 紧凑，按钮换地方</h2></div>
        ${stateRow({ name: '详细', imgName: 'card-before-detailed-running-hover.png', c: bd, btn: '<span class="mono">22 × 20</span> · 页脚 hover 操作条第 1 枚', pos: `left ${bd.anchor.x.toFixed(1)} · top ${bd.anchor.y.toFixed(1)}`, note: 'hover 才从卡片底部出现；横向位置随该卡动作数量浮动。' })}
        ${stateRow({ name: '紧凑', imgName: 'card-before-compact-running-hover.png', c: bc, btn: '<span class="mono">20 × 18</span> · 卡片右上角浮钮', pos: `left ${bc.anchor.x.toFixed(1)} · top ${bc.anchor.y.toFixed(1)}`, note: '浮在标题行末尾上方，实底遮住标题最后几个字。' })}
        <div class="delta red">
          <span class="dlabel">切换后 · 按钮中心位移</span>
          <span class="dnum mono">Δx +${beforeDelta.dx.toFixed(1)} <i>·</i> Δy −${Math.abs(beforeDelta.dy).toFixed(1)} <small>px</small></span>
          <span class="dnote">鼠标要重新找按钮，操作不连续</span>
        </div>
      </section>
      <section class="panel after">
        <div class="panelhead"><span class="pill green">AFTER · 第 2 轮提案</span><h2>标题行右端，切换不挪窝</h2></div>
        ${stateRow({ name: '详细', imgName: 'card-after-detailed-running-hover.png', c: ad, btn: '<span class="mono">26 × 26</span> · 标题行右端锚点', pos: `right ${ad.anchor.right.toFixed(1)} · top ${ad.anchor.top.toFixed(1)}`, note: '与顶行「未读 / 待报 / 待确认 / 排队中」徽标共用同一条右对齐线；页脚操作条不再放密度按钮。' })}
        ${stateRow({ name: '紧凑', imgName: 'card-after-compact-running-hover.png', c: ac, btn: '<span class="mono">26 × 26</span> · 同一个锚点', pos: `right ${ac.anchor.right.toFixed(1)} · top ${ac.anchor.top.toFixed(1)}`, note: '与详细态同一坐标、同一 DOM 节点；紧凑保留 顶行 + 标题 + 指标胶囊行。' })}
        <div class="delta green">
          <span class="dlabel">切换后 · 按钮中心位移</span>
          <span class="dnum mono">Δx ${afterDelta.dx.toFixed(1)} <i>·</i> Δy ${afterDelta.dy.toFixed(1)} <small>px</small></span>
          <span class="dnote">指针原地不动，再点一次即可切回</span>
        </div>
      </section>
    </div>
    <div class="legend"><span><i></i>红框 = 密度按钮（外框为实测 getBoundingClientRect）</span><span>坐标原点 = 卡片外框左上角</span><span>CSS 锚点 <span class="mono">top:-3px; right:0</span>（相对标题行 padding box）→ 距外框 right 13 / top 38</span></div>
    <div class="footnote"><b>实测口径</b>：Chrome 1440×900 · DPR 1 · 卡宽 252.4px；坐标四舍五入到 0.1px。现状详细按钮取 running 卡（页脚动作条 3 枚），其它卡 left 在 ${bdLeft.toFixed(1)}–${bdLeftMax.toFixed(1)} / top 在 ${bdTop.toFixed(0)}–${bdTopMax.toFixed(0)} 之间变化；现状紧凑按钮统一 left 228.4 / top 4.0。<b>第 2 轮提案 8 张卡 × 2 种密度实测：全部 right 13.0 / top 38.0 / 26×26</b>。锚点在 <span class="mono">.dshc-board-card-head</span> 内绝对定位（<span class="mono">top:-3px; right:0</span>），标题区让出 <span class="mono">padding-right:30px</span>（26 按钮 + 4 间距）；顶行 <span class="mono">padding-right</span> 归零。按钮常态 <span class="mono">opacity:0; pointer-events:none</span>，卡片 hover / focus-within 时显示；<span class="mono">@media (hover:none)</span> 常显；<span class="mono">:focus-visible</span> 2px 焦点环。<br><b>代价</b>：标题文本区 226→196px（1440），仅 1/8 卡（t-review-2）因标题多折一行 245→265px；1024 下标题 143→113px，部分 2 行标题会多截断几个字（见 06 / README）。</div>
  </div></body></html>`
  writeFileSync(join(outDir, '03-toggle-anchor.html'), html)
}

/* ----------------------------------------------------------------------------
 * 04 · 紧凑态结构（第 2 轮）：保留 顶行 + 标题 + 指标胶囊行
 * -------------------------------------------------------------------------- */
function build04() {
  const d = card1440('afterDetailed', 't-running')
  const c = card1440('afterCompact', 't-running')
  const S = 1.5
  const sec = (s) => s ? s.y * S : 0
  const labsDetailed = [
    ['keep', '①', '顶行 · 工作区 chip（22px）+ 状态徽标', '保留', d.sections['.dshc-board-card-top']],
    ['keep', '②', '标题 15/600/20 · 2 行 · 右侧锚点', '保留', d.sections['.dshc-board-card-head']],
    ['keep', '③', '指标胶囊行 · 33:35 · 132 · 19.3M · 25% · P2', '保留', d.sections['.dshc-card-metrics']],
    ['hide', '④', '身份行 · 需求 + 会话（未绑定同层）', '收起', d.sections['.dshc-board-card-identity']],
    ['hide', '⑤', 'Timeline 进度徽章', '收起', d.sections['.dshc-wtl-badge']],
    ['hide', '⑥', '运行活动行（bash · 23.3s）', '收起', d.sections['.dshc-activity']],
    ['hide', '⑦', 'footer · 时间 / 轮次 / 能力 + 操作条', '收起', d.sections['.dshc-board-card-foot']],
  ]
  const labHtml = (rows) => rows.map(([tone, num, text, tag, s]) => {
    if (!s) return ''
    return `<div class="lab ${tone}" style="top:${(sec(s) - 6).toFixed(1)}px"><span class="num">${num}</span><span class="ltext">${text}</span><span class="ltag">${tag}</span></div>`
  }).join('')
  const compactLabs = [
    ['keep', '①', '顶行 · 同一组件：22px chip + 状态徽标', '保留', c.sections['.dshc-board-card-top']],
    ['keep', '②', '标题 · 同一字体 15/600/20，2 行 clamp', '保留', c.sections['.dshc-board-card-head']],
    ['keep', '③', '指标胶囊行 · 与详细同一组节点 / 样式', '保留', c.sections['.dshc-card-metrics']],
  ]
  const keepItems = [
    '顶行：workspace chip（同 22px / 同色 / 同 icon）+ 状态徽标（未读、待报、待确认、继续派发、排队中、恢复中）',
    '标题：15 / 600 / 20，2 行截断；hover 显示全文 tooltip（沿用现有）；右侧是统一的密度按钮锚点（26×26）',
    '<b>指标胶囊行（第 2 轮新增保留）</b>：时间 / 步数 / 本轮 tokens / 上下文 / 优先级 / 待验收结论徽章 —— 与详细卡同一组节点与样式，不另写紧凑版',
    '容器与状态：10px 圆角、1px 边框、card-fill 底、3px 工作区色轨、hover 抬升 / focus 环、未读描边、待确认内描边',
  ]
  const hideItems = ['需求行', '会话行（含未绑定会话）', '待验收面板（轮次切换 / 结论词）', '依赖条', 'Timeline 进度徽章', '受阻原因', '运行活动', 'footer（时间 / 轮次 / 能力计数）', 'hover 任务操作条', '继续派发 pending 行', '继续派发 composer']
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}
  .anatomy-grid{display:grid;grid-template-columns:760px 1fr;gap:26px;margin-top:26px;align-items:start}
  .block{border:1px solid #1c2834;border-radius:14px;background:#0d141b;padding:18px 18px 16px}
  .block + .block{margin-top:12px}
  .blockhead{display:flex;align-items:center;gap:12px;margin-bottom:14px}
  .blockhead .size{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#8fa0b4}
  .blockhead .detail{font-size:12px;color:#74879c}
  .anatomy-row{display:flex;gap:20px;align-items:flex-start}
  .shotcol{position:relative;flex:none;border-radius:10px;background:#1b1e23;box-shadow:0 0 0 1px #18222d}
  .shotcol img{display:block;border-radius:10px}
  .labs{position:relative;flex:1;min-width:0;height:417px}
  .lab{position:absolute;left:0;right:0;display:flex;align-items:center;gap:8px;height:22px;font-size:12px;line-height:1.2;white-space:nowrap}
  .lab .num{flex:none;width:16px;text-align:center;font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#74879c}
  .lab .ltext{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
  .lab .ltag{flex:none;font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;padding:3px 5px;border-radius:4px}
  .lab.keep .ltext{color:#d3deea}
  .lab.keep .ltag{color:#73e3b0;background:rgba(95,224,164,.10)}
  .lab.hide .ltext{color:#7c90a5}
  .lab.hide .ltag{color:#93a6ba;background:rgba(255,255,255,.035)}
  .lab::before{content:"";position:absolute;left:-18px;width:8px;height:1px;background:#2b3948}
  .lab.keep::before{background:#3c7d62}
  .arrowdown{display:flex;align-items:center;gap:10px;margin:10px 2px;font-size:12px;color:#8fa0b4}
  .arrowdown .line{flex:1;height:1px;background:linear-gradient(90deg,#254b3c,transparent)}
  .side h3{margin:0 0 10px;font-size:13px;font-weight:600;color:#d3deea;letter-spacing:.01em}
  .side .block{padding:16px 16px 15px}
  .side p{margin:0;font-size:12px;line-height:1.75;color:#93a6ba}
  .side ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:7px}
  .side li{position:relative;padding-left:13px;font-size:12px;line-height:1.65;color:#a9bacb}
  .side li::before{content:"";position:absolute;left:0;top:8px;width:5px;height:5px;border-radius:50%;background:#5f7a92}
  .side .keepblock li::before{background:#4e9f7d}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
  .chip{font-size:11px;line-height:1;padding:6px 7px;border-radius:5px;border:1px solid #22303e;background:#0b1117;color:#8fa0b4}
  .metrics{display:flex;gap:8px;margin-top:12px}
  .metric{flex:1;border:1px solid #1c2834;border-radius:8px;padding:8px 10px;background:#0b1117}
  .metric span{display:block;font-size:10px;color:#74879c;letter-spacing:.05em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .metric b{display:block;font-size:15px;font-weight:600;margin-top:4px}
  .tok b{font-weight:500;font-size:12px;color:#cbd8e6}
  </style></head><body><div class="sheet">
    <div class="eyebrow"><span class="dot"></span>DSH-COMMANDER · 任务卡密度统一 · 第 2 轮 · 结构</div>
    <h1>紧凑 = 同一张卡，收起正文；保留 顶行 + 标题 + 指标胶囊行</h1>
    <p class="lead">按第 2 轮批注：<b>紧凑也保留「胶囊那一行」</b>——详细卡标题下的时间 / 步数 / tokens / 上下文 / 优先级 / 待验收结论徽章那一行（<span class="mono">.dshc-card-metrics</span>），与详细卡同一组节点、同一 token、同一容器查询。其余正文仍然收起；详细卡的容器语言原样保留：10px 圆角、1px 边框、<span class="mono">card-fill</span> 底、左 3px 工作区色轨、<b>12px 内边距 / 6px 节奏 / 15·600·20 标题 / 22px 工作区 chip</b>。</p>
    <div class="anatomy-grid">
      <div class="main">
        <div class="block">
          <div class="blockhead"><span class="pill blue">详细态 · DETAILED</span><span class="size">252 × 278 px</span><span class="detail">全部信息（示例：运行中卡）</span></div>
          <div class="anatomy-row">
            <div class="shotcol" style="width:${252 * S}px;height:${278 * S}px">${img('card-after-detailed-running-rest@2x.png', 'width="378" height="417"')}</div>
            <div class="labs" style="height:${278 * S}px">${labHtml(labsDetailed)}</div>
          </div>
        </div>
        <div class="arrowdown"><span class="line"></span><span>收起正文（④–⑦），保留 ①②③　→　高度 −56%</span><span class="line" style="transform:scaleX(-1)"></span></div>
        <div class="block">
          <div class="blockhead"><span class="pill green">紧凑态 · COMPACT</span><span class="size">252 × ${Math.round(c.rect.h)} px</span><span class="detail">保留 ① 顶行 · ② 标题 · ③ 指标胶囊行；正文不渲染、不留空位</span></div>
          <div class="anatomy-row">
            <div class="shotcol" style="width:${252 * S}px;height:${Math.round(c.rect.h) * S}px">${img('card-after-compact-running-rest@2x.png', `width="378" height="${Math.round(c.rect.h * S)}"`)}</div>
            <div class="labs" style="height:${Math.round(c.rect.h) * S}px">${labHtml(compactLabs)}
              <div class="lab hide" style="top:${Math.round(c.rect.h) * S - 34}px"><span class="num">—</span><span class="ltext">④–⑦ 不存在：需求 / 会话 / Timeline / footer…</span><span class="ltag">不渲染</span></div>
            </div>
          </div>
        </div>
      </div>
      <aside class="side">
        <div class="block keepblock">
          <h3>紧凑保留（KEEP）</h3>
          <ul>${keepItems.map(x => `<li>${x}</li>`).join('')}</ul>
        </div>
        <div class="block">
          <h3>紧凑收起（HIDE · 不渲染）</h3>
          <div class="chips">${hideItems.map(x => `<span class="chip">${x}</span>`).join('')}</div>
          <p style="margin-top:10px">不是 <span class="mono">visibility:hidden</span> 占位，也不存在隐藏区的 Tab 停靠点；展开才创建/显示。</p>
        </div>
        <div class="block tok">
          <h3>一致的容器语言（全部沿用现有 token）</h3>
          <ul>
            <li>圆角 10px · 边框 1px <span class="mono">--dsw-alias-border-l1</span> · 底色 <span class="mono">--dsw-alias-card-fill</span></li>
            <li>左轨 3px <span class="mono">--dshc-ws-rail</span>（<b>工作区 tone，不是状态色</b>，两密度同源）</li>
            <li>hover <span class="mono">translateY(-1px)</span> + <span class="mono">0 3px 10px rgba(0,0,0,.10)</span>；focus 2px <span class="mono">--dsw-alias-border-selected</span></li>
            <li>内边距 12px · gap 6px · 标题 15/600/20 · chip 22px（内部 11px/20）· 指标胶囊沿用 v0.5.41 的 <span class="mono">.dshc-card-metrics</span></li>
          </ul>
          <div class="metrics">
            <div class="metric"><span>详细 · running</span><b>278 px</b></div>
            <div class="metric"><span>紧凑 · running</span><b>${Math.round(c.rect.h)} px</b></div>
            <div class="metric"><span>高度比</span><b>${Math.round(c.rect.h / 278 * 100)}%</b></div>
          </div>
          <p style="margin-top:10px;font-size:11.5px">8 张卡均值：详细 232.4 → 紧凑 118.5（51%）；范围 198–325 → 101–121（约 37–61%）。保留胶囊行让紧凑较 v1 的 74–94px 增加 27px/卡。</p>
        </div>
        <div class="block">
          <h3>状态：一条骨架</h3>
          <p>待派发 / 运行中（含排队中）/ 受阻 / 待验收 / 已验收在紧凑态下结构完全一致（顶行 + 标题 + 指标行）；差异只来自原有徽标与描边（未读、待报、待确认、排队中…）以及指标行的内容（待验收多一枚结论徽章）。状态色仍在列头的点与计数上，卡内不新增状态词。待验收的「轮次切换 + 结论词面板」收起；待派发的「未绑定会话」随会话行收起；受阻原因随正文收起。</p>
        </div>
      </aside>
    </div>
    <div class="footnote"><b>示例图</b>：1440 桌面看板 · 暗色 · 卡宽 252.4px · 运行中卡（t-running）实测；截图在 1440 宽页面中按 1.5× 展示。所有状态卡、截断与换行的完整示例见 <b>01 / 02</b> 号板图。<b>第 2 轮变化</b>：③ 指标胶囊行进入紧凑 KEEP（从 HIDE 移出），其余清单不变；另：状态徽标对齐与密度按钮锚点修订见 <b>07</b>。</div>
  </div></body></html>`
  writeFileSync(join(outDir, '04-compact-anatomy.html'), html)
}

/* ----------------------------------------------------------------------------
 * 05 · 紧凑模式 before / after 同屏对照（第 2 轮）
 * -------------------------------------------------------------------------- */
function build05() {
  const compactHeights = heights('afterCompact').map(h => Math.round(h))
  const cMin = Math.min(...compactHeights), cMax = Math.max(...compactHeights)
  const dH = heights('afterDetailed')
  const ratios = cards1440('afterCompact').map((c, i) => c.rect.h / dH[i] * 100)
  const rMin = Math.min(...ratios).toFixed(0), rMax = Math.max(...ratios).toFixed(0)
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}
  .sheet{padding:52px 0 44px}
  .headpad{padding:0 56px}
  .boardbar{display:flex;align-items:center;gap:12px;padding:0 56px;margin:20px 0 10px}
  .boardbar .btitle{font-size:14px;font-weight:600;color:#d3deea}
  .boardbar .bnote{font-size:12px;color:#8fa0b4}
  .boardbar .right{margin-left:auto;font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#8fa0b4;letter-spacing:.02em}
  .boardframe{position:relative;width:1440px;height:560px;overflow:hidden;border-top:1px solid #1a2531;border-bottom:1px solid #1a2531;background:#1b1e23}
  .boardframe img{display:block;width:1440px;height:900px}
  .boardframe .fade{position:absolute;left:0;right:0;bottom:0;height:72px;background:linear-gradient(rgba(10,14,19,0),#0a0e13)}
  .gapnote{height:14px;background:#0a0e13}
  .takeaway{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;padding:24px 56px 0}
  .takeaway .t{border:1px solid #1c2834;border-radius:10px;padding:12px 12px 11px;background:#0d141b}
  .takeaway .t span{display:block;font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;color:#74879c}
  .takeaway .t b{display:block;font-size:12.5px;font-weight:600;margin-top:7px;line-height:1.5;color:#cbd8e6}
  .takeaway .t em{display:block;font-style:normal;font-size:11.5px;line-height:1.6;color:#8fa0b4;margin-top:4px}
  .takeaway .t.hi{border-color:#2a5a47;background:#0e1a16}
  .footpad{padding:20px 56px 0}
  </style></head><body><div class="sheet">
    <div class="headpad">
      <div class="eyebrow"><span class="dot"></span>DSH-COMMANDER · 任务卡密度统一 · 第 2 轮 · 同屏对照</div>
      <h1>同一张卡：紧凑保留「指标胶囊那一行」</h1>
      <p class="lead">同一组 8 卡 / 5 列数据、同一 <b>1440×900</b> 视口（v0.5.41 基线）。上图 = 当前真实 <span class="mono">lib/client.js</span> 的紧凑态；下图 = 第 2 轮隔离原型：顶行 + 同一标题 + <b>指标胶囊行</b>；其余正文收起。只比较风格是否同一套，不比较像素级位置。</p>
    </div>
    <div class="boardbar"><span class="pill red">BEFORE · 现状紧凑</span><span class="btitle">标题 12.5px + 小工作区 chip（16px）</span><span class="bnote">像另一套列表行：没有顶行、没有状态徽标、没有指标行</span><span class="right">卡宽 252 · 卡高 51</span></div>
    <div class="boardframe">${img('board-before-compact-1440-dark.png', 'width="1440" height="900"')}<div class="fade"></div></div>
    <div class="gapnote"></div>
    <div class="boardbar"><span class="pill green">AFTER · 第 2 轮紧凑</span><span class="btitle">同一顶行 + 同一标题 15/600/20 + 同一指标胶囊行</span><span class="bnote">只收起正文</span><span class="right">卡宽 252 · 卡高 ${cMin}–${cMax}</span></div>
    <div class="boardframe">${img('board-after-compact-1440-dark.png', 'width="1440" height="900"')}<div class="fade"></div></div>
    <div class="takeaway">
      <div class="t"><span>01 · 容器</span><b>同一张卡</b><em>圆角 10 / 边框 1px / card-fill 底 / 3px 工作区色轨 / 12px 内边距</em></div>
      <div class="t"><span>02 · 顶行</span><b>同一组件</b><em>工作区 chip（22px）+ 状态徽标（未读 / 待报 / 待确认 / 排队中…）</em></div>
      <div class="t"><span>03 · 标题</span><b>同一字体</b><em>15 / 600 / 20，最多 2 行；hover 全文 tooltip；右侧密度锚点</em></div>
      <div class="t hi"><span>04 · 指标带 ← 本轮新增保留</span><b>同一胶囊行</b><em>时间 / 步数 / tokens / 上下文 / 优先级 / 待验收结论徽章</em></div>
      <div class="t"><span>05 · 密度差</span><b>只差正文</b><em>需求 / 会话 / 验收面板 / 依赖 / Timeline / 活动 / footer / 操作条</em></div>
    </div>
    <div class="footpad"><div class="footnote" style="margin-top:18px"><b>高度代价（保留胶囊行）</b>：紧凑 51 → <b>${cMin}–${cMax}px</b>（约 ×2.0–2.4；v1 无胶囊行时为 74–94px，本轮 +27px/卡）。相对详细 198–325px，仍只有约 <b>${rMin}–${rMax}%</b>（8 卡均值 118.5 / 232.4 = 51%）。指标行沿用 v0.5.41 的 <span class="mono">.dshc-card-metrics</span> 原样式，窄列可自然换行；详见 04 / 06。</div></div>
  </div></body></html>`
  writeFileSync(join(outDir, '05-before-after-compact.html'), html)
}

/* ----------------------------------------------------------------------------
 * 06 · 窄列 / 1024 / 明暗（第 2 轮）
 * -------------------------------------------------------------------------- */
function build06() {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}
  .duo{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:14px}
  .mini{border:1px solid #1c2834;border-radius:12px;overflow:hidden;background:#0d141b}
  .mini .cap{display:flex;align-items:center;gap:10px;padding:12px 14px}
  .mini .cap b{font-size:12.5px;font-weight:600;color:#d3deea}
  .mini .cap span{font-size:11px;color:#8fa0b4}
  .crop{width:100%;height:330px;overflow:hidden;position:relative;background:#1b1e23}
  .crop img{display:block;width:1024px;height:768px;transform:scale(.6172);transform-origin:top left}
  .crop.light{background:#fff}
  .stripwrap{display:grid;grid-template-columns:960px 1fr;gap:22px;align-items:start;margin-top:12px}
  .strip{border:1px solid #1c2834;border-radius:10px;overflow:hidden;background:#1b1e23}
  .strip img{display:block;width:960px;height:auto}
  .stripnotes h3{margin:0 0 8px;font-size:13px;font-weight:600;color:#d3deea}
  .stripnotes ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
  .stripnotes li{position:relative;padding-left:12px;font-size:11.5px;line-height:1.65;color:#9bafc4}
  .stripnotes li::before{content:"";position:absolute;left:0;top:8px;width:4px;height:4px;border-radius:50%;background:#5f7a92}
  .stripnotes code{font:500 10.5px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#cbd8e6;background:#0d141b;border:1px solid #1c2834;border-radius:4px;padding:2px 4px}
  </style></head><body><div class="sheet">
    <div class="eyebrow"><span class="dot"></span>DSH-COMMANDER · 任务卡密度统一 · 第 2 轮 · 窄列与明暗</div>
    <h1>窄列、1024、明暗：同一套 token 按卡宽收缩</h1>
    <p class="lead">1440 卡宽 252px、1024 卡宽 169px（5 列）。紧凑态沿用详细卡的容器查询（<span class="mono">@container card</span>）：≤208 标题 15→14/19；chip 保持 22px/11px；徽标 10px；指标胶囊沿用 v0.5.41 <span class="mono">.dshc-card-metrics</span> 的容器规则。<b>第 2 轮</b>：紧凑保留指标行；密度按钮改挂标题行右端（right 13 / top 38 @1440），顶行不再让位——状态徽标右缘在 1440 与 1024 都保持基线 13px。1024 下顶行换行时（48px）标题行与按钮一起下移（top 64），详细/紧凑一致。</p>
    <div class="sectionlabel">1024 · 5 列 · 卡宽 169 · 紧凑 after（上：暗色 / 下：亮色）</div>
    <div class="duo">
      <div class="mini"><div class="cap"><b>1024 · 暗色</b><span>紧凑 · 高 118–144px</span></div><div class="crop">${img('board-after-compact-1024-dark.png')}</div></div>
      <div class="mini"><div class="cap"><b>1024 · 亮色</b><span>紧凑 · 同一 CSS，token 自动切换</span></div><div class="crop light">${img('board-after-compact-1024-light.png')}</div></div>
    </div>
    <div class="sectionlabel">卡宽 164 → 208 → 169（=1024 自然列）→ 252（=1440 自然列） · 紧凑 after · 暗色</div>
    <div class="stripwrap">
      <div class="strip">${img('widths-compact-after-dark.png')}</div>
      <div class="stripnotes">
        <h3>窄宽下看到什么</h3>
        <ul>
          <li><code>164–208</code> 时标题降一档到 14/19；chip、徽标、圆角、色轨、12px 内边距不变；指标胶囊可换行。</li>
          <li>164 时工作区名截断（<span class="mono">dsh-comman…</span>）、徽标换到第二行 —— 与详细卡同一行为。</li>
          <li>顶行不再有按钮槽位：<span class="mono">padding-right:0</span>；徽标右缘恒 13px。按钮在标题行右端，右缘同线 13px、26×26。</li>
          <li>卡高：1440 101–121px · 1024 118–144px（详细 215–351px）。</li>
        </ul>
      </div>
    </div>
    <div class="sectionlabel">卡宽 164 → 208 → 169 → 252 · 详细 after · 暗色（对照：同一容器查询）</div>
    <div class="stripwrap">
      <div class="strip">${img('widths-detailed-after-dark.png')}</div>
      <div class="stripnotes">
        <h3>明暗</h3>
        <ul>
          <li>所有颜色沿用 <code>--dsw-alias-*</code>、<code>--dshc-col-*</code>、<code>--dshc-ws-*</code>；无新增字面色。</li>
          <li>暗色：card-fill #1b1e23 左右、border-l1；亮色：白底 + 同色轨；hover/focus 也走 token。</li>
          <li>明暗切换只影响 token 取值，不改变布局、字号、槽位与锚点。</li>
          <li>1440 / 1024 两密度锚点均 right 13 / 26×26；top 在顶行 1 行时 38、换行时 64，详细与紧凑逐卡相同。</li>
        </ul>
      </div>
    </div>
    <div class="footnote">测量：Chrome 1440×900 与 1024×768 · DPR1（详见 <span class="mono">evidence/geometry.json</span>）。宽度带是在 1440 页面里把同一列复制成 4 个宽度（164 / 208 / 169 / 252）后实测的 after 原型，非生产 UI。完整亮色 1440 与 1024 原图见 <span class="mono">evidence/raw/</span>。</div>
  </div></body></html>`
  writeFileSync(join(outDir, '06-responsive-theme.html'), html)
}

/* ----------------------------------------------------------------------------
 * 07 · 状态徽标对齐（第 2 轮新增）：基线 / v1 被挤偏 / v2 修复；4 个状态样例
 * -------------------------------------------------------------------------- */
function build07() {
  const V = align.variants
  const CARD_W = 252.4
  const TOP_H = 110 // CSS px clip height

  const topCrop = (variant, id, displayW) => {
    const m = V[variant].samples[id]
    if (!m) return '<div class="missing">该样例在 v1 快照中无状态徽标</div>'
    const f = m.flags
    const box = f ? `<div class="cbox" style="left:${(f.x / m.card.w * 100).toFixed(3)}%;top:${(f.y / TOP_H * 100).toFixed(3)}%;width:${(f.w / m.card.w * 100).toFixed(3)}%;height:${(f.h / TOP_H * 100).toFixed(3)}%"></div>
      <div class="guide" style="right:${(13 / m.card.w * 100).toFixed(3)}%"></div>` : ''
    return `<div class="cropimg" style="width:${displayW}px">
      ${img(`align-${variant}-${id}-top@2x.png`, 'width="504" height="220"')}
      ${box}<div class="edgelabel">13px 线</div>
    </div>`
  }

  const topCol = ({ variant, id, pill, pillClass, title, inset, note, cls }) => {
    const m = V[variant].samples[id]
    const f = m && m.flags
    return `<div class="col ${cls || ''}">
      <div class="colhead"><span class="pill ${pillClass}">${pill}</span><b>${title}</b></div>
      ${topCrop(variant, id, 420)}
      <div class="colnum"><span>状态徽标右缘 inset</span><b class="${cls === 'bad' ? 'redtext' : cls === 'good' ? 'greentext' : ''}">${f ? f.right.toFixed(1) : '—'} <small>px</small></b></div>
      <div class="colnote">${note}</div>
    </div>`
  }

  const chipPanel = (id, label) => {
    const b = V.baseline.samples[id], a = V.v2.samples[id]
    const crop = (variant, m) => {
      const f = m.flags
      const chipW = 160
      const originX = m.card.w - chipW
      return `<div class="chipcrop">
        ${img(`align-${variant}-${id}-chip@2x.png`, 'width="320" height="116"')}
        <div class="cbox" style="left:${((f.x - originX) / chipW * 100).toFixed(3)}%;top:${(f.y / 58 * 100).toFixed(3)}%;width:${(f.w / chipW * 100).toFixed(3)}%;height:${(f.h / 58 * 100).toFixed(3)}%"></div>
        <div class="guide" style="right:${(13 / chipW * 100).toFixed(3)}%"></div>
      </div>`
    }
    return `<div class="chiprow">
      <div class="chiprowtitle"><b>${label}</b><span class="mono">${id}</span><span class="ok">右缘 13.0 = 13.0 ✓</span></div>
      <div class="chipcols">
        <div class="chipcol"><span class="mini-label">无按钮基线 v0.5.41</span>${crop('baseline', b)}</div>
        <div class="chipcol"><span class="mini-label">第 2 轮 v2 提案</span>${crop('v2', a)}</div>
      </div>
    </div>`
  }

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}
  .cols{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:16px}
  .col{border:1px solid #1c2834;border-radius:12px;background:#0d141b;padding:14px 14px 12px}
  .col.good{border-color:#24533f}.col.bad{border-color:#4a2626}
  .colhead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}
  .colhead b{font-size:12.5px;font-weight:600;color:#d3deea}
  .cropimg{position:relative;border-radius:8px;overflow:hidden;background:#1b1e23;box-shadow:0 0 0 1px #18222d}
  .cropimg img{display:block;width:100%;height:auto;border-radius:8px}
  .cbox{position:absolute;border:2px solid #ff5c5c;border-radius:4px;box-shadow:0 0 0 3px rgba(255,92,92,.20);pointer-events:none;z-index:2}
  .guide{position:absolute;top:0;bottom:0;width:0;border-left:1.5px dashed #ff8e8e;z-index:1;opacity:.9}
  .edgelabel{position:absolute;right:0;bottom:3px;font:600 9px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#ffb0b0;background:rgba(10,14,19,.75);padding:3px 4px;border-radius:3px}
  .colnum{display:flex;align-items:baseline;gap:8px;margin-top:10px;font-size:11.5px;color:#8fa0b4}
  .colnum b{font:600 18px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#cbd8e6}
  .colnum b.redtext{color:#ff8e8e}.colnum b.greentext{color:#73e3b0}
  .colnum small{font-size:10px;font-weight:500}
  .colnote{font-size:11.5px;line-height:1.65;color:#8fa0b4;margin-top:8px}
  .missing{height:150px;display:flex;align-items:center;justify-content:center;border:1px dashed #2a3948;border-radius:8px;color:#65788c;font-size:12px}
  .chipgrid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}
  .chiprow{border:1px solid #1c2834;border-radius:12px;background:#0d141b;padding:12px 14px 13px}
  .chiprowtitle{display:flex;align-items:center;gap:8px;margin-bottom:8px}
  .chiprowtitle b{font-size:12.5px;font-weight:600;color:#d3deea}
  .chiprowtitle .mono{font-size:10.5px;color:#74879c}
  .chiprowtitle .ok{margin-left:auto;font-size:10.5px;color:#73e3b0}
  .chipcols{display:flex;gap:10px}
  .chipcol{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
  .mini-label{font:600 9.5px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.03em;color:#74879c}
  .chipcrop{position:relative;border-radius:7px;overflow:hidden;background:#1b1e23;box-shadow:0 0 0 1px #18222d}
  .chipcrop img{display:block;width:100%;height:auto}
  .rulebar{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:24px}
  .rule{border:1px solid #1c2834;border-radius:10px;background:#0d141b;padding:12px 13px}
  .rule span{display:block;font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;color:#74879c}
  .rule b{display:block;font-size:12.5px;font-weight:600;line-height:1.5;margin-top:7px;color:#cbd8e6}
  .rule em{display:block;font-style:normal;font-size:11.5px;line-height:1.6;color:#8fa0b4;margin-top:4px}
  </style></head><body><div class="sheet">
    <div class="eyebrow"><span class="dot"></span>DSH-COMMANDER · 任务卡密度统一 · 第 2 轮 · 状态徽标对齐</div>
    <h1>状态徽标回到原来的右对齐线（顶行不再让位）</h1>
    <p class="lead">第 1 轮在顶行右侧预留 24px 槽位：带状态徽标的卡，「未读 / 待报 / 待确认 / 排队中」的右缘从基线 <b>13px</b> 被推到 <b>37px</b>（截图里清晰可见一条空带），看起来像被挤偏。第 2 轮把密度按钮从顶行撤下、改挂<b>标题行右端</b>：顶行 <span class="mono">padding-right</span> 归零，徽标右缘回到 <b>13.0px</b>——与无按钮基线像素级相同；按钮右缘与徽标右缘共用同一条 13px 对齐线。下面全部是 1440×900、暗色、卡宽 252.4px 的真实渲染截图（2× 放大裁切）。</p>
    <div class="sectionlabel">同一张待验收卡（未读）· 基线 / v1 被批注版 / v2 提案</div>
    <div class="cols">
      ${topCol({ variant: 'baseline', id: 't-review-1', pill: '基线 · v0.5.41', pillClass: 'blue', title: '无右上按钮', inset: 13, note: '无按钮时：徽标右缘距卡片外框 13px（= 12px 内边距 + 1px 边框），这是要恢复的对齐。' })}
      ${topCol({ variant: 'v1', id: 't-review-1', pill: 'v1 · 已批注', pillClass: 'red', title: '顶行槽位 24px', inset: 37, cls: 'bad', note: '被顶行 24px 槽位整体推左：右缘 13 → 37px，留下一条 24px 空带。✗' })}
      ${topCol({ variant: 'v2', id: 't-review-1', pill: 'v2 · 本稿', pillClass: 'green', title: '按钮改挂标题行', inset: 13, cls: 'good', note: '顶行 padding-right 回到 0：徽标右缘 13px 与基线一致；按钮在标题行右端、同一条右对齐线。✓' })}
    </div>
    <div class="sectionlabel">四种状态徽标 · 无按钮基线 vs v2（放大 2× 的右上角特写，红框 = 状态徽标，红虚线 = 13px 右对齐线）</div>
    <div class="chipgrid">
      ${chipPanel('t-review-1', '待验收 · 未读')}
      ${chipPanel('t-review-2', '待验收 · 待报（本轮新增样例）')}
      ${chipPanel('t-proposed-2', '待派发 · 待确认')}
      ${chipPanel('t-queued', '运行中 · 排队中')}
    </div>
    <div class="rulebar">
      <div class="rule"><span>按钮锚点</span><b>标题行右端 · right 13 / top 38 @1440</b><em>绝对定位于 <span class="mono">.dshc-board-card-head</span>：<span class="mono">top:-3px; right:0; 26×26</span>；外框坐标 right 13、top 38（8 卡全一致）。</em></div>
      <div class="rule"><span>顶行</span><b>padding-right 0 · 徽标右缘 13</b><em>v1 的顶行槽位 24/16px 删除。徽标组 &amp; 按钮右缘同一条 13px 线（=1px 边框 + 12px 内边距）。</em></div>
      <div class="rule"><span>标题让位</span><b>head padding-right 30</b><em>26 按钮 + 4 间距。标题宽 226→196 @1440、143→113 @1024。代价：t-review-2 1440 下折行 +20px（唯一高度变化）。</em></div>
      <div class="rule"><span>宽度响应</span><b>1024：top 38 / 64（随顶行换行）</b><em>≤208：标题 14/19；徽标仍 13；right 13 不变。164 时工作区名照旧截断。详细与紧凑逐卡 top 完全相同。</em></div>
    </div>
    <div class="footnote"><b>实测口径</b>：Chrome 1440×900 · DPR 1；<span class="mono">flags</span> = <span class="mono">.dshc-board-card-flags</span> 的 getBoundingClientRect；右缘 inset = <span class="mono">card.right − flags.right</span>。基线 v0.5.41（无右上按钮）与 v2 在 4 个样例上均为 13.0px（误差 0）；v1 为 37.0px（13 + 24）。v1 快照中没有 t-review-2 的「待报」样例（旧夹具未加），所以只参与 v2/基线对照。1024：4/8 卡顶行因徽标换行 48px → 标题行与锚点一起下移到 top 64，detailed 与 compact 逐卡相同。详见 <span class="mono">evidence/alignment.json</span> 与 <span class="mono">geometry.json</span>。</div>
  </div></body></html>`
  writeFileSync(join(outDir, '07-chip-alignment.html'), html)
}

build03(); build04(); build05(); build06(); build07()
console.log('wrote round2 sheets to', outDir)
