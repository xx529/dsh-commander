// 点击待验收卡「第 N 轮」文本 → 切到主对话面板并定位该轮回报消息。
//
// 现状（2026-12-25）：DSH Chat 没有公开的「滚到某条消息」API（ChatView 不声明 accepts，
// viewRequest 目前只支持 tool-call / request）。这里走最小可用的 DOM 锚点路线：
// 1. layout.selectPanel('conversation') 切回主对话；
// 2. Host 记录的锚点含 user/message 的 messageId / turnId → 匹配 ChatNodeSeat 渲染的
//    `[data-chat-node-key="13:input-message<messageId>"]`（或同 turn 的 context/turn-trigger 节点）；
// 3. scrollIntoView + 短暂高亮；消息未加载时尝试点 Chat 的「加载更早消息」按钮（有界次数）。
// 找不到 / 无锚点 → 只给说明条 + toast，绝不伪造回报。
//
// 长期方案：DSH 给 Chat 增加 reveal-message focus kind（或暴露 navigateToTurn / messageId 定位），
// Client 改调 uiConversation 的 viewRequest —— 见 docs/architecture/task-card-rounds-contract-patch.md。
import type { TaskRoundAnchorView } from './types.ts'

export interface LocateRoundOptions {
  round: number
  title?: string
  anchor?: TaskRoundAnchorView
  fallbackAnchor?: TaskRoundAnchorView
  /** 切回主对话面板（layout.selectPanel('conversation')）。 */
  showConversation?: (() => void) | undefined
  /** 注入 document（jsdom 测试用；默认全局 document）。 */
  doc?: Document
  timeoutMs?: number
  pollMs?: number
  maxLoadOlder?: number
  loadOlderWaitMs?: number
}

export type LocateRoundResult =
  | { status: 'report' | 'fallback'; node: HTMLElement; messageId?: string }
  | { status: 'no-anchor' }
  | { status: 'layout-preserved' }
  | { status: 'not-found'; messageId?: string }

const INPUT_MESSAGE_KIND = 'input-message'
/**
 * DSH `ui-layout` 的 SIDEBAR_DRAWER_BREAKPOINT = 768：窄屏下 `layout.selectPanel()` 会把
 * 左侧抽屉的 narrowExpanded 置 false（自动收起）。所以窄屏绝不调用 selectPanel；
 * 宽屏下 selectPanel 只改主面板 activePanelId，不触碰左右栏的展开/宽度/可见性。
 */
const SIDEBAR_DRAWER_BREAKPOINT = 768
const HIGHLIGHT_CLASS = 'dshc-round-anchor-highlight'
const HIGHLIGHT_MS = 5000
const NOTE_MS = 6000
const TOAST_MS = 3800

/** 主对话面板是否已经渲染在当前 DOM（有 Chat 节点/flow/滚动容器任一标记即可）。 */
export function conversationVisible(doc: Document): boolean {
  try {
    return doc.querySelector('[data-chat-flow], [data-chat-node-key], [data-chat-turn], [data-conversation-scroll]') !== null
  } catch {
    return false
  }
}

/**
 * 是否可以在不改侧栏布局的前提下切主面板到会话：
 * - 会话已可见 → 无需切换；
 * - 窄屏（< 768）→ DSH selectPanel 会收起左侧抽屉，禁止切换；
 * - 宽屏 → selectPanel 只改主面板，不动左右栏（DSH layout-stores.ts 已核对）。
 */
export function canSwitchConversationSafely(doc: Document): boolean {
  if (conversationVisible(doc)) return false
  const width = doc.defaultView?.innerWidth ?? 0
  return width >= SIDEBAR_DRAWER_BREAKPOINT
}

/** DSH Chat 的 ConversationNodeContext key：`<kind length>:<kind><id>`。 */
export function chatNodeKeyForAnchor(anchor: TaskRoundAnchorView): string | undefined {
  if (anchor.messageId === undefined || anchor.messageId === '') return undefined
  return `${INPUT_MESSAGE_KIND.length}:${INPUT_MESSAGE_KIND}${anchor.messageId}`
}

/** 按优先级返回用于定位的 CSS 选择器。 */
export function anchorSelectors(anchor: TaskRoundAnchorView): string[] {
  const selectors: string[] = []
  const key = chatNodeKeyForAnchor(anchor)
  if (key !== undefined) selectors.push(`[data-chat-node-key=${JSON.stringify(key)}]`)
  if (typeof anchor.turnId === 'number' && Number.isInteger(anchor.turnId) && anchor.turnId >= 0) {
    selectors.push(`[data-chat-turn="${String(anchor.turnId)}"]`)
  }
  return selectors
}

function isRendered(node: Element): boolean {
  try {
    const rects = typeof node.getClientRects === 'function' ? node.getClientRects() : null
    return rects !== null && rects.length > 0
  } catch {
    return true
  }
}

function pickNode(doc: Document, anchor: TaskRoundAnchorView): HTMLElement | null {
  for (const selector of anchorSelectors(anchor)) {
    let nodes: Element[] = []
    try {
      nodes = [...doc.querySelectorAll(selector)]
    } catch {
      nodes = []
    }
    if (nodes.length === 0) continue
    const elements = nodes.filter((node): node is HTMLElement => node instanceof (doc.defaultView?.HTMLElement ?? HTMLElement))
    if (selector.includes('data-chat-turn')) {
      // 同一 turn 有多个节点：回报注入是 context（唤醒时是 turn-trigger）行。
      const preferred = elements.filter((node) => {
        const kind = node.getAttribute('data-chat-flow-kind') ?? ''
        return kind === 'context' || kind === 'turn-trigger'
      })
      const pool = preferred.length > 0 ? preferred : elements
      return pool.find(isRendered) ?? pool[0] ?? null
    }
    return elements.find(isRendered) ?? elements[0] ?? null
  }
  return null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, Math.max(1, ms)) })
}

function clickLoadOlder(doc: Document): boolean {
  const button = doc.querySelector('[data-chat-history] button') as HTMLButtonElement | null
  if (button === null || button.disabled === true) return false
  try {
    button.click()
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- 高亮（模块级，切面板卸载 BoardPage 后仍生效）
let highlighted: { node: HTMLElement; previousStyle: string | null } | null = null
let highlightTimer: ReturnType<typeof setTimeout> | undefined

function clearHighlight(): void {
  if (highlightTimer !== undefined) {
    clearTimeout(highlightTimer)
    highlightTimer = undefined
  }
  if (highlighted === null) return
  const { node, previousStyle } = highlighted
  highlighted = null
  try {
    node.classList.remove(HIGHLIGHT_CLASS)
    if (previousStyle === null) node.removeAttribute('style')
    else node.setAttribute('style', previousStyle)
  } catch {
    /* 节点可能已被 React 卸载 */
  }
}

function highlightNode(node: HTMLElement): void {
  clearHighlight()
  const previousStyle = node.getAttribute('style')
  try {
    node.classList.add(HIGHLIGHT_CLASS)
    node.style.outline = '2px solid var(--dsw-alias-brand-primary, #6ea8ff)'
    node.style.outlineOffset = '2px'
    node.style.borderRadius = '8px'
    node.style.boxShadow = '0 0 0 4px color-mix(in srgb, var(--dsw-alias-brand-primary, #6ea8ff) 22%, transparent)'
    node.style.backgroundColor = 'color-mix(in srgb, var(--dsw-alias-brand-primary, #6ea8ff) 10%, transparent)'
  } catch {
    /* 样式失败不影响滚动 */
  }
  highlighted = { node, previousStyle }
  highlightTimer = setTimeout(() => { clearHighlight() }, HIGHLIGHT_MS)
}

function scrollNode(node: HTMLElement): void {
  try {
    if (typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
    }
  } catch {
    /* jsdom / 旧浏览器可能没有 scrollIntoView */
  }
}

// ---------------------------------------------------------------- 说明条 + toast（模块级 DOM，切面板后仍可见）
let noteEl: HTMLElement | null = null
let noteTimer: ReturnType<typeof setTimeout> | undefined
let toastEl: HTMLElement | null = null
let toastTimer: ReturnType<typeof setTimeout> | undefined

const OVERLAY_BASE = [
  'position:fixed',
  'left:50%',
  'transform:translateX(-50%)',
  'z-index:90',
  'max-width:min(680px,90vw)',
  'border-radius:8px',
  'padding:6px 10px',
  'font-size:11px',
  'line-height:1.5',
  'box-shadow:0 10px 30px rgba(0,0,0,.35)',
  'pointer-events:none',
].join(';')

function removeEl(el: HTMLElement | null): void {
  try { el?.remove() } catch { /* 已移除 */ }
}

/** 清掉说明条与 toast（新一次定位会先清掉旧的）。 */
export function clearRoundLocateOverlays(): void {
  if (noteTimer !== undefined) { clearTimeout(noteTimer); noteTimer = undefined }
  if (toastTimer !== undefined) { clearTimeout(toastTimer); toastTimer = undefined }
  removeEl(noteEl)
  removeEl(toastEl)
  noteEl = null
  toastEl = null
}

function showLocateNote(doc: Document, text: string): void {
  if (noteTimer !== undefined) { clearTimeout(noteTimer); noteTimer = undefined }
  removeEl(noteEl)
  noteEl = null
  const host = doc.body ?? doc.documentElement
  if (host === null) return
  const el = doc.createElement('div')
  el.className = 'dshc-round-locate-note'
  el.setAttribute('data-role', 'round-locate-note')
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.setAttribute('style', `${OVERLAY_BASE};top:64px;border:1px solid var(--dsw-alias-state-warn-primary, #f2c15c);background:var(--dsw-alias-bg-layer-1, #0f1217);color:var(--dsw-alias-label-primary, #e7edf7)`)
  el.textContent = text
  host.appendChild(el)
  noteEl = el
  noteTimer = setTimeout(() => { removeEl(noteEl); noteEl = null }, NOTE_MS)
}

function showLocateToast(doc: Document, text: string): void {
  if (toastTimer !== undefined) { clearTimeout(toastTimer); toastTimer = undefined }
  removeEl(toastEl)
  toastEl = null
  const host = doc.body ?? doc.documentElement
  if (host === null) return
  const el = doc.createElement('div')
  el.className = 'dshc-round-locate-toast'
  el.setAttribute('data-role', 'round-locate-toast')
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.setAttribute('style', `${OVERLAY_BASE};bottom:22px;border:1px solid var(--dsw-alias-border-l2, #2c333e);background:var(--dsw-alias-bg-layer-2, #171b21);color:var(--dsw-alias-label-primary, #e7edf7)`)
  el.textContent = text
  host.appendChild(el)
  toastEl = el
  toastTimer = setTimeout(() => { removeEl(toastEl); toastEl = null }, TOAST_MS)
}

/** 测试/卸载清理：清掉高亮、说明条、toast 与所有计时器。 */
export function resetRoundLocateState(): void {
  clearHighlight()
  clearRoundLocateOverlays()
}

function messageIdOf(anchor: TaskRoundAnchorView | undefined): string | undefined {
  return anchor?.messageId
}

/**
 * 点击「第 N 轮」文本后调用：切到对话面板 → 找回报锚点（无回报则同轮续派锚点）→ 滚动+高亮。
 * 永不抛错（UI 行为失败只 toast）。
 */
export async function locateRoundReport(options: LocateRoundOptions): Promise<LocateRoundResult> {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined)
  if (doc === undefined) return { status: 'no-anchor' }
  const round = options.round
  const anchor = options.anchor
  const fallback = options.fallbackAnchor
  const degraded = anchor === undefined && fallback !== undefined
  const target = anchor ?? fallback
  const timeoutMs = options.timeoutMs ?? 1400
  const pollMs = options.pollMs ?? 60
  const maxLoadOlder = options.maxLoadOlder ?? 3
  const loadOlderWaitMs = options.loadOlderWaitMs ?? 650

  if (target === undefined) {
    // 第 10 轮（用户补充）：无锚点只保留下方这一条 toast；不再在上方堆叠说明条/气泡
    // （原「第 N 轮没有回报记录，也没有可定位的会话消息；不会伪造回报。」与 toast 重复）。
    showLocateToast(doc, `第 ${String(round)} 轮没有可定位的回报锚点（不会伪造回报）`)
    return { status: 'no-anchor' }
  }

  // 布局保护（用户 2026-12-25 补充要求）：绝不为了定位自动收起/折叠/隐藏左右侧栏。
  // 会话已经渲染 → 只滚动+高亮，不调用任何 layout 方法；
  // 会话未渲染 → 仅宽屏（selectPanel 不动侧栏）才切主面板；窄屏保持布局并说明。
  const visibleBefore = conversationVisible(doc)
  let switched = false
  if (!visibleBefore && canSwitchConversationSafely(doc)) {
    try {
      options.showConversation?.()
      switched = true
    } catch {
      /* 布局服务缺席时仍尝试在当前 DOM 里找 */
    }
  }

  let node = pickNode(doc, target)
  const deadline = Date.now() + timeoutMs
  while (node === null && Date.now() < deadline) {
    await sleep(pollMs)
    node = pickNode(doc, target)
  }
  let loads = 0
  while (node === null && loads < maxLoadOlder) {
    if (!clickLoadOlder(doc)) break
    loads += 1
    await sleep(loadOlderWaitMs)
    node = pickNode(doc, target)
  }

  if (node === null) {
    if (!visibleBefore && !switched) {
      showLocateNote(doc, `当前未显示会话面板：为保持当前布局未自动切换，第 ${String(round)} 轮未定位（不会伪造回报）。`)
      showLocateToast(doc, '为保持当前布局未切换面板；请先打开会话面板')
      return { status: 'layout-preserved' }
    }
    const note = degraded
      ? `第 ${String(round)} 轮没有回报记录；同轮续派记录当前不在已加载的会话消息中（不会伪造回报）。`
      : `第 ${String(round)} 轮回报当前不在已加载的会话消息中；请先在对话里加载更早消息（不会伪造回报）。`
    showLocateNote(doc, note)
    showLocateToast(doc, `未能定位第 ${String(round)} 轮会话消息（不会伪造回报）`)
    return { status: 'not-found', ...(messageIdOf(target) !== undefined ? { messageId: messageIdOf(target) as string } : {}) }
  }

  highlightNode(node)
  scrollNode(node)
  const label = options.title === undefined || options.title === '' ? '' : `（${options.title.slice(0, 20)}）`
  if (degraded) {
    showLocateNote(doc, `第 ${String(round)} 轮没有回报记录：已定位到该轮最近的续派记录；不会伪造回报。`)
    showLocateToast(doc, `第 ${String(round)} 轮没有回报：已定位到同轮续派记录${label}`)
    return { status: 'fallback', node, ...(messageIdOf(target) !== undefined ? { messageId: messageIdOf(target) as string } : {}) }
  }
  clearRoundLocateOverlays()
  showLocateToast(doc, `已定位第 ${String(round)} 轮回报${label}`)
  return { status: 'report', node, ...(messageIdOf(target) !== undefined ? { messageId: messageIdOf(target) as string } : {}) }
}
