/**
 * 六列任务颜色：看板卡片/列头/状态胶囊与悬停气泡胶囊共用同一套语义色。
 *
 * 深/浅两套值来自第 2 轮设计原型 `docs/design/count-badges-redesign/`（方案 A/B/C 共用）。
 * 只在这里改颜色；`styles.ts`（DSH 看板 + 壳内看板）与 `window-styles.ts`（气泡胶囊）
 * 都从这里注入 CSS 变量，避免两处漂移。
 */
export type BoardColorId = 'proposed' | 'queued' | 'running' | 'blocked' | 'review' | 'done'

export interface BoardColorPair {
  light: string
  dark: string
}

export const BOARD_COLUMN_COLORS: Record<BoardColorId, BoardColorPair> = {
  proposed: { light: '#64748B', dark: '#A9B8CD' },
  queued: { light: '#2563EB', dark: '#74A9FF' },
  running: { light: '#0891B2', dark: '#4FD1E0' },
  blocked: { light: '#DC2626', dark: '#FF7E7E' },
  review: { light: '#B45309', dark: '#F2C15C' },
  done: { light: '#059669', dark: '#57D9A3' },
}

export const BOARD_COLOR_IDS: readonly BoardColorId[] = ['proposed', 'queued', 'running', 'blocked', 'review', 'done']

/** 生成六个 `--dshc-col-*` CSS 变量声明（用于模板字符串拼接）。 */
export function boardColorCss(theme: 'light' | 'dark'): string {
  return BOARD_COLOR_IDS
    .map(id => `  --dshc-col-${id}: ${BOARD_COLUMN_COLORS[id][theme]};`)
    .join('\n')
}

export const BOARD_COLOR_CSS_LIGHT = boardColorCss('light')
export const BOARD_COLOR_CSS_DARK = boardColorCss('dark')

/** 某一列的 CSS 变量表达式。 */
export function boardColorVar(id: BoardColorId): string {
  return `var(--dshc-col-${id})`
}

/* ---------------------------------------------------------------------------
 * 工作区彩色 chip
 *
 * 同一 `workspaceId` 永远映射到同一个色板槽位（FNV-1a 哈希，无随机数），
 * 不同工作区在常用数量内落在不同槽位。具体前后景色由 styles.ts 按
 * `data-tone` 分别给出浅色/深色两套值，chip 只负责稳定的 tone 选择。
 * ------------------------------------------------------------------------- */

/** 工作区色板槽位数；改这个值会让已有 chip 换色。 */
export const WORKSPACE_TONE_COUNT = 8

/** `workspaceId` → 稳定色板槽位（`unknown` 表示没有工作区）。 */
export function workspaceColorTone(workspaceId: string | undefined): string {
  if (workspaceId === undefined || workspaceId.trim() === '') return 'unknown'
  let hash = 0x811c9dc5
  for (let index = 0; index < workspaceId.length; index += 1) {
    hash ^= workspaceId.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return String(hash % WORKSPACE_TONE_COUNT)
}
