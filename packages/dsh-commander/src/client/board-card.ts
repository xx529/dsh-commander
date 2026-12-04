/**
 * 「任务看板」快捷入口卡片（better-sidebar 开始页）。
 *
 * 背景：better-sidebar 的开始页网格直接渲染宿主 `sidebarRightTabs` 注册表里的
 * 每一个 guide entry，而 guide entry **没有** per-session 显隐钩子（`available`
 * 只影响「+」菜单的禁用态，不影响卡片；`guideHidden` 是全局偏好）。因此「只
 * 在指挥官会话出现」只能通过**动态注册/注销**实现：
 *
 * - 当前右侧栏会话（`betterSidebar` 快照的 `sessionId`，来自宿主
 *   `sidebarRight.mounted`）=== 指挥官绑定会话（`snapshot.binding.sessionId`，
 *   与 Host 工具 `when: commanderOnly` 同一权威来源）时注册描述符；
 * - 不相等时注销，卡片随之从网格消失。
 *
 * 注册/注销都通过 better-sidebar 的公开服务（`ctx.betterSidebar.registerTab`
 * 返回 disposer），不触碰其它插件源码。better-sidebar 缺席时整个模块静默降级。
 *
 * 本文件保持无 JSX / 无 React import，便于 `node --test` 直接加载。
 */
import type { ClientContext, Disposer } from './types'
import type { CommanderStore, CommanderView } from './store'

/** 卡片/页签 id：与 commander 的 main keyed 面板 key 同名，语义一致。 */
export const BOARD_CARD_ID = 'commander-board'

/**
 * 卡片排序（升序）。better-sidebar 内置快捷入口是 10–40，未声明 order 的第三方
 * 描述符默认 100；60 落在内置项之后、那些插件之前。
 */
export const BOARD_CARD_ORDER = 60

/** 本插件用到的 better-sidebar `TabComponentProps` 子集。 */
export interface BoardCardComponentProps {
  /** 打开的页签记录；点击后立刻用它关闭这个临时页签。 */
  tab: { id: string }
  /** better-sidebar 的 client context（用于取宿主的 `sidebarRight` 控制器）。 */
  ctx?: {
    get?<T = unknown>(name: string, strict?: boolean): T | undefined
  }
  /** 页签所属会话（本卡片只在指挥官会话注册，因此恒等于绑定会话）。 */
  scope?: { sessionId?: string }
}

/** `ctx.betterSidebar.registerTab` 接受的描述符（结构子集，避免 import 对方包）。 */
export interface BoardCardDescriptor {
  id: string
  title: string | (() => string)
  description?: string | (() => string)
  icon?: (size: number) => unknown
  order?: number
  single?: boolean
  component: (props: BoardCardComponentProps) => unknown
}

/** better-sidebar 客户端服务的最小结构面。 */
export interface BoardCardService {
  registerTab(descriptor: BoardCardDescriptor): Disposer
  getSnapshot(): { sessionId?: string | undefined }
  subscribeState(listener: () => void): Disposer
}

/** commander store 的最小结构面（`binding.sessionId` 是唯一判据）。 */
export interface BoardCardStore {
  getSnapshot(): Pick<CommanderView, 'binding'>
  subscribe(listener: () => void): Disposer
}

/** 一次动态注册的依赖。 */
export interface BoardCardBindingDeps {
  service: BoardCardService
  store: BoardCardStore
  descriptor: BoardCardDescriptor
  /** 诊断输出（注册失败等），默认为 console.error。 */
  onDiagnostic?: (message: string, error?: unknown) => void
}

/** 注册时机判据：当前右侧栏会话是否就是指挥官绑定会话。 */
export function isCommanderSessionOnScreen(
  activeSessionId: string | undefined,
  bindingSessionId: string | undefined,
): boolean {
  return typeof activeSessionId === 'string' && activeSessionId !== ''
    && typeof bindingSessionId === 'string' && bindingSessionId !== ''
    && activeSessionId === bindingSessionId
}

/** 从绑定快照里取会话 id；空串/缺省一律视为未绑定。 */
function boundSessionIdOf(view: Pick<CommanderView, 'binding'>): string | undefined {
  const id = view.binding?.sessionId
  return typeof id === 'string' && id !== '' ? id : undefined
}

/**
 * 让卡片的注册状态跟随「当前会话 == 指挥官会话」。
 *
 * 订阅两路变化：better-sidebar 的活动会话（右侧栏跟随 `sidebarRight.mounted`）
 * 与 commander SSE 快照里的 binding。任一路变化都重新求值；状态不变时不重复
 * 注册。返回的 disposer 会注销卡片并断开两路订阅。
 * @param deps - 服务、store、描述符与诊断回调。
 * @returns 释放函数（幂等）。
 */
export function createBoardCardBinding(deps: BoardCardBindingDeps): Disposer {
  const { service, store, descriptor } = deps
  const report = deps.onDiagnostic ?? ((message: string, error?: unknown): void => {
    console.error(message, error)
  })
  let registration: Disposer | undefined
  let disposed = false

  const sync = (): void => {
    if (disposed) return
    let show = false
    try {
      show = isCommanderSessionOnScreen(service.getSnapshot().sessionId, boundSessionIdOf(store.getSnapshot()))
    } catch (error) {
      report('[dsh-commander] board card: reading session state failed', error)
      return
    }
    if (show && registration === undefined) {
      try {
        // 正常契约返回 disposer；返回非函数时存一个 no-op，避免每次 sync 重复注册。
        const dispose = service.registerTab(descriptor)
        registration = typeof dispose === 'function' ? dispose : () => {}
      } catch (error) {
        report('[dsh-commander] board card: registerTab failed', error)
      }
    } else if (!show && registration !== undefined) {
      const dispose = registration
      registration = undefined
      try {
        dispose()
      } catch (error) {
        report('[dsh-commander] board card: unregister failed', error)
      }
    }
  }

  const disposers: Disposer[] = []
  try {
    disposers.push(service.subscribeState(sync))
  } catch (error) {
    report('[dsh-commander] board card: subscribeState failed', error)
  }
  try {
    disposers.push(store.subscribe(sync))
  } catch (error) {
    report('[dsh-commander] board card: store subscribe failed', error)
  }
  sync()

  return () => {
    if (disposed) return
    disposed = true
    for (const dispose of disposers.splice(0)) {
      try {
        dispose()
      } catch (error) {
        report('[dsh-commander] board card: unsubscribe failed', error)
      }
    }
    const dispose = registration
    registration = undefined
    try {
      dispose?.()
    } catch (error) {
      report('[dsh-commander] board card: unregister failed', error)
    }
  }
}

/**
 * 卡片点击后的动作：先切主区域到看板，再关掉这次的临时页签。
 *
 * 抽成纯函数便于单测（组件里只在 `useEffect` 调一次）。关页签走宿主公开
 * 控制器 `ctx.sidebarRight.close(tabId)`；控制器缺席或抛错都吞掉——主区域
 * 已经切到看板，右侧栏残留一行占位不影响功能。
 * @param input.openBoard - 切到 commander 看板主面板。
 * @param input.tabId - 本次点击打开的右侧栏页签 id。
 * @param input.ctx - 右侧栏页签组件拿到的 client context。
 */
export function openBoardFromCard(input: {
  openBoard: () => void
  tabId?: string | undefined
  ctx?: BoardCardComponentProps['ctx'] | undefined
}): void {
  input.openBoard()
  try {
    const host = input.ctx?.get?.('sidebarRight', false) as { close?: (tabId: string) => void } | undefined
    if (typeof input.tabId === 'string' && input.tabId !== '') host?.close?.(input.tabId)
  } catch {
    // 右侧栏缺席/已卸载：保留静态提示即可。
  }
}

/** 安装依赖：commander 的 client context、store、卡片描述符。 */
export interface InstallBoardCardDeps {
  ctx: ClientContext
  store: CommanderStore
  descriptor: BoardCardDescriptor
  onDiagnostic?: (message: string, error?: unknown) => void
}

/** `ctx.inject` 回调拿到的 scoped ctx（只用到反射式取服务）。 */
interface InjectedFace {
  get?<T = unknown>(name: string, strict?: boolean): T | undefined
}

/**
 * 在 better-sidebar 服务就绪后安装动态卡片。
 *
 * 用 `ctx.inject(['betterSidebar'])` 而不是静态 `inject`：better-sidebar 是可选
 * 依赖，未安装时 commander 必须照常启动（静态 inject 会让宿主等待一个永远不
 * 出现的服务）。回调可重入（服务重建时再次触发），每次都先释放旧绑定。
 * @param deps - 安装依赖。
 * @returns 释放函数；`ctx.inject` 不存在时返回空释放函数。
 */
export function installBoardCard(deps: InstallBoardCardDeps): Disposer {
  const { ctx, store, descriptor } = deps
  const inject = ctx.inject
  if (typeof inject !== 'function') return () => {}
  let disposeBinding: Disposer | undefined
  let disposeInject: unknown

  const start = (injected: unknown): Disposer => {
    disposeBinding?.()
    disposeBinding = undefined
    const service = (injected as InjectedFace | undefined)?.get?.<BoardCardService>('betterSidebar', false)
    if (service === undefined || typeof service.registerTab !== 'function') return () => {}
    disposeBinding = createBoardCardBinding({
      service,
      store,
      descriptor,
      ...(deps.onDiagnostic === undefined ? {} : { onDiagnostic: deps.onDiagnostic }),
    })
    return () => {
      disposeBinding?.()
      disposeBinding = undefined
    }
  }

  try {
    disposeInject = inject.call(ctx, ['betterSidebar'], start)
  } catch (error) {
    deps.onDiagnostic?.('[dsh-commander] board card: inject failed', error)
  }

  return () => {
    // `ctx.inject` 的返回值在 Cordis 里是 Fiber（可调用 disposer 之外的形状），
    // 两种形状都处理；子 fiber 本来也会随父 fiber 一起释放，这里是显式兜底。
    const injected = disposeInject as Disposer | { dispose?: () => unknown } | undefined
    disposeInject = undefined
    try {
      if (typeof injected === 'function') injected()
      else if (injected !== undefined && typeof injected.dispose === 'function') void injected.dispose()
    } catch (error) {
      deps.onDiagnostic?.('[dsh-commander] board card: inject dispose failed', error)
    }
    disposeBinding?.()
    disposeBinding = undefined
  }
}
