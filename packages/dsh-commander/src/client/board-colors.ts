/**
 * 五列任务颜色：看板卡片/列头/状态胶囊与悬停气泡胶囊共用同一套语义色。
 *
 * queued 不是独立列：它并入「运行中」，卡片沿用运行中列色，仅用「排队中」
 * 徽标区分（见 `BoardPage.tsx` 的卡片 badge）。
 *
 * 深/浅两套值来自第 2 轮设计原型 `docs/design/count-badges-redesign/`（方案 A/B/C 共用）。
 * 只在这里改颜色；`styles.ts`（DSH 看板 + 壳内看板）与 `window-styles.ts`（气泡胶囊）
 * 都从这里注入 CSS 变量，避免两处漂移。
 */
export type BoardColorId = 'proposed' | 'running' | 'blocked' | 'review' | 'done'

export interface BoardColorPair {
  light: string
  dark: string
}

export const BOARD_COLUMN_COLORS: Record<BoardColorId, BoardColorPair> = {
  proposed: { light: '#64748B', dark: '#A9B8CD' },
  running: { light: '#0891B2', dark: '#4FD1E0' },
  blocked: { light: '#DC2626', dark: '#FF7E7E' },
  review: { light: '#B45309', dark: '#F2C15C' },
  done: { light: '#059669', dark: '#57D9A3' },
}

export const BOARD_COLOR_IDS: readonly BoardColorId[] = ['proposed', 'running', 'blocked', 'review', 'done']

/** 生成五个 `--dshc-col-*` CSS 变量声明（用于模板字符串拼接）。 */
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
 * 12 色色板；`assignWorkspaceTones` 按 workspaceId 稳定排序后依次分配：
 * 先用 FNV-1a 哈希取首选槽位，冲突时顺延到下一个未用槽位。同一组工作区
 * 刷新/重开颜色不变，且当前看板内的不同工作区不会因为哈希碰撞共用一色。
 * 具体前后景色由 styles.ts 从 WORKSPACE_COLOR_CSS_* 注入，深浅主题各一套。
 * ------------------------------------------------------------------------- */

export interface WorkspaceToneColors {
  fg: string
  bg: string
  bd: string
}

export interface WorkspaceTone {
  light: WorkspaceToneColors
  dark: WorkspaceToneColors
}

/** 12 个区分明确的色相家族；顺序变化会让既有 chip 换色。 */
export const WORKSPACE_TONES: readonly WorkspaceTone[] = [
  { light: { fg: '#1d4ed8', bg: '#e8f0ff', bd: '#b9cdfa' }, dark: { fg: '#9db8ff', bg: '#1b2b52', bd: '#2f4677' } }, // blue
  { light: { fg: '#0f766e', bg: '#e6f7f4', bd: '#a6ded6' }, dark: { fg: '#7ee0d4', bg: '#10312f', bd: '#21524d' } }, // teal
  { light: { fg: '#b45309', bg: '#fdf1e3', bd: '#f0cfa5' }, dark: { fg: '#f1c07c', bg: '#3a2a15', bd: '#5c4423' } }, // amber
  { light: { fg: '#6d28d9', bg: '#f1ebff', bd: '#d3c2fb' }, dark: { fg: '#c8b0ff', bg: '#2b1f4a', bd: '#463571' } }, // violet
  { light: { fg: '#be123c', bg: '#fdecef', bd: '#f7bcc7' }, dark: { fg: '#f7a6b8', bg: '#3a1c25', bd: '#5c2e3b' } }, // rose
  { light: { fg: '#15803d', bg: '#e9f8ed', bd: '#b4e2c0' }, dark: { fg: '#86dc9f', bg: '#15301f', bd: '#275039' } }, // green
  { light: { fg: '#0369a1', bg: '#e6f4fd', bd: '#abd6f0' }, dark: { fg: '#8cc9ef', bg: '#122b3a', bd: '#22485e' } }, // cyan
  { light: { fg: '#c2410c', bg: '#fff0e8', bd: '#f6c9b3' }, dark: { fg: '#f3ac82', bg: '#3a2115', bd: '#5c3624' } }, // orange
  { light: { fg: '#4d7c0f', bg: '#f3f9e6', bd: '#d8e9a8' }, dark: { fg: '#c9e87e', bg: '#26330f', bd: '#3f5220' } }, // lime
  { light: { fg: '#a21caf', bg: '#fcebfd', bd: '#f1c2f5' }, dark: { fg: '#f0a8f5', bg: '#351532', bd: '#542350' } }, // fuchsia
  { light: { fg: '#4338ca', bg: '#ececff', bd: '#c7c9ff' }, dark: { fg: '#b3b9ff', bg: '#20284a', bd: '#384070' } }, // indigo
  { light: { fg: '#92400e', bg: '#faf0e7', bd: '#e7cdb4' }, dark: { fg: '#e0b083', bg: '#332417', bd: '#4f3825' } }, // brown
]

export const WORKSPACE_TONE_COUNT = WORKSPACE_TONES.length

/** 生成 12 条 `data-tone` 规则；浅/深主题各一套。 */
export function workspaceToneCss(theme: 'light' | 'dark'): string {
  return WORKSPACE_TONES
    .map((tone, index) => `.dshc-ws-chip[data-tone='${String(index)}'] { --dshc-ws-fg: ${tone[theme].fg}; --dshc-ws-bg: ${tone[theme].bg}; --dshc-ws-bd: ${tone[theme].bd}; }`)
    .join('\n')
}

export const WORKSPACE_COLOR_CSS_LIGHT = workspaceToneCss('light')
export const WORKSPACE_COLOR_CSS_DARK = workspaceToneCss('dark')

/**
 * 卡片级工作区色（2026-12-27 v0.5.23）：左侧 3px 色轨 + 顶行淡底共用同一份色调。
 *
 * 与 chip 规则同源同索引：同一个 workspaceId 在 `assignWorkspaceTones` 里拿到的槽位
 * 同时决定 chip 的前景/底色与卡片的轨道/淡底，因此同一工作区在任何泳道、任何状态、
 * 刷新后都是同一色。规则只写 CSS 变量，卡片尺寸/文字/层级一概不参与。
 *
 * 色轨取调色板前景色（深色主题下对卡片底色 ≥8.5:1，浅色主题下 ≥4.9:1）；
 * 顶行淡底取同一色的 14% 叠加（color-mix 现算，深浅主题各自动适配），
 * 与卡片底色保持可见差，同时卡内正文对比度仍 ≥9:1。
 */
export function workspaceCardToneCss(theme: 'light' | 'dark'): string {
  return WORKSPACE_TONES
    .map((tone, index) => `.dshc-board-card[data-workspace-tone='${String(index)}'] { --dshc-ws-rail: ${tone[theme].fg}; --dshc-ws-band: color-mix(in srgb, ${tone[theme].fg} 14%, transparent); }`)
    .join('\n')
}

export const WORKSPACE_CARD_TONE_CSS_LIGHT = workspaceCardToneCss('light')
export const WORKSPACE_CARD_TONE_CSS_DARK = workspaceCardToneCss('dark')

/** FNV-1a 哈希后落到色板槽位；只作为分配首选，不直接当作最终颜色。 */
export function workspacePreferredTone(workspaceId: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < workspaceId.length; index += 1) {
    hash ^= workspaceId.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash % WORKSPACE_TONE_COUNT
}

/**
 * 当前看板工作区的确定性配色：id 去重、排序后逐个分配。
 *
 * 同一组工作区无论快照顺序/刷新/重开都得到相同结果；哈希冲突时顺延到
 * 下一个未用槽位。工作区数超过色板时只能重复，但不会死循环。
 */
export function assignWorkspaceTones(workspaceIds: readonly (string | undefined)[]): ReadonlyMap<string, number> {
  const ids = [...new Set(workspaceIds.map(id => id?.trim() ?? '').filter(id => id !== ''))]
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
  const used = new Set<number>()
  const assigned = new Map<string, number>()
  for (const id of ids) {
    const preferred = workspacePreferredTone(id)
    let tone = preferred
    for (let step = 0; step < WORKSPACE_TONE_COUNT && used.has(tone); step += 1) {
      tone = (tone + 1) % WORKSPACE_TONE_COUNT
    }
    // 色板耗尽时退回首选槽位（允许重复，但绝不越界/死循环）。
    if (used.has(tone)) tone = preferred
    used.add(tone)
    assigned.set(id, tone)
  }
  return assigned
}
