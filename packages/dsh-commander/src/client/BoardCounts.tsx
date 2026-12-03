/**
 * 浮球悬停气泡里的五列任务计数 · 方案 A「玉衡胶囊」。
 *
 * 五枚低饱和玻璃胶囊：3px 色脊 + 数字；左侧标题默认「任务 N」，悬停/聚焦某列时
 * 切成「运行中 3」这类列名。0 的列不渲染；点击胶囊先显示 300ms spinner，成功后才收起气泡。
 * 颜色与看板共用 `board-colors.ts` 的五色 token（深/浅主题由 CSS 变量切换）。
 * queued 不是独立列：已并入运行中，计数按 `boardColumnCounts` 合并。
 */
import { useState } from 'react'
import type { ReactNode } from 'react'
import type { BoardColumnCount, BoardColumnId } from './board'

export interface BoardCountsProps {
  counts: readonly BoardColumnCount[]
  /** 列名（zh/en 字典的 `board.column.*`）。 */
  label: (column: BoardColumnId) => string
  /** 左侧默认标题（「任务」/「Tasks」）。 */
  totalLabel: string
  /** 徽标组的无障碍名称。 */
  groupLabel: string
  /** 点击数字：打开壳内任务面板；成功返回 true（气泡随后收起）。 */
  onOpen: (column: BoardColumnId) => Promise<boolean> | boolean
}

const delay = (ms: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, ms) })

/** 五列计数胶囊；全部为 0 时返回 null（不显示空徽标）。 */
export function BoardCounts({ counts, label, totalLabel, groupLabel, onOpen }: BoardCountsProps): ReactNode {
  const [hovered, setHovered] = useState<BoardColumnId | null>(null)
  const [opening, setOpening] = useState<BoardColumnId | null>(null)
  const visible = counts.filter(item => item.count > 0)
  if (visible.length === 0) return null

  const active = visible.find(item => item.id === (opening ?? hovered)) ?? null
  const total = visible.reduce((sum, item) => sum + item.count, 0)

  const open = async (column: BoardColumnId): Promise<void> => {
    if (opening !== null) return
    setOpening(column)
    try {
      // 至少展示 300ms，避免原生 invoke 太快时胶囊"闪一下"就没了。
      const [ok] = await Promise.all([Promise.resolve(onOpen(column)), delay(300)])
      if (!ok) setOpening(null)
    } catch {
      setOpening(null)
    }
  }

  return (
    <span className="dshcn-counts" role="group" aria-label={groupLabel}>
      <span className="dshcn-count-head" aria-hidden="true">
        <span>{active === null ? totalLabel : label(active.id)}</span>
        {active === null ? <b>{total}</b> : null}
      </span>
      <span className="dshcn-caps">
        {visible.map(item => (
          <button
            key={item.id}
            type="button"
            className={`dshcn-cap${hovered === item.id ? ' is-hover' : ''}${opening === item.id ? ' is-loading is-active' : ''}`}
            data-column={item.id}
            title={`${label(item.id)} ${String(item.count)}`}
            aria-label={`${label(item.id)} ${String(item.count)}`}
            onMouseEnter={() => { setHovered(item.id) }}
            onMouseLeave={() => { setHovered(current => (current === item.id ? null : current)) }}
            onFocus={() => { setHovered(item.id) }}
            onBlur={() => { setHovered(current => (current === item.id ? null : current)) }}
            onClick={() => { void open(item.id) }}
          >
            <b>{item.count}</b>
          </button>
        ))}
      </span>
    </span>
  )
}
