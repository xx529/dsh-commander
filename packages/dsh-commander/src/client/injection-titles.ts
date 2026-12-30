/**
 * 指挥官注入消息的预览标题桥。
 *
 * DSH 的 turn-trigger 卡片标题来自一个封闭的 `source.kind` switch：未知 kind 一律
 * 显示「收到执行请求」，没有可注册的标题扩展点。Host 在投递时把标题写进
 * `source.previewTitle` 并固化；这里按 `data-chat-node-key` 把标题替换到已渲染的
 * 卡片上。只触碰带 `source.previewTitle` 的指挥官来源，其它插件的卡片保持原样。
 *
 * 与 dsh-diff-approval 的 comment-card 桥同一 join 模式（session-scoped 隐形座位拿
 * `useChat` 快照 + 按 node key 改 DOM），但补写时机更早：座位用 layout effect 发布，
 * MutationObserver/发布回调同步写标题，不排 rAF，避免默认文案先画一帧。为避免同步桥
 * 被页面级 mutation 打爆，观察器只响应「可能影响标题」的记录，并在写完后丢弃自己的
 * mutation 记录；发布映射变化时才通知，单卡还有写入熔断。纯函数留在本模块，便于单测；
 * DOM 副作用只在浏览器里安装。
 */

/** Host 写进 durable `user/message.source` 的字段名。 */
export const INJECTION_PREVIEW_FIELD = 'previewTitle'

/** DSH Chat 的 turn-trigger 卡片选择器（与 dsh-diff-approval 一致，已 live 验证）。 */
export const TURN_TRIGGER_CARD_SELECTOR = '[data-chat-flow-kind="turn-trigger"]'

/** 标记我们改写过的卡片，便于回归与人工核对。 */
export const INJECTION_TITLE_ATTRIBUTE = 'data-commander-injection-title'

type RecordLike = Record<string, unknown>

/**
 * 同一张卡的滑动窗口写次数上限。正常路径一张卡只会写一次（首帧补写，或聊天重渲染后
 * 被 React 重置时补一次）；超过这个额度只可能是页面上还有别的观察者在和我们抢同一个
 * 文本节点。熔断后卡片保持最后一次写下的标题，等发布映射变化或窗口冷却后再试，
 * 以避免两个 MutationObserver 互相改写把主线程锁死。
 */
const RETITLE_WINDOW_MS = 1_000
const RETITLE_MAX_PER_WINDOW = 12
const RETITLE_BLOCK_MS = 2_000

interface CardWriteState {
  /** 最近一次针对这张卡发布/写入的标题；标题变化时重置预算。 */
  title: string
  /** 窗口内的实际写入时间戳（毫秒）。 */
  writes: number[]
  /** 熔断截止时间；在此之前不再写这张卡。 */
  blockedUntil: number
}

const cardWriteStates = new WeakMap<Element, CardWriteState>()

function recordOf(value: unknown): RecordLike | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as RecordLike
}

/** 从 Chat 快照里取节点数组，兼容 `nodes.values()` 与 `order` + `nodes.get()` 两种形状。 */
function nodesOf(snapshot: unknown): readonly unknown[] {
  const root = recordOf(snapshot)
  const nodes = recordOf(root?.['nodes'])
  if (nodes === undefined) return []
  const values = nodes['values']
  if (typeof values === 'function') {
    try {
      const listed = (values as () => unknown).call(nodes)
      if (Array.isArray(listed)) return listed
    } catch {
      // fall through to the order/get shape
    }
  }
  const order = root?.['order']
  const get = nodes['get']
  if (Array.isArray(order) && typeof get === 'function') {
    const collected: unknown[] = []
    for (const key of order) {
      if (typeof key !== 'string') continue
      try {
        const node = (get as (key: string) => unknown).call(nodes, key)
        if (node !== undefined) collected.push(node)
      } catch {
        // skip a node that cannot be read
      }
    }
    return collected
  }
  return []
}

/**
 * 从 Chat 快照收集「节点 key → 预览标题」。
 * 只收指挥官来源（`commander-*` 与 `task-comment`）且带非空 `previewTitle` 的节点。
 * @param snapshot - session-scoped `useChat` 给出的 Chat 快照。
 * @returns 可安全用于 DOM 替换的只读映射。
 */
export function collectInjectionTitles(snapshot: unknown): Map<string, string> {
  const titles = new Map<string, string>()
  for (const node of nodesOf(snapshot)) {
    const row = recordOf(node)
    if (row === undefined || typeof row['key'] !== 'string') continue
    const data = recordOf(row['data'])
    const source = recordOf(data?.['source'])
    if (source === undefined) continue
    const kind = typeof source['kind'] === 'string' ? source['kind'] : ''
    // task-comment 的 source.kind 按用户批注统一叫 task-comment（不带 commander- 前缀）；
    // DSH 封闭的 kind switch 会把它落到默认「收到执行请求」，必须同样走 previewTitle 桥。
    if (!kind.startsWith('commander-') && kind !== 'task-comment') continue
    const title = typeof source[INJECTION_PREVIEW_FIELD] === 'string'
      ? (source[INJECTION_PREVIEW_FIELD] as string).trim()
      : ''
    if (title === '') continue
    titles.set(row['key'], title)
  }
  return titles
}

/** 找卡片标题 span：header 里不带 svg 的那个 span（icon 带 svg，time/chevron 不是 span）。 */
function titleSpanOf(card: Element): Element | undefined {
  const header = card.querySelector('button[aria-expanded]')
  if (header === null) return undefined
  for (const child of [...header.children]) {
    if (child.tagName !== 'SPAN') continue
    if (child.querySelector('svg') !== null) continue
    return child
  }
  return undefined
}

/**
 * 写标题：优先改已有的文本节点，而不是替换 `textContent`。
 * React 持有 title span 的文本节点；替换会让它的 fiber 指向一个已经脱离文档的节点，
 * 后续提交可能删错节点。改 `nodeValue` 只产生一条 characterData 记录，DOM 身份不变。
 * @param span - 标题 span。
 * @param title - 目标标题。
 * @returns 是否真的写了 DOM。
 */
function writeTitle(span: Element, title: string): boolean {
  if (span.textContent === title) return false
  const only = span.firstChild
  if (only != null && only === span.lastChild && only.nodeType === 3) {
    ;(only as CharacterData).nodeValue = title
  } else {
    span.textContent = title
  }
  return true
}

/**
 * 滑动窗口内同一张卡写太多次就熔断：这是对“别的观察者持续把标题改回去”的兜底，
 * 不改变正常路径。预算按“卡 + 当前标题”计，发布新标题时重置。
 * @param state - 卡片的写入状态。
 * @param title - 本次要写的标题。
 * @param now - 当前时间（毫秒）。
 * @returns 是否允许写。
 */
function admitWrite(state: CardWriteState, title: string, now: number): boolean {
  if (state.title !== title) {
    state.title = title
    state.writes = []
    state.blockedUntil = 0
  }
  if (now < state.blockedUntil) return false
  const since = now - RETITLE_WINDOW_MS
  while (state.writes.length > 0 && (state.writes[0] as number) <= since) state.writes.shift()
  if (state.writes.length >= RETITLE_MAX_PER_WINDOW) {
    state.blockedUntil = now + RETITLE_BLOCK_MS
    state.writes = []
    return false
  }
  state.writes.push(now)
  return true
}

/** 卡片是否已带标记；兼容只实现 getAttribute 的测试替身。 */
function isMarked(card: Element): boolean {
  if (typeof card.hasAttribute === 'function') return card.hasAttribute(INJECTION_TITLE_ATTRIBUTE)
  return card.getAttribute(INJECTION_TITLE_ATTRIBUTE) !== null
}

/**
 * 把已发布的标题写进当前 DOM 里的 turn-trigger 卡片。
 * @param doc - 渲染中的文档。
 * @param titles - `collectInjectionTitles` 的结果。
 * @returns 实际命中映射的卡片数（幂等：标题已一致也计数，便于断言“卡片仍存在”）。
 */
export function titleInjectionCards(doc: Document, titles: ReadonlyMap<string, string>): number {
  if (titles.size === 0) return 0
  const now = Date.now()
  let changed = 0
  for (const card of doc.querySelectorAll(TURN_TRIGGER_CARD_SELECTOR)) {
    const key = card.getAttribute('data-chat-node-key')
    if (key === null) continue
    const title = titles.get(key)
    if (title === undefined) continue
    const span = titleSpanOf(card)
    if (span === undefined) continue
    if (span.textContent !== title) {
      let state = cardWriteStates.get(card)
      if (state === undefined) {
        state = { title, writes: [], blockedUntil: 0 }
        cardWriteStates.set(card, state)
      }
      if (admitWrite(state, title, now)) writeTitle(span, title)
    }
    if (span.textContent === title && !isMarked(card)) card.setAttribute(INJECTION_TITLE_ATTRIBUTE, '')
    changed += 1
  }
  return changed
}

/**
 * 这批 mutation 是否可能影响注入标题。
 *
 * 0.3.32 的桥对 `document.body` 的**任何**文本/结构变化都做一次全页扫描；在流式输出、
 * 打字机插件或其它观察者频繁改 DOM 时，这会变成每批 mutation 一次 O(DOM) 扫描。
 * 这里只放行两类记录：
 * - 变化发生在 turn-trigger 卡片内部（React 重渲染把标题写回默认值）；
 * - 新增/删除了卡片本身或包含卡片的子树（聊天重渲染/历史加载）。
 * 其它页面的文本变化（流式回复、计时器、输入框）不再触发标题扫描。
 * @param records - 一个 MutationObserver 批次。
 * @returns 是否需要重扫标题。
 */
function affectsInjectedCards(records: readonly MutationRecord[]): boolean {
  for (const record of records) {
    if (record.type === 'characterData') {
      const target = record.target
      const element = target.nodeType === 1 ? (target as Element) : target.parentElement
      if (element != null && element.closest(TURN_TRIGGER_CARD_SELECTOR) !== null) return true
      continue
    }
    if (record.type !== 'childList') continue
    const target = record.target
    const targetElement = target.nodeType === 1 ? (target as Element) : target.parentElement
    if (targetElement != null && targetElement.closest(TURN_TRIGGER_CARD_SELECTOR) !== null) return true
    for (const node of [...record.addedNodes, ...record.removedNodes]) {
      if (node.nodeType !== 1) continue
      const element = node as Element
      if (element.matches(TURN_TRIGGER_CARD_SELECTOR)) return true
      if (element.querySelector(TURN_TRIGGER_CARD_SELECTOR) !== null) return true
    }
  }
  return false
}

/** 当前已发布的标题（座位卸载后为空）。 */
let published: ReadonlyMap<string, string> = new Map()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) listener()
}

/** 两个映射内容是否一致（流式输出时快照每帧都变，但标题映射通常不变）。 */
export function injectionTitlesEqual(
  left: ReadonlyMap<string, string>,
  right: ReadonlyMap<string, string>,
): boolean {
  if (left.size !== right.size) return false
  for (const [key, title] of left) {
    if (right.get(key) !== title) return false
  }
  return true
}

/**
 * 发布当前会话的标题映射；座位每次拿到新快照时调用。
 * 内容没变就不通知 DOM 桥：否则流式输出期间每条聊天发布都会触发一次全页扫描。
 * 注意：映射不变但 React 把某张卡标题重置时，MutationObserver 仍会补写；
 * 这里省掉的只是“没有新标题可写”的空转。
 */
export function publishInjectionTitles(snapshot: unknown): void {
  const next = collectInjectionTitles(snapshot)
  if (injectionTitlesEqual(published, next)) return
  published = next
  notify()
}

/** 座位卸载：清空映射，避免把上一个会话的标题写给新会话的同名 key。 */
export function withdrawInjectionTitles(): void {
  published = new Map()
  notify()
}

/** 只读当前映射（测试/诊断）。 */
export function currentInjectionTitles(): ReadonlyMap<string, string> {
  return published
}

/** 订阅发布（DOM 桥用它：发布本身不是 DOM 变更，MutationObserver 看不到）。 */
export function subscribeInjectionTitles(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * 在浏览器里安装 DOM 桥：聊天重渲染后把已发布标题重新写到卡片上。
 * 无 `document` 时返回空清理函数（headless / SSR / 单测安全）。
 * @returns 卸载清理函数。
 */
export function attachInjectionTitleBridge(): () => void {
  if (typeof document === 'undefined' || document.body === null) return () => {}
  let disposed = false
  let running = false
  let observer: MutationObserver | null = null
  /**
   * 同步写标题，不排 rAF：
   * - 座位在 useLayoutEffect 里发布 → 这个回调在 DOM 提交后、浏览器绘制前跑；
   * - MutationObserver 回调本身也是绘制前的 microtask；
   * 两条路径都在首帧前把默认文案换成最终标题，避免「先默认、再闪一下」。
   *
   * 写完后 `takeRecords()` 丢掉本次写产生的记录：桥自己的改动不会再触发自己。
   * 这是安全的，因为 `titleInjectionCards` 每次都对整棵树做完整扫描，不会漏卡片；
   * 丢掉的是"刚刚由本次写造成"的记录，不是别人的待处理变更。
   */
  const run = (): void => {
    if (disposed || running) return
    running = true
    try {
      titleInjectionCards(document, published)
    } finally {
      running = false
      observer?.takeRecords()
    }
  }
  observer = new MutationObserver((records) => {
    if (disposed) return
    // 只对"可能影响标题"的 mutation 响应；流式输出/输入框/计时器的文本变化直接跳过。
    if (!affectsInjectedCards(records)) return
    run()
  })
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  const unsubscribe = subscribeInjectionTitles(run)
  run()
  return () => {
    disposed = true
    unsubscribe()
    observer?.disconnect()
    observer = null
  }
}
