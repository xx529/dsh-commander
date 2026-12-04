/**
 * 「任务看板」快捷入口卡片（better-sidebar）契约测试。
 *
 * 关键行为：卡片只在「右侧栏当前会话 === 指挥官绑定会话」时注册；切换会话/
 * 绑定变化都会注销或重注册；better-sidebar 缺席（或它的 `inject` 不存在）时
 * commander 必须照常运行。这里用形状对齐真实服务的 fake，不 mock 语义。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BOARD_CARD_ID, BOARD_CARD_ORDER, createBoardCardBinding, installBoardCard, isCommanderSessionOnScreen, openBoardFromCard,
} from '../../src/client/board-card.ts'
import { DICTIONARIES } from '../../src/client/locales.ts'

interface Registered {
  descriptor: unknown
  disposed: boolean
}

/** 形状对齐 `ctx.betterSidebar` 的 fake：会话快照 + 订阅 + 注册表。 */
function fakeSidebar(initialSession: string | undefined = 'cmd-1'): {
  service: {
    registerTab: (descriptor: unknown) => () => void
    getSnapshot: () => { sessionId: string | undefined }
    subscribeState: (listener: () => void) => () => void
  }
  registrations: Registered[]
  setSession: (sessionId: string | undefined) => void
  listenerCount: () => number
} {
  let sessionId = initialSession
  const listeners = new Set<() => void>()
  const registrations: Registered[] = []
  return {
    service: {
      registerTab(descriptor) {
        const entry: Registered = { descriptor, disposed: false }
        registrations.push(entry)
        return () => { entry.disposed = true }
      },
      getSnapshot: () => ({ sessionId }),
      subscribeState(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    registrations,
    setSession(next) {
      sessionId = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

/** 形状对齐 commander store 的 fake：只暴露 binding 与订阅。 */
function fakeStore(initialSession: string | null = 'cmd-1'): {
  store: { getSnapshot: () => { binding: { sessionId?: string } | null }; subscribe: (listener: () => void) => () => void }
  setBinding: (sessionId: string | null) => void
  listenerCount: () => number
} {
  let binding: { sessionId?: string } | null = initialSession === null ? null : { sessionId: initialSession }
  const listeners = new Set<() => void>()
  return {
    store: {
      getSnapshot: () => ({ binding }),
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    setBinding(sessionId) {
      binding = sessionId === null ? null : { sessionId }
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

const descriptor = {
  id: BOARD_CARD_ID,
  title: (): string => '任务看板',
  description: (): string => '查看派发任务与验收状态',
  order: BOARD_CARD_ORDER,
  single: true,
  component: (): null => null,
}

test('isCommanderSessionOnScreen: 只有两侧非空且相等才为真', () => {
  assert.equal(isCommanderSessionOnScreen('s1', 's1'), true)
  assert.equal(isCommanderSessionOnScreen('s1', 's2'), false)
  assert.equal(isCommanderSessionOnScreen('s1', undefined), false)
  assert.equal(isCommanderSessionOnScreen(undefined, 's1'), false)
  assert.equal(isCommanderSessionOnScreen('', ''), false)
})

test('绑定会话上屏时注册一次，并在重复通知下不重复注册', () => {
  const sidebar = fakeSidebar('cmd-1')
  const commander = fakeStore('cmd-1')
  const dispose = createBoardCardBinding({ service: sidebar.service, store: commander.store, descriptor, onDiagnostic: () => {} })

  assert.equal(sidebar.registrations.length, 1, '当前会话=绑定会话时注册卡片')
  assert.equal(sidebar.registrations[0].descriptor, descriptor)
  assert.equal((descriptor.title as () => string)(), '任务看板')
  assert.equal(descriptor.order, BOARD_CARD_ORDER)
  assert.equal(descriptor.single, true, '重复点击应聚焦已有页签')

  sidebar.setSession('cmd-1')
  commander.setBinding('cmd-1')
  assert.equal(sidebar.registrations.length, 1, '状态未变不重复注册')
  dispose()
})

test('切到非指挥官会话注销，切回后重新注册', () => {
  const sidebar = fakeSidebar('cmd-1')
  const commander = fakeStore('cmd-1')
  const dispose = createBoardCardBinding({ service: sidebar.service, store: commander.store, descriptor, onDiagnostic: () => {} })
  assert.equal(sidebar.registrations.length, 1)

  sidebar.setSession('work-1')
  assert.equal(sidebar.registrations[0].disposed, true, '离开指挥官会话立刻注销，卡片从网格消失')
  assert.equal(sidebar.registrations.length, 1)

  sidebar.setSession('cmd-1')
  assert.equal(sidebar.registrations.length, 2, '回到指挥官会话重新注册')
  assert.equal(sidebar.registrations[1].disposed, false)
  dispose()
})

test('绑定变化：未绑定时不注册，绑定到当前会话后出现', () => {
  const sidebar = fakeSidebar('cmd-1')
  const commander = fakeStore(null)
  const dispose = createBoardCardBinding({ service: sidebar.service, store: commander.store, descriptor, onDiagnostic: () => {} })
  assert.equal(sidebar.registrations.length, 0, '未绑定指挥官会话时不应出现卡片')

  commander.setBinding('cmd-1')
  assert.equal(sidebar.registrations.length, 1)

  commander.setBinding('cmd-2')
  assert.equal(sidebar.registrations[0].disposed, true, '绑定换到别的会话后当前会话不再是指挥官会话')
  dispose()
})

test('disposer 注销卡片并断开两路订阅', () => {
  const sidebar = fakeSidebar('cmd-1')
  const commander = fakeStore('cmd-1')
  const dispose = createBoardCardBinding({ service: sidebar.service, store: commander.store, descriptor, onDiagnostic: () => {} })
  assert.equal(sidebar.listenerCount(), 1)
  assert.equal(commander.listenerCount(), 1)

  dispose()
  assert.equal(sidebar.registrations[0].disposed, true)
  assert.equal(sidebar.listenerCount(), 0)
  assert.equal(commander.listenerCount(), 0)

  sidebar.setSession('cmd-1')
  assert.equal(sidebar.registrations.length, 1, '释放后不再响应会话变化')
  dispose()
})

test('installBoardCard 等 betterSidebar 出现后安装，并在释放时撤销', () => {
  const sidebar = fakeSidebar('cmd-1')
  const commander = fakeStore('cmd-1')
  const injections: string[][] = []
  let injectedDisposed = 0
  const ctx = {
    inject(deps: readonly string[], callback: (injected: unknown) => void | (() => void)) {
      injections.push([...deps])
      const disposeCallback = callback({ get: (name: string) => (name === 'betterSidebar' ? sidebar.service : undefined) })
      return () => {
        injectedDisposed += 1
        if (typeof disposeCallback === 'function') disposeCallback()
      }
    },
  }

  const dispose = installBoardCard({
    ctx: ctx as never,
    store: commander.store as never,
    descriptor,
    onDiagnostic: () => {},
  })

  assert.deepEqual(injections, [['betterSidebar']], '只在 betterSidebar 服务就绪后安装')
  assert.equal(sidebar.registrations.length, 1)
  dispose()
  assert.equal(sidebar.registrations[0].disposed, true, '插件释放时注销卡片')
  assert.equal(injectedDisposed, 1, 'ctx.inject 的 disposer 必须被调用')
})

test('没有 ctx.inject（headless/旧宿主）时安全退化', () => {
  const sidebar = fakeSidebar('cmd-1')
  const dispose = installBoardCard({
    ctx: {} as never,
    store: fakeStore('cmd-1').store as never,
    descriptor,
    onDiagnostic: () => {},
  })
  assert.equal(sidebar.registrations.length, 0)
  assert.doesNotThrow(() => { dispose() })
})

test('inject 抛错时不让插件启动失败', () => {
  let reported = 0
  const dispose = installBoardCard({
    ctx: { inject: () => { throw new Error('boom') } } as never,
    store: fakeStore('cmd-1').store as never,
    descriptor,
    onDiagnostic: () => { reported += 1 },
  })
  assert.equal(reported, 1)
  assert.doesNotThrow(() => { dispose() })
})

test('openBoardFromCard：先切看板主面板，再用宿主控制器关掉临时页签', () => {
  const calls: string[] = []
  const closed: string[] = []
  openBoardFromCard({
    openBoard: () => { calls.push('board') },
    tabId: 'tab-7',
    ctx: { get: (name: string) => (name === 'sidebarRight' ? { close: (id: string) => { closed.push(id) } } : undefined) },
  })
  assert.deepEqual(calls, ['board'])
  assert.deepEqual(closed, ['tab-7'], '临时页签必须被关掉，右侧栏不留空壳')
})

test('openBoardFromCard：sidebarRight 缺席或抛错时仍切看板且不抛', () => {
  let opened = 0
  assert.doesNotThrow(() => {
    openBoardFromCard({ openBoard: () => { opened += 1 }, tabId: 'tab-8' })
  })
  assert.equal(opened, 1)

  assert.doesNotThrow(() => {
    openBoardFromCard({
      openBoard: () => { opened += 1 },
      tabId: 'tab-9',
      ctx: { get: () => { throw new Error('without inject') } },
    })
  })
  assert.equal(opened, 2)
})

test('卡片文案在中英文字典里都有且非空', () => {
  for (const [locale, dict] of Object.entries(DICTIONARIES)) {
    for (const key of ['sidebar.board.title', 'sidebar.board.description', 'sidebar.board.opening']) {
      const value = dict[key]
      assert.equal(typeof value, 'string', `${locale} 缺少 ${key}`)
      assert.ok((value as string).trim() !== '', `${locale} 的 ${key} 不能为空`)
    }
  }
  assert.equal(DICTIONARIES.zh['sidebar.board.title'], '任务看板')
  assert.equal(DICTIONARIES.en['sidebar.board.title'], 'Task board')
})
