/**
 * DSH 宿主主题 alias token（真实值）与对比度小工具，供 client harness 的 Chrome 断言使用。
 *
 * `WINDOW_STYLES` 自带的是原生壳窗口用的少量近似 token，**没有** `--dsw-alias-bg-overlay`：
 * metric tooltip 用 `var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2))` 时，harness 里
 * 会落到 fallback 的 bg-layer-2，从而掩盖 live 深色主题里 bg-overlay=#61666b 中灰底的真实问题
 * （v0.5.60 用户反馈）。这里按 DSH Web 样式 `body` / `body[data-ds-dark-theme]` 的实际 alias
 * 值补齐（值提取自本机 DSH 0.4.1-alpha.1 安装包的样式表，语义 token 与 0.3.x 相同），
 * 用 prefers-color-scheme 与既有 harness 的 setTheme 对齐。
 */
export const DSH_HOST_THEME_CSS = `
:root {
  --dsw-alias-bg-base: #fff;
  --dsw-alias-bg-layer-1: #fff;
  --dsw-alias-bg-layer-2: #fff;
  --dsw-alias-bg-layer-3: #fff;
  --dsw-alias-bg-overlay: #e9ecf2;
  --dsw-alias-card-fill: #fafafa;
  --dsw-alias-label-primary: #0f1115;
  --dsw-alias-label-secondary: #61666b;
  --dsw-alias-label-tertiary: #81858c;
  --dsw-alias-border-l1: #0000000a;
  --dsw-alias-border-l2: #0000001a;
  --dsw-alias-border-l3: #0000001f;
  --dsw-alias-border-selected: #adb2b8;
  --dsw-alias-brand-primary: #0f1115;
  --dsw-alias-interactive-bg-hover: #2631480f;
  --dsw-alias-state-success-primary: #22c55e;
  --dsw-alias-state-warn-primary: #f59e0b;
  --dsw-alias-state-error-primary: #ec1313;
}
@media (prefers-color-scheme: dark) {
  :root {
    --dsw-alias-bg-base: #151517;
    --dsw-alias-bg-layer-1: #232324;
    --dsw-alias-bg-layer-2: #2c2c2e;
    --dsw-alias-bg-layer-3: #353638;
    --dsw-alias-bg-overlay: #61666b;
    --dsw-alias-card-fill: #212123;
    --dsw-alias-label-primary: #f9fafb;
    --dsw-alias-label-secondary: #cfd3d6;
    --dsw-alias-label-tertiary: #adb2b8;
    --dsw-alias-border-l1: #ffffff0f;
    --dsw-alias-border-l2: #ffffff1f;
    --dsw-alias-border-l3: #ffffff29;
    --dsw-alias-border-selected: #adb2b8;
    --dsw-alias-brand-primary: #f9fafb;
    --dsw-alias-interactive-bg-hover: #ffffff14;
    --dsw-alias-state-success-primary: #22c55e;
    --dsw-alias-state-warn-primary: #f59e0b;
    --dsw-alias-state-error-primary: #f25a5a;
  }
}
`

/** 把 `rgb(...)` / `rgba(...)` 计算色解析为 [r,g,b,a]；解析失败返回 null。 */
export function parseCssRgb(value) {
  const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/u.exec(value ?? '')
  if (match === null) return null
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])]
}

function channel(byte) {
  const c = byte / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(color) {
  const rgb = parseCssRgb(color)
  if (rgb === null) return null
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
}

/** WCAG 2.x 对比度（前景 vs 背景）。任一解析失败返回 null。 */
export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground)
  const b = relativeLuminance(background)
  if (a === null || b === null) return null
  const [hi, lo] = a >= b ? [a, b] : [b, a]
  return (hi + 0.05) / (lo + 0.05)
}
