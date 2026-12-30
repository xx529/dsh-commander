// 把真实组件快照卡嵌进「设计说明页」并截图；不碰生产代码。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const OUT = '/tmp/dshc-comment-design/out'
const SHEETS = `${OUT}/sheets`
mkdirSync(SHEETS, { recursive: true })
const geo = JSON.parse(readFileSync(`${OUT}/geometry.json`, 'utf8'))

const mainHtml = readFileSync(`${OUT}/main.html`, 'utf8')
const headStyles = mainHtml.match(/<head>[\s\S]*?<\/head>/)[0].match(/<style[^>]*>[\s\S]*?<\/style>/g).join('\n')

function extractCard(id, archive = false) {
  const html = readFileSync(`${OUT}/${id}.html`, 'utf8')
  const start = archive
    ? html.indexOf('<article class="dshc-archive-card"')
    : html.indexOf('<article class="dshc-board-card" data-task-id="task_my9wtpfu111dbf"')
  if (start < 0) throw new Error(`card not found in ${id}`)
  const end = html.indexOf('</article>', start) + '</article>'.length
  return html.slice(start, end)
}

const SHEET_CSS = `
html, body { height: auto !important; overflow: auto !important; margin: 0; padding: 0; }
body { background: #12151a; color: #e6e8eb; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif; -webkit-font-smoothing: antialiased; }
.sheet { width: 100%; box-sizing: border-box; padding: 26px 30px 24px; }
.sheet-head { margin-bottom: 18px; }
.sheet-kicker { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 9.5px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; color: #7e8794; }
.sheet-kicker i { width: 5px; height: 5px; border-radius: 50%; background: #4f8bff; display: inline-block; }
.sheet-kicker em { font-style: normal; color: #626b78; }
.sheet-title { margin: 7px 0 0; font-size: 17px; line-height: 24px; font-weight: 650; letter-spacing: .01em; color: #f0f2f5; }
.sheet-sub { margin: 5px 0 0; font-size: 11px; line-height: 17px; color: #8d96a3; }
.sheet-pills { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
.sheet-pill { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border: 1px solid #2b313b; border-radius: 5px; font-size: 9.5px; line-height: 1; color: #aab3c0; background: #191d24; }
.sheet-body { display: flex; align-items: flex-start; gap: 26px; }
.sheet-col { flex: none; display: flex; flex-direction: column; gap: 0; }
.sheet-col-head { margin-bottom: 7px; font-size: 10.5px; line-height: 15px; font-weight: 600; color: #d3dae4; }
.sheet-col-head span { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; margin-right: 6px; border-radius: 5px; background: #23304a; color: #8fb3ff; font-size: 9px; font-weight: 650; vertical-align: 1px; }
.sheet-stage { display: block !important; height: auto !important; min-height: 0 !important; padding: 0 !important; background: transparent !important; }
.sheet-cap { margin: 9px 0 0; font-size: 10px; line-height: 15.5px; color: #8d96a3; }
.sheet-notes { flex: 1 1 300px; min-width: 260px; padding: 13px 15px 12px; border: 1px solid #252b34; border-radius: 9px; background: #171b21; }
.sheet-notes-title { margin: 0 0 8px; font-size: 10px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; color: #7e8794; }
.sheet-notes ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 7px; }
.sheet-notes li { position: relative; margin: 0; padding-left: 11px; font-size: 10.5px; line-height: 16.5px; color: #b9c2cf; }
.sheet-notes li::before { content: ''; position: absolute; left: 1px; top: 6.5px; width: 3px; height: 3px; border-radius: 50%; background: #5c6674; }
.sheet-notes li b { color: #e9edf3; font-weight: 600; }
.sheet-notes code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9.5px; color: #9cc2ff; background: #1c2533; border-radius: 3px; padding: 0 3px; }
.sheet-foot { margin-top: 15px; padding-top: 9px; border-top: 1px solid #21262e; font-size: 9px; line-height: 14px; color: #66707d; }
`

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function sheet({ name, kicker, title, sub, pills = [], cols, notes = [], foot, width }) {
  const colsHtml = cols.map(col => `<section class="sheet-col" style="width:${col.width}px">
  <div class="sheet-col-head">${col.badge ? `<span>${esc(col.badge)}</span>` : ''}${esc(col.label)}</div>
  <div class="sheet-stage dshc-board"><div class="sheet-card" style="width:${col.width}px"${col.scroll ? ` data-sheet-scroll="${col.scroll}"` : ''}>${col.card}</div></div>
  ${col.cap ? `<p class="sheet-cap">${esc(col.cap)}</p>` : ''}
</section>`).join('\n')
  const notesHtml = notes.length === 0 ? '' : `<aside class="sheet-notes"><p class="sheet-notes-title">设计与实现备注</p><ul>${notes.map(n => `<li>${n}</li>`).join('')}</ul></aside>`
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<style>${headStyles}</style>
<style>${SHEET_CSS}</style></head>
<body><main class="sheet" style="width:${width}px">
<header class="sheet-head">
  <div class="sheet-kicker"><i></i><span>${esc(kicker)}</span><em>· 任务卡评论历史 · 设计预览 · 非生产界面</em></div>
  <h1 class="sheet-title">${esc(title)}</h1>
  <p class="sheet-sub">${esc(sub)}</p>
  ${pills.length ? `<div class="sheet-pills">${pills.map(p => `<span class="sheet-pill">${esc(p)}</span>`).join('')}</div>` : ''}
</header>
<div class="sheet-body">
${colsHtml}
${notesHtml}
</div>
<footer class="sheet-foot">${esc(foot)}</footer>
</main></body></html>`
  writeFileSync(`${SHEETS}/${name}.html`, html)
  console.log('sheet', name, width)
  return { name, html: `${SHEETS}/${name}.html`, width }
}

const out = []
const W = 252.41

// 02 主卡
out.push(sheet({
  name: '02-main-card',
  kicker: '01 / MAIN CARD',
  title: '主效果 · 评论区展开：历史在上，输入在下',
  sub: '真实 BoardPage / 任务卡 / 按钮组件 + 真实 styles.ts token；在同一张待验收卡上注入提案 tray。数据：前 2 条为真实评论，后 2 条为示意。',
  pills: ['卡片 252px · 1440 视口', '暗色主题', 'DPR 2×', '真实组件渲染', '真实 comments 字段'],
  width: 820,
  cols: [{ label: '评论 · 4 条（2 条用户 + 2 条指挥官回复）', badge: 'A', width: W, card: extractCard('main'),
    cap: '上 2 条来自 2026-12-30 只读快照的真实评论（原样）；下 2 条为示意。关闭评论区后，卡片其它结构保持现状。' }],
  notes: [
    '<b>标题行</b>：评论 + 总数 pill（含回复）+ 右上「收起」按钮；原提示拆成标题下的一行，文案不变（<code>board.comment.hint</code>）。',
    '<b>每条</b>：角色头像（你=紫 / 指挥官=蓝，沿用详情时间线角色色）+ 作者 + 第 N 轮 + 绝对时间；正文 11px / 17px。',
    '<b>回复</b>：只挂在被回复的顶层用户评论下（<code>parentId</code>，一级缩进 + 左侧竖线）；schema 限制回复不能再回复，不画更深层级。',
    '<b>列表</b>：打开默认滚到最新；最高 <code>min(272px, 42vh)</code>，内部滚动；输入区固定在列表下方。',
    '<b>输入区</b>：沿用真实 textarea / 字数 / 按钮 class 与焦点态；仅加「独立保存，不随时间线折叠」所在 meta 行与一条分隔线。',
    '<b>数据</b>：真实字段只有 id / author / text / at / round / parentId / commanderSessionId / notifiedAt / status，不显示不存在的「已读」「编辑」等。',
  ],
  foot: '来源：packages/dsh-commander/lib/client.js（真实组件）+ docs/design 提案 tray CSS。裁剪自 1440×1000 暗色看板，DPR 2×。',
}))

// 03 三个状态
out.push(sheet({
  name: '03-states',
  kicker: '02 / STATES',
  title: '状态 · 空态 / 加载中 / 加载失败',
  sub: '三种状态共用同一张真实任务卡、同一套 tray 间距。评论历史按需从详情接口加载，不阻塞输入。',
  pills: ['卡片 252px', '暗色主题', 'DPR 2×', '状态为示意数据'],
  width: 1240,
  cols: [
    { label: '空态', badge: 'A', width: W, card: extractCard('empty'), cap: '0 条：一行「还没有评论，写下第一条吧。」；不放大插画、不占高度；计数 pill 隐藏。' },
    { label: '加载中', badge: 'B', width: W, card: extractCard('loading'), cap: '一行 spinner + 文案；不阻塞输入；总数未知时先不显示数字，避免闪 0。' },
    { label: '加载失败', badge: 'C', width: W, card: extractCard('error'), cap: '内联 warn + 「重试」；输入区仍可用（评论写入不依赖读取成功）。' },
  ],
  notes: [
    '<b>数据源</b>：看板快照与 SSE <code>task.updated</code> 的任务行不含 comments（Host <code>buildTaskView</code> 未输出）；以 <code>GET /commander/tasks/:id</code> 的 <code>comments</code> 为准。',
    '打开评论区时按需拉一次详情；已有数据在本次打开内复用，SSE 触发刷新（见「新回复」图）。',
    '加载中 / 失败都不 disable textarea 与发送：写入是独立命令，成功后重拉 detail 即可对齐。',
    '失败态使用现有 warn 语义色与轻量按钮；不加整屏遮罩或弹窗。',
    '空态文案 9.5px / 15px，列表空时不占位、不抖动。',
  ],
  foot: '卡片来自真实 BoardPage 渲染；加载/失败 DOM 为提案 tray 的静态状态。',
}))

// 04 很多条
out.push(sheet({
  name: '04-many-threads',
  kicker: '03 / MANY THREADS',
  title: '很多条 · 列表内部滚动，不把整列拉长',
  sub: '20 条评论 = 10 个讨论串（示意）。打开默认滚到最新；只渲染最近 8 个讨论串，其余收在「更早的 4 条」。',
  pills: ['卡片 252px', '20 条 / 10 串', '列表最高 272px', 'DPR 2×', '评论为示意'],
  width: 820,
  cols: [{ label: '20 条 · 10 个讨论串（示意）', badge: 'A', width: W, scroll: 'bottom', card: extractCard('many'), cap: '计数 20 = 全部消息（含回复）；当前可见窗口 = 最近 8 个讨论串（16 条）。顶部「更早的 4 条」= 窗口外的消息数。' }],
  notes: [
    '滚动区 <code>max-height: min(272px, 42vh)</code>；6px 细滚动条；<code>overscroll-behavior: contain</code>，滚到底不连带列滚动。',
    '<b>窗口</b>：默认最近 8 个讨论串（串 = 顶层评论 + 其全部回复，不拆散）；「更早的 N 条」每点一次再加载最多 8 个更早讨论串，保持滚动锚点。',
    '打开时 <code>scrollTop = scrollHeight</code> 直接到最新；「更早」加载后按 scrollHeight 差值回填 scrollTop，视觉不跳。',
    '列表容器 <code>tabindex=0</code>，可键盘滚动；Esc 收起整块评论区并还焦点到评论图标。',
    '输入区不随列表滚动：textarea、字数、发送/取消始终可见。',
    '计数（comments.length）与隐藏数（窗口外消息数）是两个数，不混用。',
  ],
  foot: '20 条示意评论按真实评论字段构造；卡片与 3 个操作按钮为真实组件。',
}))

// 05 新回复
out.push(sheet({
  name: '05-new-reply',
  kicker: '04 / NEW REPLY',
  title: '新回复到达 · 不抢滚动位置，一键回到新回复',
  sub: 'SSE task.updated → 重拉详情 → 按评论 id 增量合并。列表不在底部时只浮出提示 pill；点了才滚。',
  pills: ['卡片 252px', '列表不在底部', 'DPR 2×', '新回复为示意'],
  width: 900,
  cols: [
    { label: 'A · 上翻看旧评论时（列表不在底部）', badge: 'A', width: W, scroll: 'up-110', card: extractCard('newpill'), cap: '保持 scrollTop 与阅读位置，在列表底部浮出「↓ 1 条新回复」；点击前不改变滚动。' },
    { label: 'B · 点击 pill 后 / 或本来就在底部', badge: 'B', width: W, scroll: 'bottom', card: extractCard('newrevealed'), cap: '滚到新回复并聚焦；高亮约 1.6s 后淡出，pill 消失。新回复仍挂在 parentId 的原评论下。' },
  ],
  notes: [
    '<b>触发</b>：评论区打开时监听该任务的 <code>task.updatedAt</code> / <code>state.rev</code> 变化 → 150ms 防抖 → 重拉详情；用 <code>comments</code> 的 id 集合增量。',
    '<b>在底部判定</b>：距底部 ≤ 24px。在底部 → 追加并滚到可见 + 高亮；不在底部 → 只浮 pill，不改 scrollTop。',
    '新回复可能插在列表中段（<code>parentId</code> 指向较早的评论）。此时即使你原本在底部，也用 pill 提示并跳转到新回复，避免「到了却看不到」。',
    'pill 是真正的 <code>button</code>：文案「1 条新回复」，<code>aria-label</code>「查看 1 条新回复」；点击后焦点落到新回复（<code>tabindex=-1</code>）。',
    '<code>aria-live=polite</code> 只播报计数变化，不重读整张列表；不打断正在输入的内容。',
    '若当前在底部且回复就在末尾：淡入 + 高亮即可，不显示 pill；reduced-motion 下只用背景高亮不做动画。',
  ],
  foot: '基准为 20 条示意评论；新增回复为示意（parentId 指向最后一条用户评论）。',
}))

// 06 长评论
out.push(sheet({
  name: '06-long-comment',
  kicker: '05 / LONG COMMENT',
  title: '长评论 · 默认截断 5 行，展开后可读全文',
  sub: '是否折叠按实际行数（scrollHeight）判断，不按字数猜；展开与收起的控件都是原生 button。',
  pills: ['卡片 252px', '最长 4000 字', 'DPR 2×', '评论为示意'],
  width: 900,
  cols: [
    { label: 'A · 折叠（默认）', badge: 'A', width: W, scroll: 'top', card: extractCard('long-collapsed'), cap: '超过 5 行：line-clamp 5 + 末尾省略号，下方「展开全文」文字按钮。其下回复仍完整可见。' },
    { label: 'B · 展开后（列表滚到正文末）', badge: 'B', width: W, scroll: 'bottom', card: extractCard('long-expanded'), cap: '全文在原位展开，仍在同一个列表滚动区里；按钮变「收起」。图为滚动到正文末的样子。' },
  ],
  notes: [
    '折叠用 <code>-webkit-line-clamp: 5</code>（约 85px）；仅当渲染后 <code>scrollHeight > 5 × lineHeight</code> 才给「展开全文」按钮。容器宽度或语言变化后重算。',
    '正文 <code>white-space: pre-wrap; overflow-wrap: anywhere;</code>：保留换行与空行，长 URL / 连续英文可断行，不横滚。',
    '展开状态按 <code>comment.id</code> 记在本次打开内；关闭评论区后重置，不写存储。',
    '待确认：4000 字全展开后「收起」在正文末，可能滚很久才找到。若采纳反馈，可把 toggle 同时固定到 meta 行；本轮按常规「正文末收起」出图。',
    '展开后不弹窗、不撑破卡片：文本被列表滚动区约束，输入区位置不动。',
  ],
  foot: '长评论与回复为示意文本（非真实记录），按真实字段构造。',
}))

// 07 发送
out.push(sheet({
  name: '07-sending-sent',
  kicker: '06 / SEND',
  title: '发送 · pending → 追加 → 滚动可见，评论区不关闭',
  sub: '对比现状：发送成功后评论区会关闭并清空。本提案改为保持打开、新评论追加到列表并可见，便于继续补充。',
  pills: ['卡片 252px', '发送中 / 已发送', 'DPR 2×', '发送文本为示意'],
  width: 900,
  cols: [
    { label: 'A · 发送中', badge: 'A', width: W, scroll: 'bottom', card: extractCard('sending'), cap: 'textarea 与按钮 disabled，按钮「发送中…」；底部加一条本地 pending 行（半透明，标「发送中…」，不落库、不计入计数 4）。' },
    { label: 'B · 发送成功', badge: 'B', width: W, scroll: 'bottom', card: extractCard('sent'), cap: 'pending 换成权威评论；计数 4→5；追加到列表末尾并滚到可见、高亮；短暂显示「✓ 已通知指挥官」；textarea 清空且保持焦点。' },
  ],
  notes: [
    '现状：<code>POST /commander/tasks/:id/comments</code> 只返回 <code>commentId / notified / duplicate</code>，不含 comment 对象；成功后重拉 detail，用 <code>comments</code>（<code>id = commentId</code>）替换 pending。',
    '现有行为是成功后 <code>open:false</code> 并清空草稿。本提案改为保留评论区与焦点（可继续写）；既有 toast 文案仍可沿用。',
    '失败：移除 pending、保留草稿与焦点、按钮恢复；用现有失败 toast / 内联提示；绝不把失败显示成已通知。',
    '<code>notified=false</code> 仍算保存成功：显示评论 + amber「未通知指挥官」，不显示已通知。',
    '键盘：Enter 发送、Shift+Enter 换行、IME 组字回车不发送、Esc 收起并保留草稿 —— 均沿用现有输入行为。',
    '生成 requestId 继续沿用 store 的幂等键；同一次点击重试不会生成两条评论（Host 按 requestId 幂等）。',
  ],
  foot: '发送的评论文本与时间为示意；输入区控件状态来自提案 tray 样式。',
}))

// 08 英文窄卡
out.push(sheet({
  name: '08-english-narrow',
  kicker: '07 / ENGLISH · NARROW',
  title: 'English · 1280 视口下 220px 卡宽仍可读',
  sub: '真实组件的英文资源 + 提案 tray 文案；视口 1280×900 时卡片只有 220px，meta 自动换行、正文不横向滚动。',
  pills: ['卡片 220px · 1280 视口', 'English', 'DPR 2×', '评论为示意'],
  width: 820,
  cols: [{ label: '4 comments · 2 threads（示意）', badge: 'A', width: 220.41, card: extractCard('english'), cap: '英文更长：meta row 允许换行，时间可独占一行右对齐；回复缩进后正文仍换行、不横向滚动。' }],
  notes: [
    'i18n：沿用 <code>board.comment.hint / placeholder / persisted / submit</code> 等现有双语 key；新增 key 统一放 <code>board.comment.*</code>，<code>zh</code> / <code>en</code> 两份同改（locales.test 会抓漏翻）。',
    '作者：你 / You、指挥官 / Commander；描述性 aria（收起评论 / Collapse comments、查看 N 条新回复 / View N new replies）同样需要双语。',
    '计数 aria：4 comments (including commander replies)。评论时状态 chip 用现有 <code>statusLabelKey</code> 的英文文案。',
    '英文提示语较长时会自然折成 2 行；按钮文案（Send comment / Cancel）保持用户原文案，不缩写。',
    '1280 视口下 5 列等宽，卡宽 220px；1440 视口为 252px。更窄时（≤190px 内容宽）正文仍不出现横向滚动。',
  ],
  foot: '截图视口 1280×900，卡片 220px，暗色，DPR 2×；任务标题与评论为示意英文文本，其余 chrome 为真实组件英文资源。',
}))

// 09 归档
out.push(sheet({
  name: '09-archive',
  kicker: '08 / ARCHIVE · REAL DATA',
  title: '归档 / 已取消 · 照常展开评论区（真实归档数据）',
  sub: '真实归档任务「排查本机 Tailscale 状态与问题」的 4 条真实评论（只读快照，2026-12-30）。当前 archived；评论时状态与现在不同，所以出现「评论时 · 待验收 / 已验收」chip。',
  pills: ['归档卡 297.5px', '真实 4 条评论', '真实归档任务', 'DPR 2×', 'tray 为提案'],
  width: 860,
  cols: [{ label: '已归档 · 第 2 轮 · 4 条真实评论（2 位作者 × 2 轮）', badge: 'A', width: 297.5, card: extractCard('archive', true), cap: '第 1 轮（评论时待验收）与第 2 轮（评论时已验收）各一组；每条都带自己的轮次与时间。归档后仍可评论。' }],
  notes: [
    '<code>ArchivePane</code> 当前只有 textarea（无历史区）；归档/取消卡应复用同一个 CommentTray（历史 + composer）。',
    '<b>数据差异</b>：<code>/commander/archive</code> 列表行只有摘要字段，<b>不含 comments</b>；打开评论区时按 taskId 调 <code>GET /commander/tasks/:id</code>，成功后重拉。',
    '已取消与已归档一样可评论：Host 的 comment 只校验任务存在，不校验状态。',
    '真实评论字段：用户 2 条（第 1 轮 review、第 2 轮 done）+ 指挥官 2 条（各有 parentId）；评论时 status 与当前 archived 不同 → 显示评论时状态 chip。',
    '归档卡的 tray 宽度为 297.5px（真实 ArchivePane 网格宽度），沿用同一 max-height 与排版规则。',
  ],
  foot: '真实 ArchivePane + 真实归档评论；卡片内 tray 是提案 DOM（当前生产 ArchivePane 尚未有历史区）。',
}))

// 10 未通知
out.push(sheet({
  name: '10-unnotified',
  kicker: '09 / DELIVERY STATE',
  title: '通知失败 · 已保存 ≠ 已通知指挥官',
  sub: 'TaskComment.notifiedAt 缺省 = 已落库但尚未成功注入指挥官（schema.ts 注释）。只在此时给一行 amber 提示，不伪造「已通知」。',
  pills: ['卡片 252px', 'notifiedAt 缺省', 'DPR 2×', '评论文本为示意'],
  width: 820,
  cols: [{ label: '1 条 · 用户评论 · notifiedAt 缺省（示意）', badge: 'A', width: W, card: extractCard('unnotified'), cap: '正文下方一行 amber「未通知指挥官」，带原生 title 说明。评论仍保存成功、可继续阅读与发送新评论。' }],
  notes: [
    '字段依据：<code>TaskComment.notifiedAt</code> =「评论写入后成功注入指挥官的时间；缺省表示已落库但尚未唤醒」。commander 回复没有该字段，不显示警告。',
    '刚发送成功：短暂显示绿色「已通知指挥官」（仅最近一条，约数秒）；常态不显示，避免每条都堆状态。',
    '只对 <code>author=user && notifiedAt === undefined</code> 显示；不要从 <code>status</code> 推断通知结果。',
    '不新增独立「重试通知」按钮：当前没有该路由，客户端也没有保留原 requestId 的状态。Host 支持同 requestId 重投，但 UI 暴露方式需另定（待确认）。',
    '同一套规则适用于归档卡与待验收卡；与 card 的全局 toast（评论已发送，已通知指挥官 / 通知失败，可重试）不冲突。',
  ],
  foot: '评论文本为示意；notifiedAt 缺省的状态按真实字段规格构造（非真实记录）。',
}))

writeFileSync(`${SHEETS}/manifest.json`, JSON.stringify(out, null, 2))
console.log('sheet manifest', out.length)
