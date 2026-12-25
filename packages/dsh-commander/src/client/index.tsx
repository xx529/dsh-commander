/**
 * Client bundle entry for DSH Commander (M0).
 *
 * The bundle is a zero-runtime-dependency Client module: it imports only
 * `react` (supplied by the browser module table) and registers four slot
 * entries through Cordis:
 *   - `shell.overlay`     id `commander.floating` — the floating ball + panel
 *   - `settings.section`  id `commander`          — the settings skeleton
 *   - `main`              key `commander-board`   — the full board page
 *   - `sidebar.panellist` id `commander-board`    — the sidebar "任务看板" row
 *
 * No top-level side effects: the transport starts inside `apply` and every
 * registration is owned by the plugin context via `ctx.effect`.
 */
import { CommanderOverlay } from './Overlay'
import { CommanderSettingsSection } from './SettingsSection'
import { BoardPage } from './BoardPage'
import { BoardNavIcon } from './BoardNavIcon'
import { InjectionTitleSeat } from './injection-title-seat'
import { attachInjectionTitleBridge } from './injection-titles'
import { createBoardCard } from './BoardCardEntry'
import { installBoardCard } from './board-card'
import { BOARD_NAV_ORDER, BOARD_PANEL_ID as BOARD_KEY, registerBoardNav } from './board-nav'
import { createCommanderStore } from './store'
import { startBootTiming } from './boot-timing'
import { SessionPreviewBody, SessionPreviewOverlay, SessionPreviewReadOnlyComposer } from './SessionPreview'
import { createSessionPreview } from './session-preview'
import { DICTIONARIES, NS, fallbackTranslate, wrapTranslate } from './locales'
import type {
  ClientContext, ClientLocaleService, LayoutService, SessionsServiceLike, SlotComponent,
} from './types'
import { createLazySessionStatus, createOpenSession } from './lazy-services'
import { createForeignSessionsSource, isOwnerPeer } from './foreign-sessions'
import { installOpenSessionChannel } from './open-session-channel'
import { installWorkspaceMention } from './workspace-mention'
import { installTaskMention } from './task-mention'

// Harness 用：直接构造卡片描述符并渲染右侧栏内容（不经过宿主）。
export { createBoardCard }

/**
 * Required services. `locale` is a hard requirement, not an optional one:
 * Cordis throws on reading an uninjected service (`cannot get property "locale"
 * without inject`), which would abort `apply` before any slot is registered.
 * Every shipped UI plugin that localizes its copy declares `locale` here.
 */
export const inject: string[] = ['slots', 'locale', 'layout']

/** Slot ids this bundle owns; `shell.overlay` stays additive, never a replacement. */
export const OVERLAY_ID = 'commander.floating'
export const SETTINGS_ID = 'commander'
/** 会话预览弹层（`shell.overlay` 上的独立入口）。 */
export const SESSION_PREVIEW_ID = 'commander.session-preview'
/**
 * `main` keyed page id (layout reserves `conversation` for the chat). The same
 * string is the `sidebar.panellist` entry id, so a click on the sidebar row
 * selects this exact panel; both live in `./board-nav` for the unit test.
 */
export const BOARD_PANEL_ID = BOARD_KEY
export { BOARD_NAV_ORDER }

/**
 * Apply the Client half: start the state transport and register every slot.
 *
 * Wrapped in try/catch so a failure is visible in the browser console instead
 * of silently leaving the page without a ball (`slot entry crashed` class of
 * bugs). The diagnostic lines are intentionally tiny and only run once.
 * @param ctx - the Cordis client root context.
 */
export function apply(ctx: ClientContext): void {
  try {
    applyClient(ctx)
  } catch (error) {
    console.error('[dsh-commander] client apply failed', error)
  }
}

/** Actual registration; split out so `apply` can guard it with try/catch. */
function applyClient(ctx: ClientContext): void {
  console.info('[dsh-commander] client apply begin')
  // 首屏诊断：记录 connection 状态/长任务/慢资源，POST 到 /commander/client-timing。
  try { startBootTiming(ctx) } catch { /* 诊断失败不影响产品 */ }

  const store = createCommanderStore({ baseUrl: '', clientRole: 'main' })
  const locale = readLocale(ctx)
  const t = bindTranslate(locale)
  const layout = readLayout(ctx)
  const openBoard = layout === undefined ? undefined : (): void => { layout.selectPanel(BOARD_PANEL_ID) }
  const closeBoard = layout === undefined ? (): void => {} : (): void => { layout.selectPanel('conversation') }
  const showConversation = layout === undefined ? undefined : (): void => { layout.selectPanel('conversation') }
  // 软依赖服务可能晚于本插件激活：入口在点击时解析，sessionStatus 在首次读取时解析。
  const openSession = createOpenSession(ctx)
  const sessionStatus = createLazySessionStatus(ctx)
  // 方案 A（纯 Client）：运行中列的非 commander 会话卡。数据源是 DSH Client
  // 已有服务（sessions.list / uiSession.sessionStatus / workspaces.list）；
  // 服务缺席（旧宿主 / 原生壳窗 / 测试）时自动空快照，不显示开关与卡片。
  const foreignSessions = createForeignSessionsSource({
    getSessions: () => {
      try { return ctx.get?.('sessions', false) } catch { return undefined }
    },
    getWorkspaces: () => {
      try { return ctx.get?.('workspaces', false) } catch { return undefined }
    },
    statusSource: sessionStatus,
    commander: store,
    isOwner: () => isOwnerPeer(),
    onError: (message, error) => { console.warn(`[dsh-commander] foreign sessions: ${message}`, error) },
  })
  try {
    ctx.effect(() => () => { foreignSessions.dispose() }, 'commander: foreign sessions')
  } catch (error) {
    console.error('[dsh-commander] foreign sessions effect failed', error)
  }
  // 会话预览：持有只读 SessionReference，弹层复用官方 conversation.content。
  // sessions 同样是软依赖，点击「预览会话」时才解析；缺席时调用方退回直接跳转。
  const preview = createSessionPreview(ctx, {
    resolveSessions: (): SessionsServiceLike | undefined => {
      try {
        return ctx.get?.<SessionsServiceLike>('sessions', false)
      } catch {
        return undefined
      }
    },
    openSession,
    failureMessage: () => t('board.preview.failed'),
    loadFailureMessage: () => t('board.preview.loadFailed'),
  })
  try {
    ctx.effect(() => () => preview.dispose(), 'commander: session preview')
  } catch (error) {
    console.error('[dsh-commander] session preview effect failed', error)
  }
  try {
    // uiSession 晚到时主动挂上观察源并唤醒已订阅的界面（审批悬浮卡）。
    ctx.inject?.(['uiSession'], () => { sessionStatus.refresh() })
    // DSH 0.3.x：uiSession.sessionStatus 拆成独立服务（0.2.x 无此服务名，动态 inject 不会触发）。
    // 声明依赖仅为服务就绪时机；实际读取走 lazy-services 的 ctx.get，避免 strict 注入代理报错。
    ctx.inject?.(['uiSession', 'uiSession.sessionStatus'], () => { sessionStatus.refresh() })
    // sessions / workspaces 同样是晚激活软依赖：就绪后重新解析并重算候选。
    ctx.inject?.(['sessions'], () => { foreignSessions.refresh() })
    ctx.inject?.(['workspaces'], () => { foreignSessions.refresh() })
  } catch {
    // 宿主/测试 fake 没有动态 inject：首次渲染时仍会惰性解析。
  }

  // 跨窗口「打开会话」：壳窗经 Host SSE 转交过来，由本窗口的 uiWorkspace 执行并 ack。
  try {
    ctx.effect(() => installOpenSessionChannel(store, ctx), 'commander: open-session channel')
  } catch (error) {
    console.error('[dsh-commander] open-session channel installation failed', error)
  }

  // 指挥官会话的 `@` 工作区快捷方式：作为官方 input-trigger 管线的一个额外
  // 来源注册（普通会话返回空候选，原生 @ 文件提及不受影响）。inputTriggers 是
  // 晚激活软依赖，走 ctx.inject 解析，不进入 bundle 的 inject boot 图。
  let workspaceMentionInstalled = false
  try {
    workspaceMentionInstalled = installWorkspaceMention(ctx, {
      getView: () => store.getSnapshot(),
      t,
    })
  } catch (error) {
    console.error('[dsh-commander] workspace @ shortcut installation failed', error)
  }

  // 看板任务的 `@` 引用：与工作区来源走同一 input-trigger 管线，仅指挥官
  // 会话有候选；只读 store 快照中的活跃看板任务（不含回收站）。
  let taskMentionInstalled = false
  try {
    taskMentionInstalled = installTaskMention(ctx, {
      getView: () => store.getSnapshot(),
      t,
    })
  } catch (error) {
    console.error('[dsh-commander] task @ shortcut installation failed', error)
  }

  // Slots first: they are the product surface. Locale dictionaries and the
  // transport are best-effort extras and must never prevent the ball/settings
  // from registering.
  let overlayRegistered = false
  let settingsRegistered = false
  try {
    // `slots.inject` owns the registrations on this context: they are disposed
    // when the owner slot collapses and reinstalled when it returns, so there is
    // no extra `ctx.effect` wrapper (matching shipped client plugins).
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: OVERLAY_ID,
      order: 100,
      inject: () => ({
        store,
        t,
        ...(openBoard === undefined ? {} : { openBoard }),
        sessionStatus,
        openSession,
      }),
    }, CommanderOverlay as unknown as SlotComponent))
    overlayRegistered = true
  } catch (error) {
    console.error('[dsh-commander] shell.overlay registration failed', error)
  }

  let previewRegistered = false
  try {
    // 预览弹层是独立 overlay 入口：卡片只切 controller 状态，弹层始终可挂载。
    // 声明一个自有 session 子槽，才能从运行时拿到 `SessionProvider` 与
    // `renderSlot`；正文由该子槽的组件调用官方 conversation.content Factory。
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: SESSION_PREVIEW_ID,
      order: 95,
      children: { 'commander.preview.body': { kind: 'single', scope: 'session' } },
      inject: () => ({ preview, t }),
    }, SessionPreviewOverlay as unknown as SlotComponent))
    previewRegistered = true
  } catch (error) {
    console.error('[dsh-commander] session preview overlay registration failed', error)
  }

  try {
    ctx.slots.inject('commander.preview.body', () => ctx.slots.register({
      name: 'commander.preview.body',
      locale: NS,
    }, SessionPreviewBody as unknown as SlotComponent))
  } catch (error) {
    console.error('[dsh-commander] session preview body registration failed', error)
  }

  try {
    // 只读预览：命中 controller 的当前目标时，用 overlay 链隐藏官方 composer。
    // 普通会话 select 返回 null，完全不参与选举。
    ctx.slots.inject('conversation.composer', () => ctx.slots.register({
      name: 'conversation.composer',
      priority: -100,
      locale: NS,
      select: (owner: Record<string, unknown>) => preview.selectComposer(
        typeof owner.sessionId === 'string' ? owner.sessionId : undefined,
      ),
    }, SessionPreviewReadOnlyComposer as unknown as SlotComponent))
  } catch (error) {
    console.error('[dsh-commander] session preview composer registration failed', error)
  }

  try {
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section',
      id: SETTINGS_ID,
      order: 30,
      label: () => t('settings.nav'),
      inject: () => ({ store, t, openSession }),
    }, CommanderSettingsSection as unknown as SlotComponent))
    settingsRegistered = true
  } catch (error) {
    console.error('[dsh-commander] settings.section registration failed', error)
  }

  let boardRegistered = false
  try {
    // `main` is a keyed slot: a new key becomes one more global panel next to
    // `conversation`; root/sidebar single slots are never replaced.
    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: BOARD_PANEL_ID,
      order: 40,
      locale: NS,
      inject: () => ({
        store,
        t,
        closeBoard,
        showConversation,
        openSession,
        previewSession: preview.open,
        foreignSessions,
      }),
    }, BoardPage as unknown as SlotComponent))
    boardRegistered = true
  } catch (error) {
    console.error('[dsh-commander] main board registration failed', error)
  }

  let navRegistered = false
  try {
    // The sidebar row is icon-only: the sidebar paints the button, tooltip and
    // selected state from this entry's `label`/`order`, and resolves the
    // clicked panel through the id above.
    registerBoardNav({ slots: ctx.slots, t, component: BoardNavIcon as unknown as SlotComponent })
    navRegistered = true
  } catch (error) {
    console.error('[dsh-commander] sidebar.panellist registration failed', error)
  }

  console.info('[dsh-commander] slots registered', {
    overlay: overlayRegistered, settings: settingsRegistered, board: boardRegistered, nav: navRegistered,
  })

  // 注入消息预览标题：session-scoped 隐形座位发布 Chat 快照，DOM 桥把 Host 固化的
  // `source.previewTitle` 写到 turn-trigger 卡片上。slot 未声明时 inject 等待，不阻塞 apply。
  let injectionTitlesRegistered = false
  try {
    ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
      name: 'conversation.session.header.utilities',
      id: 'commander-injection-title',
      order: 95,
      inject: () => ({}),
    }, InjectionTitleSeat as unknown as SlotComponent))
    injectionTitlesRegistered = true
  } catch (error) {
    console.error('[commander] injection title seat registration failed', error)
  }
  let injectionTitleBridge = false
  try {
    ctx.effect(() => attachInjectionTitleBridge(), 'commander: injection preview titles')
    injectionTitleBridge = true
  } catch (error) {
    console.error('[commander] injection title bridge installation failed', error)
  }

  // better-sidebar 开始页的「任务看板」快捷入口（可选依赖，缺席时静默跳过）。
  // 只在右侧栏当前会话 == 指挥官绑定会话时注册；切换会话会注销/重注册。
  // 卡片内容渲染在右侧栏页签里（BoardPage），不碰主区域。
  let boardCardInstalled = false
  try {
    ctx.effect(
      () => installBoardCard({ ctx, store, descriptor: createBoardCard({ store, t, openSession, previewSession: preview.open, showConversation, foreignSessions }) }),
      'commander: better-sidebar board card',
    )
    boardCardInstalled = true
  } catch (error) {
    console.error('[dsh-commander] better-sidebar board card install failed', error)
  }

  // Dictionaries are cosmetic: a failure only degrades copy to the zh fallback.
  try {
    if (locale !== undefined) {
      ctx.effect(() => locale.register(NS, DICTIONARIES), 'commander: locale dictionaries')
    }
  } catch (error) {
    console.error('[dsh-commander] locale registration failed', error)
  }

  // Transport last: it owns timers/EventSource, so a failure here must not
  // affect the already-registered slots.
  try {
    ctx.effect(() => {
      store.start()
      return () => { store.dispose() }
    }, 'commander: state transport')
  } catch (error) {
    console.error('[dsh-commander] state transport start failed', error)
  }

  console.info('[dsh-commander] client apply ok', {
    overlay: overlayRegistered ? OVERLAY_ID : null,
    settings: settingsRegistered ? SETTINGS_ID : null,
    board: boardRegistered ? BOARD_PANEL_ID : null,
    sessionPreview: previewRegistered ? SESSION_PREVIEW_ID : null,
    nav: navRegistered ? BOARD_PANEL_ID : null,
    boardCard: boardCardInstalled,
    injectionTitles: injectionTitlesRegistered,
    injectionTitleBridge,
    locale: locale !== undefined,
    layout: layout !== undefined,
    openSession: openSession !== undefined,
    approvalSource: sessionStatus !== undefined,
    workspaceMention: workspaceMentionInstalled,
    taskMention: taskMentionInstalled,
  })
}

/**
 * Resolve the translate function. With `locale` declared in `inject` the
 * service is present in the Web GUI; the optional `ctx.get` probe and the
 * fallback keep an older/headless client from turning this into a fatal error.
 * The wrapper supplies `{name}` interpolation itself: whether the locale
 * service interpolates or not, no template placeholder can reach the DOM.
 * @param locale - resolved locale service, if any.
 * @returns a translate function (zh fallback when the service is absent).
 */
function bindTranslate(locale: ClientLocaleService | undefined): (key: string, vars?: Record<string, string | number>) => string {
  if (locale === undefined) return fallbackTranslate
  try {
    return wrapTranslate(locale.bind(NS))
  } catch {
    return fallbackTranslate
  }
}

/**
 * Read the layout service (injected `layout`, or the reflection lookup).
 * @param ctx - client context.
 * @returns the layout service, or undefined when unavailable.
 */
function readLayout(ctx: ClientContext): LayoutService | undefined {
  try {
    const viaGet = ctx.get?.<LayoutService>('layout', false)
    if (viaGet !== undefined) return viaGet
  } catch {
    // fall through to the injected property
  }
  try {
    return ctx.layout
  } catch {
    return undefined
  }
}

/**
 * Read the locale service defensively: prefer the reflection lookup, else the
 * injected context property. Cordis throws when reading an uninjected service,
 * so both reads stay inside try/catch.
 * @param ctx - client context.
 * @returns the locale service, or undefined when unavailable.
 */
function readLocale(ctx: ClientContext): ClientLocaleService | undefined {
  try {
    const viaGet = ctx.get?.<ClientLocaleService>('locale')
    if (viaGet !== undefined) return viaGet
  } catch {
    // ctx.get(name) is strict: a missing service throws; fall through.
  }
  try {
    return ctx.locale
  } catch {
    return undefined
  }
}
