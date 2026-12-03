// 原生壳窗口页样式（与 DSH 页内浮窗视觉同口径，但不依赖宿主 CSS 变量）。
import { BOARD_COLOR_CSS_DARK, BOARD_COLOR_CSS_LIGHT } from './board-colors.ts'

export const WINDOW_STYLES = `
:root {
  --dsw-alias-bg-base: #ffffff;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #f2f4f7;
  --dsw-alias-bg-layer-3: #f2f4f7;
  --dsw-alias-bg-mask-1: rgba(0, 0, 0, 0.2);
  --dsw-alias-bg-mask-2: rgba(0, 0, 0, 0.28);
  --dsw-alias-bg-module-platform: #f2f4f7;
  --dsw-alias-border-l1: #e5e7eb;
  --dsw-alias-border-l2: #e5e7eb;
  --dsw-alias-border-l3: #9aa1ab;
  --dsw-alias-border-selected: #1f63eb;
  --dsw-alias-brand-primary: #1f63eb;
  --dsw-alias-label-primary: #171a1f;
  --dsw-alias-label-secondary: #6b7280;
  --dsw-alias-label-tertiary: #6b7280;
  --dsw-alias-label-quaternary: #6b7280;
  --dsw-alias-label-on-color: #ffffff;
  --dsw-alias-card-fill: #ffffff;
  --dsw-alias-card-fill-hover: #f2f4f7;
  --dsw-alias-interactive-bg-hover: #f2f4f7;
  --dsw-alias-button-primary-fill: #1f63eb;
  --dsw-alias-button-primary-hover: #1f63eb;
  --dsw-alias-state-success-primary: #22c55e;
  --dsw-alias-state-success-secondary: #22c55e;
  --dsw-alias-state-warn-primary: #d97706;
  --dsw-alias-state-warn-secondary: #d97706;
  --dsw-alias-state-error-primary: #dc2626;
  --dsw-alias-state-error-secondary: #dc2626;
  --dsw-alias-scrollbar-bg-l: transparent;
  --dsw-alias-scrollbar-hover-l: #e5e7eb;
  color-scheme: light dark;
  --bg: #ffffff;
  --fg: #171a1f;
  --muted: #6b7280;
  --line: #e5e7eb;
  --brand: #1f63eb;
  --assist: #f2f4f7;
  --danger: #dc2626;
  --warn: #d97706;
}
/* 快捷输入：复用气泡窗，悬停 0.8s 唤起；这一层需要接收鼠标和键盘。 */
.dshcn-quick {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  padding: 12px;
  padding-top: 8px;
  box-sizing: border-box;
  pointer-events: auto;
}
.dshcn-quick[data-anchor="bottom"] {
  align-items: flex-end;
  padding-top: 12px;
  padding-bottom: 8px;
}
.dshcn-quick[data-side="left"] { justify-content: flex-end; }
.dshcn-quick[data-side="right"] { justify-content: flex-start; }
.dshcn-quick-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 312px;
  max-width: 100%;
}
.dshcn-quick-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 312px;
  max-width: 100%;
  height: 52px;
  padding: 0 8px 0 10px;
  box-sizing: border-box;
  border: 1px solid var(--dshcn-bubble-line);
  border-radius: 15px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0) 46%),
    var(--dshcn-bubble-bg);
  box-shadow: var(--dshcn-bubble-shadow);
  color: var(--dshcn-bubble-ink);
}
.dshcn-quick-bar:focus-within { border-color: rgba(190, 225, 255, 0.55); }
.dshcn-quick[data-error="true"] .dshcn-quick-bar { border-color: rgba(255, 93, 93, 0.5); }
.dshcn-quick-mark {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.28), rgba(120, 160, 200, 0.15));
  color: var(--dshcn-bubble-accent);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  font: 700 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.dshcn-quick-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
}
.dshcn-quick-input {
  width: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--dshcn-bubble-ink);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.3;
}
.dshcn-quick-input:disabled { opacity: 0.7; }
.dshcn-quick-hint {
  min-height: 11px;
  font-size: 9px;
  line-height: 1.2;
  color: var(--dshcn-bubble-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dshcn-quick-hint[data-error="true"] { color: var(--dshcn-quick-error); }
.dshcn-quick-send {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  cursor: pointer;
}
.dshcn-quick-send {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: linear-gradient(145deg, #e6f1ff 0%, #a8c4e0 48%, #5d7894 100%);
  color: #0c1824;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.35),
    inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.dshcn-quick-send:disabled { opacity: 0.35; cursor: default; }
.dshcn-quick-send svg { display: block; width: 14px; height: 14px; }

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1b1e23;
    --fg: #e6e8eb;
    --muted: #9aa1ab;
    --line: #2c3138;
    --assist: #24282e;
    --dsw-alias-bg-base: #1b1e23;
    --dsw-alias-bg-layer-1: #1b1e23;
    --dsw-alias-bg-layer-2: #24282e;
    --dsw-alias-bg-layer-3: #24282e;
    --dsw-alias-bg-module-platform: #24282e;
    --dsw-alias-bg-mask-2: rgba(0, 0, 0, 0.5);
    --dsw-alias-border-l1: #2c3138;
    --dsw-alias-border-l2: #2c3138;
    --dsw-alias-border-l3: #9aa1ab;
    --dsw-alias-border-selected: #4f8bff;
    --dsw-alias-brand-primary: #4f8bff;
    --dsw-alias-label-primary: #e6e8eb;
    --dsw-alias-label-secondary: #9aa1ab;
    --dsw-alias-label-tertiary: #9aa1ab;
    --dsw-alias-label-quaternary: #9aa1ab;
    --dsw-alias-label-on-color: #ffffff;
    --dsw-alias-card-fill: #1b1e23;
    --dsw-alias-card-fill-hover: #24282e;
    --dsw-alias-interactive-bg-hover: #24282e;
    --dsw-alias-button-primary-fill: #1f63eb;
    --dsw-alias-button-primary-hover: #1f63eb;
    --dsw-alias-state-success-primary: #22c55e;
    --dsw-alias-state-success-secondary: #22c55e;
    --dsw-alias-state-warn-primary: #f59e0b;
    --dsw-alias-state-warn-secondary: #f59e0b;
    --dsw-alias-state-error-primary: #ef4444;
    --dsw-alias-state-error-secondary: #ef4444;
    --dsw-alias-scrollbar-bg-l: transparent;
    --dsw-alias-scrollbar-hover-l: #2c3138;
  }
}
* { box-sizing: border-box; }
html, body, #root { width: 100%; height: 100%; margin: 0; padding: 0; background: transparent; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif;
  color: var(--fg);
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
  user-select: none;
}

.dshcn-ball {
  position: absolute;
  inset: 8px;
  width: calc(100% - 16px);
  height: calc(100% - 16px);
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  padding: 0;
  touch-action: none;
  transition: transform 140ms ease;
}
.dshcn-ball:hover,
.dshcn-ball.is-hover { transform: translateY(-1px) scale(1.055); }
.dshcn-ball:active { transform: scale(0.97); }
.dshcn-ball.is-dragging { cursor: grabbing; transform: scale(0.97); }
.dshcn-ball:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }

/*
 * B 方案「虹彩玻璃」：蓝绿/紫/粉的低饱和折射 + 左上白色高光 + 右下定向 rim，
 * 60px 球，窗外留 8px 透明边，hover 放大到 63px 也不会裁到高光/边缘。
 */
.dshcn-orb-surface {
  position: absolute;
  inset: 0;
  z-index: 0;
  display: block;
  border-radius: 50%;
  overflow: hidden;
  background:
    radial-gradient(40% 36% at 30% 24%, rgba(255, 255, 255, 0.55), transparent 55%),
    radial-gradient(70% 70% at 70% 82%, rgba(0, 0, 0, 0.7), transparent 70%),
    conic-gradient(from 220deg at 50% 50%, #0e1622, #4d6a8e, #b9d2e8, #2a3c54, #070b12, #0e1622),
    radial-gradient(80% 80% at 50% 45%, #506a8a, #101a28 70%, #05080d);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow:
    inset 0 2px 6px rgba(255, 255, 255, 0.18),
    inset 0 -12px 22px rgba(0, 0, 0, 0.6);
  -webkit-mask: radial-gradient(circle at 50% 48%, #000 0 86%, rgba(0, 0, 0, 0.9) 94%, transparent 100%);
  mask: radial-gradient(circle at 50% 48%, #000 0 86%, rgba(0, 0, 0, 0.9) 94%, transparent 100%);
}
.dshcn-orb-surface::before {
  content: "";
  position: absolute;
  left: 13%;
  top: 10%;
  z-index: 2;
  width: 49%;
  height: 37%;
  background:
    radial-gradient(closest-side at 34% 38%, rgba(255, 255, 255, 0.96), rgba(215, 245, 255, 0.55) 34%, transparent 70%),
    radial-gradient(closest-side at 72% 72%, rgba(125, 205, 255, 0.3), transparent 72%);
  filter: blur(0.7px);
  transform: rotate(-18deg);
  pointer-events: none;
}
.dshcn-orb-surface::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 2;
  border-radius: 50%;
  background: conic-gradient(
    from 300deg,
    transparent 0 15%,
    rgba(200, 230, 255, 0) 25%,
    rgba(200, 230, 255, 0.25) 40%,
    rgba(255, 255, 255, 0.45) 50%,
    rgba(120, 170, 220, 0.15) 60%,
    transparent 72%
  );
  -webkit-mask: radial-gradient(circle, transparent 0 78%, #000 86% 100%);
  mask: radial-gradient(circle, transparent 0 78%, #000 86% 100%);
  filter: blur(2px);
  opacity: 0.65;
  pointer-events: none;
}
.dshcn-core {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 0;
  width: 42px;
  height: 42px;
  margin: -21px 0 0 -21px;
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    rgba(245, 255, 255, 0.96),
    rgba(110, 230, 255, 0.65) 42%,
    rgba(40, 120, 255, 0) 74%
  );
  filter: blur(3px);
  animation: dshcn-core-breathe 4s ease-in-out infinite;
  pointer-events: none;
}
.dshcn-rim {
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: 50%;
  box-shadow:
    inset 0 2px 6px rgba(255, 255, 255, 0.18),
    inset -4px -6px 12px rgba(120, 180, 230, 0.22),
    inset 3px 4px 12px rgba(0, 0, 0, 0.3);
  pointer-events: none;
}
.dshcn-sonar {
  position: absolute;
  inset: 4px;
  z-index: 1;
  border-radius: 50%;
  border: 1px solid rgba(111, 227, 255, 0.42);
  opacity: 0;
  pointer-events: none;
}
.dshcn-ball:hover .dshcn-core,
.dshcn-ball.is-hover .dshcn-core {
  animation-duration: 2.6s;
  filter: blur(1.5px) brightness(1.18);
}
.dshcn-ball:hover .dshcn-rim,
.dshcn-ball.is-hover .dshcn-rim {
  box-shadow:
    inset 0 1px 1px rgba(190, 220, 255, 0.18),
    inset 0 0 12px rgba(111, 227, 255, 0.3);
}
/* working：青色卫星沿球缘环行 + 淡轨道。卫星半径压在球缘内（68 窗内），
 * hover 1.055 也不会被窗口裁掉；气泡只保留「正在思考」文字，不再放 loading。 */
.dshcn-ball[data-busy="true"] .dshcn-rim {
  box-shadow:
    inset 0 2px 6px rgba(255, 255, 255, 0.16),
    inset 0 0 14px rgba(170, 215, 250, 0.3);
}
.dshcn-orbit {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: block;
  border-radius: 50%;
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease;
  animation: dshcn-orbit-spin 4.6s linear infinite;
  animation-play-state: paused;
}
.dshcn-ball[data-busy="true"] .dshcn-orbit { opacity: 1; animation-play-state: running; }
.dshcn-ball.is-unread .dshcn-orbit { opacity: 0; animation-play-state: paused; }
.dshcn-orbit::before {
  content: "";
  position: absolute;
  inset: 4px;
  border-radius: 50%;
  border: 1px solid rgba(190, 225, 255, 0.16);
}
.dshcn-satellite {
  position: absolute;
  left: 50%;
  top: 3px;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  border-radius: 50%;
  background: #d6ecff;
  box-shadow:
    0 0 0 2px rgba(190, 225, 255, 0.14),
    0 0 13px rgba(170, 215, 255, 0.8);
}
.dshcn-activity-canvas {
  position: absolute;
  left: -8px;
  top: -8px;
  width: 76px;
  height: 76px;
  z-index: 2;
  pointer-events: none;
  transition: opacity 180ms ease;
}
/* unread 不隐藏执行态：只压暗，避免“任务还在跑”被“回合完成”盖掉。 */
.dshcn-ball.is-unread .dshcn-activity-canvas { opacity: 0.55; }
/* 球体 hover 放大 1.055×，覆盖层反向缩放，避免轨道被 76×76 窗口裁掉。 */
.dshcn-ball:hover .dshcn-activity-canvas,
.dshcn-ball.is-hover .dshcn-activity-canvas { transform: scale(0.947); }

.dshcn-satellite::before {
  content: "";
  position: absolute;
  right: 6px;
  top: 2px;
  width: 13px;
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, rgba(180, 220, 255, 0.32));
  filter: blur(1px);
}

/* unread：完成提示收起后，绿色脉冲核心 + 双层声呐，直到点击浮球查看。 */
.dshcn-ball.is-unread .dshcn-rim {
  box-shadow:
    inset 0 1px 1px rgba(190, 255, 225, 0.22),
    inset 0 0 14px rgba(52, 211, 153, 0.28);
}
.dshcn-ball.is-unread .dshcn-core {
  background: radial-gradient(
    closest-side,
    rgba(210, 255, 235, 0.9),
    rgba(52, 211, 153, 0.55) 45%,
    rgba(16, 185, 129, 0) 74%
  );
  animation: dshcn-core-pulse 1.4s ease-in-out infinite;
}
.dshcn-ball.is-unread .dshcn-sonar {
  border-color: rgba(82, 224, 168, 0.5);
  animation: dshcn-sonar-out 1.8s cubic-bezier(0.2, 0.7, 0.3, 1) infinite;
}
.dshcn-ball.is-unread .dshcn-sonar-2 { animation-delay: 0.6s; }
@keyframes dshcn-orbit-spin {
  to { transform: rotate(360deg); }
}

.dshcn-ball[data-bound="false"] .dshcn-orb-surface {
  background: radial-gradient(80% 80% at 50% 42%, #2a303a 0%, #161a21 68%, #0d1015 100%);
}
.dshcn-ball[data-bound="false"] .dshcn-core {
  background: radial-gradient(
    closest-side,
    rgba(210, 218, 228, 0.55),
    rgba(120, 130, 145, 0.35) 44%,
    rgba(90, 100, 115, 0) 72%
  );
}
.dshcn-ball[data-bound="false"] .dshcn-sonar { border-color: rgba(190, 200, 215, 0.35); }
.dshcn-ball[data-conn="offline"] .dshcn-orb-surface,
.dshcn-ball[data-conn="reconnecting"] .dshcn-orb-surface { filter: saturate(0.12) brightness(0.72); }
.dshcn-ball[data-conn="offline"] .dshcn-orb-surface *,
.dshcn-ball[data-conn="reconnecting"] .dshcn-orb-surface * { animation-play-state: paused; }
.dshcn-ball[data-conn="offline"] .dshcn-orbit,
.dshcn-ball[data-conn="reconnecting"] .dshcn-orbit { animation-play-state: paused; }

@keyframes dshcn-core-breathe {
  0%, 100% { opacity: 0.68; transform: scale(0.92); }
  50% { opacity: 1; transform: scale(1.06); }
}
@keyframes dshcn-core-pulse {
  0%, 100% { opacity: 0.6; transform: scale(0.8); }
  45% { opacity: 1; transform: scale(1.12); }
}
@keyframes dshcn-sonar-out {
  0% { transform: scale(0.55); opacity: 0.7; }
  72% { opacity: 0.12; }
  100% { transform: scale(1.02); opacity: 0; }
}

.dshcn-badge {
  position: absolute; top: -1px; right: -1px;
  min-width: 24px; height: 24px; padding: 0 5px;
  border-radius: 12px;
  background: #f59e0b; color: #1b1e23;
  font-size: 12px; font-weight: 700; line-height: 24px;
  /* 角标贴着球右上，只有 3px 到窗口边：阴影必须收在 3px 内。 */
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  z-index: 2;
}
/* 面板头部的连接点；球上不再有这个点（2026-11-26 决定）。 */
.dshcn-dot {
  position: absolute; right: 2px; bottom: 2px;
  width: 9px; height: 9px; border-radius: 50%;
  background: #9aa1ab;
  border: 1.5px solid var(--bg);
  z-index: 1;
}
.dshcn-dot[data-phase="live"] { background: #22c55e; }
.dshcn-dot[data-phase="polling"] { background: var(--warn); }
.dshcn-dot[data-phase="offline"] { background: var(--danger); }

.dshcn-panel {
  position: absolute; inset: 6px;
  display: flex; flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 14px;
  /* 窗口只比面板大 12px（每边 6px）：大投影会被裁光，只留 6px 内的轻投影。 */
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.32);
  overflow: hidden;
  user-select: text;
}
.dshcn-head {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  cursor: grab;
  touch-action: none;
  flex: 0 0 auto;
}
.dshcn-head:active { cursor: grabbing; }
.dshcn-head .dshcn-dot { position: static; flex: 0 0 auto; }
.dshcn-title { flex: 1 1 auto; font-size: 13px; font-weight: 650; display: flex; flex-direction: column; gap: 1px; }
.dshcn-sub { font-size: 10.5px; font-weight: 500; color: var(--muted); }
.dshcn-icon {
  border: 0; background: transparent; color: var(--muted);
  width: 24px; height: 24px; border-radius: 6px; cursor: pointer;
  font-size: 16px; line-height: 1;
}
.dshcn-icon:hover { background: var(--assist); color: var(--fg); }
.dshcn-hint {
  margin: 10px 12px 0; padding: 9px 10px;
  border-radius: 8px; background: var(--assist);
  color: var(--muted); font-size: 11.5px; line-height: 1.5;
}
.dshcn-messages {
  flex: 1 1 auto; min-height: 0;
  overflow-y: auto; overscroll-behavior: contain;
  padding: 12px; display: flex; flex-direction: column; gap: 8px;
}
.dshcn-empty { color: var(--muted); font-size: 12px; line-height: 1.6; padding: 18px 6px; text-align: center; }
.dshcn-msg { max-width: 88%; padding: 8px 10px; border-radius: 10px; font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
.dshcn-msg-user { align-self: flex-end; background: var(--brand); color: #fff; border-bottom-right-radius: 3px; }
.dshcn-msg-assistant { align-self: flex-start; background: var(--assist); border-bottom-left-radius: 3px; }
.dshcn-msg-system { align-self: center; background: transparent; color: var(--muted); font-size: 11px; }
.dshcn-msg[data-pending="true"] { opacity: 0.7; }
.dshcn-notice { margin: 0 12px 8px; padding: 7px 9px; border-radius: 7px; font-size: 11.5px; background: var(--assist); color: var(--muted); }
.dshcn-notice[data-kind="error"] { color: var(--danger); }
.dshcn-notice[data-kind="warn"] { color: var(--warning, var(--danger)); }
.dshcn-compose {
  flex: 0 0 auto;
  display: flex; gap: 8px; align-items: flex-end;
  padding: 10px 12px;
  border-top: 1px solid var(--line);
}
.dshcn-input {
  flex: 1 1 auto; resize: none;
  border: 1px solid var(--line); border-radius: 9px;
  background: var(--bg); color: var(--fg);
  padding: 8px 9px; font-size: 12.5px; line-height: 1.45;
  font-family: inherit; outline: none;
}
.dshcn-input:focus { border-color: var(--brand); box-shadow: 0 0 0 2px rgba(31, 99, 235, 0.16); }
.dshcn-send {
  flex: 0 0 auto;
  border: 0; border-radius: 9px; padding: 9px 14px;
  background: var(--brand); color: #fff;
  font-size: 12.5px; font-weight: 600; cursor: pointer;
}
.dshcn-send:disabled { opacity: 0.45; cursor: default; }
.dshcn-foot {
  flex: 0 0 auto;
  display: flex; justify-content: space-between;
  padding: 6px 12px 8px;
  font-size: 10.5px; color: var(--muted);
}
.dshcn-foot [data-busy="true"] { color: var(--brand); }

.dshcn-mode { width: auto; padding: 0 6px; font-size: 11px; font-weight: 600; }

.dshcn-approvals { flex: 0 0 auto; padding: 10px 12px 0; display: flex; flex-direction: column; gap: 8px; }
.dshcn-approval {
  border: 1px solid #f0b429; border-radius: 9px;
  background: rgba(240, 180, 41, 0.12);
  padding: 8px 10px; display: flex; flex-direction: column; gap: 6px;
}
.dshcn-approval-title { font-size: 12px; font-weight: 650; color: var(--fg); }
.dshcn-approval-reason { font-size: 11.5px; line-height: 1.45; color: var(--muted); white-space: pre-wrap; word-break: break-word; }
.dshcn-approval-actions { display: flex; gap: 8px; }
.dshcn-allow, .dshcn-reject {
  flex: 1 1 auto; border: 0; border-radius: 7px; padding: 6px 8px;
  font-size: 11.5px; font-weight: 600; cursor: pointer;
}
.dshcn-allow { background: var(--brand); color: #fff; }
.dshcn-reject { background: var(--assist); color: var(--fg); }

.dshcn-board { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 14px; }
.dshcn-group { display: flex; flex-direction: column; gap: 6px; }
.dshcn-group-head {
  display: flex; justify-content: space-between; align-items: center;
  font-size: 11px; font-weight: 650; color: var(--muted);
  text-transform: uppercase; letter-spacing: 0.04em;
}
.dshcn-group-count { background: var(--assist); border-radius: 8px; padding: 0 6px; font-size: 10.5px; }
.dshcn-card {
  border: 1px solid var(--line); border-radius: 9px; padding: 8px 10px;
  display: flex; flex-direction: column; gap: 4px;
  cursor: pointer; background: var(--bg);
}
.dshcn-card:hover { border-color: var(--brand); }
.dshcn-card-title { font-size: 12.5px; font-weight: 600; line-height: 1.4; }
.dshcn-card-meta { font-size: 10.5px; color: var(--muted); }
.dshcn-card-actions { display: flex; gap: 6px; padding-top: 2px; }
.dshcn-small {
  border: 1px solid var(--line); background: var(--assist); color: var(--fg);
  border-radius: 6px; padding: 3px 8px; font-size: 10.5px; cursor: pointer;
}
.dshcn-small:hover { border-color: var(--brand); color: var(--brand); }

.dshcn-drawer {
  position: absolute; inset: 0; z-index: 5;
  background: var(--bg); display: flex; flex-direction: column;
  border-radius: 14px;
}
.dshcn-drawer-loading { align-items: center; justify-content: center; color: var(--muted); font-size: 12px; }
.dshcn-drawer-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 12px; border-bottom: 1px solid var(--line);
  font-size: 12.5px; font-weight: 650;
}
.dshcn-drawer-body { flex: 1 1 auto; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.dshcn-drawer-title { font-size: 13px; font-weight: 650; line-height: 1.45; }
.dshcn-drawer-meta { font-size: 11px; color: var(--muted); }
.dshcn-drawer-section { font-size: 11px; font-weight: 650; color: var(--muted); margin-top: 6px; text-transform: uppercase; letter-spacing: 0.04em; }
.dshcn-drawer-list { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; line-height: 1.5; }

.dshcn-board-wrap {
  flex: 1 1 auto; min-height: 0; overflow: hidden;
  --dsw-alias-bg-base: var(--bg);
  --dsw-alias-bg-layer-1: var(--bg);
  --dsw-alias-bg-layer-2: var(--assist);
  --dsw-alias-bg-layer-3: var(--assist);
  --dsw-alias-bg-mask-1: rgba(0, 0, 0, 0.2);
  --dsw-alias-bg-mask-2: rgba(0, 0, 0, 0.28);
  --dsw-alias-bg-module-platform: var(--assist);
  --dsw-alias-border-l1: var(--line);
  --dsw-alias-border-l2: var(--line);
  --dsw-alias-border-l3: var(--muted);
  --dsw-alias-border-selected: var(--brand);
  --dsw-alias-brand-primary: var(--brand);
  --dsw-alias-label-primary: var(--fg);
  --dsw-alias-label-secondary: var(--muted);
  --dsw-alias-label-tertiary: var(--muted);
  --dsw-alias-label-quaternary: var(--muted);
  --dsw-alias-label-on-color: #fff;
  --dsw-alias-card-fill: var(--bg);
  --dsw-alias-card-fill-hover: var(--assist);
  --dsw-alias-interactive-bg-hover: var(--assist);
  --dsw-alias-button-primary-fill: var(--brand);
  --dsw-alias-button-primary-hover: var(--brand);
  --dsw-alias-state-success-primary: #22c55e;
  --dsw-alias-state-success-secondary: #22c55e;
  --dsw-alias-state-warn-primary: #d97706;
  --dsw-alias-state-warn-secondary: #d97706;
  --dsw-alias-state-error-primary: #dc2626;
  --dsw-alias-state-error-secondary: #dc2626;
  --dsw-alias-scrollbar-bg-l: transparent;
  --dsw-alias-scrollbar-hover-l: var(--line);
}
.dshcn-board-wrap .dshc-board-header { padding: 8px 12px; }
.dshcn-board-wrap .dshc-board-columns { gap: 8px; padding: 10px 12px 12px; }
.dshcn-board-wrap .dshc-board-column { flex: 1 1 0; min-width: 0; }

.dshcn-question {
  flex: 0 0 auto; margin: 10px 12px 0; padding: 10px;
  border: 1px solid var(--line); border-radius: 10px; background: var(--assist);
  display: flex; flex-direction: column; gap: 8px; max-height: 46%; overflow-y: auto;
}
.dshcn-question-title { font-size: 12px; font-weight: 650; }
.dshcn-question-item { display: flex; flex-direction: column; gap: 6px; }
.dshcn-question-header { font-size: 11px; color: var(--muted); }
.dshcn-question-text { font-size: 12.5px; line-height: 1.5; }
.dshcn-question-detail { font-size: 11px; color: var(--muted); white-space: pre-wrap; }
.dshcn-question-options { display: flex; flex-direction: column; gap: 4px; }
.dshcn-question-option { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; line-height: 1.45; }
.dshcn-question-option em { display: block; font-style: normal; color: var(--muted); font-size: 10.5px; }
.dshcn-question-custom {
  border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--fg);
  padding: 6px 8px; font-size: 12px; font-family: inherit; outline: none;
}
.dshcn-question-custom:focus { border-color: var(--brand); }
.dshcn-question-actions { display: flex; gap: 8px; justify-content: flex-end; position: sticky; bottom: 0; padding-top: 6px; background: var(--assist); }

.dshcn-transcript {
  display: flex; flex-direction: column; width: 100%; height: 100%;
  background: var(--bg); color: var(--fg);
}
.dshcn-transcript-head {
  flex: 0 0 auto; display: flex; align-items: baseline; gap: 8px;
  padding: 12px 16px; border-bottom: 1px solid var(--line);
  font-size: 13px; font-weight: 650;
}
.dshcn-transcript-id { font-size: 10.5px; font-weight: 500; color: var(--muted); }
.dshcn-transcript-body {
  flex: 1 1 auto; min-height: 0; overflow-y: auto;
  display: flex; flex-direction: column; gap: 8px; padding: 12px 16px;
}

.dshcn-md-table { width: 100%; border-collapse: collapse; margin: 2px 0; font-size: 11.5px; }
.dshcn-md-table th, .dshcn-md-table td { border: 1px solid var(--line); padding: 4px 6px; text-align: left; vertical-align: top; }
.dshcn-md-table th { background: var(--assist); font-weight: 650; }

/* 消息图片：自适应面板宽度、限高、点击灯箱；失败不阻塞其它内容。 */
.dshcn-image {
  display: inline-block; max-width: 100%; margin: 3px 0; padding: 0;
  border: 0; border-radius: 9px; background: transparent; cursor: zoom-in;
  vertical-align: top; overflow: hidden;
}
.dshcn-image:hover, .dshcn-image:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }
.dshcn-image img {
  display: block; max-width: 100%; max-height: 240px; width: auto; height: auto;
  border-radius: 9px; background: #0b0c0e; object-fit: contain;
}
.dshcn-image[data-variant='gallery'] { margin: 0; }
.dshcn-image[data-variant='gallery'] img {
  width: 168px; height: 96px; max-width: 168px; max-height: 96px; object-fit: contain;
}
.dshcn-msg-images { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; max-width: 100%; }
.dshcn-image-loading, .dshcn-image-fail {
  display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  min-width: 120px; min-height: 72px; margin: 4px 0; padding: 10px 12px;
  border: 1px dashed var(--line); border-radius: 9px; background: var(--assist);
  color: var(--muted); font-size: 11px; line-height: 1.4; text-align: center;
}
.dshcn-image-fail { border-color: color-mix(in srgb, var(--muted) 55%, transparent); }
.dshcn-image-fail-alt { max-width: 260px; color: var(--fg); font-size: 11.5px; overflow-wrap: anywhere; }
.dshcn-image-fail-label { color: var(--muted); }
.dshcn-image-spinner {
  width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid var(--line); border-top-color: var(--brand);
  animation: dshcn-image-spin 0.9s linear infinite;
}
@keyframes dshcn-image-spin { to { transform: rotate(360deg); } }

.dshcn-image-lightbox {
  position: fixed; inset: 0; z-index: 2147483000;
  display: flex; align-items: center; justify-content: center;
  background: rgba(4, 6, 10, 0.82); backdrop-filter: blur(3px);
  cursor: zoom-out;
}
.dshcn-image-lightbox-stage {
  display: flex; align-items: center; justify-content: center;
  max-width: 94vw; max-height: 90vh; cursor: default;
}
.dshcn-image-lightbox-stage img {
  display: block; max-width: 94vw; max-height: 90vh; width: auto; height: auto;
  border-radius: 10px; box-shadow: 0 24px 80px rgba(0, 0, 0, 0.55); object-fit: contain;
}
.dshcn-image-lightbox-close {
  position: absolute; top: 14px; right: 16px; width: 34px; height: 34px;
  border: 1px solid rgba(255, 255, 255, 0.28); border-radius: 50%;
  background: rgba(20, 24, 32, 0.72); color: #fff; font-size: 20px; line-height: 1;
  cursor: pointer;
}
.dshcn-image-lightbox-close:hover { background: rgba(40, 48, 62, 0.9); }

.dshcn-todo-fab {
  position: absolute; right: 12px; bottom: 62px; z-index: 15;
  border: 0; border-radius: 999px; padding: 8px 14px;
  background: var(--brand); color: #fff; font-size: 12px; font-weight: 600;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.3); cursor: pointer;
}
.dshc-sheet-body .dshcn-question, .dshc-sheet-body .dshcn-approval, .dshc-sheet-body .dshcn-notice { margin: 0; }
.dshc-sheet-body .dshcn-question { max-height: none; }

.dshcn-settings-layer {
  position: absolute; inset: 0; z-index: 30;
  background: var(--bg); display: flex; flex-direction: column; border-radius: 14px;
}
.dshcn-settings-head {
  flex: 0 0 auto; display: flex; align-items: center; gap: 8px;
  padding: 10px 12px; border-bottom: 1px solid var(--line);
  font-size: 13px; font-weight: 650;
}
.dshcn-settings-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 12px; }

.dshcn-settings-back { width: auto; padding: 0 8px; font-size: 12px; }

.dshcn-typing {
  align-self: flex-start; display: flex; align-items: center; gap: 5px;
  padding: 8px 11px; border-radius: 10px; background: var(--assist);
  color: var(--muted); font-size: 11.5px;
}
.dshcn-typing-dot {
  width: 5px; height: 5px; border-radius: 50%; background: var(--brand);
  animation: dshcn-typing-blink 1.2s ease-in-out infinite;
}
.dshcn-typing-dot:nth-child(2) { animation-delay: 0.15s; }
.dshcn-typing-dot:nth-child(3) { animation-delay: 0.3s; }
@keyframes dshcn-typing-blink {
  0%, 80%, 100% { opacity: 0.25; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-1px); }
}
/* 气泡窗（role=bubble）：336×124，独立透明窗，click-through；内部顶/底锚定。 */
.dshcn-bubble,
.dshcn-quick {
  --dshcn-bubble-bg: rgba(232, 240, 248, 0.92);
  --dshcn-bubble-ink: #15202b;
  --dshcn-bubble-line: rgba(110, 140, 170, 0.35);
  --dshcn-bubble-muted: #5e7286;
  --dshcn-bubble-accent: #4e7fa8;
  --dshcn-bubble-shadow: 0 3px 8px rgba(15, 30, 45, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  --dshcn-quick-error: #b91c1c;
${BOARD_COLOR_CSS_LIGHT}
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  padding: 12px;
  box-sizing: border-box;
  pointer-events: none;
}
/* 球贴屏幕下方时翻成底边锚定：pill 贴窗口底，只向上长 */
.dshcn-bubble[data-anchor="bottom"],
.dshcn-quick[data-anchor="bottom"] { align-items: flex-end; }
.dshcn-bubble[data-side="left"] { justify-content: flex-end; }
.dshcn-bubble[data-side="right"] { justify-content: flex-start; }

.dshcn-bubble-pill {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 312px;
  max-width: 312px;
  min-height: 44px;
  padding: 8px 13px 8px 10px;
  box-sizing: border-box;
  border: 1px solid var(--dshcn-bubble-line);
  border-radius: 15px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0) 46%),
    var(--dshcn-bubble-bg);
  box-shadow: var(--dshcn-bubble-shadow);
  color: var(--dshcn-bubble-ink);
  transition: border-color 240ms ease;
}
.dshcn-bubble-pill[data-tone="working"] { border-color: rgba(190, 215, 240, 0.34); }
.dshcn-bubble-pill[data-tone="success"] {
  --dshcn-bubble-accent: #047857;
  border-color: rgba(4, 120, 87, 0.34);
  animation: dshcn-done-pulse 2.8s ease-in-out infinite;
}
@keyframes dshcn-done-pulse {
  0%, 100% { box-shadow: var(--dshcn-bubble-shadow); }
  50% { box-shadow: var(--dshcn-bubble-shadow), 0 0 0 3px rgba(52, 211, 153, 0.14); }
}
.dshcn-bubble-icon {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--dshcn-bubble-accent);
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.28), rgba(120, 160, 200, 0.15));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}
.dshcn-bubble-pill[data-tone="success"] .dshcn-bubble-icon { background: rgba(4, 120, 87, 0.1); }
/* 离屏测量：nowrap 量文本宽（max-content 不受父宽限制），固定宽度量换行高度。
   不要用 position:fixed + 负 left：WKWebView 的 shrink-to-fit 会给出过窄的宽度。 */
.dshcn-bubble-measure {
  position: absolute;
  left: 0;
  top: 0;
  width: max-content;
  max-width: none;
  visibility: hidden;
  pointer-events: none;
  font-size: 12px;
  font-weight: 650;
  line-height: 16.2px;
  white-space: pre;
}
.dshcn-bubble-measure[data-mode="wrap"] {
  width: auto;
  white-space: normal;
  word-break: break-word;
}

/* 文案容器：高度 = 行数 × 16.2，由脚本按测量结果设置；两层文本叠在同一盒里做切换 */
.dshcn-bubble-copy {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  height: 16.2px;
  overflow: hidden;
}
.dshcn-bubble-text {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  overflow: hidden;
  font-size: 12px;
  font-weight: 650;
  line-height: 16.2px;
  text-align: left;
  white-space: normal;
  word-break: break-word;
}
.dshcn-bubble-check { display: block; width: 14px; height: 14px; }
.dshcn-bubble-tail {
  position: absolute;
  top: 16.5px;
  width: 9px;
  height: 9px;
  background: var(--dshcn-bubble-bg);
  transform: rotate(45deg);
}
/* 底边锚定：箭头改到距底 16.5px（几何中心距底 22px），仍对齐球心 */
.dshcn-bubble[data-anchor="bottom"] .dshcn-bubble-tail {
  top: auto;
  bottom: 16.5px;
}
.dshcn-bubble[data-side="left"] .dshcn-bubble-tail {
  right: -5px;
  border-top: 1px solid var(--dshcn-bubble-line);
  border-right: 1px solid var(--dshcn-bubble-line);
  border-radius: 2px;
}
.dshcn-bubble[data-side="right"] .dshcn-bubble-tail {
  left: -5px;
  border-bottom: 1px solid var(--dshcn-bubble-line);
  border-left: 1px solid var(--dshcn-bubble-line);
  border-radius: 2px;
}
@keyframes dshcn-bubble-in {
  from { opacity: 0; transform: translateX(6px) scale(0.96); }
  to { opacity: 1; transform: none; }
}
@keyframes dshcn-bubble-in-right {
  from { opacity: 0; transform: translateX(-6px) scale(0.96); }
  to { opacity: 1; transform: none; }
}

/* 快捷输入：复用气泡窗，悬停 0.8s 唤起；这一层需要接收鼠标和键盘。 */
.dshcn-quick {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  padding: 12px;
  padding-top: 8px;
  box-sizing: border-box;
  pointer-events: auto;
}
.dshcn-quick[data-anchor="bottom"] {
  align-items: flex-end;
  padding-top: 12px;
  padding-bottom: 8px;
}
.dshcn-quick[data-side="left"] { justify-content: flex-end; }
.dshcn-quick[data-side="right"] { justify-content: flex-start; }
.dshcn-quick-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 312px;
  max-width: 100%;
}
.dshcn-quick-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 312px;
  max-width: 100%;
  height: 52px;
  padding: 0 8px 0 10px;
  box-sizing: border-box;
  border: 1px solid var(--dshcn-bubble-line);
  border-radius: 15px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0) 46%),
    var(--dshcn-bubble-bg);
  box-shadow: var(--dshcn-bubble-shadow);
  color: var(--dshcn-bubble-ink);
}
.dshcn-quick-bar:focus-within { border-color: rgba(190, 225, 255, 0.55); }
.dshcn-quick[data-error="true"] .dshcn-quick-bar { border-color: rgba(255, 93, 93, 0.5); }
.dshcn-quick-mark {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.28), rgba(120, 160, 200, 0.15));
  color: var(--dshcn-bubble-accent);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
  font: 700 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.dshcn-quick-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
}
.dshcn-quick-input {
  width: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--dshcn-bubble-ink);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.3;
}
.dshcn-quick-input:disabled { opacity: 0.7; }
.dshcn-quick-hint {
  min-height: 11px;
  font-size: 9px;
  line-height: 1.2;
  color: var(--dshcn-bubble-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dshcn-quick-hint[data-error="true"] { color: var(--dshcn-quick-error); }
.dshcn-quick-send {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  cursor: pointer;
}
.dshcn-quick-send {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: linear-gradient(145deg, #e6f1ff 0%, #a8c4e0 48%, #5d7894 100%);
  color: #0c1824;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.35),
    inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.dshcn-quick-send:disabled { opacity: 0.35; cursor: default; }
.dshcn-quick-send svg { display: block; width: 14px; height: 14px; }

@media (prefers-color-scheme: dark) {
  .dshcn-bubble,
  .dshcn-quick {
    --dshcn-bubble-bg: rgba(24, 33, 43, 0.9);
    --dshcn-bubble-ink: #eef6ff;
    --dshcn-bubble-line: rgba(185, 215, 245, 0.3);
    --dshcn-bubble-muted: #9fb2c8;
    --dshcn-bubble-accent: #b9e0ff;
    --dshcn-bubble-shadow: 0 3px 8px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.12);
    --dshcn-quick-error: #ff9b9b;
  }
  .dshcn-bubble-pill[data-tone="working"] { border-color: rgba(190, 220, 250, 0.3); }
  .dshcn-bubble-pill[data-tone="success"] {
    --dshcn-bubble-accent: #34d399;
    border-color: rgba(52, 211, 153, 0.34);
    animation: dshcn-done-pulse 2.8s ease-in-out infinite;
  }
  .dshcn-bubble-icon { background: rgba(185, 224, 255, 0.12); }
  .dshcn-bubble-pill[data-tone="success"] .dshcn-bubble-icon { background: rgba(52, 211, 153, 0.13); }
}

@media (prefers-reduced-motion: reduce) {
  .dshcn-ball,
  .dshcn-orb-surface *,
  .dshcn-bubble-pill {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}

/* ---------- 方案 B：同一 bubble 窗的 attention peek / card ---------- */
.dshcn-attn-window {
  ${BOARD_COLOR_CSS_LIGHT}
  --dshcn-attn-inset: 2px;
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  overflow: hidden;
}
.dshcn-attn-peek {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: stretch;
  position: relative;
  padding: 0;
  border: 1px solid rgba(185, 215, 245, 0.28);
  border-radius: 14px;
  background: rgba(24, 33, 43, 0.92);
  color: #eef6ff;
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  cursor: pointer;
  text-align: left;
  font: inherit;
  overflow: hidden;
}
.dshcn-attn-peek[data-readonly="true"] { opacity: 0.86; }
.dshcn-attn-stripe { position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: #f0c674; }
.dshcn-attn-peek[data-kind="question"] .dshcn-attn-stripe { background: #78a9ff; }
.dshcn-attn-peek[data-kind="dispatch"] .dshcn-attn-stripe { background: #c3a6ff; }
.dshcn-attn-peek-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 2px; padding: 8px 8px 7px 16px; overflow-y: auto; scrollbar-width: thin; }
.dshcn-attn-peek-top { display: flex; align-items: center; gap: 6px; font-size: 9.5px; color: #9fb2c8; }
.dshcn-attn-kind { font-weight: 800; letter-spacing: 0.04em; color: #f0c674; }
.dshcn-attn-peek[data-kind="question"] .dshcn-attn-kind { color: #78a9ff; }
.dshcn-attn-peek[data-kind="dispatch"] .dshcn-attn-kind { color: #c3a6ff; }
.dshcn-attn-count { color: #dfeafc; font-weight: 700; }
.dshcn-attn-pos { margin-left: auto; color: #7f92ab; }
.dshcn-attn-unread { width: 6px; height: 6px; border-radius: 50%; background: #7ee2a8; box-shadow: 0 0 8px rgba(126, 226, 168, 0.75); flex: 0 0 auto; }
.dshcn-attn-new { padding: 1px 5px; border-radius: 5px; background: rgba(240, 198, 116, 0.14); border: 1px solid rgba(240, 198, 116, 0.26); color: #f0d59a; font-size: 8.5px; }
.dshcn-attn-peek-context { color: #9fb2c8; font-size: 9.5px; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshcn-attn-peek-title { color: #eef6ff; font-size: 13px; font-weight: 720; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshcn-attn-peek-status { margin-top: auto; display: flex; align-items: center; gap: 5px; min-width: 0; color: #8fa3bd; font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 0 auto; }
.dshcn-attn-peek-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; margin-top: 2px; }
.dshcn-attn-peek-actions .dshcn-attn-btn { padding: 2px 6px; font-size: 9px; border-radius: 5px; }
.dshcn-attn-peek-top, .dshcn-attn-peek-context, .dshcn-attn-peek-title, .dshcn-attn-peek-options, .dshcn-attn-peek-actions, .dshcn-attn-peek-status { flex-shrink: 0; }
.dshcn-attn-peek-options { display: flex; flex-direction: column; gap: 2px; max-height: 58px; overflow-y: auto; flex: 0 0 auto; scrollbar-width: thin; }
.dshcn-attn-peek-option { display: flex; align-items: center; gap: 4px; min-width: 0; text-align: left; border: 1px solid rgba(185, 215, 245, 0.16); background: rgba(255, 255, 255, 0.03); color: #dce8f8; border-radius: 5px; padding: 2px 5px; font: inherit; font-size: 9.5px; cursor: pointer; }
.dshcn-attn-peek-option:hover { border-color: rgba(120, 169, 255, 0.42); }
.dshcn-attn-peek-option[data-selected="true"] { border-color: rgba(120, 169, 255, 0.6); background: rgba(120, 169, 255, 0.14); }
.dshcn-attn-peek-option > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshcn-attn-peek-option .dshcn-attn-choice { width: 9px; height: 9px; margin-top: 0; border-width: 1px; }
.dshcn-attn-peek-error { color: #ffc9c9; overflow: hidden; text-overflow: ellipsis; }
.dshcn-attn-dot { width: 5px; height: 5px; border-radius: 50%; background: #f0c674; box-shadow: 0 0 7px rgba(240, 198, 116, 0.8); flex: 0 0 auto; }
.dshcn-attn-chip { padding: 1px 5px; border-radius: 5px; background: rgba(143, 214, 168, 0.12); border: 1px solid rgba(143, 214, 168, 0.24); color: #8fd6a8; font-size: 9px; }
.dshcn-attn-peek-side { width: 54px; border-left: 1px solid rgba(255, 255, 255, 0.07); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; color: #9fc2ff; font-size: 9px; }
.dshcn-attn-chev { font-size: 14px; line-height: 1; }
.dshcn-attn-peek:hover { border-color: rgba(120, 169, 255, 0.5); }
.dshcn-attn-peek[data-stacked="true"] { height: auto; min-height: 0; cursor: default; flex: 0 0 auto; }
.dshcn-attn-peek[data-stacked="true"]:hover { border-color: rgba(185, 215, 245, 0.28); }
.dshcn-attn-peek-full { white-space: normal; overflow: visible; text-overflow: clip; line-height: 1.35; }
.dshcn-attn-peek-task { color: #8fa3bd; font-size: 9.5px; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshcn-attn-peek-tool { color: #91a5bf; font-size: 9.5px; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshcn-attn-peek-command { margin: 2px 0 0; padding: 5px 6px; max-height: 92px; overflow: auto; resize: none; white-space: pre-wrap; word-break: break-all; border: 1px solid rgba(240, 198, 116, 0.18); border-radius: 6px; background: rgba(0, 0, 0, 0.2); color: #e8dcc4; font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 9px; line-height: 1.4; }
.dshcn-attn-stack {
  width: 100%; min-width: 0; height: 100%; box-sizing: border-box;
  overflow-y: overlay; scrollbar-gutter: auto; scrollbar-width: thin;
  display: flex; flex-direction: column; align-content: flex-start; gap: 6px;
  padding: 0 var(--dshcn-attn-inset);
}
.dshcn-attn-window[data-phase="stack-quick"] { flex-direction: column; align-items: stretch; }
.dshcn-attn-window[data-phase="stack-quick"] .dshcn-attn-stack { flex: 1 1 auto; min-height: 0; height: auto; }
.dshcn-attn-quick-dock {
  --dshcn-bubble-bg: rgba(232, 240, 248, 0.92);
  --dshcn-bubble-ink: #15202b;
  --dshcn-bubble-line: rgba(110, 140, 170, 0.35);
  --dshcn-bubble-muted: #5e7286;
  --dshcn-bubble-accent: #4e7fa8;
  --dshcn-bubble-shadow: 0 3px 8px rgba(15, 30, 45, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  --dshcn-quick-error: #b91c1c;
  flex: 0 0 auto; width: 100%; min-width: 0; padding: 6px var(--dshcn-attn-inset) 0; pointer-events: auto; box-sizing: border-box;
}
@media (prefers-color-scheme: dark) {
  .dshcn-attn-quick-dock {
    --dshcn-bubble-bg: rgba(31, 41, 54, 0.96);
    --dshcn-bubble-ink: #e8f0fa;
    --dshcn-bubble-line: rgba(150, 185, 225, 0.28);
    --dshcn-bubble-muted: #93a5ba;
    --dshcn-bubble-accent: #9fc2ff;
    --dshcn-bubble-shadow: 0 3px 8px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.12);
    --dshcn-quick-error: #ff9f9f;
  }
}
.dshcn-quick-inline { position: static; inset: auto; display: block; width: 100%; min-width: 0; padding: 0; pointer-events: auto; box-sizing: border-box; }
.dshcn-quick-inline .dshcn-quick-stack, .dshcn-quick-inline .dshcn-quick-bar { width: 100%; max-width: 100%; box-sizing: border-box; }
.dshcn-attn-quick-dock .dshcn-quick-bar { height: 48px; }
/* 屏幕装不下“卡片 + dock”时只压缩留白/预览高度，不截断标题和正文；命令区/选项/自定义框仍可内部滚动。 */
.dshcn-attn-b-dispatch { margin: 7px 13px 0; display: flex; flex-direction: column; gap: 5px; }
.dshcn-attn-b-target-line { display: flex; gap: 5px; min-width: 0; align-items: baseline; font-size: 10px; color: #93a5ba; }
.dshcn-attn-b-target-line b { color: #eef4fc; font-weight: 650; overflow-wrap: anywhere; }
.dshcn-attn-b-meta { color: #8fa3bd; font-size: 9px; }
.dshcn-attn-b-candidates { display: flex; flex-direction: column; gap: 3px; max-height: 108px; overflow-y: auto; scrollbar-width: thin; }
.dshcn-attn-b-candidates > span { color: #93a5ba; font-size: 9px; }
.dshcn-attn-b-candidate { display: flex; justify-content: space-between; gap: 6px; text-align: left; border: 1px solid rgba(180,210,240,.16); background: #111a23; color: #dce8f8; border-radius: 7px; padding: 4px 6px; font: inherit; font-size: 9.5px; cursor: pointer; }
.dshcn-attn-b-candidate > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshcn-attn-b-candidate > span:last-child { color: #8fd6a8; flex: 0 0 auto; }
.dshcn-attn-b-candidate:hover { border-color: rgba(120,169,255,.45); }
.dshcn-attn-b-choose { align-self: flex-start; border: 0; background: transparent; color: var(--attn); padding: 0; font: inherit; font-size: 9.5px; cursor: pointer; }
.dshcn-attn-b-timeout { color: #ffd59a; font-size: 9.5px; line-height: 1.35; }
.dshcn-attn-b-picker { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid rgba(180,210,240,.12); padding-top: 5px; }
.dshcn-attn-b-picker label { display: flex; flex-direction: column; gap: 2px; color: #93a5ba; font-size: 8.5px; }
.dshcn-attn-b-picker input, .dshcn-attn-b-picker select { width: 100%; box-sizing: border-box; border: 1px solid rgba(180,210,240,.16); border-radius: 6px; background: #111a23; color: #eef4fc; padding: 4px 6px; font: inherit; font-size: 9.5px; }
.dshcn-attn-b-picker button { align-self: flex-end; }
.dshcn-attn-b-retry { border: 1px solid rgba(180,210,240,.2); border-radius: 6px; background: transparent; color: var(--attn); padding: 2px 6px; font: inherit; font-size: 9px; cursor: pointer; align-self: flex-start; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-dispatch { margin: 5px 10px 0; gap: 4px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-candidates { max-height: 78px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-dispatch { margin: 4px 9px 0; gap: 3px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-candidates { max-height: 62px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-head { padding: 8px 10px 6px 11px; gap: 6px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-icon { width: 22px; height: 22px; border-radius: 7px; font-size: 11px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-context,
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-task { font-size: 9px; line-height: 1.28; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-title { margin: 6px 10px 0; font-size: 12.5px; line-height: 1.35; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-command { margin: 6px 10px 0; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-command pre { max-height: 54px; padding: 5px 7px; font-size: 8.5px; line-height: 1.4; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-options { margin: 6px 10px 0; gap: 4px; max-height: 68px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option { padding: 4px 7px; font-size: 10px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek-custom { margin: 5px 10px 0; min-height: 32px; max-height: 64px; padding: 5px 7px; font-size: 10px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-actions { margin: 7px 10px 0; padding-bottom: 7px; gap: 5px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-btn { padding: 4px 9px; font-size: 10px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-status { margin: 5px 10px 6px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-stack { gap: 6px; }
/* 超紧凑：连紧凑档仍超过实际视口时的最后布局档，只压缩留白/预览，不截断标题。 */
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-head { padding: 6px 9px 5px 10px; gap: 5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-icon { width: 20px; height: 20px; border-radius: 6px; font-size: 10px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-kicker { font-size: 8.5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-step { font-size: 8.5px; }
.dshcn-attn-window[data-compact="true"] .dshcn-attn-b-step { font-size: 8.5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-context,
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-task { font-size: 8.5px; line-height: 1.22; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-title { margin: 5px 9px 0; font-size: 12px; line-height: 1.3; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-command { margin: 5px 9px 0; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-b-command pre { max-height: 38px; padding: 4px 6px; font-size: 8px; line-height: 1.35; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-options { margin: 5px 9px 0; gap: 3px; max-height: 54px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option { padding: 3px 6px; font-size: 9.5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek-custom { margin: 4px 9px 0; min-height: 28px; max-height: 54px; padding: 4px 6px; font-size: 9.5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-actions { margin: 6px 9px 0; padding-bottom: 6px; gap: 4px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-btn { padding: 3px 8px; font-size: 9.5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-status { margin: 4px 9px 5px; }
.dshcn-attn-window[data-ultra="true"] .dshcn-attn-stack { gap: 6px; }
.dshcn-attn-peek[data-stacked="true"] .dshcn-attn-peek-main { overflow: visible; }
.dshcn-attn-peek[data-stacked="true"] .dshcn-attn-peek-option > span:last-child { white-space: normal; overflow: visible; text-overflow: clip; }

.dshcn-attn-card {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgba(185, 215, 245, 0.26);
  border-radius: 16px;
  background: rgba(18, 25, 34, 0.97);
  color: #eef6ff;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  font: inherit;
}
.dshcn-attn-card[data-readonly="true"] { border-color: rgba(240, 198, 116, 0.3); }
.dshcn-attn-head { display: flex; align-items: center; gap: 6px; padding: 11px 12px 8px; flex: 0 0 auto; }
.dshcn-attn-head .dshcn-attn-kind { font-size: 9.5px; padding: 2px 6px; border-radius: 5px; background: rgba(240, 198, 116, 0.12); border: 1px solid rgba(240, 198, 116, 0.24); color: #f0c674; }
.dshcn-attn-card[data-kind="question"] .dshcn-attn-head .dshcn-attn-kind { background: rgba(120, 169, 255, 0.12); border-color: rgba(120, 169, 255, 0.2); color: #78a9ff; }
.dshcn-attn-card[data-kind="dispatch"] .dshcn-attn-head .dshcn-attn-kind { background: rgba(195, 166, 255, 0.12); border-color: rgba(195, 166, 255, 0.2); color: #c3a6ff; }
.dshcn-attn-count { color: #a9bdd7; font-size: 10px; font-weight: 650; }
.dshcn-attn-elapsed { margin-left: auto; color: #71839b; font-size: 9.5px; }
.dshcn-attn-collapse { border: 1px solid rgba(185, 215, 245, 0.24); background: transparent; color: #9fb3cf; border-radius: 6px; padding: 3px 7px; font-size: 9.5px; cursor: pointer; }
.dshcn-attn-collapse:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
.dshcn-attn-context { padding: 0 12px 3px; color: #a9bdd7; font-size: 10px; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 0 auto; }
.dshcn-attn-taskline { padding: 0 12px 7px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); color: #8fa3bd; font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 0 auto; }
.dshcn-attn-banner { margin: 8px 12px 0; padding: 6px 8px; border-radius: 7px; background: rgba(240, 198, 116, 0.08); border: 1px solid rgba(240, 198, 116, 0.22); color: #e7d3a4; font-size: 9.5px; display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.dshcn-attn-banner[data-tone="warn"] { background: rgba(240, 198, 116, 0.08); border-color: rgba(240, 198, 116, 0.24); }
.dshcn-attn-banner span { flex: 1; }
.dshcn-attn-banner button { border: 1px solid #6a5630; background: #2e2616; color: #f0d59a; border-radius: 5px; padding: 2px 6px; font-size: 9px; cursor: pointer; }
.dshcn-attn-body { flex: 1; min-height: 0; overflow: auto; padding: 10px 12px; scrollbar-width: thin; }
.dshcn-attn-title { color: #eef6ff; font-size: 14px; font-weight: 750; line-height: 1.35; }
.dshcn-attn-sub { margin-top: 3px; color: #91a5bf; font-size: 10px; }
.dshcn-attn-kv { margin-top: 9px; border: 1px solid rgba(185, 215, 245, 0.12); border-radius: 8px; overflow: hidden; }
.dshcn-attn-kv > span, .dshcn-attn-kv > b { display: inline-block; padding: 5px 8px; border-bottom: 1px solid rgba(255, 255, 255, 0.05); font-size: 9.5px; vertical-align: top; }
.dshcn-attn-kv > span { width: 52px; color: #71839b; }
.dshcn-attn-kv > b { width: calc(100% - 52px); color: #c9d8ea; font-weight: 550; border-left: 1px solid rgba(255, 255, 255, 0.05); }
.dshcn-attn-hint { margin-top: 9px; color: #7f92ab; font-size: 9.5px; line-height: 1.5; }
.dshcn-attn-error { margin: 0 12px 6px; padding: 6px 8px; border-radius: 7px; background: rgba(240, 138, 138, 0.1); border: 1px solid rgba(240, 138, 138, 0.24); color: #ffc9c9; font-size: 9.5px; flex: 0 0 auto; }
.dshcn-attn-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 5px; padding: 8px 12px; border-top: 1px solid rgba(255, 255, 255, 0.07); flex-wrap: wrap; }
.dshcn-attn-fill { flex: 1; }
.dshcn-attn-btn { border: 1px solid rgba(185, 215, 245, 0.24); background: rgba(255, 255, 255, 0.03); color: #c7d5e8; border-radius: 7px; padding: 4px 8px; font-size: 10px; line-height: 1.25; cursor: pointer; }
.dshcn-attn-btn:hover { background: rgba(255, 255, 255, 0.08); border-color: rgba(185, 215, 245, 0.42); }
.dshcn-attn-btn[data-variant="primary"] { background: #2f5da8; border-color: #4679c9; color: #f2f7ff; font-weight: 650; }
.dshcn-attn-btn[data-variant="danger"] { background: #3a2228; border-color: #5e333c; color: #ffc9c9; }
.dshcn-attn-btn.dshcn-attn-ghost { border-color: transparent; background: transparent; color: #8fa3bd; }
.dshcn-attn-btn[disabled] { opacity: 0.4; cursor: not-allowed; }
.dshcn-attn-queuebar { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 0 12px 9px; color: #71839b; font-size: 9px; }
.dshcn-attn-dots { display: flex; gap: 4px; }
.dshcn-attn-queuebar .dshcn-attn-dot { width: 6px; height: 6px; background: #3a4a60; box-shadow: none; cursor: pointer; border: 0; padding: 0; }
.dshcn-attn-queuebar .dshcn-attn-dot[data-on="true"] { background: #9fc2ff; box-shadow: 0 0 7px rgba(120, 169, 255, 0.6); }
.dshcn-attn-queue-pos { color: #8fa3bd; }
.dshcn-attn-queue-fill { flex: 1; }
.dshcn-attn-queuebar button { border: 1px solid transparent; background: transparent; color: #8fa3bd; border-radius: 5px; padding: 2px 5px; font-size: 9px; cursor: pointer; }
.dshcn-attn-queuebar button:hover { background: rgba(255, 255, 255, 0.06); border-color: rgba(185, 215, 245, 0.2); color: #dce8f8; }
.dshcn-attn-queuebar button[disabled] { opacity: 0.35; cursor: not-allowed; }

.dshcn-attn-progress { display: flex; align-items: center; gap: 4px; margin-bottom: 7px; }
.dshcn-attn-progress i { width: 7px; height: 7px; border-radius: 50%; background: #3a4a60; display: block; }
.dshcn-attn-progress i[data-state="done"] { background: #8fd6a8; }
.dshcn-attn-progress i[data-state="skip"] { background: #7f8a9b; }
.dshcn-attn-progress i[data-state="current"] { background: #78a9ff; box-shadow: 0 0 0 2px rgba(120, 169, 255, 0.3); }
.dshcn-attn-step { color: #8fa3bd; font-size: 9.5px; margin-bottom: 4px; }
.dshcn-attn-qhead { color: #8fa3bd; font-size: 9.5px; margin-bottom: 3px; }
.dshcn-attn-detail { margin-top: 5px; color: #8ea3bd; font-size: 10px; line-height: 1.5; }
.dshcn-attn-options { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; }
.dshcn-attn-option { display: flex; flex-direction: row; gap: 7px; align-items: flex-start; text-align: left; border: 1px solid rgba(185, 215, 245, 0.18); background: rgba(255, 255, 255, 0.03); color: #dce8f8; border-radius: 8px; padding: 6px 8px; font-size: 10.5px; cursor: pointer; }
.dshcn-attn-option:hover { border-color: rgba(120, 169, 255, 0.42); }
.dshcn-attn-option[data-selected="true"] { border-color: rgba(120, 169, 255, 0.6); background: rgba(120, 169, 255, 0.14); }
.dshcn-attn-option[disabled] { opacity: 0.45; cursor: not-allowed; }
.dshcn-attn-option small { color: #8fa3bd; font-size: 9px; }
.dshcn-attn-option-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dshcn-attn-choice { width: 12px; height: 12px; margin-top: 1px; border-radius: 50%; border: 1.5px solid #74869e; background: transparent; flex: 0 0 auto; position: relative; }
.dshcn-attn-choice[data-multi="true"] { border-radius: 3px; }
.dshcn-attn-choice[data-checked="true"] { border-color: #78a9ff; background: #78a9ff; box-shadow: inset 0 0 0 2px #18212b; }
.dshcn-attn-choice[data-multi="true"][data-checked="true"] { box-shadow: inset 0 0 0 2px #18212b; }
.dshcn-attn-custom { width: 100%; min-height: 56px; resize: vertical; margin-top: 8px; border-radius: 8px; border: 1px solid rgba(185, 215, 245, 0.2); background: rgba(0, 0, 0, 0.16); color: #d7e4f5; padding: 6px 8px; font: inherit; font-size: 10.5px; }
.dshcn-attn-custom:focus { outline: none; border-color: #78a9ff; }
.dshcn-attn-qnav { display: flex; gap: 5px; margin-top: 7px; }
.dshcn-attn-qnav button { border: 1px solid rgba(185, 215, 245, 0.2); background: transparent; color: #9fb3cf; border-radius: 6px; padding: 3px 7px; font-size: 9px; cursor: pointer; }
.dshcn-attn-qnav button[disabled] { opacity: 0.35; cursor: not-allowed; }

@media (prefers-color-scheme: dark) {
  .dshcn-attn-window { ${BOARD_COLOR_CSS_DARK} }
}

/* ---------- B · Layered Focus（平铺卡落地） ---------- */
.dshcn-attn-peek { --attn: var(--dshc-col-review, #F2C15C); }
.dshcn-attn-peek[data-kind="question"] { --attn: var(--dshc-col-queued, #74A9FF); }
.dshcn-attn-peek[data-kind="dispatch"] { --attn: #C3A6FF; }
.dshcn-attn-stripe { background: var(--attn); }
.dshcn-attn-kind { color: var(--attn); }
.dshcn-attn-peek[data-style="b"] {
  border-radius: 16px;
  border-color: color-mix(in srgb, var(--attn) 24%, rgba(185, 215, 245, 0.20));
  background: #17212c;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  color: #eef4fc;
  overflow: hidden;
}
.dshcn-attn-peek[data-style="b"] .dshcn-attn-stripe {
  left: 0; right: 0; top: 0; bottom: auto; width: auto; height: 3px;
  background: linear-gradient(90deg, var(--attn), transparent 86%);
}
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-main {
  padding: 0; gap: 0; overflow: visible;
}
.dshcn-attn-b-head {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 11px 12px 9px 13px;
  background: color-mix(in srgb, var(--attn) 7%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--attn) 12%, transparent);
}
.dshcn-attn-b-icon {
  width: 24px; height: 24px; flex: 0 0 auto; display: grid; place-items: center;
  border-radius: 8px; border: 1px solid color-mix(in srgb, var(--attn) 32%, transparent);
  background: color-mix(in srgb, var(--attn) 15%, transparent);
  color: var(--attn); font-size: 12px; font-weight: 850; line-height: 1;
}
.dshcn-attn-b-headtext { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dshcn-attn-b-kicker { color: var(--attn); font-size: 9.5px; font-weight: 780; letter-spacing: .08em; text-transform: uppercase; }
.dshcn-attn-b-kicker-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dshcn-attn-b-progress { display: flex; align-items: center; gap: 5px; min-width: 0; }
.dshcn-attn-b-step { color: #cfdae8; font-size: 9px; font-variant-numeric: tabular-nums; letter-spacing: .02em; }
.dshcn-attn-b-progress .dshcn-attn-progress { margin: 0; }
.dshcn-attn-b-progress .dshcn-attn-progress i { width: 6px; height: 6px; }
.dshcn-attn-b-context { color: #93a5ba; font-size: 10px; line-height: 1.35; white-space: normal; overflow-wrap: anywhere; }
.dshcn-attn-b-task { color: #93a5ba; font-size: 9.5px; line-height: 1.35; white-space: normal; overflow-wrap: anywhere; }
.dshcn-attn-b-time { flex: 0 0 auto; color: #93a5ba; font-size: 9px; font-variant-numeric: tabular-nums; padding-top: 1px; }
.dshcn-attn-b-open {
  flex: 0 0 auto; width: 24px; height: 24px; display: grid; place-items: center;
  padding: 0; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--attn) 30%, transparent);
  background: color-mix(in srgb, var(--attn) 10%, transparent); color: var(--attn);
  font: 700 13px/1 inherit; cursor: pointer;
}
.dshcn-attn-b-open:hover { background: color-mix(in srgb, var(--attn) 20%, transparent); border-color: color-mix(in srgb, var(--attn) 55%, transparent); }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-title { margin: 10px 13px 0; color: #eef4fc; font-size: 13.5px; font-weight: 650; line-height: 1.5; white-space: normal; overflow: visible; text-overflow: clip; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-full { white-space: normal; overflow-wrap: anywhere; }
.dshcn-attn-b-command { margin: 9px 13px 0; border: 1px solid rgba(180, 210, 240, 0.14); border-radius: 10px; background: #0b131c; overflow: hidden; }
.dshcn-attn-b-command-head { display: flex; justify-content: space-between; gap: 8px; padding: 4px 8px; color: #93a5ba; font-size: 8.5px; letter-spacing: .08em; border-bottom: 1px solid rgba(180, 210, 240, 0.14); }
.dshcn-attn-b-command pre { margin: 0; padding: 7px 8px; max-height: 94px; overflow: auto; white-space: pre-wrap; word-break: break-all; color: #cfdae8; font: 9px/1.5 ui-monospace, Menlo, monospace; }
.dshcn-attn-peek-custom {
  width: 100%; min-height: 38px; max-height: 92px; box-sizing: border-box;
  margin: 7px 13px 0; padding: 7px 8px; resize: vertical;
  border: 1px solid rgba(180, 210, 240, 0.16); border-radius: 8px;
  background: #111a23; color: #eef4fc; font: inherit; font-size: 10.5px; line-height: 1.45;
  outline: none; scrollbar-width: thin;
}
.dshcn-attn-peek-custom::placeholder { color: #7f92ab; }
.dshcn-attn-peek-custom:focus { border-color: color-mix(in srgb, var(--attn) 52%, transparent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--attn) 12%, transparent); }
.dshcn-attn-peek-custom:disabled { opacity: .6; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-options { margin: 9px 13px 0; gap: 5px; max-height: 92px; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option { padding: 6px 8px; border-radius: 8px; border-color: rgba(180, 210, 240, 0.16); background: #111a23; color: #eef4fc; font-size: 10.5px; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option[data-selected="true"] { border-color: color-mix(in srgb, var(--attn) 52%, transparent); background: color-mix(in srgb, var(--attn) 10%, #111a23); }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option > span:last-child { white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-actions { margin: 10px 13px 0; padding-bottom: 11px; gap: 6px; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-btn { border-radius: 99px; padding: 5px 11px; font-size: 10.5px; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-btn[data-variant="primary"] { background: var(--attn); border-color: var(--attn); color: #10151b; font-weight: 750; box-shadow: 0 3px 12px color-mix(in srgb, var(--attn) 24%, transparent); }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-btn[data-variant="danger"] { color: color-mix(in srgb, var(--attn) 78%, #eef4fc); border-color: color-mix(in srgb, var(--attn) 30%, transparent); }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-status { margin: 8px 13px 10px; }
.dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-error { overflow: visible; white-space: normal; }
@media (prefers-color-scheme: light) {
  .dshcn-attn-peek[data-style="b"] { background: #ffffff; color: #1a2634; border-color: color-mix(in srgb, var(--attn) 25%, rgba(20,35,55,.10)); box-shadow: 0 10px 28px rgba(25, 45, 70, 0.12); }
  .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-main { color: #1a2634; }
  .dshcn-attn-b-head { background: color-mix(in srgb, var(--attn) 7%, transparent); }
  .dshcn-attn-b-context, .dshcn-attn-b-task, .dshcn-attn-b-time { color: #667a91; }
  .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-title { color: #1a2634; }
  .dshcn-attn-b-command { background: #eef4fa; border-color: rgba(20,35,55,.10); }
  .dshcn-attn-b-command-head { color: #667a91; border-bottom-color: rgba(20,35,55,.10); }
  .dshcn-attn-b-command pre { color: #33475e; }
  .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option { background: #f7fafd; color: #1a2634; border-color: rgba(20,35,55,.12); }
  .dshcn-attn-peek[data-style="b"] .dshcn-attn-peek-option[data-selected="true"] { background: color-mix(in srgb, var(--attn) 9%, #f7fafd); }
  .dshcn-attn-peek-custom { background: #f7fafd; color: #1a2634; border-color: rgba(20,35,55,.12); }
  .dshcn-attn-peek-custom::placeholder { color: #667a91; }
  .dshcn-attn-peek[data-style="b"] .dshcn-attn-btn { color: #1a2634; }
  .dshcn-attn-peek[data-style="b"] .dshcn-attn-btn.dshcn-attn-ghost { color: #667a91; }
}

@media (prefers-reduced-motion: reduce) {
  .dshcn-attn-peek, .dshcn-attn-card { animation: none !important; transition: none !important; }
}
/* 方案 A 玉衡胶囊：3px 色脊 + 数字；0 的列不渲染。
   列名只在胶囊组左侧的单行标签里出现（不进入胶囊），胶囊本体尺寸固定。
   颜色全部走 board-colors.ts 的六色 token（看板卡片/列头同一套）。 */
.dshcn-counts {
  /* 自带的深色玻璃对比底：不依赖壁纸亮度；与输入框同宽 312 / 同左右内边距（10/8），
     内容收缩后靠右对齐（align-self: flex-end），左侧留白。 */
  flex: 0 0 auto; align-self: flex-end; width: max-content; max-width: 312px;
  display: flex; align-items: center; gap: 8px;
  padding: 4px 8px 4px 10px; border-radius: 12px;
  border: 1px solid rgba(190, 220, 250, .28);
  background: rgba(9, 15, 23, .80);
  -webkit-backdrop-filter: blur(14px) saturate(1.15);
  backdrop-filter: blur(14px) saturate(1.15);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08), 0 4px 14px rgba(0, 0, 0, .22);
}
.dshcn-count-head {
  flex: none; width: 56px; min-width: 56px; display: flex; flex-direction: row; align-items: baseline; gap: 4px;
  padding: 0 7px 0 1px; line-height: 1.2; overflow: hidden;
  border-right: 1px solid rgba(200, 225, 250, .18);
}
.dshcn-count-head span {
  min-width: 0; font-size: 9.5px; letter-spacing: .06em; color: #c9d7e8;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dshcn-count-head b {
  flex: none; font-size: 11.5px; font-weight: 800; font-variant-numeric: tabular-nums; color: #f4f9ff;
}
.dshcn-caps {
  flex: 0 1 auto; min-width: 0; display: flex; flex-wrap: wrap; gap: 4px; align-content: center;
}
.dshcn-cap {
  --dshc-col: var(--dshc-col-proposed);
  position: relative; height: 26px; padding: 0 7px 0 6px;
  display: inline-flex; align-items: center; gap: 5px;
  border-radius: 9px; border: 1px solid color-mix(in srgb, var(--dshc-col) 38%, transparent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--dshc-col) 22%, transparent), color-mix(in srgb, var(--dshc-col) 10%, transparent));
  color: #eef6ff; cursor: pointer;
  transition: transform .14s ease, border-color .14s ease, background .14s ease, box-shadow .14s ease;
}
.dshcn-cap::before {
  content: ""; flex: none; width: 3px; height: 13px; border-radius: 2px;
  background: var(--dshc-col);
  box-shadow: 0 0 9px color-mix(in srgb, var(--dshc-col) 70%, transparent);
}
.dshcn-cap b {
  font-size: 11.5px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: .01em;
}
.dshcn-cap:hover,
.dshcn-cap.is-hover {
  transform: translateY(-1px);
  border-color: color-mix(in srgb, var(--dshc-col) 65%, transparent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--dshc-col) 34%, transparent), color-mix(in srgb, var(--dshc-col) 16%, transparent));
  box-shadow: 0 4px 14px color-mix(in srgb, var(--dshc-col) 20%, transparent);
}
.dshcn-cap:active { transform: translateY(0) scale(.97); }
.dshcn-cap:focus-visible { outline: 2px solid color-mix(in srgb, var(--dshc-col) 70%, transparent); outline-offset: 1px; }
.dshcn-cap.is-active { border-color: var(--dshc-col); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dshc-col) 22%, transparent); }
.dshcn-cap.is-loading b { opacity: .25; }
.dshcn-cap.is-loading::after {
  content: ""; position: absolute; left: 50%; top: 50%; width: 11px; height: 11px; margin: -5.5px 0 0 -5.5px;
  border-radius: 50%; border: 1.6px solid color-mix(in srgb, var(--dshc-col) 70%, transparent);
  border-top-color: transparent; animation: dshcn-cap-spin .7s linear infinite;
}
@keyframes dshcn-cap-spin { to { transform: rotate(360deg); } }
.dshcn-cap[data-column="proposed"] { --dshc-col: var(--dshc-col-proposed); }
.dshcn-cap[data-column="queued"] { --dshc-col: var(--dshc-col-queued); }
.dshcn-cap[data-column="running"] { --dshc-col: var(--dshc-col-running); }
.dshcn-cap[data-column="blocked"] { --dshc-col: var(--dshc-col-blocked); }
.dshcn-cap[data-column="review"] { --dshc-col: var(--dshc-col-review); }
.dshcn-cap[data-column="done"] { --dshc-col: var(--dshc-col-done); }
@media (prefers-color-scheme: dark) {
  .dshcn-bubble,
  .dshcn-quick {
${BOARD_COLOR_CSS_DARK}
  }
}
`
