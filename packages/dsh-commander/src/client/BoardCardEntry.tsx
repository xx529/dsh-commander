/**
 * 「任务看板」快捷入口卡片在右侧栏里的临时代理页。
 *
 * 卡片点击由宿主直接打开一个 better-sidebar 页签（向导卡片固定走
 * `openTab(kind, { replaceTab: true })`，插件的 `createTab` 拦不住）。本组件
 * 在挂载后：
 *   1. 把主区域切到 commander 的 `main` 看板面板（复用现有 BoardPage）；
 *   2. 关掉这个临时页签，避免右侧栏留下一个空壳。
 *
 * 具体动作在 `openBoardFromCard`（纯函数、可单测）里。
 */
import { useEffect } from 'react'
import type { ReactNode } from 'react'
import type { BoardCardComponentProps, BoardCardDescriptor } from './board-card'
import { BOARD_CARD_ID, BOARD_CARD_ORDER, openBoardFromCard } from './board-card'
import { BoardNavIcon } from './BoardNavIcon'

/** 建卡依赖。 */
export interface CreateBoardCardDeps {
  /** 切到 commander 的看板主面板（`layout.selectPanel('commander-board')`）。 */
  openBoard: () => void
  /** 命名空间绑定的翻译函数。 */
  t: (key: string) => string
}

/** 面内容：切换动作在 effect 里执行，渲染的只是一帧占位。 */
function BoardCardEntry(props: BoardCardComponentProps & { openBoard: () => void; t: (key: string) => string }): ReactNode {
  useEffect(() => {
    openBoardFromCard({ openBoard: props.openBoard, tabId: props.tab?.id, ctx: props.ctx })
    // 只在挂载时执行一次：卡片页签就是一次性的入口代理。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div
      role="status"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', minHeight: 80, padding: 16, color: 'inherit', opacity: 0.72, fontSize: 12.5 }}
    >
      {props.t('sidebar.board.opening')}
    </div>
  )
}

/**
 * 构造 better-sidebar 的卡片描述符。
 *
 * `title`/`description` 是函数：better-sidebar 在渲染时求值，切换语言无需重新
 * 注册。`single: true` 让重复点击聚焦已有页签；`order` 排在内置项之后。
 * @param deps - 切板函数与翻译函数。
 * @returns 可直接传给 `registerTab` 的描述符。
 */
export function createBoardCard(deps: CreateBoardCardDeps): BoardCardDescriptor {
  const { openBoard, t } = deps
  return {
    id: BOARD_CARD_ID,
    title: () => t('sidebar.board.title'),
    description: () => t('sidebar.board.description'),
    icon: (size: number) => <BoardNavIcon size={size} />,
    order: BOARD_CARD_ORDER,
    single: true,
    component: (props: BoardCardComponentProps) => <BoardCardEntry {...props} openBoard={openBoard} t={t} />,
  }
}
