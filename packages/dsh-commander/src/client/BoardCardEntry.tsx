/**
 * 「任务看板」快捷入口卡片的右侧栏内容页。
 *
 * 点击开始页卡片时，better-sidebar/宿主直接在**右侧栏**打开这个页签；本组件
 * 就地把 `BoardPage` 渲染在页签里，**不触碰主区域**：
 *   - 从不调用 `layout.selectPanel`（主区保留当前会话/当前面板）；
 *   - 不关闭页签，用户可以像其它侧栏页一样用页签的 × 手动关闭，随时回到会话。
 *
 * 右侧栏较窄时，看板五列按 `BOARD_COLUMN_MIN_PX`（180px）最小宽度横向滚动。
 */
import type { ReactNode } from 'react'
import type { BoardCardComponentProps, BoardCardDescriptor } from './board-card'
import { BOARD_CARD_ID, BOARD_CARD_ORDER } from './board-card'
import { BoardNavIcon } from './BoardNavIcon'
import { BoardPage } from './BoardPage'
import type { CommanderStore } from './store'
import type { Translate } from './session-display'
import type { ForeignSessionsSource } from './foreign-sessions'

/** 建卡依赖。 */
export interface CreateBoardCardDeps {
  /** commander store（看板数据源）。 */
  store: CommanderStore
  /** 命名空间绑定的翻译函数。 */
  t: Translate
  /** 打开 DSH 会话（看板卡片/抽屉里的「打开会话」）。 */
  openSession?: ((sessionId: string) => void) | undefined
  /** 卡片「预览会话」：先弹只读会话预览，弹层内再真正打开。 */
  previewSession?: ((target: { sessionId: string; title?: string; subtitle?: string }) => boolean) | undefined
  /** 点击「第 N 轮」文本定位回报时切回主对话面板（右侧栏看板也能切主区）。 */
  showConversation?: (() => void) | undefined
  /** 运行中列的非 commander 会话卡数据源（纯 Client；缺席 = 不启用）。 */
  foreignSessions?: ForeignSessionsSource | undefined
}

/**
 * 构造 better-sidebar 的卡片描述符。
 *
 * `title`/`description` 是函数：better-sidebar 在渲染时求值，切换语言无需重新
 * 注册。`single: true` 让重复点击聚焦已有页签；`order` 排在内置项之后。
 * @param deps - store、翻译函数与会话打开动作。
 * @returns 可直接传给 `registerTab` 的描述符。
 */
export function createBoardCard(deps: CreateBoardCardDeps): BoardCardDescriptor {
  const { store, t, openSession, previewSession, showConversation, foreignSessions } = deps
  // BoardPage 的 main 面板版本用 closeBoard 回退主区；侧栏页签没有主区可回退，
  // 这里只提供类型所需的空实现（页签自身由 × 关闭）。
  const closeBoard = (): void => {}
  return {
    id: BOARD_CARD_ID,
    title: () => t('sidebar.board.title'),
    description: () => t('sidebar.board.description'),
    icon: (size: number) => <BoardNavIcon size={size} />,
    order: BOARD_CARD_ORDER,
    single: true,
    component: (_props: BoardCardComponentProps): ReactNode => (
      <div
        data-commander-board-sidebar="true"
        style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}
      >
        <BoardPage
          store={store}
          t={t}
          closeBoard={closeBoard}
          {...(showConversation === undefined ? {} : { showConversation })}
          {...(openSession === undefined ? {} : { openSession })}
          {...(previewSession === undefined ? {} : { previewSession })}
          {...(foreignSessions === undefined ? {} : { foreignSessions })}
        />
      </div>
    ),
  }
}
