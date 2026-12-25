/**
 * 「运行中」列里的非 commander 会话卡（方案 A：纯 Client）。
 *
 * 整卡点击 = 跳到对应 DSH session 页面（BoardPage 调 openSession）；
 * 不打开任务详情抽屉，也没有任务专属动作。标签区分「用户直接对话」；
 * commander 任务卡在「显示全部对话」开启时才显示「指挥官派发」标签。
 */
import type { ReactNode } from 'react'
import { formatBoardTime } from './board'
import type { ForeignSessionCard as ForeignSessionCardModel } from './foreign-sessions'

/** 与 BoardPage 相同的翻译函数形状（避免互相 import）。 */
type Translate = (key: string, vars?: Record<string, string | number>) => string

export interface ForeignSessionCardProps {
  card: ForeignSessionCardModel
  /** 工作区显示名（已解析）；无工作区时用 cwd 末段或「未知工作区」。 */
  workspace: string
  /** hover 标题：完整工作区路径。 */
  workspaceTitle?: string
  t: Translate
  onOpen: () => void
}

/** 渲染一张用户直接对话卡。 */
export function ForeignSessionCard({ card, workspace, workspaceTitle, t, onOpen }: ForeignSessionCardProps): ReactNode {
  return (
    <article
      className="dshc-board-card dshc-foreign-card"
      data-foreign-session-id={card.sessionId}
      data-density="compact"
      data-status="running"
      data-running={card.running ? 'true' : 'false'}
      data-unread={card.unread ? 'true' : 'false'}
      data-foreign-failed={card.failed ? 'true' : 'false'}
      tabIndex={0}
      role="button"
      aria-label={t('board.foreign.openAria', { title: card.title })}
      onClick={onOpen}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onOpen()
      }}
    >
      <div className="dshc-board-card-head">
        <span className="dshc-board-card-title dshc-foreign-card-title" title={card.title}>{card.title}</span>
        <span className="dshc-board-card-flags">
          <span className="dshc-board-badge" data-tone="user">{t('board.card.userTag')}</span>
          {card.running ? <span className="dshc-board-badge" data-tone="running">{t('board.foreign.running')}</span> : null}
          {card.unread ? <span className="dshc-board-badge" data-tone="unread">{t('board.card.unread')}</span> : null}
          {card.failed ? <span className="dshc-board-badge" data-tone="failed">{t('board.foreign.failed')}</span> : null}
        </span>
      </div>
      <div className="dshc-foreign-card-meta">
        <span className="dshc-foreign-card-workspace" title={workspaceTitle ?? workspace}>{workspace}</span>
        <span className="dshc-foreign-card-when">{formatBoardTime(card.updatedAt, { todayLabel: t('board.time.today') })}</span>
      </div>
    </article>
  )
}
