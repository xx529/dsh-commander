/**
 * 结论关键词前的 tone ICON（v0.5.9）。
 *
 * - 只有四种已落库 tone：positive=勾选、neutral=i 信息、warn=警示三角、risk=叉号圆。
 * - 内联 SVG、`currentColor` 描边；颜色由 chip 的 `--dshc-concl-tone` 提供（positive 绿 /
 *   neutral 灰 / warn 琥珀 / risk 红）。
 * - `aria-hidden`：可访问名称仍由 chip 的 `aria-label`（含 tone 文案）提供，不重复朗读。
 */
import type { ReactNode } from 'react'
import type { ConclusionTone } from './types'

type ToneIconName = 'check' | 'info' | 'alert' | 'cross'

const TONE_ICON: Record<ConclusionTone, { name: ToneIconName; paths: ReactNode }> = {
  positive: {
    name: 'check',
    paths: <path d="M2.2 6.4 4.5 8.7 9.3 3.5" />,
  },
  neutral: {
    name: 'info',
    paths: (
      <>
        <circle cx="6" cy="6" r="4.6" />
        <path d="M6 5.5v2.8" />
        <path d="M6 3.5v.1" />
      </>
    ),
  },
  warn: {
    name: 'alert',
    paths: (
      <>
        <path d="M6 1.8 10.8 10.2H1.2L6 1.8Z" />
        <path d="M6 4.9v2.3" />
        <path d="M6 8.8v.1" />
      </>
    ),
  },
  risk: {
    name: 'cross',
    paths: (
      <>
        <circle cx="6" cy="6" r="4.6" />
        <path d="M4.3 4.3l3.4 3.4M7.7 4.3 4.3 7.7" />
      </>
    ),
  },
}

export function ConclusionToneIcon({ tone }: { tone: ConclusionTone }): ReactNode {
  const icon = TONE_ICON[tone]
  return (
    <svg
      className="dshc-concl-kw-icon"
      data-tone={tone}
      data-icon={icon.name}
      viewBox="0 0 12 12"
      width={10}
      height={10}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icon.paths}
    </svg>
  )
}
