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
 * MutationObserver/发布回调同步写标题，不排 rAF，避免默认文案先画一帧。纯函数留在
 * 本模块，便于单测；DOM 副作用只在浏览器里安装。
 */

/** Host 写进 durable `user/message.source` 的字段名。 */
export const INJECTION_PREVIEW_FIELD = 'previewTitle'

/** DSH Chat 的 turn-trigger 卡片选择器（与 dsh-diff-approval 一致，已 live 验证）。 */
export const TURN_TRIGGER_CARD_SELECTOR = '[data-chat-flow-kind="turn-trigger"]'

/** 标记我们改写过的卡片，便于回归与人工核对。 */
export const INJECTION_TITLE_ATTRIBUTE = 'data-commander-injection-title'

type RecordLike = Record<string, unknown>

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
 * 只收 `source.kind` 以 `commander-` 开头且带非空 `previewTitle` 的节点。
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
    if (!kind.startsWith('commander-')) continue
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
 * 把已发布的标题写进当前 DOM 里的 turn-trigger 卡片。
 * @param doc - 渲染中的文档。
 * @param titles - `collectInjectionTitles` 的结果。
 * @returns 实际改写的卡片数（幂等：标题已一致也计数，便于断言“卡片仍存在”）。
 */
export function titleInjectionCards(doc: Document, titles: ReadonlyMap<string, string>): number {
  if (titles.size === 0) return 0
  let changed = 0
  for (const card of doc.querySelectorAll(TURN_TRIGGER_CARD_SELECTOR)) {
    const key = card.getAttribute('data-chat-node-key')
    if (key === null) continue
    const title = titles.get(key)
    if (title === undefined) continue
    const span = titleSpanOf(card)
    if (span === undefined) continue
    if (span.textContent !== title) span.textContent = title
    card.setAttribute(INJECTION_TITLE_ATTRIBUTE, '')
    changed += 1
  }
  return changed
}

/** 当前已发布的标题（座位卸载后为空）。 */
let published: ReadonlyMap<string, string> = new Map()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) listener()
}

/** 发布当前会话的标题映射；座位每次拿到新快照时调用。 */
export function publishInjectionTitles(snapshot: unknown): void {
  published = collectInjectionTitles(snapshot)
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
  /**
   * 同步写标题，不排 rAF：
   * - 座位在 useLayoutEffect 里发布 → 这个回调在 DOM 提交后、浏览器绘制前跑；
   * - MutationObserver 回调本身也是绘制前的 microtask；
   * 两条路径都在首帧前把默认文案换成最终标题，避免「先默认、再闪一下」。
   */
  const run = (): void => {
    if (disposed) return
    titleInjectionCards(document, published)
  }
  const observer = new MutationObserver(run)
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  const unsubscribe = subscribeInjectionTitles(run)
  run()
  return () => {
    disposed = true
    unsubscribe()
    observer.disconnect()
  }
}
