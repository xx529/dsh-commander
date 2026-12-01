/**
 * 浮球悬停气泡里的六列任务计数徽标（原生壳窗口页）。
 *
 * 只渲染数量 > 0 的列（为 0 不占位）；颜色由 `data-column` 与
 * `window-styles.ts` 决定，和看板卡片的左边框色一致：
 * 待派发中性、待运行/运行中品牌蓝、受阻红、待验收琥珀、已验收绿。
 * 点击徽标交给调用方打开 DSH 看板并定位该列。
 */
import type { ReactNode } from 'react'
import type { BoardColumnCount, BoardColumnId } from './board'

export interface BoardCountsProps {
  counts: readonly BoardColumnCount[]
  /** 列名（zh/en 字典的 `board.column.*`）。 */
  label: (column: BoardColumnId) => string
  /** 徽标组的无障碍名称（中/英来自窗口页 COPY）。 */
  groupLabel: string
  /** 点击数字：打开看板并定位到该列。 */
  onOpen: (column: BoardColumnId) => void
}

/** 六列计数徽标；全部为 0 时返回 null（不显示空徽标）。 */
export function BoardCounts({ counts, label, groupLabel, onOpen }: BoardCountsProps): ReactNode {
  const visible = counts.filter(item => item.count > 0)
  if (visible.length === 0) return null
  return (
    <span className="dshcn-counts" role="group" aria-label={groupLabel}>
      {visible.map(item => (
        <button
          key={item.id}
          type="button"
          className="dshcn-count-badge"
          data-column={item.id}
          title={`${label(item.id)} ${String(item.count)}`}
          aria-label={`${label(item.id)} ${String(item.count)}`}
          onClick={() => { onOpen(item.id) }}
        >
          {item.count}
        </button>
      ))}
    </span>
  )
}
