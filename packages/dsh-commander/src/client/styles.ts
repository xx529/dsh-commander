/**
 * Injected style sheet for the Commander Client surface.
 *
 * The plugin cannot edit global CSS, so the sheet is rendered as a local
 * `<style>` element inside the slot entries (React removes it on unmount).
 * Every color comes from a DSH theme alias token (`--dsw-alias-*`), so light
 * and dark themes follow the host automatically; spacing, radii, and motion
 * are fixed values consistent with the host's controls.
 */
import {
  BOARD_COLOR_CSS_DARK,
  BOARD_COLOR_CSS_LIGHT,
  WORKSPACE_CARD_TONE_CSS_DARK,
  WORKSPACE_CARD_TONE_CSS_LIGHT,
  WORKSPACE_COLOR_CSS_DARK,
  WORKSPACE_COLOR_CSS_LIGHT,
} from './board-colors.ts'
import { DSH_UI_STYLES } from './dsh-ui-styles.ts'

export const STYLES = `
.dshc-root { font-family: inherit; color: var(--dsw-alias-label-primary); pointer-events: none; }

/* ---------------------------------------------------------------- ball */
.dshc-ball {
  position: fixed; z-index: 1000; width: 56px; height: 56px; padding: 0; overflow: visible;
  /* The overlay layer (and .dshc-root) is click-through; the ball opts back in. */
  pointer-events: auto;
  display: flex; align-items: center; justify-content: center;
  border: 0; border-radius: 28px; cursor: pointer;
  color: var(--dsw-alias-label-on-color);
  background:
    linear-gradient(155deg, var(--dsw-alias-button-primary-hover) 0%, var(--dsw-alias-brand-primary) 55%, var(--dsw-alias-button-primary-fill) 100%);
  box-shadow:
    0 9px 24px var(--dsw-alias-bg-mask-2),
    inset 0 1px 0 rgba(255, 255, 255, .28),
    inset 0 0 0 1px rgba(255, 255, 255, .08);
  transition: transform .18s cubic-bezier(.4,0,.2,1), filter .18s cubic-bezier(.4,0,.2,1), box-shadow .18s cubic-bezier(.4,0,.2,1);
}
/* 自由拖动：位置由组件按归一化坐标算成 left/top（内联），这里只管手感。 */
.dshc-ball { touch-action: none; cursor: grab; }
/*
 * DSH 桌面端把侧边栏 logo 行 / 会话标题行标成 [data-window-drag]{-webkit-app-region:drag}，
 * 那片区域的指针事件会被 Electron 的窗口拖拽区吞掉。浮窗/面板是覆盖层（不在拖拽区 DOM 内），
 * 必须显式声明 no-drag 才能在上面打洞——否则拖到标题条附近后既点不动也拖不动（2026-11-18 用户反馈）。
 */
.dshc-ball, .dshc-panel { -webkit-app-region: no-drag; app-region: no-drag; }
.dshc-ball[data-dragging='true'] { cursor: grabbing; transition: none; }
.dshc-ball:hover { transform: translateY(-1px) scale(1.035); filter: brightness(1.07); }
.dshc-ball:active { transform: scale(.97); }
.dshc-ball:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 3px; }
.dshc-ball-mark { width: 25px; height: 25px; display: block; overflow: visible; }
.dshc-ball-mark-pole { fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; }
.dshc-ball-mark-flag { fill: currentColor; }
.dshc-ball[data-busy='true']::after {
  content: ""; position: absolute; inset: -5px; border-radius: 50%;
  border: 1px solid var(--dsw-alias-border-selected);
  animation: dshc-ball-ring 1.8s ease-out infinite;
  pointer-events: none;
}
@keyframes dshc-ball-ring {
  0% { transform: scale(.94); opacity: .75; }
  70% { transform: scale(1.18); opacity: 0; }
  100% { opacity: 0; }
}
.dshc-ball-badge {
  position: absolute; top: -2px; right: -2px; min-width: 18px; height: 18px; padding: 0 4px;
  display: flex; align-items: center; justify-content: center; box-sizing: border-box;
  border-radius: 9px; font-size: 10.5px; font-weight: 700; line-height: 1;
  color: #211604;
  background: var(--dsw-alias-state-warn-primary);
  border: 2px solid var(--dsw-alias-bg-base);
  box-shadow: 0 2px 6px var(--dsw-alias-bg-mask-2);
}
.dshc-ball-state {
  position: absolute; right: 4px; bottom: 4px; width: 9px; height: 9px; border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary);
  border: 2px solid var(--dsw-alias-bg-base);
}
.dshc-ball-state[data-tone='offline'], .dshc-ball-state[data-tone='broken'] { background: var(--dsw-alias-state-error-primary); }
.dshc-ball-label {
  position: fixed; z-index: 1000;
  display: flex; flex-direction: column; align-items: flex-start; gap: 1px;
  padding: 6px 9px; border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 10px 26px var(--dsw-alias-bg-mask-2);
  width: max-content; max-width: 260px;
  color: var(--dsw-alias-label-primary); text-align: left; white-space: nowrap;
  pointer-events: none; opacity: 0;
  transition: opacity .16s cubic-bezier(.4,0,.2,1);
}
.dshc-ball-label-title { font-size: 11px; font-weight: 600; line-height: 1.3; }
.dshc-ball-label-sub { font-size: 9.5px; line-height: 1.3; color: var(--dsw-alias-state-warn-primary); }
.dshc-ball:hover + .dshc-ball-label, .dshc-ball:focus-visible + .dshc-ball-label { opacity: 1; }
.dshc-ball-label[data-open='true'] { opacity: 0 !important; }
.dshc-ball[data-status='unbound'] { background: var(--dsw-alias-bg-module-platform); }
.dshc-ball[data-status='broken'] { background: var(--dsw-alias-state-error-primary); }

/* --------------------------------------------------------------- panel */
.dshc-panel {
  position: fixed; z-index: 1000; width: 420px; height: 660px; max-height: calc(100vh - 120px);
  /* Same opt-in as the ball; descendants inherit auto from the panel. */
  pointer-events: auto;
  display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden;
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 18px 48px var(--dsw-alias-bg-mask-2);
  color: var(--dsw-alias-label-primary);
}
.dshc-panel-header {
  display: flex; align-items: center; gap: 8px; padding: 13px 14px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-panel-title { font-size: 15px; font-weight: 600; line-height: 1.2; color: var(--dsw-alias-label-primary); }
.dshc-panel-meta { flex: 1; min-width: 0; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-pill {
  flex: none; padding: 2px 8px; border-radius: 999px; font-size: 11px; line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base);
}
.dshc-pill[data-status='bound'] { color: var(--dsw-alias-state-success-primary); }
.dshc-pill[data-status='broken'] { color: var(--dsw-alias-state-error-primary); }
.dshc-icon-button {
  flex: none; width: 28px; height: 28px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  border: none; border-radius: 8px; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary);
  transition: background .2s cubic-bezier(.4,0,.2,1);
}
.dshc-icon-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-icon-button:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-icon-button:disabled { opacity: .45; cursor: not-allowed; }

.dshc-panel-body {
  flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px;
  display: flex; flex-direction: column; gap: 10px;
  scrollbar-width: thin;
  scrollbar-color: var(--dsh-scrollbar-thumb) transparent;
}
.dshc-panel-body[data-fab='true'] { padding-bottom: 48px; }
.dshc-panel-body::-webkit-scrollbar { width: 8px; }
.dshc-panel-body::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-scrollbar-bg-l1); border-radius: 4px;
}
.dshc-panel-body::-webkit-scrollbar-thumb:hover { background: var(--dsw-alias-scrollbar-hover-l1); }
.dshc-empty { margin: auto 0; padding: 32px 18px; text-align: center; font-size: 12.5px; line-height: 1.7; color: var(--dsw-alias-label-tertiary); }

.dshc-msg { display: flex; flex-direction: column; gap: 3px; }
.dshc-msg[data-role='user'] { align-items: flex-end; }
.dshc-msg[data-role='assistant'] { align-items: flex-start; }
.dshc-msg[data-role='system'] { align-items: center; }
.dshc-msg-author { font-size: 11px; color: var(--dsw-alias-label-tertiary); padding: 0 2px; }
.dshc-bubble {
  max-width: 86%; box-sizing: border-box; padding: 9px 12px; border-radius: 12px;
  font-size: 13px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere;
}
.dshc-msg[data-role='user'] .dshc-bubble {
  color: var(--dsw-alias-label-on-color);
  background: var(--dsw-alias-brand-primary);
  border-bottom-right-radius: 4px;
}
.dshc-msg[data-role='assistant'] .dshc-bubble {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l1);
  border-bottom-left-radius: 4px;
}
.dshc-msg[data-pending='true'] .dshc-bubble { opacity: .6; }
/* assistant 回复走 Markdown：块级排版不需要 pre-wrap，宽表格可横向滚动 */
.dshc-bubble--markdown { white-space: normal; overflow-x: auto; }
.dshc-bubble--markdown > :first-child { margin-top: 0; }
.dshc-bubble--markdown > :last-child { margin-bottom: 0; }
.dshc-msg[data-role='system'] .dshc-bubble {
  max-width: 100%; padding: 2px 4px; font-size: 11px; color: var(--dsw-alias-label-tertiary);
  background: transparent; border: none;
}
.dshc-msg-time { font-size: 10px; color: var(--dsw-alias-label-quaternary); padding: 0 2px; }

.dshc-banner {
  display: flex; align-items: flex-start; gap: 8px; margin: 0 16px 10px; padding: 8px 10px;
  border-radius: 8px; font-size: 12px; line-height: 1.5;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-banner[data-kind='error'] { background: var(--dsw-alias-state-error-secondary); border-color: var(--dsw-alias-state-error-primary); }
.dshc-banner[data-kind='warn'] { background: var(--dsw-alias-state-warning-secondary, var(--dsw-alias-state-error-secondary)); border-color: var(--dsw-alias-state-warning-primary, var(--dsw-alias-state-error-primary)); }
.dshc-banner[data-kind='ok'] { background: var(--dsw-alias-state-success-secondary); border-color: var(--dsw-alias-state-success-primary); }
.dshc-banner-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dshc-banner-actions { display: flex; gap: 6px; flex: none; }

.dshc-composer {
  flex: none; display: flex; flex-direction: column; gap: 6px; padding: 10px 12px 11px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-input {
  width: 100%; box-sizing: border-box; min-height: 40px; max-height: 112px; padding: 10px 12px;
  resize: none; overflow-y: auto; border-radius: 10px; outline: none;
  font-family: inherit; font-size: 13px; line-height: 1.5;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l2);
  transition: border-color .2s cubic-bezier(.4,0,.2,1);
}
.dshc-input::placeholder { color: var(--dsw-alias-label-quaternary); }
.dshc-input:focus { border-color: var(--dsw-alias-border-selected); }
.dshc-input:disabled { opacity: .6; }
.dshc-composer-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--dsw-alias-label-quaternary); }
.dshc-composer-hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-composer-hint[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-composer-hint[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }

/* ------------------------------------------------------------- buttons */
.dshc-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  padding: 5px 12px; border-radius: 8px; font-family: inherit; font-size: 12px; line-height: 1.5;
  border: 1px solid var(--dsw-alias-border-l1); cursor: pointer;
  color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2);
  transition: background .2s cubic-bezier(.4,0,.2,1), border-color .2s cubic-bezier(.4,0,.2,1), color .2s cubic-bezier(.4,0,.2,1);
}
.dshc-button:hover:not(:disabled) { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-button:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-button:disabled { opacity: .45; cursor: not-allowed; }
.dshc-button[data-variant='primary'] {
  color: var(--dsw-alias-label-on-color);
  background: var(--dsw-alias-button-primary-fill);
  border-color: var(--dsw-alias-button-primary-fill);
}
.dshc-button[data-variant='primary']:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.dshc-button[data-variant='secondary'] {
  color: var(--dsw-alias-label-primary);
  background: transparent;
  border-color: var(--dsw-alias-border-l2);
}
.dshc-button[data-variant='secondary']:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-button[data-variant='ghost'] { color: var(--dsw-alias-label-secondary); background: transparent; border-color: transparent; }
.dshc-button[data-variant='danger'] { color: var(--dsw-alias-state-error-primary); background: transparent; border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); }
.dshc-button[data-variant='danger']:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 46%, transparent); }
.dshc-button[data-variant='ghost']:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-button[data-size='sm'] { padding: 2px 8px; font-size: 11px; }

/* ------------------------------------------------------------ settings */
.dshc-settings { display: flex; flex-direction: column; gap: 16px; padding: 2px 2px 28px; font-size: 13px; color: var(--dsw-alias-label-primary); pointer-events: auto; }
.dshc-settings-intro { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.dshc-card {
  display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: 12px;
  background: var(--dsw-alias-card-fill);
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-card-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13.5px; font-weight: 600; }
.dshc-card-desc { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.dshc-kv { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 6px 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
/* Labels are plain spans; long values must never push the value column out of view. */
.dshc-kv > span { min-width: 0; overflow-wrap: anywhere; }
.dshc-board-section .dshc-kv { grid-template-columns: minmax(88px, max-content) minmax(0, 1fr); }
.dshc-kv-value { color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-kv-value[data-muted='true'] { color: var(--dsw-alias-label-tertiary); }
.dshc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.dshc-field { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); min-width: 0; }
.dshc-field-hint { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-field[data-span='2'] { grid-column: 1 / -1; }
.dshc-field-input, .dshc-field-select, .dshc-field-textarea {
  width: 100%; box-sizing: border-box; font-family: inherit; font-size: 12.5px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px; outline: none;
}
.dshc-field-input, .dshc-field-select { height: 30px; padding: 0 10px; }
.dshc-field-select { cursor: pointer; }
.dshc-field-textarea { min-height: 58px; padding: 7px 10px; line-height: 1.5; resize: vertical; }
.dshc-field-input:focus, .dshc-field-select:focus, .dshc-field-textarea:focus { border-color: var(--dsw-alias-border-selected); }
.dshc-field-range { width: 100%; accent-color: var(--dsw-alias-brand-primary); }
.dshc-field-range-row { display: flex; align-items: center; gap: 10px; }
.dshc-field-range-value { flex: none; min-width: 36px; text-align: right; font-size: 12px; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dshc-check { width: 15px; height: 15px; margin: 2px 0 0; accent-color: var(--dsw-alias-brand-primary); }
.dshc-ws-row { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 10px; padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-ws-row:first-child { border-top: none; padding-top: 0; }
.dshc-ws-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dshc-ws-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dshc-ws-name { font-size: 12.5px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.dshc-ws-path { font-family: var(--dsh-font-family-code); font-size: 10.5px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.dshc-row-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.dshc-result { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-result[data-kind='ok'] { color: var(--dsw-alias-state-success-primary); }
.dshc-result[data-kind='error'] { color: var(--dsw-alias-state-error-primary); }
.dshc-note {
  font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary);
  padding: 7px 10px; border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  border-left: 2px solid var(--dsw-alias-state-warn-primary);
}
.dshc-divider { height: 1px; background: var(--dsw-alias-border-l1); }
.dshc-sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
}


/* ------------------------------------------------ dispatch card (M1) */
.dshc-card-dispatch {
  display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 12px;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary); pointer-events: auto;
}
.dshc-card-dispatch[data-expired='true'] { opacity: .65; }
.dshc-dispatch-head { display: flex; align-items: center; gap: 8px; }
.dshc-dispatch-title { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; font-size: 12.5px; font-weight: 600; }
.dshc-dispatch-title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-dispatch-tasktitle { font-size: 13px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-tag {
  flex: none; padding: 1px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 400;
  color: var(--dsw-alias-state-warn-primary);
  border: 1px solid var(--dsw-alias-state-warn-primary);
}
.dshc-dispatch-countdown { flex: none; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-dispatch-target { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; font-size: 12px; font-weight: 500; }
.dshc-dispatch-meta { font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-meter { position: relative; height: 6px; border-radius: 3px; background: var(--dsw-alias-bg-layer-1); }
.dshc-meter-fill { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 3px; background: var(--dsw-alias-brand-primary); }
.dshc-meter-threshold { position: absolute; top: -3px; bottom: -3px; width: 2px; border-radius: 1px; background: var(--dsw-alias-state-warn-primary); }
.dshc-candidates { display: flex; flex-direction: column; gap: 4px; }
.dshc-candidates-details { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 4px; }
.dshc-candidates-details summary {
  display: flex; align-items: center; gap: 4px; cursor: pointer; list-style: none;
  font-size: 11px; color: var(--dsw-alias-label-secondary);
}
.dshc-candidates-details summary::-webkit-details-marker { display: none; }
.dshc-candidates-details summary::after { content: "›"; color: var(--dsw-alias-label-quaternary); font-size: 12px; line-height: 1; }
.dshc-candidates-details[open] summary { margin-bottom: 5px; }
.dshc-candidates-details[open] summary::after { transform: rotate(90deg); }
.dshc-candidate {
  display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto; gap: 8px; align-items: center;
  padding: 4px 7px; border-radius: 6px; font-size: 11.5px; color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-candidate[data-recommended='true'] { border-color: var(--dsw-alias-border-selected); }
.dshc-candidate-name { color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-candidate-mode { color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-candidate-pct { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary); }
.dshc-dispatch-reason { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshc-dispatch-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.dshc-dispatch-custom {
  display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 8px;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-dispatch-waiting { font-size: 11.5px; color: var(--dsw-alias-state-warn-primary); }
.dshc-dispatch-sent {
  display: inline-flex; align-items: center; gap: 6px; width: fit-content; max-width: calc(100% - 28px);
  margin: 0 14px 8px; padding: 4px 8px; border-radius: 6px;
  font-size: 10.5px; line-height: 1.4; color: var(--dsw-alias-state-success-primary);
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}

/* ------------------------------------------------- task strip (M1) */
.dshc-taskbar {
  flex: none; display: flex; flex-direction: column; gap: 6px; padding: 8px 14px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-taskbar-head { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshc-taskbar-counts { display: flex; flex-wrap: wrap; gap: 4px; flex: 1; }
.dshc-chip {
  padding: 1px 7px; border-radius: 999px; font-size: 10.5px;
  color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l2);
}
.dshc-chip[data-status='proposed'], .dshc-chip[data-status='draft'] { color: var(--dshc-col-proposed); }
.dshc-chip[data-status='queued'] { color: var(--dshc-col-running); }
.dshc-chip[data-status='running'] { color: var(--dshc-col-running); }
.dshc-chip[data-status='blocked'] { color: var(--dshc-col-blocked); }
.dshc-chip[data-status='review'] { color: var(--dshc-col-review); }
.dshc-chip[data-status='done'] { color: var(--dshc-col-done); }
.dshc-tasklist { display: flex; flex-direction: column; gap: 4px; }
.dshc-task-row {
  display: flex; align-items: center; gap: 8px; padding: 4px 7px; border-radius: 6px;
  font-size: 11.5px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-task-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.dshc-task-ws { flex: none; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-task-status {
  flex: none; padding: 1px 7px; border-radius: 999px; font-size: 10.5px;
  color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l2);
}
.dshc-task-status[data-status='proposed'], .dshc-task-status[data-status='draft'] { color: var(--dshc-col-proposed); }
.dshc-task-status[data-status='queued'] { color: var(--dshc-col-running); }
.dshc-task-status[data-status='running'] { color: var(--dshc-col-running); }
.dshc-task-status[data-status='blocked'] { color: var(--dshc-col-blocked); }
.dshc-task-status[data-status='review'] { color: var(--dshc-col-review); }
.dshc-task-status[data-status='done'] { color: var(--dshc-col-done); }
.dshc-task-cap { flex: none; font-size: 10px; color: var(--dsw-alias-label-tertiary); }

/* --------------------------------------------- settings: switch/test */
.dshc-switch-row { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-primary); }
.dshc-switch {
  position: relative; flex: none; width: 34px; height: 20px; padding: 0; border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-3);
  cursor: pointer;
}
.dshc-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dshc-switch[aria-checked='true'] .dshc-switch-knob { left: 16px; }
.dshc-switch[aria-disabled='true'] { cursor: not-allowed; opacity: .65; }
.dshc-switch:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; }
.dshc-switch-knob { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 7px; background: var(--dsw-alias-bg-base); transition: left .15s cubic-bezier(.4,0,.2,1); }
.dshc-test-result { display: flex; flex-wrap: wrap; gap: 10px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-test-result[data-kind='ok'] { color: var(--dsw-alias-state-success-primary); }
.dshc-test-result[data-kind='error'] { color: var(--dsw-alias-state-error-primary); }
.dshc-msg-toggle {
  background: none; border: none; padding: 0; cursor: pointer;
  font-family: inherit; font-size: 11px; color: var(--dsw-alias-brand-primary);
}


/* ---------------------------------------- attach session picker (M1R) */
.dshc-session-picker { display: flex; flex-direction: column; gap: 6px; }
.dshc-session-state { font-size: 11px; color: var(--dsw-alias-label-tertiary); display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dshc-session-state[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-session-state[data-tone='muted'] { color: var(--dsw-alias-label-quaternary); }
.dshc-session-state[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.dshc-session-list {
  display: flex; flex-direction: column; gap: 4px; max-height: 168px; overflow-y: auto;
  padding: 2px; border-radius: 8px; pointer-events: auto;
  scrollbar-width: thin; scrollbar-color: var(--dsh-scrollbar-thumb) transparent;
}
.dshc-session-row {
  display: flex; flex-direction: column; gap: 2px; width: 100%; box-sizing: border-box;
  padding: 6px 8px; border-radius: 6px; cursor: pointer; text-align: left;
  font-family: inherit; font-size: 11.5px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l1);
  transition: border-color .2s cubic-bezier(.4,0,.2,1), background .2s cubic-bezier(.4,0,.2,1);
}
.dshc-session-row:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-session-row[data-selected='true'] { border-color: var(--dsw-alias-border-selected); }
.dshc-session-row:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-session-row:disabled { opacity: .55; cursor: not-allowed; }
.dshc-session-title {
  display: flex; align-items: baseline; gap: 6px; min-width: 0;
  font-size: 12px; color: var(--dsw-alias-label-primary);
}
.dshc-session-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-session-shortid { flex: none; font-size: 10px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-session-title[data-unnamed='true'] .dshc-session-name { color: var(--dsw-alias-label-tertiary); font-style: italic; }
.dshc-session-meta { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }


/* ------------------------------------------------- M2 board page */
.dshc-board {
  position: relative; isolation: isolate; display: flex; flex-direction: column; height: 100%; min-height: 0; box-sizing: border-box;
  /* DSH 根元素恒定发布 48px「窗口顶部让位」（macOS），只有主面板入口页需要；右侧栏页签见下方覆盖。 */
  padding-top: var(--dsh-frame-top-clearance, 0px);
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  pointer-events: auto;
  /* 「结论」卡的强调色：DSH 色板里的深蓝，刻意避开证据勾的语义绿/琥珀。 */
  --dshc-conclusion-accent: var(--dsw-static-deepseek-450, #5686fe);
  /* 看板强调色：当前主题的 brand-primary 是近白色，依赖/运行中的蓝要显式取 DSH 静态蓝。 */
  --dshc-board-accent: var(--dsw-static-deepseek-450, #5686fe);
  /* 共享会话高亮：与依赖的蓝/琥珀线区分，悬停时用紫色描边 + 会话号提示解释原因。 */
  --dshc-session-accent: #7c3aed;
  /* 同需求（第 3 段轨）：琥珀，与依赖蓝、会话紫都可区分。 */
  --dshc-requirement-accent: #d99a2b;
  /* 五列语义色：气泡胶囊/看板列头/卡片左边框/状态胶囊共用；queued 沿用运行中色。 */
${BOARD_COLOR_CSS_LIGHT}
}
@media (prefers-color-scheme: dark) {
  .dshc-board {
${BOARD_COLOR_CSS_DARK}
    --dshc-session-accent: #c4b5fd;
    --dshc-requirement-accent: #f0b44c;
  }
}
/*
 * 右侧栏页签（BoardCardEntry 的容器标记）：宿主已把内容放在页签标题栏下方，
 * 再继承主面板的 48px 顶部让位就变成顶部一条空带（2026-12-10 用户反馈）。
 * 该规则比基础规则多一个属性选择器，稳定压过上面的 padding-top。
 */
[data-commander-board-sidebar] .dshc-board { padding-top: 0; }
/* 列头色点 + 计数、卡片左边框都取本列的 --dshc-col。 */
.dshc-board-column[data-column='proposed'] { --dshc-col: var(--dshc-col-proposed); }
.dshc-board-column[data-column='running'] { --dshc-col: var(--dshc-col-running); }
.dshc-board-column[data-column='blocked'] { --dshc-col: var(--dshc-col-blocked); }
.dshc-board-column[data-column='review'] { --dshc-col: var(--dshc-col-review); }
.dshc-board-column[data-column='done'] { --dshc-col: var(--dshc-col-done); }
/* 顶部筛选区：头部行（筛选标题 + 关键词 + 清空/密度/计数）+ 自适应筛选字段网格。
 * 容器查询按看板自身宽度生效（主面板/右侧栏同一套规则），窄屏网格自动 3→2→1 列，
 * 不再靠零散 flex-wrap 产生不等宽控件与错位。 */
.dshc-board-filters {
  flex: none; display: flex; flex-direction: column; gap: 8px;
  padding: 8px 20px; border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  container-type: inline-size; container-name: board-filters;
  font-size: 11px; color: var(--dsw-alias-label-tertiary);
}
.dshc-board-filter-head {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0;
}
.dshc-board-filter-toggle {
  display: inline-flex; align-items: center; gap: 5px; flex: none; box-sizing: border-box;
  height: 24px; padding: 0 8px; border-radius: 6px; font-family: inherit; font-size: 11px;
  font-weight: 600; color: var(--dsw-alias-label-secondary); cursor: pointer;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-board-filter-toggle:hover {
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover);
}
.dshc-board-filter-toggle:focus-visible {
  outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px;
}
.dshc-board-filter-toggle[aria-expanded='true'] { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-selected); }
.dshc-board-filter-toggle > svg { flex: none; }
.dshc-board-filter-chevron { opacity: .7; transition: transform .14s ease; }
.dshc-board-filter-toggle[aria-expanded='true'] .dshc-board-filter-chevron { transform: rotate(180deg); }
.dshc-board-filter-active {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; flex: none;
  width: 60px; height: 16px; padding: 0 5px; border-radius: 999px;
  white-space: nowrap; font-size: 9.5px; font-weight: 600;
  color: var(--dshc-board-accent);
  background: color-mix(in srgb, var(--dshc-board-accent) 13%, transparent);
}
/* 无筛选时徽标不可见但占位：输入关键词后按钮/输入框宽度不跳变。 */
.dshc-board-filter-active[data-empty='true'] { visibility: hidden; }
.dshc-board-filter-active-count { display: none; }
.dshc-board-filter-grid[hidden] { display: none; }
/* 每个筛选项都是「标签在上、控件占满列宽」，保证同一行控件同高、左右边对齐。 */
.dshc-board-filter-item {
  display: flex; flex-direction: column; align-items: stretch; gap: 3px; min-width: 0;
}
.dshc-board-filter-item > span { color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dshc-board-filter-keyword { flex: 1 1 100px; min-width: 70px; }
.dshc-board-filter-select,
.dshc-board-filter-date,
.dshc-board-filter-input {
  width: 100%; height: 24px; min-width: 0; max-width: none; padding: 0 6px; border-radius: 6px;
  font-family: inherit; font-size: 11px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
  outline: none;
}
.dshc-board-filter-date { max-width: none; }
.dshc-board-filter-input { width: 100%; }
.dshc-board-filter-input::placeholder { color: var(--dsw-alias-label-quaternary); }
.dshc-board-filter-input[type='search']::-webkit-search-cancel-button { cursor: pointer; }
/* 工作区多选：触发按钮与下拉同高；浮层绝对定位，不挤压列。 */
.dshc-board-filter-ws { position: relative; display: inline-flex; width: 100%; min-width: 0; }
.dshc-board-filter-ws-trigger {
  display: inline-flex; align-items: center; justify-content: space-between; gap: 5px;
  height: 24px; width: 100%; min-width: 0; max-width: none; padding: 0 6px; border-radius: 6px;
  font-family: inherit; font-size: 11px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
  cursor: pointer; outline: none;
}
.dshc-board-filter-ws-trigger:hover {
  border-color: color-mix(in srgb, var(--dsw-alias-border-selected) 55%, var(--dsw-alias-border-l1));
}
.dshc-board-filter-ws-trigger:focus-visible {
  border-color: var(--dsw-alias-border-selected);
  outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px;
}
.dshc-board-filter-ws-trigger[aria-expanded='true'] { border-color: var(--dsw-alias-border-selected); }
.dshc-board-filter-ws-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-board-filter-ws-trigger svg { flex: none; opacity: .7; }
.dshc-board-filter-ws-popover {
  position: absolute; top: calc(100% + 4px); left: 0; z-index: 30;
  display: flex; flex-direction: column; gap: 1px;
  min-width: 190px; max-width: 260px; max-height: 300px; overflow-y: auto;
  padding: 4px; border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
}
.dshc-board-filter-ws-option {
  display: flex; align-items: center; gap: 6px; min-width: 0;
  padding: 4px 6px; border-radius: 5px; cursor: pointer;
  font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-primary);
}
.dshc-board-filter-ws-option:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-board-filter-ws-option input[type='checkbox'] {
  flex: none; width: 12px; height: 12px; margin: 0; padding: 0;
  accent-color: var(--dsw-alias-border-selected); cursor: pointer;
}
.dshc-board-filter-ws-option input[type='checkbox']:focus-visible {
  outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px;
}
.dshc-board-filter-ws-option > span {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dshc-board-filter-ws-option[data-all='true'] { font-weight: 600; }
.dshc-board-filter-ws-divider {
  display: block; height: 1px; margin: 3px 2px;
  background: var(--dsw-alias-border-l1);
}
.dshc-board-filter-select:focus-visible,
.dshc-board-filter-date:focus-visible,
.dshc-board-filter-input:focus-visible,
.dshc-board-filter-clear:focus-visible { border-color: var(--dsw-alias-border-selected); }
.dshc-board-filter-clear {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; box-sizing: border-box;
  height: 24px; min-width: 64px; padding: 0 9px; border-radius: 6px; font-family: inherit; font-size: 11px;
  white-space: nowrap; color: var(--dsw-alias-label-secondary); background: transparent; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-board-filter-clear-icon { display: none; flex: none; }
.dshc-board-filter-clear:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-board-filter-clear:disabled { opacity: .45; cursor: default; }
/* 展开面板的列可见性条件：已隐藏列时出现的「全部显示」恢复入口。 */
.dshc-board-filter-restore {
  height: 20px; padding: 0 7px; border-radius: 4px; font-family: inherit; font-size: 10.5px;
  cursor: pointer; white-space: nowrap;
  color: var(--dshc-board-accent);
  background: color-mix(in srgb, var(--dshc-board-accent) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--dshc-board-accent) 32%, var(--dsw-alias-border-l1));
}
.dshc-board-filter-restore:hover {
  background: color-mix(in srgb, var(--dshc-board-accent) 18%, transparent);
  border-color: var(--dshc-board-accent);
}
.dshc-board-filter-restore:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
/* 头部右侧操作组（清空/密度）：宽屏贴右，窄屏整组换行。 */
.dshc-board-filter-actions {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0;
  margin-left: auto;
}
/* 列可见性条件：展开面板内整行显示，勾选=显示该列；隐藏列计入「已启用 N 项」。 */
.dshc-board-filter-columns { grid-column: 1 / -1; }
.dshc-board-filter-columns-head { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.dshc-board-filter-columns-head > span { color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dshc-board-filter-columns-list { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
.dshc-board-filter-column-toggle {
  display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 0 7px;
  border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2); font-size: 11px; line-height: 16px;
  color: var(--dsw-alias-label-primary); cursor: pointer; white-space: nowrap;
}
.dshc-board-filter-column-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-board-filter-column-toggle input {
  flex: none; width: 12px; height: 12px; margin: 0; accent-color: var(--dsw-alias-border-selected); cursor: pointer;
}
.dshc-board-filter-column-toggle[data-visible='false'] { color: var(--dsw-alias-label-quaternary); }
/* 筛选字段等宽网格：宽屏 6 列附近，慢慢收窄时由 auto-fit 自动减列；再窄由容器查询切 2 列/1 列。 */
.dshc-board-filter-grid {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 6px 10px; align-items: end; min-width: 0;
}
@container board-filters (max-width: 700px) {
  /* 窄屏：徽标收为数字胶囊、清空收为图标，仍为常驻占位，避免输入后宽度变化。 */
  .dshc-board-filter-active { width: 18px; padding: 0 3px; }
  .dshc-board-filter-active-count { display: inline; }
  .dshc-board-filter-active-label {
    position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
    clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }
  .dshc-board-filter-clear { min-width: 24px; width: 24px; padding: 0; gap: 0; }
  .dshc-board-filter-clear > span { display: none; }
  .dshc-board-filter-clear-icon { display: block; }
}
@container board-filters (max-width: 600px) {
  .dshc-board-filters[data-open='true'] .dshc-board-filter-actions { width: 100%; margin-left: 0; }
}
@container board-filters (max-width: 420px) {
  .dshc-board-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container board-filters (max-width: 240px) {
  .dshc-board-filter-grid { grid-template-columns: minmax(0, 1fr); }
}
/* 卡片密度切换：贴右的分段控件；顶部始终按全局基准高亮。 */
.dshc-board-density {
  display: inline-flex; align-items: center; gap: 2px; flex: none; box-sizing: border-box;
  height: 24px; padding: 1px; margin-left: 0; border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-board-density-option {
  display: inline-flex; align-items: center; gap: 4px; flex: none;
  height: 20px; padding: 0 7px; border: 0; border-radius: 5px; font-family: inherit;
  font-size: 11px; line-height: 20px; color: var(--dsw-alias-label-tertiary);
  background: transparent; cursor: pointer;
  transition: background-color .12s ease, color .12s ease, box-shadow .12s ease;
}
.dshc-board-density-option:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-board-density-option[data-active='true'] {
  color: var(--dsw-alias-label-primary); font-weight: 600;
  background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-base));
  box-shadow: 0 1px 2px rgba(0, 0, 0, .12);
}
.dshc-board-density-option:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-board-density-option svg { display: block; flex: none; opacity: .82; }
.dshc-board-density-option[data-active='true'] svg { opacity: 1; }
.dshc-board-tabs {
  /* v0.5.42：移入筛选行最右侧后压到 24px 行高，与筛选/密度/清空按钮同高（原为 32px 顶部段）。 */
  flex: none; box-sizing: border-box; height: 24px;
  display: flex; gap: 2px; padding: 1px; border-radius: 7px;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-board-tab {
  display: flex; align-items: center; gap: 6px; height: 20px; padding: 0 8px; white-space: nowrap;
  border-radius: 5px; font-family: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
  color: var(--dsw-alias-label-tertiary); background: transparent; border: 1px solid transparent;
  transition: background .14s ease, color .14s ease;
}
.dshc-board-tab:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-board-tab[data-active='true'] {
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l1);
}
.dshc-board-tab:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-board-tab-count {
  min-width: 16px; padding: 0 4px; border-radius: 999px; text-align: center;
  font-size: 9.5px; line-height: 14px; font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary); background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-board-tab[data-active='true'] .dshc-board-tab-count { color: var(--dsw-alias-label-secondary); }
.dshc-board-columns-wrap { position: relative; flex: 1; min-height: 0; display: flex; }
.dshc-board-columns-wrap > .dshc-board-columns { flex: 1; }
.dshc-board-columns {
  flex: 1; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr); gap: 12px;
  padding: 12px 20px 20px; overflow-x: auto; overflow-y: hidden;
}
.dshc-board-columns[data-resizing='true'] { cursor: col-resize; user-select: none; }
.dshc-deps-layer { position: absolute; inset: 0; z-index: 3; pointer-events: none; overflow: hidden; transition: opacity .12s ease; }
.dshc-board[data-motion-active='true'] .dshc-deps-layer { opacity: 0; }
.dshc-dep-edge-casing { fill: none; stroke: var(--dsw-alias-bg-base); stroke-width: 6; opacity: .72; }
.dshc-dep-edge { fill: none; stroke-width: 1.7; }
.dshc-dep-edge[data-state='waiting'] { stroke: var(--dsw-alias-state-warn-primary); stroke-dasharray: 4 3; }
.dshc-dep-edge[data-state='ready'] { stroke: var(--dsw-alias-state-success-primary); stroke-dasharray: 3 3; stroke-width: 1.6; opacity: .8; }
.dshc-dep-label { filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .14)); }
.dshc-dep-label-bg {
  fill: var(--dsw-alias-card-fill, #fff);
  stroke: var(--dsw-alias-border-l2, rgba(0, 0, 0, .16));
  stroke-width: .6; opacity: .98;
}
.dshc-dep-label-text {
  font-size: 9.5px; font-weight: 500; letter-spacing: .1px;
  fill: var(--dsw-alias-label-secondary, #6b7280);
}
.dshc-dep-label[data-mode='report'] .dshc-dep-label-text { fill: var(--dsw-alias-state-success-primary, #57d9a3); }
.dshc-dep-label[data-tier='glyph'] .dshc-dep-label-text { font-size: 10px; }
.dshc-board-column {
  position: relative; min-width: 0; display: flex; flex-direction: column; min-height: 0; border-radius: 12px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
  transition: border-color .18s ease, box-shadow .18s ease;
}
.dshc-board-column[data-focus='true'] {
  border-color: var(--dsw-alias-border-selected);
  box-shadow: 0 0 0 1px var(--dsw-alias-border-selected), 0 0 18px var(--dsw-alias-bg-mask-1);
}
.dshc-board-resizer {
  position: absolute; top: 0; bottom: 0; right: -7px; width: 12px; z-index: 4;
  cursor: col-resize; touch-action: none;
}
.dshc-board-resizer::after {
  content: ''; position: absolute; top: 8px; bottom: 8px; left: 5px; width: 2px;
  border-radius: 2px; background: transparent; transition: background .12s ease;
}
.dshc-board-resizer:hover::after, .dshc-board-resizer:active::after { background: var(--dsw-alias-border-selected); }
.dshc-board-column-head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
/* 列头右侧：计数 + 隐藏按钮同一组；隐藏后整列（含列头）不渲染，宽度让给其他列。 */
.dshc-board-column-head-end { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.dshc-board-column-hide {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 20px; height: 20px; padding: 0; border-radius: 5px; cursor: pointer;
  color: var(--dsw-alias-label-tertiary); background: transparent;
  border: 1px solid transparent; font-family: inherit;
  transition: background .12s ease, color .12s ease, border-color .12s ease;
}
.dshc-board-column-hide:hover {
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover);
  border-color: var(--dsw-alias-border-l1);
}
.dshc-board-column-hide:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-board-column-hide svg { display: block; }
.dshc-board-column-title { font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 6px; }
.dshc-board-column-title::before {
  content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%;
  background: var(--dshc-col, var(--dsw-alias-border-l3));
}
.dshc-board-count {
  font-size: 11px; color: var(--dshc-col, var(--dsw-alias-label-tertiary)); padding: 1px 7px; border-radius: 999px;
  background: color-mix(in srgb, var(--dshc-col, var(--dsw-alias-label-tertiary)) 8%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dshc-col, var(--dsw-alias-border-l1)) 35%, var(--dsw-alias-border-l1));
}
.dshc-board-column-body { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; padding: 8px; display: flex; flex-direction: column; gap: 8px; }
.dshc-board-column-empty { padding: 16px 0; text-align: center; font-size: 11.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-board-card {
  /* 标题 13.5px/600、行高 18px（对齐 v0.5.11 紧凑节奏，v0.5.17 为 15px/650、20.4px）。
     徽标容器复用同一值，保证与标题首行垂直居中。 */
  --dshc-board-title-line: 18px;
  /* A2 三行身份共用一套栅格：icon 列 16px、icon→文本 6px，文本起点恒为 22px；
     右侧状态列固定宽度、右对齐到卡片内容右缘。窄列只收字号/状态列，不折叠三行。 */
  --dshc-board-identity-line: 16px;
  --dshc-board-identity-gap: 2px;
  --dshc-board-identity-icon: 16px;
  --dshc-board-identity-x-gap: 6px;
  /* 工作区 chip：宽度随名称文本自适应（含右内边距），只有超过全板统一上限 196px
     （1440 宽时约等于未读徽标左缘）或「行宽 - 30px」才截断；30px 为未读徽标位。 */
  --dshc-board-ws-chip-max: 196px;
  --dshc-board-ws-chip-reserve: 30px;
  position: relative; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; border-radius: 10px;
  background: var(--dsw-alias-card-fill); border: 1px solid var(--dsw-alias-border-l1);
  container-type: inline-size; container-name: card;
  cursor: pointer; outline: none;
  transition: transform .14s cubic-bezier(.4,0,.2,1), border-color .14s ease, box-shadow .14s ease;
}
/* hover 只做轻微抬升 + 三边提亮：不改背景色相；左缘状态色条由 ::before 单独浮出。 */
.dshc-board-card:hover {
  transform: translateY(-1px);
  border-top-color: var(--dsw-alias-border-l3);
  border-right-color: var(--dsw-alias-border-l3);
  border-bottom-color: var(--dsw-alias-border-l3);
  box-shadow: 0 3px 10px rgba(0, 0, 0, .10);
}
/* 键盘焦点用 2px 强调环，与 hover 的抬升/提亮明确区分。 */
.dshc-board-card:focus-visible {
  outline: 2px solid var(--dsw-alias-border-selected);
  outline-offset: 2px;
}
/* ---------------------------------------------------------------- 卡片移动动效
 * 飞层固定在看板根节点内、列滚动容器外；ghost 用 fixed 定位，避免被列 body 裁剪。
 * 看板根节点 isolation:isolate 把 z-index 收在自己的 stacking context 里。
 */
.dshc-board-flight-layer {
  position: fixed; inset: 0; z-index: 30; pointer-events: none; overflow: hidden;
}
.dshc-board-flight-card,
.dshc-board-exit-card {
  position: fixed; margin: 0 !important; transform-origin: top left;
  pointer-events: none; transition: none !important; will-change: transform;
}
.dshc-board-flight-card {
  background: var(--dsw-alias-card-fill);
  box-shadow:
    0 24px 50px -14px rgba(0, 0, 0, .62),
    0 10px 22px rgba(0, 0, 0, .34),
    0 0 0 1px color-mix(in srgb, var(--dshc-card-status, var(--dsw-alias-border-selected)) 52%, transparent);
}
.dshc-board-exit-card {
  box-shadow: 0 18px 38px -14px rgba(0, 0, 0, .5);
  will-change: transform, opacity;
}
/* 动画期间压制 hover 的 translateY 和 transform transition，避免和 FLIP 叠加。 */
.dshc-board-card[data-motion='true'] { transition: none !important; }
.dshc-board-card[data-motion='true']:hover { transform: none; }
.dshc-board-card[data-motion-sort='true'] {
  z-index: 6;
  box-shadow: 0 12px 28px -10px rgba(0, 0, 0, .45), 0 0 0 1px color-mix(in srgb, var(--dshc-card-status, var(--dsw-alias-border-selected)) 45%, transparent);
}
/* 目标落点：保留卡片占位，用虚线提示落点；内容不可见但高度仍然占位。 */
.dshc-board-card[data-motion-target='true'] {
  pointer-events: none;
  background: color-mix(in srgb, var(--dshc-card-status, var(--dsw-alias-border-l1)) 5%, transparent);
  border-style: dashed;
  border-color: color-mix(in srgb, var(--dshc-card-status, var(--dsw-alias-border-l1)) 38%, var(--dsw-alias-border-l1));
  box-shadow: none;
}
.dshc-board-card[data-motion-target='true'] > * { visibility: hidden; }
.dshc-board-card[data-motion-target='true']::after { display: none; }
/* 批量排队中的目标槽先只留空位，不提前画虚线。 */
.dshc-board-card[data-motion-target='true'][data-motion-target-queued='true'] {
  background: transparent;
  border-color: transparent;
}
.dshc-board-card[data-motion-landing='true'] { animation: dshc-board-card-land 170ms cubic-bezier(.22, 1, .36, 1); }
@keyframes dshc-board-card-land {
  0% { box-shadow: 0 16px 34px -14px rgba(0, 0, 0, .52); }
  100% { box-shadow: 0 1px 2px rgba(0, 0, 0, .24); }
}
.dshc-board-card[data-status='draft'] { --dshc-card-status: var(--dshc-col-proposed); }
.dshc-board-card[data-status='proposed'] { --dshc-card-status: var(--dshc-col-proposed); }
.dshc-board-card[data-status='queued'] { --dshc-card-status: var(--dshc-col-running); }
.dshc-board-card[data-status='running'] { --dshc-card-status: var(--dshc-col-running); }
.dshc-board-card[data-status='blocked'] { --dshc-card-status: var(--dshc-col-blocked); }
.dshc-board-card[data-status='review'] { --dshc-card-status: var(--dshc-col-review); }
.dshc-board-card[data-status='done'] { --dshc-card-status: var(--dshc-col-done); }
.dshc-board-card[data-pending-dispatch='true'] { box-shadow: inset 0 0 0 1px var(--dsw-alias-border-selected); }
/* ---------------------------------------------------------------- 工作区色轨（v0.5.24）
 * 只保留左缘 3px 工作区色轨（绝对定位 ::before，不参与盒模型）：颜色来自
 * board-colors.ts 按 data-workspace-tone 注入的 --dshc-ws-rail，与工作区 chip 同源同槽位，
 * 同一工作区跨状态 / 泳道 / 刷新恒定。未知工作区不渲染色轨（保持原外观）。
 * v0.5.24 按用户要求去掉了 header 的工作区淡底（淡底变量及所有 header ::before），
 * header 恢复 v0.5.22 的中性底色；工作区 chip 保持原位原样。
 */
.dshc-board-card {
  --dshc-ws-rail: transparent;
}
.dshc-board-card::before {
  /* 越过 1px 卡框压在卡外缘，绝对定位，不参与盒模型（卡宽、内边距、换行都不变）。
     v0.5.33：色轨盒必须铺满整张卡并继承卡片圆角，再用 mask 只留左缘 3px。
     原先 3px 宽的盒子配 10px 圆角会被 CSS 钳成 3px 半径，卡角处露出自己的端头；
     铺满后外弧与卡框同一条 10px 圆弧（几何跟随 border-radius，不新增卡片 overflow 裁剪）。 */
  content: ''; position: absolute; inset: -1px 0 -1px -1px;
  border-radius: inherit; background: var(--dshc-ws-rail);
  -webkit-mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px);
  mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px);
  pointer-events: none;
}
/* 动画目标槽不显示色轨（内容已隐藏，只留虚线占位）。 */
.dshc-board-card[data-motion-target='true']::before { display: none; }
/* 顶行（所有状态列统一）：工作区 chip（保留颜色底 + 文件夹 icon + 文本）与右侧角标同行；
   标题单独下一行，不再与角标争抢首行宽度。 */
.dshc-board-card-top {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 3px 6px; min-width: 0; min-height: 24px;
  /* 顶行是独立 flex 容器：chip 用满行内剩余宽度（由 wrapper 约束），不再为角标预留 30px。 */
  --dshc-board-ws-chip-reserve: 0px;
}
.dshc-board-card-top-workspace { flex: 0 1 auto; min-width: 0; max-width: 100%; display: flex; align-items: center; }
/* 角标组是整体：一行放不下时整组换到下一行（右对齐），不再由内部 flex-wrap 把单个角标拆出去。
   4/5 个角标时用确定性网格（2×2 / 3+2）保持行对齐；1–3 个在四档宽度都能单行。 */
.dshc-board-card-top .dshc-board-card-flags {
  flex: 0 1 auto; min-width: 0; max-width: 100%; margin-left: auto;
  flex-wrap: wrap; justify-content: flex-end; align-content: flex-end; gap: 3px; height: auto; min-height: 22px;
}
.dshc-board-card-top .dshc-board-card-flags[data-flag-count='5'] { display: grid; grid-template-columns: repeat(3, auto); justify-content: end; }
/* 标题行：两种密度共用同一套字体。密度按钮已移至指标胶囊行末（紧跟最后一个 chip），
   标题行不再为按钮预留右侧槽位；外来会话卡也共用此容器。 */
.dshc-board-card-head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.dshc-board-card-title {
  flex: 1; min-width: 0; font-size: 13.5px; font-weight: 600; line-height: var(--dshc-board-title-line);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere;
  padding: 0; border: 0; background: none; color: inherit; font-family: inherit; text-align: left; cursor: pointer;
  appearance: none;
}
.dshc-board-card-title:hover { color: var(--dsw-alias-brand-primary); }
/* 关键词命中：只加底色，不换字体/内边距，避免影响标题两行截断与 chip 的 max-content 宽度。 */
.dshc-board-keyword-hit {
  padding: 0; border-radius: 2px; color: inherit;
  background: color-mix(in srgb, var(--dshc-board-accent) 26%, transparent);
}
/* 紧凑卡/旧 ownerTag 仍用：徽标容器高度 = 标题行高。详细卡顶行另有 22px 规格覆盖。 */
.dshc-board-card-flags { display: inline-flex; align-items: center; gap: 4px; flex: none; height: var(--dshc-board-title-line); }
/* A2 三行身份：需求 / 工作区 / 会话各一行；ICON + 文本 + 右侧状态。
   三行共用 16px icon 栅格 + 6px 间距，所以三行 icon 左缘与文本起点（x=22px）对齐；
   文本 flex:1 + ellipsis；右侧状态固定宽度、不 shrink。
   工作区行右侧不渲染状态（工作区是范围，不是 per-card 状态），chip 右界恒停在
   未读徽标左缘（30px 预留）；卡数放进工作区 tooltip，避免 100+ 卡时多一条常驻计数列。 */
.dshc-board-card-identity { display: flex; flex-direction: column; gap: var(--dshc-board-identity-gap); min-width: 0; }
.dshc-board-card-identity-row {
  display: flex; align-items: center; gap: var(--dshc-board-identity-x-gap); min-width: 0;
  height: var(--dshc-board-identity-line);
}
.dshc-board-card-identity-icon {
  flex: none; width: var(--dshc-board-identity-icon); height: var(--dshc-board-identity-icon);
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--dsw-alias-label-quaternary); transition: color .14s ease;
}
.dshc-board-card-identity-icon-svg { width: 13px; height: 13px; flex: none; }
.dshc-board-card-identity-icon[data-icon='workspace'] { color: var(--dshc-ws-fg, var(--dsw-alias-label-tertiary)); opacity: 1; }
/* 工作区胶囊：与裸 icon 行共用同一 icon 栅格 —— 左内边距为 0、边框改画成 inset
   box-shadow（不参与布局），因此胶囊内 icon 左缘 = 裸 icon 左缘，文本起点都是 22px。
   宽度随文本走：width:max-content，短名就是「icon + 文本 + 内边距」那么长；
   上限取「全板统一 196px」与「行宽 - 30px」的较小值，超出才在胶囊内单行省略
   （tooltip 挂在整行上）。上限对所有卡（含未读）一致，未读徽标位因此不会被压到。 */
.dshc-ws-chip {
  flex: 0 1 auto; min-width: 0;
  width: max-content;
  max-width: min(var(--dshc-board-ws-chip-max), calc(100% - var(--dshc-board-ws-chip-reserve)));
  height: var(--dshc-board-identity-line); box-sizing: border-box;
  display: inline-flex; align-items: center; gap: var(--dshc-board-identity-x-gap);
  padding: 0 6px 0 0; border: 0; border-radius: 999px;
  box-shadow: inset 0 0 0 1px var(--dshc-ws-bd, var(--dsw-alias-border-l1));
  background: var(--dshc-ws-bg, var(--dsw-alias-bg-layer-2));
  color: var(--dshc-ws-fg, var(--dsw-alias-label-secondary));
  font-size: 10px; line-height: 14px; white-space: nowrap;
  font-family: inherit; cursor: pointer; text-align: left;
}
.dshc-ws-chip .dshc-board-card-identity-icon { width: var(--dshc-board-identity-icon); height: var(--dshc-board-identity-icon); color: currentColor; opacity: 1; }
.dshc-board-card-identity-text {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 11px; line-height: var(--dshc-board-identity-line); font-weight: 500; color: var(--dsw-alias-label-secondary);
}
.dshc-board-card-identity-text[data-empty='true'] { color: var(--dsw-alias-label-quaternary); opacity: .8; }
.dshc-board-card-identity-text[data-session-title-state='pending'] { color: var(--dsw-alias-label-tertiary); opacity: .78; }
.dshc-ws-chip .dshc-board-card-identity-text { flex: 1 1 auto; color: inherit; font-size: 10px; line-height: var(--dshc-board-identity-line); }
/* 身份行字段点击即筛选：hover 底色 + cursor 提示；激活态用需求/会话/工作区色标出。
   命中区只到「icon + 文本」：与工作区胶囊同一套 max-content 宽度，不再 flex:1 拉满整行；
   行尾空白不命中、hover/选中底色也只覆盖内容。flex-shrink 负责在上限内收窄并让文本省略。 */
.dshc-board-card-field {
  flex: 0 1 auto; min-width: 0;
  width: max-content;
  display: inline-flex; align-items: center; gap: var(--dshc-board-identity-x-gap);
  margin: 0; padding: 0; border: 0; border-radius: 5px;
  font: inherit; color: inherit; background: transparent; text-align: left; cursor: pointer;
  transition: background-color .12s ease;
}
/* 文本用 auto 基准参与 max-content 计算；超长时由按钮收缩，文本单行省略。 */
.dshc-board-card-field .dshc-board-card-identity-text { flex: 1 1 auto; }
.dshc-board-card-field:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-board-card-field:focus-visible { outline: 1px solid var(--dsw-alias-border-selected); outline-offset: 0; }
.dshc-board-card-field[data-filter-active='true'] {
  background: color-mix(in srgb, var(--dshc-filter-accent, var(--dsw-alias-brand-primary)) 16%, transparent);
}
.dshc-board-card-field[data-filter-field='requirement'] { --dshc-filter-accent: var(--dshc-requirement-accent); }
.dshc-board-card-field[data-filter-field='session'] { --dshc-filter-accent: var(--dshc-session-accent); }
.dshc-board-card-field[data-filter-active='true'] .dshc-board-card-identity-icon { color: var(--dshc-filter-accent, var(--dsw-alias-label-primary)); }
.dshc-board-card-field[data-filter-active='true'] .dshc-board-card-identity-text {
  color: var(--dsw-alias-label-primary); font-weight: 600;
}
button.dshc-ws-chip:hover:not(:disabled) {
  box-shadow: inset 0 0 0 1px var(--dshc-ws-bd, var(--dsw-alias-border-l2)), 0 0 0 1px var(--dshc-ws-bd, var(--dsw-alias-border-l2));
}
button.dshc-ws-chip[data-filter-active='true'] {
  box-shadow: inset 0 0 0 1px var(--dshc-ws-fg, var(--dsw-alias-label-primary)), 0 0 0 1px var(--dshc-ws-fg, var(--dsw-alias-label-primary));
}
button.dshc-ws-chip:disabled { cursor: default; }
/* 统一顶行：工作区保留颜色底 + 文件夹 icon + 文本，仅把尺寸对齐 22px 顶行。 */
.dshc-board-card-top .dshc-ws-chip { height: 24px; max-width: 100%; padding: 0 9px 0 7px; gap: 5px; font-size: 10.5px; }
.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-text { font-size: 10.5px; line-height: 22px; }
.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon { width: 16px; height: 16px; }
.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon-svg { width: 13px; height: 13px; }
/* 未读徽标宽 30px：上限已对所有 chip 预留 var(--dshc-board-ws-chip-reserve)，
   未读卡的胶囊右缘自然停在徽标左缘，不再需要未读专属 max-width。 */
.dshc-board-card-identity-count {
  flex: none; margin-left: 4px; font-style: normal; font-size: 9px; color: var(--dshc-session-accent);
  font-variant-numeric: tabular-nums;
}
.dshc-board-card-identity-status {
  /* 属性网格右缘：自动宽度、不参与收缩，由 margin-left:auto 钉回行右缘。 */
  flex: none; margin-left: auto;
  display: inline-flex; align-items: center; justify-content: flex-end;
  font-size: 9.5px; line-height: var(--dshc-board-identity-line); white-space: nowrap; overflow: hidden;
  font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-tertiary);
}
.dshc-board-card-identity-status[data-kind='priority'] {
  height: 16px; padding: 0 5px; border-radius: 4px; line-height: 14px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3.5%, transparent);
}
.dshc-board-card-identity-status[data-kind='priority'][data-priority='low'] { color: var(--dsw-alias-label-quaternary); }
.dshc-board-card-identity-status[data-kind='priority'][data-priority='high'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-board-card-identity-status[data-kind='priority'][data-priority='urgent'] { color: var(--dsw-alias-state-error-primary); }
.dshc-board-card-identity-status[data-kind='round'] { color: var(--dsw-alias-label-tertiary); }
${WORKSPACE_COLOR_CSS_LIGHT}
${WORKSPACE_CARD_TONE_CSS_LIGHT}
@media (prefers-color-scheme: dark) {
  ${WORKSPACE_COLOR_CSS_DARK}
  ${WORKSPACE_CARD_TONE_CSS_DARK}
}
.dshc-board-card-block { font-size: 10.5px; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.dshc-board-badge {
  display: inline-flex; align-items: center; height: 15px; padding: 0 5px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary);
  font-size: 9px; line-height: 13px; white-space: nowrap; flex: none;
}
.dshc-board-badge[data-tone='pending'] { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.dshc-board-badge[data-tone='waiting'] { color: var(--dsw-alias-label-secondary); }
.dshc-board-badge[data-tone='ready'] { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.dshc-board-badge[data-tone='continue'] { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dshc-board-badge[data-tone='queued'] { color: var(--dshc-col-running); border-color: var(--dshc-col-running); }
/* 待验收未读：小角标 + 卡片描边轻提示；不抢待确认/继续派发等动作徽标。 */
.dshc-board-badge[data-tone='unread'] { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
/* 待报：回合已结束、自动进待验收但报告未整理；评审列色 + 淡底，与正常待验收/未读区分。 */
.dshc-board-badge[data-tone='report'] {
  color: var(--dshc-col-review);
  border-color: color-mix(in srgb, var(--dshc-col-review) 62%, transparent);
  background: color-mix(in srgb, var(--dshc-col-review) 14%, transparent);
}
/* 顶行角标：与 22px 工作区 chip 同高，圆角/字号统一；状态 tone 语义仍由各 data-tone 规则提供。 */
/* 顶行右侧角标统一壳：verdict、未读、待确认、继续派发、待报、排队中、owner 共用同一套
   高度/圆角/内边距/字号字重/边框底色强度/icon 尺寸与间距；颜色仍由各自 tone 的 color 提供。 */
.dshc-board-card-top .dshc-board-card-flags > * {
  box-sizing: border-box; height: 22px; padding: 0 7px; border-radius: 6px;
  display: inline-flex; align-items: center; justify-content: center; gap: 3px;
  border: 1px solid color-mix(in srgb, currentColor 34%, transparent);
  background: color-mix(in srgb, currentColor 13%, transparent);
  font-size: 10px; line-height: 1; font-weight: 650; white-space: nowrap; flex: none;
}
.dshc-board-card-top .dshc-board-card-flags svg { width: 10px; height: 10px; }
.dshc-board-card[data-unread='true'] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); }

/* --------------------------------------------------------------------------
 * 非 commander 会话卡（运行中列，方案 A 纯 Client）
 * 与任务卡共用 .dshc-board-card 外形；仅补分类标签 / 元信息行样式。
 * -------------------------------------------------------------------------- */
.dshc-board-badge[data-tone='commander'] {
  color: var(--dsw-alias-label-secondary);
  border-color: color-mix(in srgb, var(--dsw-alias-label-secondary) 40%, var(--dsw-alias-border-l2));
}
.dshc-board-badge[data-tone='user'] {
  color: var(--dsw-alias-brand-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);
}
.dshc-board-badge[data-tone='running'] { color: var(--dshc-col-running); border-color: var(--dshc-col-running); }
.dshc-board-badge[data-tone='recovering'] { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.dshc-board-badge[data-tone='failed'] { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.dshc-foreign-card { gap: 5px; }
.dshc-foreign-card-meta {
  display: flex; align-items: center; gap: 8px; min-width: 0;
  font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-tertiary);
}
.dshc-foreign-card-workspace { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-foreign-card-when { margin-left: auto; flex: none; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-board-filter-check {
  display: inline-flex; align-items: center; gap: 6px; min-height: 24px;
  font-size: 11px; color: var(--dsw-alias-label-primary);
}
.dshc-board-filter-item.dshc-board-filter-show-all > .dshc-board-filter-check { color: var(--dsw-alias-label-primary); }

/* ==========================================================================
 * 待验收卡「结论标签」（C 方案：右上角结论徽章 + 底部关键词，按用户批注落地）
 * - 角标 verdict 由验收计数 / reportPending / reportOutcome 派生（系统算、不替人验收）；
 * - 底部关键词 ≤5 个全部直列（无 +N / 无收起 / 不省略），自然换行；长词在 chip 内折行；
 * - 关键词块在身份区之后、dshc-board-card-foot 的发丝分割线之上。
 * ========================================================================== */
.dshc-concl-verdict {
  flex: none; height: 22px; display: inline-flex; align-items: center; justify-content: center; gap: 3px;
  margin: 0; padding: 0 7px; border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--dshc-concl-tone) 34%, transparent);
  background: color-mix(in srgb, var(--dshc-concl-tone) 13%, transparent);
  color: var(--dshc-concl-tone);
  font-size: 10px; line-height: 1; font-weight: 650; white-space: nowrap; font-family: inherit; cursor: pointer;
  transition: background-color .12s ease, border-color .12s ease;
}
.dshc-concl-verdict:hover { background: color-mix(in srgb, var(--dshc-concl-tone) 20%, transparent); border-color: color-mix(in srgb, var(--dshc-concl-tone) 55%, transparent); }
.dshc-concl-verdict:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-concl-verdict svg { flex: none; width: 10px; height: 10px; }
.dshc-concl-verdict-text { overflow: hidden; text-overflow: ellipsis; }
.dshc-concl-verdict[data-tone='pending'] { border-style: dashed; border-color: color-mix(in srgb, var(--dshc-concl-tone) 58%, transparent); }

/* 关键词块：没有上边线；下面的 .dshc-board-card-foot 保留自己的发丝分割线（关键词在分割线上方）。 */
.dshc-concl-kw { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 5px; min-width: 0; }
/* 第 12 轮：待验收卡的关键词区加外围框（与运行中工具框同规格：圆角 7px / 1px 描边 / 浅底；
   没有额外 margin，沿用卡片 flex gap；仅看板 review 卡加 --board，TaskModal 详情保持无框）。 */
.dshc-concl-kw--board {
  padding: 3px 6px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));
}
.dshc-concl-kw-chip {
  flex: 0 1 auto; min-width: 0; max-width: 100%;
  display: inline-flex; align-items: flex-start;
  margin: 0; padding: 1px 4px 1px 7px; border: 0; border-radius: 5px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4.5%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 10px; font-weight: 500; line-height: 14px; letter-spacing: .008em;
  text-align: left; white-space: normal; overflow-wrap: anywhere;
  cursor: pointer; transition: background-color .12s ease, color .12s ease;
}
.dshc-concl-kw-chip:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8.2%, transparent);
  color: var(--dsw-alias-label-primary);
}
.dshc-concl-kw-chip:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
/* 第 10 轮：5px 圆点 → 按 tone 的内联 SVG ICON（10px；以 10.5px/15px 文字行居中，颜色 = tone token）。
   第 11 轮：icon→text 间距 +2px（2→4px）。为保持总宽/换行不变：padding-left +2、padding-right −2，
   icon 左负 margin 与右 margin 同步 −2/+2 —— icon 起点与文本可用宽度不变，文本起点右移 2px。 */
.dshc-concl-kw-icon { flex: none; width: 9px; height: 9px; margin: 2.5px 3px 0 -4px; color: var(--dshc-concl-tone); }
.dshc-concl-kw-text { min-width: 0; }
/* 第 11 轮：positive 文字也染对应绿色（与 risk 同级 34% 轻染）；neutral 仍中性，warn 24% / risk 34% 不变。 */
.dshc-concl-kw-chip[data-tone='positive'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary)); }
.dshc-concl-kw-chip[data-tone='risk'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary)); }
.dshc-concl-kw-chip[data-tone='warn'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 24%, var(--dsw-alias-label-primary)); }

/* 色调 token：tone 由指挥官落库（positive / neutral / warn / risk）；pending 仅用于待报角标。 */
.dshc-concl-verdict[data-tone='positive'], .dshc-concl-kw-chip[data-tone='positive'] { --dshc-concl-tone: var(--dsw-alias-state-success-primary); }
.dshc-concl-verdict[data-tone='neutral'], .dshc-concl-kw-chip[data-tone='neutral'] { --dshc-concl-tone: var(--dsw-alias-label-tertiary); }
.dshc-concl-verdict[data-tone='warn'], .dshc-concl-kw-chip[data-tone='warn'] { --dshc-concl-tone: var(--dsw-alias-state-warn-primary); }
.dshc-concl-verdict[data-tone='risk'], .dshc-concl-kw-chip[data-tone='risk'] { --dshc-concl-tone: var(--dsw-alias-state-error-primary); }
.dshc-concl-verdict[data-tone='pending'] { --dshc-concl-tone: var(--dsw-alias-state-warn-primary); }

/* 详情（TaskModal）：静态标签；从看板关键词点进来时高亮并滚到「结论关键词」区。 */
.dshc-concl-kw--detail { margin-top: 2px; }
.dshc-concl-kw--detail .dshc-concl-kw-chip { cursor: default; }
.dshc-concl-kw-chip[data-highlight='true'] {
  outline: 2px solid color-mix(in srgb, var(--dshc-concl-tone) 62%, transparent); outline-offset: 1px;
  background: color-mix(in srgb, var(--dshc-concl-tone) 20%, transparent);
  color: var(--dsw-alias-label-primary);
  animation: dshc-concl-pulse 1.1s ease-out 1;
}
.dshc-concl-kw-chip[data-highlight='true'] .dshc-concl-kw-text { color: var(--dsw-alias-label-primary); }
@keyframes dshc-concl-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dshc-concl-tone) 48%, transparent); } 100% { box-shadow: 0 0 0 7px transparent; } }

/* 窄屏 / 触屏：关键词点击高度 ≥24px（桌面保持约 20px 紧凑）。 */
@media (max-width: 700px) {
  .dshc-concl-kw-chip { min-height: 24px; padding-top: 4px; padding-bottom: 4px; align-items: center; }
  .dshc-concl-kw-icon { margin-top: 0; }
  .dshc-concl-verdict { height: 20px; padding: 0 6px 0 5px; font-size: 10px; }
}
@media (any-pointer: coarse) {
  .dshc-concl-kw-chip { min-height: 24px; padding-top: 4px; padding-bottom: 4px; align-items: center; }
  .dshc-concl-kw-icon { margin-top: 0; }
}

/* ---------------------------------------------------------------- 运行中活动（tool call）
 * 默认折叠为一行：脉冲点 + 工具名 + 参数摘要 + 状态 + 时间。
 * 点击展开最近 5 条：容器 height 过渡；新行滑入、旧行 FLIP 下推；hover 只提亮不展开。
 */
.dshc-activity {
  position: relative; display: flex; flex-direction: column; min-width: 0;
  margin-top: 0; border-radius: 7px;
  background: color-mix(in srgb, var(--dshc-col-running, var(--dsw-alias-brand-primary)) 5%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dshc-col-running, var(--dsw-alias-brand-primary)) 18%, var(--dsw-alias-border-l1));
  font-size: 10px; color: var(--dsw-alias-label-secondary);
  transition: background-color .12s ease, border-color .12s ease;
}
/* hover 仅轻微提亮；展开由点击触发。 */
.dshc-activity:hover {
  background: color-mix(in srgb, var(--dshc-col-running, var(--dsw-alias-brand-primary)) 9%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dshc-col-running, var(--dsw-alias-brand-primary)) 30%, var(--dsw-alias-border-l1));
}
.dshc-activity:focus-within { border-color: var(--dsw-alias-border-selected); }
.dshc-activity[data-tone='warn'] {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1));
}
.dshc-activity[data-tone='error'] {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, var(--dsw-alias-border-l1));
}
.dshc-activity-line {
  /* 与卡片身份行同一 icon→文本间距：--dshc-board-identity-x-gap = 6px（.dshc-board-card 定义）。 */
  display: flex; align-items: center; gap: var(--dshc-board-identity-x-gap, 6px);
  min-width: 0; width: 100%;
  height: 22px; margin: 0; padding: 0 7px; box-sizing: border-box;
  border: 0; border-radius: 7px; background: transparent; color: inherit;
  font: inherit; text-align: left; cursor: pointer;
}
.dshc-activity-line:focus-visible { outline: 1px solid var(--dsw-alias-border-selected); outline-offset: -1px; }
.dshc-activity[data-expandable='false'] .dshc-activity-line { cursor: default; }
.dshc-activity-pulse {
  flex: none; width: 6px; height: 6px; border-radius: 50%;
  background: var(--dshc-col-running, var(--dsw-alias-state-success-primary));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dshc-col-running, var(--dsw-alias-state-success-primary)) 18%, transparent);
  animation: dshc-activity-pulse 1.8s ease-in-out infinite;
}
.dshc-activity-pulse[data-tone='success'] { background: var(--dsw-alias-state-success-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent); animation: none; }
.dshc-activity-pulse[data-tone='warn'] { background: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent); }
.dshc-activity-pulse[data-tone='error'] { background: var(--dsw-alias-state-error-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); animation: none; }
.dshc-activity-pulse[data-tone='idle'] { background: var(--dsw-alias-label-quaternary); box-shadow: none; animation: none; }
/* 工具状态 icon：以图形表达成功/失败/进行中，折叠行与展开行同形。 */
.dshc-activity-status-icon {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 10px; height: 10px; color: var(--dsw-alias-label-quaternary);
}
.dshc-activity-status-icon[data-status='running'] { color: var(--dshc-col-running, var(--dsw-alias-brand-primary)); }
.dshc-activity-status-icon[data-status='done'] { color: var(--dsw-alias-state-success-primary); }
.dshc-activity-status-icon[data-status='error'] { color: var(--dsw-alias-state-error-primary); }
.dshc-activity-status-icon[data-status='running'] .dshc-activity-glyph { animation: dshc-activity-spin 1.6s linear infinite; }
@keyframes dshc-activity-spin { to { transform: rotate(360deg); } }
@keyframes dshc-activity-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: .55; transform: scale(.82); }
}
.dshc-activity-name {
  flex: none; max-width: 34%; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px; font-weight: 600; color: var(--dsw-alias-label-primary);
}
.dshc-activity-name[data-kind='phase'] { font-family: inherit; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dshc-activity-detail {
  flex: 1 1 auto; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 9.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-activity-sep { flex: none; color: var(--dsw-alias-label-quaternary); }
.dshc-activity-status { flex: none; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); white-space: nowrap; }
.dshc-activity-status[data-tone='live'] { color: var(--dshc-col-running, var(--dsw-alias-state-success-primary)); }
.dshc-activity-status[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.dshc-activity-status[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-activity-status[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.dshc-activity-time { flex: none; font-size: 9.5px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-activity-count { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-activity-chevron { flex: none; color: var(--dsw-alias-label-quaternary); transition: transform .18s ease; }
.dshc-activity-expand {
  height: 0; overflow: hidden; box-sizing: border-box;
  transition: height 200ms cubic-bezier(.4, 0, .2, 1);
}
.dshc-activity[data-motion='instant'] .dshc-activity-expand { transition: none; }
.dshc-activity-list { list-style: none; margin: 0; padding: 0 4px; }
.dshc-activity-row {
  display: grid; grid-template-columns: 12px minmax(0, auto) minmax(0, 1fr) auto;
  align-items: center; column-gap: var(--dshc-board-identity-x-gap, 6px);
  height: 22px; min-height: 22px; box-sizing: border-box;
  padding: 0 3px; font-size: 9.5px; color: var(--dsw-alias-label-tertiary); min-width: 0;
}
.dshc-activity-row[data-fresh='true'] {
  animation: dshc-activity-row-in 220ms cubic-bezier(.4, 0, .2, 1) both;
}
@keyframes dshc-activity-row-in {
  from { opacity: 0; transform: translateY(-8px) scale(.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.dshc-activity[data-motion='instant'] .dshc-activity-row[data-fresh='true'] { animation: none; }
.dshc-activity-row-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-quaternary); }
.dshc-activity-row[data-status='running'] .dshc-activity-row-icon { color: var(--dshc-col-running, var(--dsw-alias-brand-primary)); }
.dshc-activity-row[data-status='done'] .dshc-activity-row-icon { color: var(--dsw-alias-state-success-primary); }
.dshc-activity-row[data-status='error'] .dshc-activity-row-icon { color: var(--dsw-alias-state-error-primary); }
.dshc-activity-glyph { display: block; }
.dshc-activity-row-name {
  max-width: 78px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  color: var(--dsw-alias-label-secondary);
}
.dshc-activity-row[data-status='running'] .dshc-activity-row-name { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dshc-activity-row-detail { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-quaternary); }
.dshc-activity-row-time { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshc-activity-row[data-status='running'] .dshc-activity-row-time { color: var(--dshc-col-running, var(--dsw-alias-brand-primary)); }
/* 紧凑卡：工作区 chip 让出右侧空间，活动指示单行省略；高度仍为一行。 */
.dshc-activity-compact {
  margin-left: auto; flex: 0 1 auto; min-width: 0; max-width: 54%;
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 9.5px; color: var(--dsw-alias-label-tertiary);
  white-space: nowrap; overflow: hidden;
}
.dshc-activity-compact-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dshc-activity-compact[data-state='stopped'] .dshc-activity-compact-text { color: var(--dsw-alias-state-error-primary); }
.dshc-activity-compact[data-state='disconnected'] .dshc-activity-compact-text { color: var(--dsw-alias-state-warn-primary); }
/* reduced-motion：展开高度与行入场直接跳变。 */
@media (prefers-reduced-motion: reduce) {
  .dshc-activity-expand { transition: none; }
  .dshc-activity-row[data-fresh='true'] { animation: none; }
  .dshc-activity-status-icon[data-status='running'] .dshc-activity-glyph { animation: none; }
  .dshc-activity-chevron { transition: none; }
}
.dshc-activity[data-motion='instant'] .dshc-activity-status-icon[data-status='running'] .dshc-activity-glyph { animation: none; }
.dshc-board-card-foot {
  display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; min-height: 14px; padding-top: 5px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 10px; color: var(--dsw-alias-label-quaternary);
}
.dshc-board-card-run-group {
  display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 5px; min-width: 0;
  flex: 1 1 auto;
}
.dshc-board-card-steps { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-board-card-when { color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; white-space: normal; overflow-wrap: anywhere; }
/* 第 7 轮：待验收卡脚注显示「最后一轮开始 → 结束 · 时长」。文本更长，只在该脚注上允许换行；
   空间不足时能力计数由 footer 的 flex-wrap 换到下一行（右对齐），其它列/运行中卡片的旧脚注不受影响。 */
.dshc-board-card-foot[data-round-time='true'] { flex-wrap: wrap; row-gap: 2px; }
.dshc-board-card-foot[data-round-time='true'] .dshc-board-card-run-group { flex: 1 1 auto; white-space: normal; overflow: visible; }
.dshc-board-card-when[data-round-time='true'] { display: inline; min-width: 0; white-space: normal; overflow-wrap: anywhere; line-height: 14px; }
.dshc-board-card-when[data-round-time='true'] .dshc-board-card-when-part { display: inline-block; white-space: nowrap; }
.dshc-board-card-cap {
  margin-left: auto; flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 4px;
  overflow: hidden; white-space: nowrap; transition: opacity .12s ease;
}
.dshc-board-card:hover .dshc-board-card-cap,
.dshc-board-card:focus-visible .dshc-board-card-cap,
.dshc-board-card:focus-within .dshc-board-card-cap { opacity: 0; }
.dshc-cap-degraded { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }
.dshc-d-capability { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding-top: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dshc-d-capability[data-degraded='true'] { padding: 6px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-state-warn-primary); background: var(--dsw-alias-state-warning-secondary, transparent); }
.dshc-d-capability-hint { color: var(--dsw-alias-label-tertiary); }
/* 操作图标不占常驻高度：以 footer 内容盒为锚点绝对定位（对齐见文件末尾 v0.5.36 规则）；
   hover/focus 时显示并淡出右侧轮次/能力计数（占位不变，卡片高度不跳动）。 */
.dshc-board-card-actions {
  position: absolute; right: 0; top: calc(50% + 4px); transform: translateY(-50%); z-index: 2;
  display: flex; align-items: center; gap: 1px; padding-left: 6px;
  background: linear-gradient(90deg, transparent, var(--dsw-alias-card-fill) 22%);
  opacity: 0; pointer-events: none; transition: opacity .15s cubic-bezier(.4,0,.2,1);
}
.dshc-board-card-icon {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 22px; height: 20px; padding: 0; border: 0; border-radius: 5px;
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.dshc-board-card-icon:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-board-card-icon:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }

/* 详细卡：视图动作（密度）与任务动作之间的细分隔线。 */
.dshc-board-card-action-sep {
  flex: none; width: 1px; height: 12px; margin: 0 2px;
  background: var(--dsw-alias-border-l1);
}

/* 窄卡：不隐藏任何时间/时长/步数/能力；footer 自然换行。只收字号、间距与控件尺寸。 */
@container card (max-width: 208px) {
  .dshc-board-card-title { font-size: 13.5px; }
  .dshc-board-card-identity-row { gap: 5px; }
  .dshc-board-card-identity-text { font-size: 10.5px; }
  .dshc-board-card-top { min-height: 22px; gap: 3px 5px; }
  .dshc-board-card-top .dshc-ws-chip { height: 22px; padding: 0 8px 0 7px; gap: 5px; font-size: 10px; }
  .dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-text { font-size: 10px; line-height: 20px; }
  .dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon { width: 16px; height: 16px; }
  .dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon-svg { width: 12px; height: 12px; }
  .dshc-board-card-top .dshc-board-card-flags { min-height: 20px; gap: 3px; }
  .dshc-board-card-top .dshc-board-card-flags > * { height: 20px; padding: 0 6px; gap: 3px; font-size: 9.5px; }
  .dshc-board-card-top .dshc-board-card-flags svg { width: 9.5px; height: 9.5px; }
  /* v0.5.19：220 宽时 runtime 角标（⏱ 1:50 · 38 步）要与 117px chip 同行，单独收内部 padding/gap/icon；
     9.5px/650 字号与 20px 壳高不变（信息不隐藏、chip 不截断）。 */
  .dshc-board-card-top .dshc-board-card-flags > .dshc-board-card-run-badge { padding: 0 3px; gap: 2px; }
  .dshc-board-card-top .dshc-board-card-flags > .dshc-board-card-run-badge svg { width: 9px; height: 9px; }
  .dshc-concl-kw--board { padding: 3px 6px; }
  .dshc-concl-kw-chip { font-size: 9.5px; line-height: 13px; padding: 1px 4px 1px 7px; }
  .dshc-concl-kw-icon { width: 8.5px; height: 8.5px; margin: 2px 3px 0 -3.5px; }
}
@container card (max-width: 185px) {
  /* 只缩 icon 图形，不缩 16px 栅格：工作区文件夹 icon 仍居中在胶囊内。 */
  .dshc-board-card-identity-icon-svg { width: 12px; height: 12px; }
  .dshc-board-card-title { font-size: 13px; line-height: 1.3; }
  .dshc-board-card-identity-text { font-size: 10px; }
  .dshc-board-card-top .dshc-ws-chip { height: 22px; padding: 0 7px 0 6px; gap: 4px; font-size: 10px; }
  .dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-text { font-size: 10px; line-height: 20px; }
  .dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon { width: 16px; height: 16px; }
  .dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon-svg { width: 12px; height: 12px; }
  .dshc-board-card-top .dshc-board-card-flags { min-height: 20px; }
  .dshc-board-card-top .dshc-board-card-flags > * { height: 20px; padding: 0 6px; font-size: 9.5px; }
  .dshc-board-card-top .dshc-board-card-flags svg { width: 9.5px; height: 9.5px; }
  .dshc-board-card-top .dshc-board-card-flags[data-flag-count='4'] { display: grid; grid-template-columns: repeat(2, auto); justify-content: end; }
  /* v0.5.19：3 个角标（如 owner + verdict + 未读）在 164 宽也单排；避免旧 flex 在 142px 内容宽下 2+1 孤立。 */
  .dshc-board-card-top .dshc-board-card-flags[data-flag-count='3'] { display: grid; grid-template-columns: repeat(3, auto); gap: 2px; justify-content: end; }
  .dshc-round-well { gap: 3px; padding: 1px 3px 1px 5px; }
  .dshc-round-well-label { display: none; }
  .dshc-round-step { width: 20px; height: 20px; }
  .dshc-round-label { height: 20px; padding: 0 4px; font-size: 10.5px; }
  .dshc-round-state { padding: 0 5px; font-size: 9px; }
  .dshc-concl-kw--board { padding: 3px 5px; }
  .dshc-concl-kw-chip { font-size: 9.5px; line-height: 13px; padding: 1px 3px 1px 6px; }
  .dshc-concl-kw-icon { width: 8.5px; height: 8.5px; margin: 2px 3px 0 -4px; }
  .dshc-board-card-icon { width: 20px; height: 20px; }
  .dshc-board-card-icon svg { width: 12px; height: 12px; }
  .dshc-board-card-action-sep { margin: 0 2px; }
}
/* 单卡密度按钮（密度统一）：详细 / 紧凑共用同一 DOM 节点，作为 .dshc-card-metrics
   的最后一个 flex 子项，紧跟最后一个 chip 之后并随 chip 行 flex-wrap 换行。
   26×26 比 20px 的 chip 高，用 ±3px 负外边距保持行高 20px 不变、图标与末 chip 垂直居中对齐。
   视觉 token（圆角 6 / 1px 透明边框 / 14px 双箭头 / hover 底色 / focus 环 / 常态隐藏）保持原样。 */
.dshc-board-card-density-toggle {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  box-sizing: border-box; width: 26px; height: 26px; margin: -3px 0; padding: 0;
  border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
  opacity: 0; pointer-events: none;
  transition: opacity .12s ease, background-color .12s ease, color .12s ease;
}
.dshc-board-card-density-toggle > svg { display: block; width: 14px; height: 14px; flex: none; }
.dshc-board-card:hover .dshc-board-card-density-toggle,
.dshc-board-card:focus-visible .dshc-board-card-density-toggle,
.dshc-board-card:focus-within .dshc-board-card-density-toggle { opacity: 1; pointer-events: auto; }
@media (hover: none) {
  .dshc-board-card-density-toggle { opacity: 1; pointer-events: auto; }
}
.dshc-board-card-density-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-board-card-density-toggle:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }

/* ------------------------------------------------- C 进度徽章：工作会话 Timeline
 * 方案 C（2026-12-21 用户拍板）：闭合态一条可点徽章（Timeline / 微进度条 / 整数 % / 当前阶段）；
 * 浮层在 BoardPage 根层（列滚动容器之外）fixed 定位，364px；Esc/关闭按钮归还焦点。
 * 颜色全部走 DSH 语义令牌，明暗主题自动适配。状态白名单在 Host+Client 双重把关。
 * 进度条：已完成绿色；进行中改用主题品牌蓝（与绿色明显区分）并叠加流光，表达仍在推进；
 * 减动效时只保留静态蓝色。
 */
.dshc-wtl-badge, .dshc-wtl-pop {
  --dshc-wtl-done: var(--dsw-alias-state-success-primary);
  --dshc-wtl-active: var(--dsw-alias-brand-primary);
  --dshc-wtl-blocked: var(--dsw-alias-state-warn-primary);
  --dshc-wtl-paused: var(--dsw-alias-label-secondary);
  --dshc-wtl-track: var(--dsw-alias-bg-layer-2);
}
.dshc-wtl-badge {
  display: flex; flex-direction: column; gap: 2px; width: 100%; min-width: 0; box-sizing: border-box;
  padding: 4px 7px; border: 1px solid color-mix(in srgb, var(--dshc-board-accent) 18%, var(--dsw-alias-border-l1));
  border-radius: 8px; background: color-mix(in srgb, var(--dshc-board-accent) 5%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary); text-align: left; font-family: inherit; cursor: pointer;
  transition: background-color .12s ease, border-color .12s ease;
}
.dshc-wtl-badge:hover { background: color-mix(in srgb, var(--dshc-board-accent) 9%, var(--dsw-alias-bg-layer-1)); border-color: color-mix(in srgb, var(--dshc-board-accent) 38%, var(--dsw-alias-border-l1)); }
.dshc-wtl-badge:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; }
.dshc-wtl-badge[aria-expanded='true'] { border-color: var(--dshc-wtl-active); background: color-mix(in srgb, var(--dshc-wtl-active) 10%, var(--dsw-alias-bg-layer-1)); }
.dshc-wtl-top { display: flex; align-items: center; gap: 6px; width: 100%; min-width: 0; height: 16px; }
.dshc-wtl-brand { display: inline-flex; align-items: center; gap: 4px; flex: none; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 16px; font-weight: 600; letter-spacing: .01em; white-space: nowrap; }
.dshc-wtl-brand-word { overflow: hidden; text-overflow: ellipsis; }
.dshc-wtl-icon { flex: none; color: var(--dshc-wtl-active); }
.dshc-wtl-bar {
  display: flex; position: relative; flex: 1 1 0; width: auto; min-width: 24px; height: 4px;
  overflow: hidden; border-radius: 99px; background: var(--dshc-wtl-track);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l1);
}
.dshc-wtl-top .dshc-wtl-bar { height: 3px; box-shadow: none; }
.dshc-wtl-bar[data-size='lg'] { flex: none; height: 7px; margin-top: 8px; }
.dshc-wtl-seg { display: block; flex: none; height: 100%; min-width: 0; }
.dshc-wtl-seg[data-part='done'] { background: var(--dshc-wtl-done); }
.dshc-wtl-seg[data-part='active'] {
  position: relative; overflow: hidden; background: var(--dshc-wtl-active);
  /* 1px 轨道色分隔线，让已完成 / 进行中交界更清晰（不占布局宽度）。 */
  box-shadow: inset 1px 0 0 var(--dshc-wtl-track);
}
.dshc-wtl-seg[data-part='active']::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(105deg, transparent 15%, color-mix(in srgb, var(--dsw-alias-label-on-color) 62%, transparent) 50%, transparent 85%);
  transform: translateX(-100%);
  animation: dshc-wtl-active-flow 1.6s ease-in-out infinite;
}
@keyframes dshc-wtl-active-flow {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}
.dshc-wtl-seg[data-part='pending'] { background: transparent; }
.dshc-wtl-seg[data-part='blocked'] { background: repeating-linear-gradient(135deg, var(--dshc-wtl-blocked) 0 3px, color-mix(in srgb, var(--dshc-wtl-blocked) 30%, var(--dshc-wtl-track)) 3px 6px); }
.dshc-wtl-pct { display: inline-flex; align-items: baseline; justify-content: flex-end; flex: none; min-width: 32px; color: var(--dsw-alias-label-primary); font-size: 12.5px; line-height: 16px; font-variant-numeric: tabular-nums; letter-spacing: -.02em; white-space: nowrap; }
.dshc-wtl-pct strong { display: inline-block; flex: none; width: 3ch; text-align: right; font-weight: 650; }
.dshc-wtl-pct span { margin-left: 1px; font-size: .82em; font-weight: 600; color: var(--dsw-alias-label-tertiary); letter-spacing: 0; }
.dshc-wtl-chevron { flex: none; color: var(--dsw-alias-label-tertiary); transition: transform .16s ease; }
.dshc-wtl-badge[aria-expanded='true'] .dshc-wtl-chevron { transform: rotate(180deg); }
.dshc-wtl-focus { display: flex; align-items: center; gap: 5px; min-width: 0; height: 16px; }
.dshc-wtl-focus-mark { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 12px; height: 12px; color: var(--dshc-wtl-active); }
.dshc-wtl-focus[data-status='blocked'] .dshc-wtl-focus-mark { color: var(--dshc-wtl-blocked); }
.dshc-wtl-focus[data-status='paused'] .dshc-wtl-focus-mark { color: var(--dshc-wtl-paused); }
.dshc-wtl-focus[data-status='done'] .dshc-wtl-focus-mark { color: var(--dshc-wtl-done); }
.dshc-wtl-focus[data-status='pending'] .dshc-wtl-focus-mark { color: var(--dsw-alias-label-tertiary); }
.dshc-wtl-focus-prefix { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; line-height: 16px; white-space: nowrap; }
.dshc-wtl-focus[data-status='blocked'] .dshc-wtl-focus-prefix { color: var(--dshc-wtl-blocked); }
.dshc-wtl-focus[data-status='paused'] .dshc-wtl-focus-prefix { color: var(--dshc-wtl-paused); }
.dshc-wtl-focus-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); font-size: 11px; line-height: 16px; font-weight: 550; }
.dshc-wtl-focus[data-status='done'] .dshc-wtl-focus-title { color: var(--dsw-alias-label-secondary); font-weight: 500; }
.dshc-wtl-focus-more { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; font-variant-numeric: tabular-nums; }
.dshc-wtl-dot { display: block; flex: none; width: 6px; height: 6px; border-radius: 50%; border: 1.25px solid currentColor; }
.dshc-wtl-focus[data-status='active'] .dshc-wtl-dot,
.dshc-wtl-stage[data-status='active'] .dshc-wtl-dot { background: currentColor; box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 18%, transparent); }
.dshc-wtl-warn { display: block; width: 0; height: 0; border-left: 3.2px solid transparent; border-right: 3.2px solid transparent; border-bottom: 5.8px solid currentColor; }
.dshc-wtl-pause { display: block; width: 6px; height: 4px; border-radius: 1px; background: currentColor; }
.dshc-wtl-check { display: block; flex: none; }

/* 浮层：固定定位在 BoardPage 根节点下（不在列 overflow 容器内）。 */
.dshc-wtl-pop {
  --dshc-wtl-arrow-x: 24px;
  position: fixed; z-index: 35; box-sizing: border-box; width: 364px; max-width: calc(100vw - 24px);
  padding: 13px 14px 0; border-radius: 12px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-primary);
  box-shadow: 0 24px 64px rgba(0, 0, 0, .24), 0 3px 10px rgba(0, 0, 0, .10);
  visibility: hidden; opacity: 0; transform: translateY(-3px) scale(.992); transform-origin: top left;
}
.dshc-wtl-pop[data-ready='true'] { visibility: visible; opacity: 1; transform: none; animation: dshc-wtl-pop-in 150ms cubic-bezier(.2, .8, .2, 1); }
@keyframes dshc-wtl-pop-in { from { opacity: 0; transform: translateY(-3px) scale(.992); } to { opacity: 1; transform: none; } }
.dshc-wtl-pop::before {
  content: ''; position: absolute; top: -6px; left: var(--dshc-wtl-arrow-x); width: 10px; height: 10px;
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2));
  border-left: 1px solid var(--dsw-alias-border-l2); border-top: 1px solid var(--dsw-alias-border-l2);
  transform: rotate(45deg);
}
.dshc-wtl-pop[data-placement='top']::before {
  top: auto; bottom: -6px; border-left: 0; border-top: 0;
  border-right: 1px solid var(--dsw-alias-border-l2); border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.dshc-wtl-pop-head { display: flex; align-items: center; min-width: 0; }
.dshc-wtl-pop-head .dshc-wtl-brand { color: var(--dsw-alias-label-primary); font-size: 11px; }
.dshc-wtl-pop-close {
  display: inline-flex; align-items: center; justify-content: center; margin-left: auto;
  width: 23px; height: 23px; padding: 0; border: 0; border-radius: 5px;
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.dshc-wtl-pop-close:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-wtl-pop-close:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-wtl-plan { display: flex; align-items: baseline; gap: 6px; min-width: 0; margin-top: 3px; }
.dshc-wtl-plan-label { flex: none; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-wtl-plan-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 550; }
.dshc-wtl-overview { display: flex; align-items: flex-end; gap: 10px; margin-top: 9px; }
.dshc-wtl-score { display: inline-flex; align-items: baseline; flex: none; color: var(--dsw-alias-label-primary); font-size: 30px; line-height: 32px; font-weight: 650; letter-spacing: -.045em; font-variant-numeric: tabular-nums; }
.dshc-wtl-score span { margin-left: 2px; color: var(--dsw-alias-label-tertiary); font-size: 13px; font-weight: 600; letter-spacing: 0; }
.dshc-wtl-overview-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; min-width: 0; margin-left: auto; padding-bottom: 2px; }
.dshc-wtl-overview-meta strong { color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 550; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshc-wtl-overview-meta span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-wtl-legend { display: grid; grid-template-columns: 1fr 1fr; column-gap: 14px; row-gap: 4px; margin-top: 8px; }
.dshc-wtl-legend-item { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; line-height: 14px; }
.dshc-wtl-legend-item i { display: block; flex: none; width: 6px; height: 6px; border-radius: 2px; background: var(--dsw-alias-label-tertiary); }
.dshc-wtl-legend-item[data-part='done'] i { background: var(--dshc-wtl-done); }
.dshc-wtl-legend-item[data-part='active'] i { background: var(--dshc-wtl-active); }
.dshc-wtl-legend-item[data-part='pending'] i { background: var(--dshc-wtl-track); box-shadow: inset 0 0 0 1px var(--dsw-alias-label-tertiary); }
.dshc-wtl-legend-item[data-part='blocked'] i { background: repeating-linear-gradient(135deg, var(--dshc-wtl-blocked) 0 2px, color-mix(in srgb, var(--dshc-wtl-blocked) 28%, var(--dshc-wtl-track)) 2px 4px); }
.dshc-wtl-legend-item[data-zero='true'] { opacity: .55; }
.dshc-wtl-legend-item b { margin-left: auto; color: var(--dsw-alias-label-secondary); font-weight: 600; font-variant-numeric: tabular-nums; }
.dshc-wtl-rule { height: 1px; margin: 10px -14px 0; background: var(--dsw-alias-border-l1); }
.dshc-wtl-section { padding: 9px 0 5px; }
.dshc-wtl-section-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 5px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; letter-spacing: .05em; }
.dshc-wtl-section-title strong { color: var(--dsw-alias-label-quaternary); font-weight: 500; letter-spacing: 0; }
.dshc-wtl-stages {
  list-style: none; margin: 0; padding: 0 2px 0 0; display: flex; flex-direction: column; min-width: 0;
  max-height: clamp(120px, 36vh, 320px); overflow-y: auto; scrollbar-width: thin;
}
.dshc-wtl-stage {
  --dshc-wtl-depth: 0;
  display: grid; grid-template-columns: 13px minmax(0, 1fr); column-gap: 7px; min-width: 0;
  padding: 3px 0 3px calc(var(--dshc-wtl-depth) * 12px);
}
.dshc-wtl-marker { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 13px; height: 17px; color: var(--dsw-alias-label-tertiary); }
.dshc-wtl-stage[data-status='done'] .dshc-wtl-marker { color: var(--dshc-wtl-done); }
.dshc-wtl-stage[data-status='active'] .dshc-wtl-marker { color: var(--dshc-wtl-active); }
.dshc-wtl-stage[data-status='blocked'] .dshc-wtl-marker { color: var(--dshc-wtl-blocked); }
.dshc-wtl-stage[data-status='paused'] .dshc-wtl-marker { color: var(--dshc-wtl-paused); }
.dshc-wtl-stage-body { min-width: 0; }
.dshc-wtl-stage-title-row { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.dshc-wtl-stage-title { flex: 1 1 auto; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 17px; overflow-wrap: anywhere; }
.dshc-wtl-stage[data-status='done'] .dshc-wtl-stage-title { color: var(--dsw-alias-label-tertiary); }
.dshc-wtl-stage[data-status='active'] .dshc-wtl-stage-title { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dshc-wtl-stage[data-status='pending'] .dshc-wtl-stage-title { color: var(--dsw-alias-label-tertiary); }
.dshc-wtl-state { flex: none; display: inline-flex; align-items: center; height: 17px; padding: 0 5px; border-radius: 999px; font-size: 9px; white-space: nowrap; }
.dshc-wtl-state[data-status='active'] { color: var(--dshc-wtl-active); background: color-mix(in srgb, var(--dshc-wtl-active) 12%, transparent); }
.dshc-wtl-state[data-status='blocked'] { color: var(--dshc-wtl-blocked); background: color-mix(in srgb, var(--dshc-wtl-blocked) 12%, transparent); }
.dshc-wtl-state[data-status='paused'] { color: var(--dshc-wtl-paused); background: color-mix(in srgb, var(--dshc-wtl-paused) 12%, transparent); }
.dshc-wtl-note {
  margin: 2px 0 2px; padding: 6px 8px 7px; border-left: 2px solid var(--dshc-wtl-active); border-radius: 0 6px 6px 0;
  background: color-mix(in srgb, var(--dshc-wtl-active) 7%, transparent);
  color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 15px; overflow-wrap: anywhere;
}
.dshc-wtl-stage[data-status='blocked'] .dshc-wtl-note { border-left-color: var(--dshc-wtl-blocked); background: color-mix(in srgb, var(--dshc-wtl-blocked) 8%, transparent); }
.dshc-wtl-stage[data-status='paused'] .dshc-wtl-note { border-left-color: var(--dshc-wtl-paused); background: color-mix(in srgb, var(--dshc-wtl-paused) 7%, transparent); }
.dshc-wtl-pop-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  margin: 8px -14px 0; padding: 8px 14px 9px; border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-quaternary); font-size: 9.5px; line-height: 14px; white-space: nowrap;
}
.dshc-wtl-pop-foot span:last-child { font-variant-numeric: tabular-nums; }

/* 卡宽变窄（容器查询）：进度条永远保留；先让「当前」前缀与 Timeline 品牌字退场，
   再收间距/字号，把可用宽度留给进度条与右侧固定列百分比。 */
@container card (max-width: 200px) {
  .dshc-wtl-badge { padding: 6px 7px; }
  .dshc-wtl-top { gap: 5px; }
  .dshc-wtl-brand-word { display: none; }
  .dshc-wtl-focus-prefix { display: none; }
  .dshc-wtl-focus-title { font-size: 10.5px; }
}
@container card (max-width: 166px) {
  .dshc-wtl-badge { padding: 5px 6px; }
  .dshc-wtl-top { gap: 4px; }
  .dshc-wtl-pct { min-width: 30px; font-size: 12px; }
  .dshc-wtl-focus-title { font-size: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .dshc-wtl-badge, .dshc-wtl-chevron { transition: none; }
  .dshc-wtl-pop[data-ready='true'] { animation: none; }
  .dshc-wtl-seg[data-part='active']::after { animation: none; opacity: 0; }
}

/* v0.5.19：运行中卡的计时 + 步数移入顶行右侧 flags 组。外层 .dshc-board-card-run-badge 是
   统一角标壳的直接子项（22/20px、圆角 6、padding 0 7/6、10/9.5px 650、currentColor 浅底/描边），
   内层 .dshc-board-card-run 仍是纯时长（data-running / tabular-nums / interact 正则语义）。 */
.dshc-board-card-run-badge { color: var(--dsw-alias-label-secondary); }
.dshc-board-card-run-badge .dshc-board-card-run-sep { color: var(--dsw-alias-label-tertiary); }
.dshc-board-card-run-badge .dshc-board-card-steps { color: inherit; }
.dshc-board-card-run {
  display: inline-flex; align-items: center; gap: 3px; min-width: 0;
  color: inherit; font-variant-numeric: tabular-nums;
}
.dshc-board-card-run svg { flex: none; opacity: .7; }
.dshc-board-card-run span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* A2 高亮（2026-12-08 / 第 3 轮）：同需求 = 需求行首 2px 琥珀轨；同会话 = 会话行首
   2px 紫色轨（同一套轨道形态，颜色区分维度）；依赖只由 deps 覆盖层连线表达，不画轨。
   叠加 = 两条轨各在自己的行，互不混色、不画卡顶边/第二圈框。
   静止态没有关系色 / 轨道 / 每卡计数；筛选激活用字段底色，不占用轨道。 */
.dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement'] {
  position: relative;
}
.dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement']::before {
  content: ''; position: absolute; left: -7px; top: 2px; bottom: 2px; width: 2px;
  border-radius: 2px; pointer-events: none; background: var(--dshc-requirement-accent);
}
.dshc-board-card[data-req-match='true'] .dshc-board-card-identity-icon[data-icon='requirement'] {
  color: var(--dshc-requirement-accent);
}
.dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement'] .dshc-board-card-identity-text {
  color: color-mix(in srgb, var(--dshc-requirement-accent) 54%, var(--dsw-alias-label-primary));
}
.dshc-board-card[data-session-match='true'] .dshc-board-card-identity-row[data-kind='session'] {
  position: relative;
}
.dshc-board-card[data-session-match='true'] .dshc-board-card-identity-row[data-kind='session']::before {
  content: ''; position: absolute; left: -7px; top: 2px; bottom: 2px; width: 2px;
  border-radius: 2px; pointer-events: none; background: var(--dshc-session-accent);
}
.dshc-board-card[data-session-match='true'] .dshc-board-card-identity-icon[data-icon='session'] {
  color: var(--dshc-session-accent);
}
.dshc-board-card[data-session-match='true'] .dshc-board-card-identity-row[data-kind='session'] .dshc-board-card-identity-text {
  color: color-mix(in srgb, var(--dshc-session-accent) 78%, var(--dsw-alias-label-primary));
}
.dshc-board-card[data-session-match='true'] .dshc-board-card-identity-count { color: color-mix(in srgb, var(--dshc-session-accent) 76%, var(--dsw-alias-label-primary)); }
/* 暗淡：卡面保持不透明，避免依赖线从半透明卡里透出来；只压内容。 */
.dshc-board-card[data-card-dim='true'] {
  background-color: color-mix(in srgb, var(--dsw-alias-card-fill) 72%, var(--dsw-alias-bg-base));
  border-color: color-mix(in srgb, var(--dsw-alias-border-l1) 62%, transparent);
  box-shadow: none;
}
/* v0.5.36：actions 移入 footer 后，暗淡仍逐个子项施加，保持操作条不被 dim。 */
.dshc-board-card[data-card-dim='true'] > *:not(.dshc-board-card-foot) { opacity: .27; }
.dshc-board-card[data-card-dim='true'] .dshc-board-card-foot > *:not(.dshc-board-card-actions) { opacity: .27; }
/* 锚点只抬升 + 提亮，不用关系色 outline；键盘焦点环仍单独保留。 */
.dshc-board-card[data-anchor='true'] {
  border-color: color-mix(in srgb, var(--dsw-alias-label-primary) 26%, var(--dsw-alias-border-l1));
  box-shadow: 0 10px 26px -10px rgba(0, 0, 0, .62);
  transform: translateY(-1px);
  z-index: 3;
}
.dshc-board-downstream { font-size: 9px; color: var(--dsw-alias-label-quaternary); white-space: nowrap; }
.dshc-dep-gate {
  min-width: 0; min-height: 28px; box-sizing: border-box; display: flex; flex-direction: column; gap: 4px; padding: 5px 7px 6px; border-radius: 7px;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-dep-gate-head { display: flex; align-items: center; gap: 5px; min-width: 0; }
.dshc-dep-gate-label { font-size: 9.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dshc-dep-gate-bar { flex: 1; min-width: 20px; height: 3px; border-radius: 99px; background: var(--dsw-alias-border-l2); overflow: hidden; }
.dshc-dep-gate-bar i { display: block; height: 100%; border-radius: 99px; background: var(--dsw-alias-state-warn-primary); }
.dshc-dep-gate[data-ready='true'] .dshc-dep-gate-bar i { background: var(--dsw-alias-state-success-primary); }
.dshc-dep-gate-state { font-size: 9px; white-space: nowrap; color: var(--dsw-alias-state-warn-primary); }
.dshc-dep-gate[data-ready='true'] .dshc-dep-gate-state { color: var(--dsw-alias-state-success-primary); }
.dshc-dep-gate-toggle {
  flex: none; padding: 0; border: 0; background: none; cursor: pointer;
  font-family: inherit; font-size: 9.5px; color: var(--dsw-alias-label-quaternary);
}
.dshc-dep-gate-toggle:hover { color: var(--dsw-alias-brand-primary); }
.dshc-dep-gate-list { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.dshc-dep-gate-list li { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.dshc-dep-dot { width: 5px; height: 5px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-quaternary); }
.dshc-dep-dot[data-status='proposed'], .dshc-dep-dot[data-status='draft'] { background: var(--dshc-col-proposed); }
.dshc-dep-dot[data-status='queued'] { background: var(--dshc-col-running); }
.dshc-dep-dot[data-status='running'] { background: var(--dshc-col-running); }
.dshc-dep-dot[data-status='blocked'] { background: var(--dshc-col-blocked); }
.dshc-dep-dot[data-status='review'] { background: var(--dshc-col-review); }
.dshc-dep-dot[data-status='done'] { background: var(--dshc-col-done); }
.dshc-dep-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-dep-gate-list em { display: none; flex: none; font-style: normal; font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-dep-gate-list[data-expanded='true'] em { display: inline; }
.dshc-dep-gate-list li[data-ok='true'] .dshc-dep-title { color: var(--dsw-alias-label-tertiary); text-decoration: line-through; }
.dshc-dep-more { justify-content: center; color: var(--dsw-alias-label-quaternary); font-size: 9px; }
.dshc-board-state { padding: 24px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
/* 紧凑密度（v0.5.45）：不再有紧凑专属字号 / 内边距 / 列间距。
   紧凑 = 同一张详细卡，正文在 JSX 不渲染；顶行 + 标题 + 指标胶囊行与详细共用同一套规则。 */

/* ------------------------------------------------- archive (trash) */
.dshc-archive { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.dshc-archive-toolbar {
  flex: none; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px 20px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dshc-archive-search {
  display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; min-width: 200px; flex: 0 1 280px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-quaternary);
}
.dshc-archive-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }
.dshc-archive-chips { display: flex; align-items: center; gap: 4px; }
.dshc-archive-chip {
  height: 26px; padding: 0 9px; border-radius: 999px; cursor: pointer; font-family: inherit;
  border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 11px;
}
.dshc-archive-chip:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-archive-chip[data-active='true'] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); }
.dshc-archive-select { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-archive-select select {
  height: 26px; padding: 0 6px; border-radius: 6px; outline: 0; font-family: inherit; font-size: 11px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
}
.dshc-archive-clear { padding: 0; border: 0; background: none; cursor: pointer; font-family: inherit; font-size: 10.5px; color: var(--dsw-alias-brand-primary); }
.dshc-archive-clear:hover { text-decoration: underline; }
.dshc-archive-hint { margin-left: auto; font-size: 10px; color: var(--dsw-alias-label-quaternary); white-space: nowrap; }
.dshc-archive-stats { flex: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 10px 20px 2px; }
.dshc-archive-stat {
  display: flex; flex-direction: column; gap: 1px; padding: 8px 12px; border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-archive-stat[data-active='true'] { border-color: var(--dsw-alias-border-selected); }
.dshc-archive-stat span { font-size: 10px; color: var(--dsw-alias-label-tertiary); }
.dshc-archive-stat b { font-size: 20px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; }
.dshc-archive-stat em { font-style: normal; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-body {
  flex: 1; min-height: 0; display: grid; grid-template-columns: 168px minmax(0, 1fr);
  gap: 14px; padding: 10px 20px 12px;
}
.dshc-archive-months {
  align-self: start; max-height: 100%; overflow-y: auto; display: flex; flex-direction: column; gap: 2px;
  padding: 10px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-archive-months h2 { font-size: 10px; font-weight: 500; color: var(--dsw-alias-label-quaternary); letter-spacing: .04em; margin-bottom: 4px; }
.dshc-archive-month {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 8px;
  border: 1px solid transparent; border-radius: 6px; background: transparent; cursor: pointer;
  font-family: inherit; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); text-align: left;
}
.dshc-archive-month:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-archive-month[data-active='true'] { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dshc-archive-month b { font-weight: 500; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-archive-month-note { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 9.5px; line-height: 1.5; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-stream { min-height: 0; overflow-y: auto; padding-right: 4px; }
.dshc-archive-month-group { margin-bottom: 12px; }
.dshc-archive-month-head { display: flex; align-items: baseline; gap: 8px; padding: 2px 2px 6px; }
.dshc-archive-month-head h2 { font-size: 13px; font-weight: 600; }
.dshc-archive-month-head span { font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-day { margin-bottom: 10px; }
.dshc-archive-day-head {
  position: sticky; top: 0; z-index: 1; display: flex; align-items: baseline; gap: 8px;
  padding: 4px 2px; background: var(--dsw-alias-bg-base);
}
.dshc-archive-day-head h3 { font-size: 10.5px; font-weight: 600; color: var(--dsw-alias-label-tertiary); }
.dshc-archive-day-head span { font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 8px; }
.dshc-archive-card {
  display: flex; flex-direction: column; gap: 5px; padding: 9px 11px; border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); border-left: 2px solid var(--dsw-alias-label-quaternary);
}
.dshc-archive-card[data-status='archived'] { border-left-color: var(--dsw-alias-state-success-primary); }
.dshc-archive-card[data-status='cancelled'] { border-left-color: var(--dsw-alias-state-error-primary); }
.dshc-archive-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dshc-archive-card-type { font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-card-top time { font-size: 9.5px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-archive-card h4 {
  font-size: 11.5px; font-weight: 500; line-height: 1.45; color: var(--dsw-alias-label-primary);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.dshc-archive-card-foot { display: flex; align-items: center; gap: 8px; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-restore {
  margin-left: auto; padding: 2px 7px; border-radius: 6px; cursor: pointer; font-family: inherit; font-size: 10px;
  border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-tertiary);
}
.dshc-archive-restore:hover:not(:disabled) { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.dshc-archive-restore:disabled { opacity: .45; cursor: default; }
.dshc-archive-comment-open {
  margin-left: auto; padding: 2px 7px; border-radius: 6px; cursor: pointer; font-family: inherit; font-size: 10px;
  border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-tertiary);
}
.dshc-archive-comment-open:hover { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.dshc-archive-comment-notice { font-size: 10px; color: var(--dsw-alias-label-tertiary); }
.dshc-archive-confirm {
  display: flex; flex-direction: column; gap: 5px; padding-top: 5px;
  border-top: 1px dashed var(--dsw-alias-border-l1);
}
.dshc-archive-confirm > span { font-size: 9.5px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); }
.dshc-archive-confirm-actions { display: flex; gap: 6px; justify-content: flex-end; }
.dshc-archive-confirm .dshc-archive-restore { margin-left: 0; }
.dshc-archive-load { display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 10px 0 20px; font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-archive-load-bar { width: 180px; height: 3px; border-radius: 99px; background: var(--dsw-alias-border-l2); overflow: hidden; }
.dshc-archive-load-bar i { display: block; height: 100%; border-radius: 99px; background: var(--dshc-board-accent); }
.dshc-archive-load-error { font-size: 10px; color: var(--dsw-alias-state-error-primary); }
@media (max-width: 1080px) {
  .dshc-archive-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dshc-archive-body { grid-template-columns: 1fr; }
  .dshc-archive-months { flex-direction: row; overflow-x: auto; max-height: none; }
  .dshc-archive-months h2, .dshc-archive-month-note { display: none; }
}
.dshc-board-mask { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1); z-index: 5; }
.dshc-board-drawer {
  position: absolute; top: 0; right: 0; bottom: 0; z-index: 6; width: min(520px, 94%);
  display: flex; flex-direction: column; box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-1);
  border-left: 1px solid var(--dsw-alias-border-l2);
  box-shadow: -12px 0 32px var(--dsw-alias-bg-mask-1);
}
.dshc-board-drawer summary { list-style: none; }
.dshc-board-drawer summary::-webkit-details-marker { display: none; }

/* ------------------------------------------------------------------ drawer D */
.dshc-d-head { flex: none; padding: 16px 18px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-head--slim { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; }
.dshc-d-slim-title { font-size: 13.5px; font-weight: 600; }
.dshc-d-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dshc-d-eyebrow {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0;
  padding-right: 2px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-d-sep { color: var(--dsw-alias-label-quaternary); }
.dshc-d-workspace {
  display: inline-flex; align-items: center; gap: 4px; min-width: 0; flex: 0 1 auto;
  color: var(--dsw-alias-label-secondary);
}
.dshc-d-status {
  display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 9px;
  border-radius: 999px; background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-weight: 500;
}
.dshc-d-status i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.dshc-d-status[data-status='proposed'], .dshc-d-status[data-status='draft'] { color: var(--dshc-col-proposed); }
.dshc-d-status[data-status='queued'] { color: var(--dshc-col-running); }
.dshc-d-status[data-status='running'] { color: var(--dshc-col-running); }
.dshc-d-status[data-status='blocked'] { color: var(--dshc-col-blocked); }
.dshc-d-status[data-status='review'] { color: var(--dshc-col-review); }
.dshc-d-status[data-status='done'] { color: var(--dshc-col-done); }
.dshc-d-priority {
  box-sizing: border-box; height: 22px; flex: none; padding: 0 8px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; cursor: pointer;
}
.dshc-d-head-actions { position: relative; display: flex; align-items: center; gap: 2px; flex: none; margin: -4px -6px 0 0; }
.dshc-d-menu {
  position: absolute; top: 32px; right: 0; z-index: 10; min-width: 148px; padding: 4px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1); box-shadow: 0 12px 32px var(--dsw-alias-bg-mask-2);
}
.dshc-d-menu button {
  display: block; width: 100%; padding: 7px 9px; border: 0; border-radius: 6px;
  background: transparent; text-align: left; font: inherit; font-size: 12px;
  color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.dshc-d-menu button:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

.dshc-d-title {
  display: block; width: 100%; box-sizing: border-box; margin: 8px 0 0;
  padding: 1px 4px 3px; border: 1px solid transparent; border-radius: 6px;
  background: transparent; font-family: inherit; font-size: 18px; font-weight: 600; line-height: 1.4;
  color: var(--dsw-alias-label-primary);
}
.dshc-d-title:hover { border-color: var(--dsw-alias-border-l1); }
.dshc-d-title:focus { outline: none; border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.dshc-d-steps { list-style: none; margin: 14px 4px 0; padding: 0; display: flex; gap: 4px; }
.dshc-d-steps li {
  flex: 1; display: flex; flex-direction: column; gap: 6px;
  font-size: 10.5px; color: var(--dsw-alias-label-quaternary); white-space: nowrap;
}
.dshc-d-steps li i { height: 3px; border-radius: 2px; background: var(--dsw-alias-border-l2); }
.dshc-d-steps li[data-state='done'] { color: var(--dsw-alias-label-tertiary); }
.dshc-d-steps li[data-state='done'] i { background: var(--dsw-alias-state-success-primary); opacity: .65; }
.dshc-d-steps li[data-state='active'] { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }
.dshc-d-steps li[data-state='active'] i { background: var(--dsw-alias-state-warn-primary); }
.dshc-d-steps li[data-state='active'][data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.dshc-d-steps li[data-state='active'][data-tone='success'] i { background: var(--dsw-alias-state-success-primary); }
.dshc-d-steps li[data-blocked='true'] { color: var(--dsw-alias-state-error-primary); }
.dshc-d-steps li[data-blocked='true'] i { background: var(--dsw-alias-state-error-primary); }
.dshc-d-steps li[data-terminal='true'] { opacity: .55; }
.dshc-d-deps {
  margin: 10px 4px 0; padding: 9px 10px; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2);
  display: flex; flex-direction: column; gap: 4px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-d-deps b { color: var(--dsw-alias-label-secondary); font-weight: 600; }
.dshc-d-deps-waiting { color: var(--dsw-alias-label-secondary); }
.dshc-d-deps-ready { color: var(--dsw-alias-state-success-primary); }
.dshc-d-deps-pending { color: var(--dsw-alias-state-warn-primary); }
.dshc-d-deps-block { color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.dshc-d-debug summary { cursor: pointer; color: var(--dsw-alias-label-quaternary); font-size: 10px; }
.dshc-d-debug pre { margin: 4px 0 0; padding: 6px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); overflow-x: auto; font-size: 10px; }

.dshc-d-goal {
  margin: 0 0 6px; padding: 11px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-d-goal-head { display: flex; align-items: center; gap: 8px; }
.dshc-d-goal-head b { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dshc-d-goal-head .dshc-d-link { margin-left: auto; }
.dshc-d-goal-text {
  margin: 6px 0 0; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.7;
  white-space: pre-wrap; overflow-wrap: anywhere; max-height: 12em; overflow: auto;
  scrollbar-width: thin; scrollbar-color: var(--dsw-alias-scrollbar-bg-l1) transparent;
}
.dshc-d-goal-text[data-open='true'] { max-height: none; }
.dshc-d-goal-empty { margin: 6px 0 0; color: var(--dsw-alias-label-quaternary); font-size: 11px; }
.dshc-d-goal-request { margin-top: 9px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l1); }
.dshc-d-goal-request-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dshc-d-goal-request-note { color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }

.dshc-d-meta {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  margin: 12px 4px 0; font-size: 11px; color: var(--dsw-alias-label-tertiary);
}
/* 详情抽屉与卡片同构：工作区 + 优先级一组，轮次退到组外作为灰色小字。 */
.dshc-d-chip-group {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0;
  flex: 0 1 auto; flex-wrap: nowrap;
}
.dshc-d-round-note {
  display: inline-flex; align-items: center; flex: none; height: 22px;
  color: var(--dsw-alias-label-quaternary); font-size: 11px; white-space: nowrap;
}
.dshc-d-dot { color: var(--dsw-alias-label-quaternary); }
.dshc-d-jump {
  margin-left: auto; padding: 0; border: 0; background: transparent;
  font: inherit; font-size: 11.5px; color: var(--dsw-alias-brand-primary); cursor: pointer;
}
.dshc-d-jump:hover { text-decoration: underline; }
.dshc-d-jump:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; border-radius: 4px; }

.dshc-d-body {
  flex: 1; min-height: 0; overflow-y: auto; box-sizing: border-box;
  padding: 12px 18px 16px;
  scrollbar-width: thin; scrollbar-color: var(--dsw-alias-scrollbar-bg-l1) transparent;
}
.dshc-d-body::-webkit-scrollbar { width: 6px; }
.dshc-d-body::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-bg-l1); border-radius: 3px; }
.dshc-d-feed { position: relative; }
.dshc-d-feed::before {
  content: ''; position: absolute; left: 10px; top: 4px; bottom: 12px;
  width: 1px; background: var(--dsw-alias-border-l3);
}
.dshc-d-day { padding: 0 0 10px 30px; font-size: 10.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-d-ev {
  position: relative; display: grid; grid-template-columns: 20px minmax(0, 1fr);
  gap: 10px; padding-bottom: 16px;
}
.dshc-d-ev:last-child { padding-bottom: 2px; }
.dshc-d-rail { display: flex; justify-content: center; padding-top: 3px; }
.dshc-d-event-dot {
  width: 7px; height: 7px; border-radius: 50%; z-index: 1;
  background: var(--dsw-alias-label-secondary);
  box-shadow: 0 0 0 1px var(--dsw-alias-border-l3), 0 0 0 3px var(--dsw-alias-bg-layer-1);
}
.dshc-d-event-dot[data-kind='dispatch'] { background: var(--dsw-alias-brand-primary); }
.dshc-d-event-dot[data-kind='session_stop'] { background: var(--dsw-alias-label-secondary); }
.dshc-d-event-dot[data-kind='report'],
.dshc-d-event-dot[data-kind='acceptance'],
.dshc-d-event-dot[data-kind='accept'] { background: var(--dsw-alias-state-success-primary); }
.dshc-d-event-dot[data-kind='rework'] { background: var(--dsw-alias-state-error-primary); }

.dshc-d-ev-main { min-width: 0; }
.dshc-d-ev-meta {
  display: flex; align-items: center; gap: 7px; flex-wrap: wrap;
  font-size: 10.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-d-ev-meta time { font-family: monospace; font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-d-ev-kind {
  line-height: 16px; padding: 0 6px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary); font-size: 9.5px;
}
.dshc-d-ev-ok { font-size: 10px; color: var(--dsw-alias-state-success-primary); }
.dshc-d-ev-ok[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-d-ev-text {
  margin: 4px 0 0; font-size: 12.5px; line-height: 1.65;
  color: var(--dsw-alias-label-primary); overflow-wrap: anywhere;
}
/* 「结论」卡（commander_task_report 的 summary）：深蓝强调，避免与证据勾的绿色重复。 */
.dshc-d-conclusion {
  position: relative; margin-top: 8px; padding: 9px 12px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-left: 3px solid var(--dshc-conclusion-accent, #5686fe);
  border-radius: 10px;
  background:
    linear-gradient(180deg, rgba(86, 134, 254, .10), rgba(86, 134, 254, 0) 64%),
    var(--dsw-alias-bg-layer-2);
}
.dshc-d-conclusion-head { display: flex; align-items: center; gap: 7px; }
.dshc-d-conclusion-pill {
  display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 5px;
  background: var(--dshc-conclusion-accent, #5686fe); color: #fff;
  font-size: 10px; font-weight: 600; line-height: 15px;
}
.dshc-d-conclusion-text {
  margin: 5px 0 0; font-size: 12.5px; line-height: 1.72;
  color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden;
}
.dshc-d-conclusion[data-collapsible='true'] .dshc-d-conclusion-text[data-expanded='false'] {
  -webkit-mask-image: linear-gradient(180deg, #000 72%, transparent 100%);
  mask-image: linear-gradient(180deg, #000 72%, transparent 100%);
}
.dshc-d-conclusion-text[data-expanded='true'] { -webkit-line-clamp: unset; display: block; }
.dshc-d-conclusion-foot { display: flex; justify-content: flex-end; margin-top: 7px; }
.dshc-d-conclusion-toggle {
  display: inline-flex; align-items: center; gap: 3px;
  margin: 0; padding: 0; border: 0; background: none; cursor: pointer;
  font-family: inherit; font-size: 10.5px; color: var(--dsw-alias-label-secondary);
}
.dshc-d-conclusion-toggle:hover { color: var(--dsw-alias-label-primary); }
.dshc-d-conclusion-toggle svg { transition: transform .2s cubic-bezier(.4,0,.2,1); }
.dshc-d-conclusion-toggle[aria-expanded='true'] svg { transform: rotate(180deg); }
.dshc-d-edit {
  margin: 5px 0 0; padding: 5px 8px; border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2); font-family: monospace; font-size: 10.5px;
  color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere;
}

.dshc-d-receipt {
  display: flex; flex-direction: column; gap: 6px; margin-top: 8px;
  padding: 10px 11px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px; background: var(--dsw-alias-bg-layer-2);
}
.dshc-d-receipt-top { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshc-d-jev {
  padding: 1px 6px; border-radius: 5px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-state-warn-primary);
  font-size: 10.5px; font-weight: 600;
}
.dshc-d-receipt-target { margin: 0; font-size: 12.5px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-d-receipt-sub { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-d-candidates summary {
  display: flex; align-items: center; gap: 6px; width: fit-content;
  font-size: 10.5px; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.dshc-d-candidates summary:hover { color: var(--dsw-alias-label-secondary); }
.dshc-d-candidates summary svg, .dshc-d-evfull summary svg { transition: transform .2s cubic-bezier(.4,0,.2,1); }
.dshc-d-candidates[open] summary svg, .dshc-d-evfull[open] summary svg { transform: rotate(180deg); }
.dshc-d-candidates ul { list-style: none; margin: 7px 0 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.dshc-d-candidates li {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  font-size: 11px; color: var(--dsw-alias-label-secondary);
}
.dshc-d-pct { flex: none; font-family: monospace; font-size: 10px; color: var(--dsw-alias-label-tertiary); }

.dshc-d-checks {
  margin-top: 8px; padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-d-check { display: flex; gap: 10px; padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-check:first-child { border-top: 0; }
.dshc-d-check-dot {
  display: flex; align-items: center; justify-content: center; flex: none;
  width: 16px; height: 16px; margin-top: 2px; border-radius: 50%;
  border: 1px solid var(--dsw-alias-state-success-primary);
  color: var(--dsw-alias-state-success-primary); font-size: 10px; font-weight: 700; line-height: 1;
}
.dshc-d-check-dot[data-state='insufficient'] { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
.dshc-d-check-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.dshc-d-check-text { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-d-evline, .dshc-d-evfull > summary {
  display: flex; align-items: baseline; gap: 6px; min-width: 0; margin: 0;
  font-size: 10.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-d-evfull > summary { cursor: pointer; }
.dshc-d-evfull > summary:hover { color: var(--dsw-alias-label-secondary); }
.dshc-d-evfull > summary svg { flex: none; align-self: center; margin-left: auto; color: var(--dsw-alias-label-quaternary); }
.dshc-d-evtag {
  flex: none; padding: 0 5px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px; background: var(--dsw-alias-bg-layer-1); font-size: 9.5px;
}
.dshc-d-evsum {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: monospace; font-size: 10px;
}
.dshc-d-evfull dl {
  display: grid; grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 8px; margin: 7px 0 2px; font-size: 10.5px;
}
.dshc-d-evfull dt { color: var(--dsw-alias-label-quaternary); }
.dshc-d-evfull dd {
  margin: 0; color: var(--dsw-alias-label-secondary);
  white-space: pre-wrap; overflow-wrap: anywhere; font-family: monospace; font-size: 10px;
}

.dshc-d-session {
  display: flex; align-items: center; gap: 9px; width: 100%; box-sizing: border-box;
  margin-top: 8px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px; background: var(--dsw-alias-bg-layer-2); color: inherit; text-align: left;
}
button.dshc-d-session { cursor: pointer; font: inherit; }
button.dshc-d-session:hover { border-color: var(--dsw-alias-border-l3); }
.dshc-d-avatar {
  display: flex; align-items: center; justify-content: center; flex: none;
  width: 24px; height: 24px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 7px; background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-brand-primary); font-size: 11px; font-weight: 600;
}
.dshc-d-session-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dshc-d-session-title { font-size: 12px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-d-session-sub { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-d-chip {
  flex: none; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px; font-size: 9.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-d-chip[data-status='running'] { color: var(--dsw-alias-state-success-primary); }
.dshc-d-chip[data-status='missing'] { color: var(--dsw-alias-state-error-primary); }
.dshc-d-session-chev { flex: none; color: var(--dsw-alias-label-quaternary); }

.dshc-d-now { align-items: flex-start; }
.dshc-d-now-dot {
  width: 9px; height: 9px; margin-top: 3px; border: 2px solid var(--dsw-alias-state-success-primary);
  border-radius: 50%; background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 0 0 3px var(--dsw-alias-bg-layer-1);
}
.dshc-d-now-main strong { display: block; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dshc-d-now-main p { margin: 2px 0 0; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dshc-d-now-main p.dshc-d-blocked-resume { color: var(--dsw-alias-state-warning-primary, var(--dsw-alias-label-secondary)); }

.dshc-d-foot {
  flex: none; display: flex; flex-direction: column; gap: 8px;
  padding: 12px 18px 14px; border-top: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-d-foot-main { display: flex; align-items: center; gap: 12px; }
.dshc-d-foot-meta { flex: 1; min-width: 0; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-d-foot-actions { display: flex; gap: 8px; flex: none; }
.dshc-d-foot-hint { margin: 0; font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-d-confirm { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--dsw-alias-label-primary); }
.dshc-d-confirm .dshc-field-textarea { flex: 1 1 100%; min-height: 56px; }
.dshc-d-confirm-actions { display: flex; gap: 8px; margin-left: auto; }
.dshc-d-rework { display: flex; flex-direction: column; gap: 6px; }
.dshc-d-rework .dshc-field-textarea { min-height: 64px; }
.dshc-d-rework-actions { display: flex; gap: 8px; }

/* ============================================================ task modal */
/* 任务明细：右侧抽屉 → 居中双列弹窗（2026-12-06 第 2 轮定稿）。
   断点与尺寸对齐 prototype/task-detail/README.md：正常 1180×820，
   ≤960 单列整页滚动，≤640 全屏；两列各自滚动，头尾固定。 */
.dshc-dm-backdrop {
  position: fixed; inset: 0; z-index: 40;
  background: var(--dsw-alias-bg-mask-1);
  -webkit-backdrop-filter: blur(3px) saturate(.85);
  backdrop-filter: blur(3px) saturate(.85);
  animation: dshc-dm-backdrop-in .18s ease both;
}
@keyframes dshc-dm-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
.dshc-dm {
  position: fixed; z-index: 41; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(1180px, calc(100vw - 72px)); height: min(820px, calc(100vh - 96px));
  display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
  overflow: hidden; box-sizing: border-box; outline: none; pointer-events: auto;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  box-shadow: 0 32px 100px var(--dsw-alias-bg-mask-2), 0 0 0 1px var(--dsw-alias-bg-mask-1);
  animation: dshc-dm-in .2s cubic-bezier(.2, .8, .2, 1) both;
  /* 角色色：工作会话绿、人用紫色，与看板共享会话的紫保持同一色源。 */
  --dshc-dm-user: var(--dshc-session-accent);
  --dshc-dm-danger-soft: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
  --dshc-dm-warning-soft: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 11%, transparent);
  --dshc-dm-success-soft: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent);
  --dshc-dm-brand-soft: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
}
@keyframes dshc-dm-in {
  from { opacity: 0; transform: translate(-50%, -49%) scale(.985); }
  to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}

/* header */
.dshc-dm-head {
  display: flex; align-items: flex-start; gap: 18px;
  padding: 17px 22px 15px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-layer-2) 62%, transparent), var(--dsw-alias-bg-layer-1));
}
.dshc-dm-identity { flex: 1; min-width: 0; }
.dshc-dm-kicker { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 5px; font-size: 10.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-kicker .sep { color: var(--dsw-alias-border-l3); }
.dshc-dm-taskid { font-family: var(--dsh-font-family-code, monospace); font-size: 9.5px; letter-spacing: -.01em; }
.dshc-dm-title-row { display: flex; align-items: center; gap: 9px; min-width: 0; }
.dshc-dm-title {
  margin: 0; min-width: 0; padding: 0;
  font-size: 21px; line-height: 1.25; font-weight: 600; letter-spacing: -.02em;
  color: var(--dsw-alias-label-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dshc-dm-title-input {
  display: block; flex: 1 1 auto; min-width: 0; box-sizing: border-box; padding: 1px 4px 3px;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  font-family: inherit; font-size: 21px; line-height: 1.25; font-weight: 600; letter-spacing: -.02em;
}
.dshc-dm-title-input:hover { border-color: var(--dsw-alias-border-l1); }
.dshc-dm-title-input:focus { outline: none; border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.dshc-dm-req-row { display: flex; align-items: center; gap: 7px; margin-top: 7px; min-width: 0; }
.dshc-dm-req-label { flex: none; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-dm-req-input {
  flex: 0 1 260px; min-width: 120px; height: 24px; box-sizing: border-box; padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px;
}
.dshc-dm-req-input::placeholder { color: var(--dsw-alias-label-quaternary); }
.dshc-dm-req-input:hover { border-color: var(--dsw-alias-border-l2); }
.dshc-dm-req-input:focus { outline: none; border-color: var(--dsw-alias-border-selected); background: var(--dsw-alias-bg-layer-2); }
.dshc-dm-req-limit { flex: none; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-dm-submeta { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-top: 7px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-dm-submeta .dshc-dm-dot { width: 2px; height: 2px; border-radius: 50%; background: var(--dsw-alias-label-quaternary); }
.dshc-dm-priority {
  height: 20px; padding: 0 7px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10.5px;
}
.dshc-dm-head-actions { display: flex; align-items: center; gap: 6px; flex: none; padding-top: 2px; }
.dshc-dm-open { height: 30px; font-size: 11px; }
.dshc-dm-menu-wrap { position: relative; }
.dshc-dm-menu { top: calc(100% + 6px); right: 0; min-width: 168px; padding: 5px; }
.dshc-dm-menu button { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px; font-size: 11.5px; }
.dshc-dm-menu button.danger { color: var(--dsw-alias-state-error-primary); }
.dshc-dm-menu-sep { height: 1px; margin: 4px 2px; background: var(--dsw-alias-border-l1); }

/* body: left facts / right timeline, independently scrollable */
.dshc-dm-body { position: relative; min-height: 0; display: grid; grid-template-columns: 390px minmax(0, 1fr); }
.dshc-dm-meta {
  min-height: 0; overflow-y: auto; box-sizing: border-box;
  padding: 16px 17px 26px; border-right: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  scrollbar-width: thin; scrollbar-color: var(--dsw-alias-scrollbar-bg-l1) transparent;
}
.dshc-dm-timeline {
  min-height: 0; min-width: 0; display: flex; flex-direction: column;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 58%, var(--dsw-alias-bg-layer-1));
}

/* left summary card */
.dshc-dm-card { padding: 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.dshc-dm-summary-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dshc-dm-priority-tag { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-tertiary); font-size: 10.5px; }
.dshc-dm-priority-tag i { width: 5px; height: 5px; border-radius: 50%; background: var(--dsw-alias-label-quaternary); }
.dshc-dm-priority-tag[data-priority='high'] i { background: var(--dsw-alias-state-warn-primary); }
.dshc-dm-priority-tag[data-priority='urgent'] { color: var(--dsw-alias-state-error-primary); }
.dshc-dm-priority-tag[data-priority='urgent'] i { background: var(--dsw-alias-state-error-primary); }
.dshc-dm-cap {
  height: 19px; display: inline-flex; align-items: center; padding: 0 6px; border-radius: 4px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-quaternary);
  font-size: 9px; font-variant-numeric: tabular-nums;
}
.dshc-dm-goal-row { display: flex; align-items: flex-start; gap: 8px; margin-top: 10px; }
.dshc-dm-goal {
  flex: 1; min-width: 0; margin: 0; color: var(--dsw-alias-label-secondary);
  font-size: 11.5px; line-height: 1.62;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.dshc-dm-goal[data-open='true'] { display: block; -webkit-line-clamp: unset; }
.dshc-dm-goal-row .dshc-d-link { flex: none; align-self: flex-end; margin-left: auto; }
.dshc-dm-facts {
  display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px;
  margin: 12px 0 0; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l1);
}
.dshc-dm-facts > div { min-width: 0; }
.dshc-dm-facts dt { font-size: 9.5px; color: var(--dsw-alias-label-quaternary); margin-bottom: 2px; }
.dshc-dm-facts dd {
  margin: 0; font-size: 10.5px; color: var(--dsw-alias-label-secondary);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

.dshc-dm-stages { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 13px; }
.dshc-dm-stage { position: relative; padding-top: 12px; font-size: 9px; color: var(--dsw-alias-label-quaternary); text-align: center; }
.dshc-dm-stage::before { content: ''; position: absolute; top: 4px; left: 0; right: 0; height: 1px; background: var(--dsw-alias-border-l2); }
.dshc-dm-stage:first-child::before { left: 50%; }
.dshc-dm-stage:last-child::before { right: 50%; }
.dshc-dm-stage i {
  position: absolute; top: 1px; left: 50%; transform: translateX(-50%);
  width: 7px; height: 7px; border-radius: 50%;
  background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l3);
}
.dshc-dm-stage[data-state='done'] { color: var(--dsw-alias-label-tertiary); }
.dshc-dm-stage[data-state='done']::before { background: var(--dsw-alias-state-success-primary); opacity: .55; }
.dshc-dm-stage[data-state='done'] i { background: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.dshc-dm-stage[data-state='active'] { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dshc-dm-stage[data-state='active'] i { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px var(--dshc-dm-brand-soft); }
.dshc-dm-stage[data-state='active']::before { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); }
.dshc-dm-stage[data-blocked='true'] { color: var(--dsw-alias-state-error-primary); }
.dshc-dm-stage[data-blocked='true'] i { background: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); box-shadow: 0 0 0 3px var(--dshc-dm-danger-soft); }

.dshc-dm-deps { margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-dm-deps-head { display: flex; align-items: center; gap: 6px; margin-bottom: 7px; font-size: 10px; color: var(--dsw-alias-label-tertiary); }
.dshc-dm-deps-head > span:first-of-type { font-weight: 550; color: var(--dsw-alias-label-secondary); }
.dshc-dm-deps-count { margin-left: auto; font-size: 9px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-dm-deps-edit {
  flex: none; margin-left: 4px; padding: 1px 6px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 9px; cursor: pointer;
}
.dshc-dm-deps-edit:hover, .dshc-dm-deps-edit:focus-visible { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); outline: none; }
.dshc-dm-dep-editor {
  display: flex; flex-direction: column; gap: 8px; margin-top: 9px; padding: 10px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-2);
}
.dshc-dm-dep-editor-title { font-size: 10.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshc-dm-dep-editor-hint { margin: 0; font-size: 9.5px; line-height: 1.55; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-editor-hint[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-dep-editor-list { display: flex; flex-direction: column; gap: 3px; margin: 0; padding: 0; list-style: none; }
.dshc-dm-dep-editor-list > li { display: flex; align-items: center; gap: 7px; padding: 4px 6px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font-size: 10px; }
.dshc-dm-dep-editor-list > li.dshc-dm-dep-editor-empty { color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-editor-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); }
.dshc-dm-dep-editor-list em, .dshc-dm-dep-editor-candidate em { flex: none; font-style: normal; font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-editor-remove {
  flex: none; border: 0; background: transparent; color: var(--dsw-alias-state-error-primary);
  font: inherit; font-size: 9.5px; cursor: pointer; padding: 0 2px;
}
.dshc-dm-dep-editor-remove:disabled { opacity: .45; cursor: default; }
.dshc-dm-dep-editor-add { display: flex; flex-direction: column; gap: 5px; }
.dshc-dm-dep-editor-search, .dshc-dm-dep-editor-reason input {
  width: 100%; box-sizing: border-box; padding: 5px 7px; border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 10px;
}
.dshc-dm-dep-editor-search:focus-visible, .dshc-dm-dep-editor-reason input:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); }
.dshc-dm-dep-editor-candidates { display: flex; flex-wrap: wrap; gap: 4px; max-height: 120px; overflow: auto; }
.dshc-dm-dep-editor-candidate {
  display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 3px 7px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 9.5px; cursor: pointer;
}
.dshc-dm-dep-editor-candidate span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 140px; }
.dshc-dm-dep-editor-candidate:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.dshc-dm-dep-editor-candidate:disabled { opacity: .5; cursor: default; }
.dshc-dm-dep-editor-reason { display: flex; flex-direction: column; gap: 3px; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-editor-error { margin: 0; font-size: 9.5px; color: var(--dsw-alias-state-error-primary); }
.dshc-dm-dep-editor-actions { display: flex; justify-content: flex-end; gap: 6px; }
.dshc-dm-btn {
  padding: 4px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 10px; cursor: pointer;
}
.dshc-dm-btn[data-variant='primary'] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.dshc-dm-btn:disabled { opacity: .5; cursor: default; }
.dshc-dm-dep-list { display: flex; flex-direction: column; gap: 2px; }
.dshc-dm-dep-row { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 7px; background: var(--dsw-alias-bg-layer-1); font-size: 10.5px; }
.dshc-dm-dep-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-dot[data-state='done'] { background: var(--dsw-alias-state-success-primary); }
.dshc-dm-dep-dot[data-state='waiting'] { background: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 3px var(--dshc-dm-warning-soft); }
.dshc-dm-dep-title { flex: 1; min-width: 0; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-dm-dep-meta { flex: none; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-note {
  display: flex; align-items: flex-start; gap: 5px;
  margin-top: 8px; padding: 7px 9px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 1.55;
}
.dshc-dm-dep-note svg { flex: none; margin-top: 1px; }
.dshc-dm-dep-note[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); background: var(--dshc-dm-warning-soft); }
.dshc-dm-dep-note[data-tone='danger'] { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); background: var(--dshc-dm-danger-soft); }
.dshc-dm-dep-note[data-tone='success'] { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, transparent); background: var(--dshc-dm-success-soft); }

/* left sections */
.dshc-dm-section { padding: 17px 1px 0; margin-top: 17px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-dm-section-head { display: flex; align-items: center; gap: 7px; margin-bottom: 10px; }
.dshc-dm-section-head > svg { color: var(--dsw-alias-label-quaternary); flex: none; }
.dshc-dm-section-title { font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); letter-spacing: .01em; }
.dshc-dm-section-count { margin-left: auto; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-dm-section-sub { margin: -3px 0 8px; font-size: 9px; line-height: 1.5; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-entity-list { display: flex; flex-direction: column; gap: 7px; }
.dshc-dm-entity-list + .dshc-dm-entity-list { margin-top: 8px; }
.dshc-dm-entity {
  display: flex; align-items: flex-start; gap: 9px; padding: 8px 9px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2);
}
.dshc-dm-entity[role='button'] { cursor: pointer; transition: border-color .14s ease, background .14s ease; }
.dshc-dm-entity[role='button']:hover { border-color: var(--dsw-alias-border-l3); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-dm-entity[role='button']:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-dm-entity-icon { width: 25px; height: 25px; flex: none; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-tertiary); }
.dshc-dm-entity-main { flex: 1; min-width: 0; }
.dshc-dm-entity-title { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--dsw-alias-label-primary); font-size: 11px; }
.dshc-dm-entity-title b { font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-dm-entity-sub { display: block; margin-top: 2px; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-dm-entity-action { flex: none; align-self: center; color: var(--dsw-alias-label-quaternary); display: inline-flex; }
.dshc-dm-entity[role='button']:hover .dshc-dm-entity-action { color: var(--dsw-alias-brand-primary); }
.dshc-dm-tag { flex: none; padding: 0 4px; border-radius: 3px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-quaternary); font-size: 8.5px; font-weight: 500; }
.dshc-dm-tag[data-tone='brand'] { color: var(--dsw-alias-brand-primary); background: var(--dshc-dm-brand-soft); }

.dshc-dm-acc { display: flex; flex-direction: column; gap: 1px; }
.dshc-dm-acc-progress { display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
.dshc-dm-acc-bar { flex: 1; height: 3px; border-radius: 2px; overflow: hidden; background: var(--dsw-alias-border-l1); }
.dshc-dm-acc-bar i { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-state-success-primary); }
.dshc-dm-acc-bar i[data-warn='true'] { background: var(--dsw-alias-state-warn-primary); }
.dshc-dm-acc-progress > span { font-size: 9.5px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-dm-acc-row { display: flex; align-items: flex-start; gap: 8px; padding: 8px 2px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshc-dm-acc-row:last-child { border-bottom: 0; }
.dshc-dm-acc-icon { flex: none; margin-top: 1px; color: var(--dsw-alias-state-success-primary); display: inline-flex; }
.dshc-dm-acc-row[data-state='insufficient'] .dshc-dm-acc-icon { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-acc-main { flex: 1; min-width: 0; }
.dshc-dm-acc-main p { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 10.8px; line-height: 1.5; overflow-wrap: anywhere; }
.dshc-dm-acc-evidence { margin-top: 3px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; line-height: 1.45; overflow-wrap: anywhere; }
.dshc-dm-acc-evidence b { color: var(--dsw-alias-label-tertiary); font-weight: 500; }
.dshc-dm-acc-evidence.empty { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-acc-verify { margin-top: 2px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-dm-acc-verify span { color: var(--dsw-alias-label-tertiary); }
.dshc-dm-acc-note { margin-top: 6px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; line-height: 1.45; }
.dshc-dm-mat-list { margin-top: 0; }

/* timeline toolbar */
.dshc-dm-timeline-toolbar {
  flex: none; padding: 15px 20px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1); z-index: 6;
}
.dshc-dm-timeline-title h2 { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: -.005em; color: var(--dsw-alias-label-primary); }
.dshc-dm-timeline-title p { margin: 2px 0 0; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-jump { display: inline-flex; align-items: center; gap: 3px; margin-left: 5px; padding-left: 5px; border-left: 1px solid var(--dsw-alias-border-l1); }
.dshc-dm-jump button { padding: 0; border: 0; background: none; color: var(--dsw-alias-label-quaternary); font: inherit; font-size: 9.5px; cursor: pointer; }
.dshc-dm-jump button:hover { color: var(--dsw-alias-brand-primary); text-decoration: underline; text-underline-offset: 2px; }
.dshc-dm-filter-row { display: flex; align-items: center; gap: 4px; margin-top: 10px; overflow-x: auto; scrollbar-width: none; padding-bottom: 1px; }
.dshc-dm-filter-row::-webkit-scrollbar { display: none; }
.dshc-dm-filter {
  flex: none; height: 24px; display: inline-flex; align-items: center; gap: 4px; padding: 0 7px;
  border: 1px solid transparent; border-radius: 5px; background: transparent;
  color: var(--dsw-alias-label-tertiary); font-size: 10px; white-space: nowrap; cursor: pointer;
}
.dshc-dm-filter .n { font-size: 8.5px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; }
.dshc-dm-filter:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.dshc-dm-filter[data-active='true'] { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dshc-dm-filter[data-active='true'] .n { color: var(--dsw-alias-label-tertiary); }

/* timeline feed */
.dshc-dm-timeline-scroll {
  position: relative; flex: 1; min-height: 0; overflow-y: auto;
  padding: 0 20px 80px;
  scrollbar-width: thin; scrollbar-color: var(--dsw-alias-scrollbar-bg-l1) transparent;
}
.dshc-dm-group { position: relative; }
.dshc-dm-group + .dshc-dm-group { margin-top: 2px; }
.dshc-dm-group-head {
  position: sticky; top: 0; z-index: 4;
  display: flex; align-items: center; gap: 9px; padding: 11px 0 8px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, transparent);
  -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
}
.dshc-dm-group-head::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--dsw-alias-border-l1); }
.dshc-dm-group[data-flash='true'] .dshc-dm-group-head { background: var(--dshc-dm-brand-soft); border-radius: 8px; }
.dshc-dm-group[data-flash='true'] .dshc-dm-round-badge { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); color: var(--dsw-alias-brand-primary); }
.dshc-dm-round-badge {
  width: 26px; height: 26px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  font-family: var(--dsh-font-family-code, monospace); font-size: 10px; font-weight: 600;
}
.dshc-dm-group[data-current='true'] .dshc-dm-round-badge { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); background: var(--dshc-dm-brand-soft); color: var(--dsw-alias-brand-primary); }
.dshc-dm-group-title { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dshc-dm-group-title b { color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; white-space: nowrap; }
.dshc-dm-group-title span { color: var(--dsw-alias-label-quaternary); font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-dm-current-tag { flex: none; padding: 0 5px; border-radius: 3px; background: var(--dshc-dm-brand-soft); color: var(--dsw-alias-brand-primary); font-size: 8.5px; font-weight: 500; }
.dshc-dm-group-right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.dshc-dm-group-count, .dshc-dm-group-range { font-size: 9px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshc-dm-group-toggle { width: 22px; height: 22px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-quaternary); cursor: pointer; }
.dshc-dm-group-toggle:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.dshc-dm-group-toggle svg { transition: transform .16s ease; }
.dshc-dm-group[data-collapsed='true'] .dshc-dm-group-toggle svg { transform: rotate(-90deg); }

.dshc-dm-event {
  display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px;
  position: relative; padding-bottom: 4px; scroll-margin-top: 54px;
}
.dshc-dm-marker { position: relative; display: flex; justify-content: center; padding-top: 10px; }
.dshc-dm-marker::before { content: ''; position: absolute; top: 0; bottom: -4px; left: 50%; width: 1px; background: var(--dsw-alias-border-l2); transform: translateX(-50%); }
.dshc-dm-event:first-child .dshc-dm-marker::before { top: 10px; }
.dshc-dm-event:last-child .dshc-dm-marker::before { bottom: auto; height: 22px; }
.dshc-dm-dot {
  position: relative; z-index: 1; width: 25px; height: 25px;
  display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 50%;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-tertiary);
}
.dshc-dm-dot[data-actor='commander'] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); background: var(--dshc-dm-brand-soft); }
.dshc-dm-dot[data-actor='user'] { color: var(--dshc-dm-user); border-color: color-mix(in srgb, var(--dshc-dm-user) 30%, transparent); background: color-mix(in srgb, var(--dshc-dm-user) 10%, transparent); }
.dshc-dm-dot[data-actor='session'] { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, transparent); background: var(--dshc-dm-success-soft); }
.dshc-dm-event[data-risk='danger'] .dshc-dm-dot { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 36%, transparent); background: var(--dshc-dm-danger-soft); }
.dshc-dm-event[data-risk='warning'] .dshc-dm-dot { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 34%, transparent); background: var(--dshc-dm-warning-soft); }

.dshc-dm-event-body {
  min-width: 0; margin: 5px 0 3px; padding: 8px 10px 9px;
  border: 1px solid transparent; border-radius: 9px; cursor: pointer;
  transition: background .14s ease, border-color .14s ease;
}
.dshc-dm-event-body:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 62%, transparent); border-color: var(--dsw-alias-border-l1); }
.dshc-dm-event-body:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-dm-event[data-expanded='true'] .dshc-dm-event-body { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 74%, transparent); border-color: var(--dsw-alias-border-l2); }
.dshc-dm-event[data-risk='danger'] .dshc-dm-event-body { background: var(--dshc-dm-danger-soft); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); }
.dshc-dm-event[data-risk='warning'] .dshc-dm-event-body { background: var(--dshc-dm-warning-soft); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, transparent); }
.dshc-dm-event-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-who { font-size: 9.5px; font-weight: 550; }
.dshc-dm-who[data-actor='commander'] { color: var(--dsw-alias-brand-primary); }
.dshc-dm-who[data-actor='user'] { color: var(--dshc-dm-user); }
.dshc-dm-who[data-actor='session'] { color: var(--dsw-alias-state-success-primary); }
.dshc-dm-who[data-actor='host'] { color: var(--dsw-alias-label-quaternary); }
.dshc-dm-kind { display: inline-flex; align-items: center; height: 19px; padding: 0 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 9.5px; font-weight: 550; }
.dshc-dm-kind[data-tone='brand'] { color: var(--dsw-alias-brand-primary); background: var(--dshc-dm-brand-soft); }
.dshc-dm-kind[data-tone='success'] { color: var(--dsw-alias-state-success-primary); background: var(--dshc-dm-success-soft); }
.dshc-dm-kind[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); background: var(--dshc-dm-warning-soft); }
.dshc-dm-kind[data-tone='danger'] { color: var(--dsw-alias-state-error-primary); background: var(--dshc-dm-danger-soft); }
.dshc-dm-risk { display: inline-flex; align-items: center; height: 19px; padding: 0 5px; border-radius: 4px; font-size: 9px; font-weight: 550; background: var(--dshc-dm-danger-soft); color: var(--dsw-alias-state-error-primary); }
.dshc-dm-risk[data-risk='warning'] { background: var(--dshc-dm-warning-soft); color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-time { margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-quaternary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshc-dm-time .abs { font-family: var(--dsh-font-family-code, monospace); font-size: 8.5px; }
.dshc-dm-time .rel { color: var(--dsw-alias-label-tertiary); font-size: 9px; }
.dshc-dm-time .sep { width: 2px; height: 2px; border-radius: 50%; background: var(--dsw-alias-label-quaternary); }
.dshc-dm-event[data-risk='danger'] .dshc-dm-time .rel { color: var(--dsw-alias-state-error-primary); }
.dshc-dm-chevron { width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-chevron svg { transition: transform .16s ease; }
.dshc-dm-event[data-expanded='true'] .dshc-dm-chevron svg { transform: rotate(180deg); }
.dshc-dm-summary {
  margin: 5px 0 0; color: var(--dsw-alias-label-secondary);
  font-size: 11.5px; line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  overflow-wrap: anywhere;
}
.dshc-dm-summary strong { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dshc-dm-event[data-risk='danger'] .dshc-dm-summary { color: var(--dsw-alias-label-primary); }
.dshc-dm-quote { margin: 6px 0 0; padding: 7px 9px; border-left: 2px solid var(--dsw-alias-border-l3); border-radius: 0 6px 6px 0; background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 62%, transparent); color: var(--dsw-alias-label-tertiary); font-size: 10.5px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-dm-impact { display: flex; align-items: flex-start; gap: 5px; margin-top: 6px; font-size: 9.5px; line-height: 1.5; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-impact svg { flex: none; margin-top: 1px; }
.dshc-dm-impact b { color: var(--dsw-alias-label-tertiary); font-weight: 550; }
.dshc-dm-impact[data-tone='danger'] { color: var(--dsw-alias-state-error-primary); }
.dshc-dm-impact[data-tone='danger'] b, .dshc-dm-impact[data-tone='danger'] svg { color: var(--dsw-alias-state-error-primary); }
.dshc-dm-impact[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-impact[data-tone='warning'] b, .dshc-dm-impact[data-tone='warning'] svg { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-impact[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.dshc-dm-impact[data-tone='success'] b, .dshc-dm-impact[data-tone='success'] svg { color: var(--dsw-alias-state-success-primary); }

/* expanded details */
.dshc-dm-details { margin-top: 8px; padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 76%, transparent); animation: dshc-dm-detail-in .16s ease both; }
@keyframes dshc-dm-detail-in { from { opacity: 0; transform: translateY(-2px); } to { opacity: 1; transform: none; } }
.dshc-dm-detail-head { display: flex; align-items: center; gap: 6px; margin-bottom: 7px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-dm-detail-head b { color: var(--dsw-alias-label-tertiary); font-weight: 600; }
.dshc-dm-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 12px; }
.dshc-dm-detail-cell { min-width: 0; }
.dshc-dm-detail-cell dt { color: var(--dsw-alias-label-quaternary); font-size: 9px; }
.dshc-dm-detail-cell dd { margin: 1px 0 0; color: var(--dsw-alias-label-secondary); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-dm-detail-cell dd[data-mono='true'] { font-family: var(--dsh-font-family-code, monospace); font-size: 9.5px; }
.dshc-dm-diff { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; }
.dshc-dm-diff-row { display: grid; grid-template-columns: 58px minmax(0, 1fr) 12px minmax(0, 1fr); gap: 5px; align-items: baseline; font-size: 9.5px; }
.dshc-dm-diff-row .k { color: var(--dsw-alias-label-quaternary); }
.dshc-dm-diff-row .before { color: var(--dsw-alias-label-tertiary); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, transparent); }
.dshc-dm-diff-row .arrow { color: var(--dsw-alias-label-quaternary); text-align: center; }
.dshc-dm-diff-row .after { color: var(--dsw-alias-label-primary); }
.dshc-dm-detail-quote-label { margin-top: 9px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-dm-detail-quote-label span { color: var(--dsw-alias-label-quaternary); }
.dshc-dm-detail-quote { margin: 3px 0 0; padding: 8px 9px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-dm-detail-quote[data-long='true'] { max-height: 150px; overflow-y: auto; }
.dshc-dm-detail-note { margin-top: 7px; padding: 6px 8px; border-radius: 6px; background: var(--dshc-dm-warning-soft); color: var(--dsw-alias-state-warn-primary); font-size: 9.5px; line-height: 1.5; }
.dshc-dm-detail-note[data-tone='danger'] { background: var(--dshc-dm-danger-soft); color: var(--dsw-alias-state-error-primary); }
.dshc-dm-detail-note[data-tone='neutral'] { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-tertiary); }
.dshc-dm-detail-actions { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
.dshc-dm-mini-acc { display: flex; flex-direction: column; gap: 4px; margin-top: 7px; }
.dshc-dm-mini-acc-row { display: flex; align-items: flex-start; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 9.8px; line-height: 1.5; }
.dshc-dm-mini-acc-row svg { flex: none; margin-top: 1px; color: var(--dsw-alias-state-success-primary); }
.dshc-dm-mini-acc-row[data-state='insufficient'] svg { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-mini-mat { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 7px; }
.dshc-dm-mini-mat span { display: inline-flex; align-items: center; gap: 3px; padding: 2px 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-tertiary); font-size: 9px; }
.dshc-dm-raw { margin-top: 8px; padding-top: 7px; border-top: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-quaternary); font-family: var(--dsh-font-family-code, monospace); font-size: 9px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }

/* footer */
.dshc-dm-foot {
  display: flex; flex-direction: column; gap: 8px; min-height: 61px; box-sizing: border-box;
  padding: 11px 20px; border-top: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-dm-foot-main { display: flex; align-items: center; gap: 9px; min-width: 0; }
.dshc-dm-foot-icon { width: 27px; height: 27px; flex: none; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-tertiary); }
.dshc-dm-foot-icon[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, transparent); background: var(--dshc-dm-warning-soft); }
.dshc-dm-foot-icon[data-tone='danger'] { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); background: var(--dshc-dm-danger-soft); }
.dshc-dm-foot-icon[data-tone='brand'] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); background: var(--dshc-dm-brand-soft); }
.dshc-dm-foot-icon[data-tone='success'] { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, transparent); background: var(--dshc-dm-success-soft); }
.dshc-dm-foot-maintext { flex: 1; min-width: 0; }
.dshc-dm-foot-maintext b { display: block; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-dm-foot-maintext span { display: block; margin-top: 1px; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-dm-foot-actions { flex: none; display: flex; align-items: center; gap: 7px; }
.dshc-dm-foot-actions .dshc-button { height: 32px; }
.dshc-dm-foot-hint { margin: 2px 0 0; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-dm-comment { padding: 10px 20px 0; background: var(--dsw-alias-bg-layer-2); }
.dshc-dm-comment-open { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 10px; color: var(--dsw-alias-label-tertiary); }
.dshc-dm-comment-box { display: flex; flex-direction: column; gap: 6px; }
.dshc-dm-comment-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.dshc-dm-comment-head b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dshc-dm-comment-head span { color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-dm-comment-box .dshc-field-textarea { min-height: 64px; }
.dshc-dm-comment-actions { display: flex; align-items: center; gap: 7px; }
.dshc-dm-comment-count { margin-right: auto; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; font-variant-numeric: tabular-nums; }
.dshc-dm-confirm { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--dsw-alias-label-primary); font-size: 11.5px; }
.dshc-dm-confirm .dshc-field-textarea { flex: 1 1 100%; min-height: 56px; }
.dshc-dm-confirm-actions { display: flex; gap: 8px; margin-left: auto; }
.dshc-dm-rework { display: flex; flex-direction: column; gap: 6px; }
.dshc-dm-rework .dshc-field-textarea { min-height: 64px; }
.dshc-dm-rework-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dshc-dm-rework-head b { color: var(--dsw-alias-label-primary); font-size: 11.5px; }
.dshc-dm-rework-head span { color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dshc-dm-rework-actions { display: flex; gap: 8px; }

/* empty / load more */
.dshc-dm-empty { min-height: 360px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 42px 24px; text-align: center; }
.dshc-dm-empty-icon { width: 46px; height: 46px; border-radius: 13px; display: inline-flex; align-items: center; justify-content: center; margin-bottom: 13px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-quaternary); }
.dshc-dm-empty h3 { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; font-weight: 600; }
.dshc-dm-empty p { margin: 5px 0 0; max-width: 42ch; color: var(--dsw-alias-label-quaternary); font-size: 10.5px; line-height: 1.6; }
.dshc-dm-empty--filter { min-height: 250px; padding: 30px; }
.dshc-dm-empty--filter .dshc-dm-empty-icon { width: 38px; height: 38px; border-radius: 10px; margin-bottom: 10px; }
.dshc-dm-empty--filter p { max-width: 36ch; }
.dshc-dm-next { width: min(390px, 100%); margin-top: 17px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); text-align: left; }
.dshc-dm-next-head { margin-bottom: 6px; color: var(--dsw-alias-label-quaternary); font-size: 9px; letter-spacing: .02em; }
.dshc-dm-next-step { display: flex; align-items: center; gap: 7px; padding: 5px 0; color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dshc-dm-next-step b { color: var(--dsw-alias-label-secondary); font-weight: 550; }
.dshc-dm-step-index { width: 16px; height: 16px; flex: none; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--dsw-alias-border-l2); border-radius: 50%; color: var(--dsw-alias-label-quaternary); font-family: var(--dsh-font-family-code, monospace); font-size: 8px; }
.dshc-dm-empty-actions { display: flex; gap: 7px; margin-top: 15px; }
.dshc-dm-load-more { width: calc(100% - 38px); margin: 10px 0 0 38px; padding: 8px 10px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-quaternary); font: inherit; font-size: 10px; text-align: center; cursor: pointer; }
.dshc-dm-load-more:hover { border-color: var(--dsw-alias-border-l3); color: var(--dsw-alias-label-tertiary); }
.dshc-dm-end { display: flex; align-items: center; justify-content: center; gap: 6px; margin: 8px 0 0 38px; padding: 10px 0; color: var(--dsw-alias-label-quaternary); font-size: 9px; }
.dshc-dm-end::before, .dshc-dm-end::after { content: ''; flex: 1; height: 1px; background: var(--dsw-alias-border-l1); }
.dshc-dm-small-hint { display: flex; align-items: flex-start; gap: 7px; margin: 8px 0 0 38px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-quaternary); font-size: 9.5px; line-height: 1.55; }
.dshc-dm-small-hint svg { flex: none; margin-top: 1px; }
.dshc-dm-toast { position: fixed; z-index: 60; left: 50%; bottom: 24px; transform: translateX(-50%); padding: 7px 11px; border: 1px solid var(--dsw-alias-border-l3); border-radius: 7px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10.5px; box-shadow: 0 10px 26px var(--dsw-alias-bg-mask-2); }
.dshc-dm-body > .dshc-board-state { grid-column: 1 / -1; }
.dshc-dm > .dshc-board-state { padding: 24px; }

@media (max-width: 1180px) {
  .dshc-dm { width: calc(100vw - 40px); }
  .dshc-dm-body { grid-template-columns: 348px minmax(0, 1fr); }
}
@media (max-width: 960px) {
  .dshc-dm { width: calc(100vw - 24px); height: calc(100vh - 24px); }
  .dshc-dm-body { display: block; overflow-y: auto; }
  .dshc-dm-meta { overflow: visible; border-right: 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
  .dshc-dm-timeline { min-height: 0; }
  .dshc-dm-timeline-scroll { overflow: visible; padding: 4px 16px 24px; }
  .dshc-dm-group-head { position: static; }
  .dshc-dm-head { padding: 14px 16px 12px; }
  .dshc-dm-title { font-size: 18px; }
  .dshc-dm-title-input { font-size: 18px; }
  .dshc-dm-foot { padding: 10px 14px; }
  .dshc-dm-timeline-toolbar { padding: 13px 16px 10px; }
}
@media (max-width: 640px) {
  .dshc-dm { left: 0; top: 0; transform: none; width: 100vw; height: 100dvh; border-radius: 0; border: 0; animation: none; }
  .dshc-dm-head { flex-wrap: wrap; gap: 10px; }
  .dshc-dm-head-actions { margin-left: auto; }
  .dshc-dm-open span { display: none; }
  .dshc-dm-open { width: 30px; padding: 0; justify-content: center; }
  .dshc-dm-taskid { display: none; }
  .dshc-dm-title { font-size: 17px; white-space: normal; }
  .dshc-dm-title-input { font-size: 17px; white-space: normal; }
  .dshc-dm-submeta { margin-top: 5px; }
  .dshc-dm-foot { flex-wrap: wrap; gap: 8px; }
  .dshc-dm-foot-main { flex-wrap: wrap; }
  .dshc-dm-foot-maintext { flex-basis: calc(100% - 36px); }
  .dshc-dm-foot-actions { width: 100%; }
  .dshc-dm-foot-actions .dshc-button { flex: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .dshc-dm, .dshc-dm-backdrop, .dshc-dm-details { animation: none; }
  .dshc-dm-chevron svg, .dshc-dm-group-toggle svg { transition: none; }
}

@media (max-width: 720px) {
  .dshc-board-columns { padding: 10px 12px 16px; }
  .dshc-board-drawer { width: 100%; }
}

/* --------------------------------------- M3 approval card & badges */
.dshc-ball-badge[data-kind='blocked'] { background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-on-color); }
.dshc-badge-hints {
  flex: none; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  padding: 6px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-badge-summary { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-badge-chip {
  padding: 1px 8px; border-radius: 999px; font-family: inherit; font-size: 10.5px; cursor: pointer;
  color: var(--dsw-alias-label-secondary); background: transparent;
  border: 1px solid var(--dsw-alias-border-l2);
}
.dshc-badge-chip:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-badge-chip[data-kind='approval'] { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dshc-badge-chip[data-kind='review'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-badge-chip[data-kind='blocked'] { color: var(--dsw-alias-state-error-primary); }
.dshc-approval-card {
  display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 12px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-brand-primary);
  pointer-events: auto;
}
.dshc-approval-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dshc-approval-title { font-size: 12.5px; font-weight: 600; }
.dshc-approval-counter { display: flex; align-items: center; gap: 4px; margin-left: auto; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-approval-meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dshc-approval-summary { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-approval-task { font-size: 13px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-approval-cmd {
  padding: 7px 8px; border-radius: 7px; background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l1);
  font-family: var(--dsh-font-family-code); font-size: 11px; line-height: 1.5;
  color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere;
}
.dshc-approval-cmd code { font-family: inherit; }
.dshc-approval-error { font-size: 11.5px; color: var(--dsw-alias-state-error-primary); }
.dshc-approval-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; align-items: center; }
.dshc-approval-spacer { flex: 1; min-width: 4px; }
/* ------------------------------------------------------- question card */
.dshc-question-card {
  display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 12px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-selected);
  pointer-events: auto;
}
.dshc-question-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dshc-question-title { font-size: 12.5px; font-weight: 600; }
.dshc-question-counter, .dshc-question-queue { display: flex; align-items: center; gap: 4px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-question-queue { margin-left: auto; }
.dshc-question-body { display: flex; flex-direction: column; gap: 6px; }
.dshc-question-label { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-question-text { font-size: 13px; font-weight: 600; line-height: 1.5; color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-question-detail {
  max-height: 96px; overflow: auto; padding: 7px 8px; border-radius: 7px;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
  font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere;
}
.dshc-question-options { display: flex; flex-direction: column; gap: 4px; }
.dshc-question-option {
  display: flex; flex-direction: column; gap: 2px; text-align: left; cursor: pointer;
  padding: 7px 9px; border-radius: 8px; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2);
}
.dshc-question-option[data-selected='true'] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dshc-question-option:disabled { cursor: default; opacity: .55; }
.dshc-question-option-label { font-weight: 500; }
.dshc-question-option-desc { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dshc-question-hint { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-question-custom { min-height: 46px; }
.dshc-question-error { font-size: 11.5px; color: var(--dsw-alias-state-error-primary); }
.dshc-question-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; align-items: center; }

.dshc-decision {
  border: 1px solid var(--dsw-alias-border-l1);
  border-left: 2px solid var(--dsw-alias-brand-primary);
  border-radius: 8px; background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
.dshc-decision-head {
  display: flex; align-items: center; gap: 7px; padding: 7px 9px;
  cursor: pointer; list-style: none; font-size: 11.5px;
}
.dshc-decision-head::-webkit-details-marker { display: none; }
.dshc-decision-head::after {
  content: "›"; margin-left: 2px; color: var(--dsw-alias-label-quaternary);
  font-size: 13px; line-height: 1; transition: transform .16s cubic-bezier(.4,0,.2,1);
}
.dshc-decision[open] .dshc-decision-head::after { transform: rotate(90deg); }
.dshc-decision-icon {
  display: inline-grid; place-items: center; width: 15px; height: 15px; flex: none;
  border-radius: 50%; background: var(--dsw-alias-state-success-secondary);
  color: var(--dsw-alias-state-success-primary); font-size: 9px; font-weight: 700;
}
.dshc-decision-title { font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshc-decision-action { color: var(--dsw-alias-label-primary); }
.dshc-decision-target { color: var(--dsw-alias-label-tertiary); font-size: 10.5px; }
.dshc-decision-time { margin-left: auto; color: var(--dsw-alias-label-quaternary); font-size: 9.5px; }
.dshc-decision-raw {
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base); padding: 7px 9px;
}
.dshc-decision-raw-caption { margin-bottom: 4px; font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-decision-raw pre {
  margin: 0; font-family: var(--dsh-font-family-code); font-size: 9.5px; line-height: 1.6;
  color: var(--dsw-alias-label-tertiary); white-space: pre-wrap; overflow-wrap: anywhere;
}
.dshc-system-card {
  display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2); border-left: 2px solid var(--dsw-alias-brand-primary);
}
.dshc-system-card[data-kind='board-edit'] { border-left-color: var(--dsw-alias-state-warn-primary); }
.dshc-system-card-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dshc-system-card-title { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshc-system-card-meta { font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-system-card-body { font-size: 12px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); }
.dshc-system-card-body--markdown { white-space: normal; overflow-x: auto; }
/* ------------------------------------ settings: binding session picker */
.dshc-binding-picker {
  display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 8px;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-binding-picker .dshc-session-list { max-height: 196px; }
.dshc-session-row[data-bound='true'] { border-color: var(--dsw-alias-state-success-primary); }
.dshc-session-row[data-bound='true'] .dshc-session-meta { color: var(--dsw-alias-state-success-primary); }

/* --------------------------------------- C panel: status bar / sheet */
.dshc-panel-head-fill { flex: 1; min-width: 0; }

.dshc-statusbar {
  flex: none; display: flex; align-items: center; gap: 6px;
  width: 100%; height: 32px; box-sizing: border-box;
  padding: 0 9px 0 12px; border: 0; border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font-family: inherit; font-size: 11px; text-align: left; cursor: pointer;
}
.dshc-statusbar:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-statusbar:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: -2px; }
.dshc-status-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-quaternary); }
.dshc-status-dot[data-status='bound'] { background: var(--dsw-alias-state-success-primary); }
.dshc-status-dot[data-status='broken'] { background: var(--dsw-alias-state-error-primary); }
.dshc-status-dot[data-status='unknown'] { background: var(--dsw-alias-state-warn-primary); }
.dshc-status-session {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 11.5px; color: var(--dsw-alias-label-primary);
}
.dshc-status-chips { flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 4px; overflow: hidden; }
.dshc-status-chips .dshc-chip { flex: none; padding: 0 6px; font-size: 9.5px; line-height: 17px; }
.dshc-status-conn { flex: none; font-size: 9.5px; color: var(--dsw-alias-label-tertiary); padding-left: 2px; }
.dshc-status-conn[data-conn='live'] { color: var(--dsw-alias-state-success-primary); }
.dshc-status-conn[data-conn='polling'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-status-conn[data-conn='offline'] { color: var(--dsw-alias-state-error-primary); }
.dshc-status-chevron { flex: none; display: flex; color: var(--dsw-alias-label-quaternary); }

.dshc-status-layer { position: absolute; inset: 0; z-index: 30; pointer-events: none; }
.dshc-status-scrim { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1); pointer-events: auto; }
.dshc-status-pop {
  position: absolute; z-index: 1; top: 46px; left: 8px; right: 8px;
  max-height: calc(100% - 56px); overflow-y: auto; padding: 12px; box-sizing: border-box;
  border-radius: 12px; background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 16px 44px var(--dsw-alias-bg-mask-2); pointer-events: auto;
}
.dshc-status-pop-head { display: flex; align-items: center; gap: 8px; }
.dshc-status-pop-title { font-size: 13px; font-weight: 600; }
.dshc-status-pop-sub { flex: 1; min-width: 0; font-size: 9.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-status-block { padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-status-label { margin-bottom: 6px; font-size: 10px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshc-status-kv { display: grid; grid-template-columns: 60px minmax(0, 1fr); gap: 6px 9px; margin: 0; font-size: 11px; }
.dshc-status-kv dt { color: var(--dsw-alias-label-tertiary); }
.dshc-status-kv dd { margin: 0; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dshc-status-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 9px; }
.dshc-status-hint { font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-status-tasks { display: flex; flex-direction: column; gap: 4px; }
.dshc-status-task {
  display: flex; align-items: center; gap: 8px; padding: 4px 7px; border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-status-task-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dshc-status-conn-line { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dshc-status-conn-line[data-conn='live'] { color: var(--dsw-alias-state-success-primary); }
.dshc-status-conn-line[data-conn='polling'] { color: var(--dsw-alias-state-warn-primary); }

.dshc-composer { position: relative; }
.dshc-pending-fab {
  position: absolute; right: 10px; bottom: calc(100% + 8px); z-index: 5;
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 9px;
  border-radius: 8px; border: 1px solid var(--dsw-alias-state-warn-primary);
  background: var(--dsw-alias-state-warn-secondary); color: var(--dsw-alias-state-warn-primary);
  font-family: inherit; font-size: 10.5px; font-weight: 600; cursor: pointer;
  box-shadow: 0 8px 22px var(--dsw-alias-bg-mask-1);
}
.dshc-pending-fab:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshc-pending-fab:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }

.dshc-sheet-layer { position: fixed; inset: 0; z-index: 1200; pointer-events: none; }
/* 从下往上的抽屉：整窗底部弹出、内容限宽，与 DSH 官方提问/审批抽屉同形。 */

.dshc-sheet-scrim {
  position: absolute; left: 0; right: 0; top: 76px; bottom: 0;
  background: var(--dsw-alias-bg-mask-1); pointer-events: auto;
}
.dshc-sheet {
  position: absolute; z-index: 1; left: 50%; right: auto; bottom: 0; transform: translateX(-50%);
  width: min(680px, calc(100% - 24px)); max-height: min(80vh, 640px);
  display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-layer-1);
  border-top: 1px solid var(--dsw-alias-border-l2);
  border-radius: 16px 16px 0 0;
  box-shadow: 0 -18px 44px var(--dsw-alias-bg-mask-2);
  pointer-events: auto;
}
.dshc-sheet-grab { width: 34px; height: 4px; border-radius: 2px; background: var(--dsw-alias-border-l2); margin: 6px auto 0; flex: none; }
.dshc-sheet-head {
  flex: none; display: flex; align-items: center; gap: 7px; padding: 6px 10px 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2);
}
.dshc-sheet-title { display: flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 600; }
.dshc-sheet-count {
  display: inline-grid; place-items: center; min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: 8px; background: var(--dsw-alias-state-warn-secondary);
  color: var(--dsw-alias-state-warn-primary); font-size: 9.5px; font-weight: 700;
}
.dshc-sheet-sub { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-sheet-body {
  flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px 12px;
  display: flex; flex-direction: column; gap: 9px;
  scrollbar-width: thin; scrollbar-color: var(--dsh-scrollbar-thumb) transparent;
  -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 14px), transparent);
  mask-image: linear-gradient(to bottom, #000 calc(100% - 14px), transparent);
}
.dshc-sheet-body > * { flex: 0 0 auto; }
.dshc-sheet .dshc-dispatch-sent { margin: 0 0 8px; }
.dshc-sheet-foot {
  flex: none; display: flex; align-items: center; gap: 6px; padding: 7px 12px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 9px; color: var(--dsw-alias-label-quaternary);
}
.dshc-sheet-foot-fill { flex: 1; }
.dshc-sheet-empty { padding: 18px 8px; text-align: center; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-dispatch-sent--strip { margin: 0 14px 8px; }

@keyframes dshc-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) {
  .dshc-board-card, .dshc-board-card:hover { transition: none; }
  .dshc-board-card:hover { transform: none; }
  .dshc-ball, .dshc-button, .dshc-input { transition: none; }
  .dshc-ball:hover, .dshc-ball:active { transform: none; }
  .dshc-ball[data-busy='true']::after { animation: none; }
}
@media (max-width: 560px) {
  .dshc-panel { left: 12px; right: 12px; width: auto; bottom: 84px; max-height: calc(100vh - 100px); height: min(660px, calc(100vh - 100px)); }
  .dshc-grid { grid-template-columns: minmax(0, 1fr); }
}

/* ------------------------------------------------------------------ M5 多轮详情 */
.dshc-d-head { position: relative; }
.dshc-d-head-actions { position: absolute; top: 10px; right: 12px; z-index: 2; margin: 0; }
.dshc-d-title { margin-top: 18px; padding-right: 64px; font-size: 19px; }

.dshc-d-current-workspace {
  flex: none; margin-left: 2px; padding: 0 5px; border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary);
  font-size: 9.5px; font-style: normal;
}
.dshc-d-rounds {
  display: flex; align-items: center; gap: 8px; min-width: 0;
  margin: 12px 0 0; padding: 10px 0 2px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
/* 轮次导航是「编号轨道」：只放序号，轮数再多也只是横向滚动，不再把标题/目标挤成三行。 */
.dshc-d-rounds-label { flex: none; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-d-rounds-track {
  display: flex; align-items: center; gap: 6px; min-width: 0; padding: 2px 1px;
  overflow-x: auto; overflow-y: hidden;
  scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l2) transparent;
}
.dshc-d-rounds-track::-webkit-scrollbar { height: 4px; }
.dshc-d-rounds-track::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); border-radius: 2px; }
.dshc-d-rounds-track[data-overflow='start'] {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 18px);
  mask-image: linear-gradient(to right, transparent 0, #000 18px);
}
.dshc-d-rounds-track[data-overflow='end'] {
  -webkit-mask-image: linear-gradient(to left, transparent 0, #000 18px);
  mask-image: linear-gradient(to left, transparent 0, #000 18px);
}
.dshc-d-rounds-track[data-overflow='both'] {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 18px, #000 calc(100% - 18px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 18px, #000 calc(100% - 18px), transparent 100%);
}
.dshc-d-rounds-total { flex: none; margin-left: auto; font-size: 10px; color: var(--dsw-alias-label-quaternary); white-space: nowrap; }
.dshc-d-round-tab {
  flex: none; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 11.5px; white-space: nowrap; cursor: pointer;
}
.dshc-d-round-tab:hover { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dshc-d-round-tab:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: -2px; }
.dshc-d-round-tab[data-current='true'] {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);
  color: var(--dsw-alias-label-primary); font-weight: 600;
}
.dshc-d-round-tab b { font-weight: inherit; }
.dshc-d-round-tab em { font-style: normal; font-size: 9.5px; font-weight: 500; color: var(--dsw-alias-brand-primary); }
.dshc-d-rounds-body { display: flex; flex-direction: column; }
.dshc-d-round { padding-top: 12px; }
.dshc-d-round + .dshc-d-round { margin-top: 4px; }
.dshc-d-round-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 0 7px; border-top: 1px solid var(--dsw-alias-border-l1);
}
.dshc-d-round[data-current='true'] .dshc-d-round-head { border-top-color: var(--dsw-alias-border-l2); }
.dshc-d-round-head-main { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.dshc-d-round-index { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 700; }
.dshc-d-round-target { color: var(--dsw-alias-label-secondary); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-d-round-current { padding: 0 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary); font-size: 9.5px; }
.dshc-d-round-head-right { display: flex; align-items: center; gap: 7px; flex: none; color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dshc-d-round-time { font-family: monospace; font-size: 10px; }
.dshc-d-round-acc { padding: 0 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-state-success-primary); font-size: 9.5px; font-weight: 600; }
.dshc-d-link { padding: 0; border: 0; background: none; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 10.5px; cursor: pointer; }
.dshc-d-link:hover { text-decoration: underline; }
.dshc-d-round-summary { margin: 0 0 2px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-d-round-events { position: relative; margin-left: 4px; padding-left: 18px; }
/* 轮次时间线竖线：放在独立 pseudo 上，避免 border-l1 在深色主题里过淡到看不见。 */
.dshc-d-round-events::before {
  content: ""; position: absolute; left: 0; top: 2px; bottom: 2px; width: 1px;
  background: var(--dsw-alias-border-l2); pointer-events: none;
}
.dshc-d-round-ev { position: relative; padding: 10px 0 2px; }
.dshc-d-round-rail { position: absolute; left: -23px; top: 16px; width: 9px; height: 9px; display: grid; place-items: center; }
.dshc-d-round-rail span {
  width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-tertiary);
  box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-1);
}
.dshc-d-round-ev[data-kind='user'] .dshc-d-round-rail span { background: var(--dsw-alias-state-warn-primary); }
.dshc-d-round-ev[data-kind='dispatch'] .dshc-d-round-rail span { background: var(--dsw-alias-brand-primary); }
.dshc-d-round-ev[data-kind='session'] .dshc-d-round-rail span { background: var(--dsw-alias-label-secondary); }
.dshc-d-round-ev[data-kind='report'] .dshc-d-round-rail span,
.dshc-d-round-ev[data-kind='accept'] .dshc-d-round-rail span { background: var(--dsw-alias-state-success-primary); }
.dshc-d-round-ev[data-kind='block'] .dshc-d-round-rail span,
.dshc-d-round-ev[data-kind='cancel'] .dshc-d-round-rail span { background: var(--dsw-alias-state-error-primary); }
.dshc-d-round-ev[data-kind='recover'] .dshc-d-round-rail span { background: var(--dsw-alias-state-success-primary); }
.dshc-d-round-ev[data-kind='edit'] .dshc-d-round-rail span,
.dshc-d-round-ev[data-kind='user_edit'] .dshc-d-round-rail span,
.dshc-d-round-ev[data-kind='set_dependencies'] .dshc-d-round-rail span { background: var(--dsw-alias-label-secondary); }
.dshc-d-actor {
  padding: 0 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-tertiary); font-size: 9px;
}
.dshc-d-actor[data-actor='commander'] { color: var(--dsw-alias-brand-primary); }
.dshc-d-actor[data-actor='user'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-d-diff { list-style: none; margin: 5px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.dshc-d-diff li {
  display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap;
  color: var(--dsw-alias-label-tertiary); font-size: 10.5px; line-height: 1.5; overflow-wrap: anywhere;
}
.dshc-d-diff li > span:first-child { flex: none; color: var(--dsw-alias-label-quaternary); }
.dshc-d-diff b { color: var(--dsw-alias-label-primary); font-weight: 500; }
.dshc-d-diff i { color: var(--dsw-alias-label-quaternary); font-style: normal; }
.dshc-d-diff-added { color: var(--dsw-alias-state-success-primary); }
.dshc-d-diff-removed { color: var(--dsw-alias-state-error-primary); text-decoration: line-through; }
.dshc-d-round-ev-main { min-width: 0; }
.dshc-d-round-ev-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dshc-d-round-ev-meta time { font-family: monospace; font-size: 10px; color: var(--dsw-alias-label-quaternary); }
.dshc-d-round-ev-kind { color: var(--dsw-alias-label-secondary); font-weight: 600; font-size: 10.5px; }
.dshc-d-round-source { padding: 0 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary); font-size: 9px; }
.dshc-d-round-ev .dshc-d-round-target { margin-left: auto; }
.dshc-d-user-quote {
  margin: 6px 0 0; padding: 9px 12px 9px 30px; position: relative;
  border: 1px solid var(--dsw-alias-border-l1); border-left: 2px solid var(--dsw-alias-state-warn-primary);
  border-radius: 0 9px 9px 0; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere;
}
.dshc-d-user-quote::before { content: '“'; position: absolute; left: 9px; top: 2px; color: var(--dsw-alias-state-warn-primary); font-family: Georgia, serif; font-size: 22px; line-height: 1; opacity: .8; }
.dshc-d-brief-card { margin-top: 6px; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-2); }
.dshc-d-brief-head { display: flex; align-items: center; gap: 7px; color: var(--dsw-alias-label-tertiary); font-size: 10px; }
.dshc-d-brief-head b { color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.dshc-d-brief-head .dshc-d-link { margin-left: auto; }
.dshc-d-brief {
  position: relative; margin: 7px 0 0; padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-left: 2px solid var(--dsw-alias-brand-primary);
  border-radius: 0 7px 7px 0; background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 11px; line-height: 1.7;
  white-space: pre-wrap; overflow-wrap: anywhere; max-height: 8em; overflow: hidden;
}
.dshc-d-brief[data-open='true'] { max-height: none; }
.dshc-d-brief:not([data-open='true'])::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 24px;
  background: linear-gradient(transparent, var(--dsw-alias-bg-layer-1)); pointer-events: none;
}
.dshc-d-brief-empty { margin: 7px 0 0; color: var(--dsw-alias-label-quaternary); font-size: 10.5px; }
.dshc-d-brief-card .dshc-d-receipt { margin-top: 7px; }
.dshc-d-round-sessions { display: flex; flex-direction: column; gap: 0; }
.dshc-d-round-ok { color: var(--dsw-alias-state-success-primary); font-size: 9.5px; font-weight: 600; }
.dshc-d-round-text { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }
.dshc-d-round-ev .dshc-d-conclusion { margin-top: 6px; }
.dshc-d-round-ev .dshc-d-check { margin-top: 6px; }
.dshc-d-pending-continue {
  margin: 12px 0 0; padding: 9px 11px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
}
.dshc-d-pending-head { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.dshc-d-pending-head time { color: var(--dsw-alias-label-quaternary); font-family: monospace; font-size: 10px; }
.dshc-d-pending-continue p { margin: 4px 0 0; color: var(--dsw-alias-label-primary); font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-d-accept-note {
  margin: 14px 0 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-d-accept-note-head { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.dshc-d-accept-note-head em { font-style: normal; color: var(--dsw-alias-brand-primary); }
.dshc-d-accept-note p { margin: 4px 0 0; color: var(--dsw-alias-label-primary); font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-d-now { display: flex; align-items: flex-start; gap: 9px; margin: 14px 0 0; padding: 11px 0 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-now-dot { width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; background: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
.dshc-d-now-main strong { display: block; font-size: 11.5px; color: var(--dsw-alias-label-primary); }
.dshc-d-now-main p { margin: 1px 0 0; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-d-rework-head { display: flex; align-items: baseline; gap: 8px; }
.dshc-d-rework-head b { font-size: 11.5px; color: var(--dsw-alias-label-primary); }
.dshc-d-rework-head span { color: var(--dsw-alias-label-tertiary); font-size: 10px; }


/* 方案 A：报告级「依据与材料」（链接 / 文档 / 图片） */
.dshc-d-conclusion-sources {
  display: flex; align-items: center; gap: 8px;
  margin-top: 7px; padding-top: 6px;
  border-top: 1px dashed var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary); font-size: 10px;
}
.dshc-d-conclusion-sources > span { flex: 1; min-width: 0; }
.dshc-d-round-report-badges { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dshc-d-round-mat, .dshc-d-mat-badge {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 1px 5px; border-radius: 5px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary);
  font-size: 9.5px; white-space: nowrap;
}
.dshc-d-mat { margin-top: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; scroll-margin-top: 12px; }
.dshc-d-mat-head {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px;
  padding: 8px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dshc-d-mat-title { color: var(--dsw-alias-label-primary); font-size: 10.5px; font-weight: 700; letter-spacing: .02em; }
.dshc-d-mat-count {
  min-width: 17px; height: 17px; padding: 0 5px;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);
  color: var(--dsw-alias-brand-primary); font-size: 9.5px; font-weight: 700;
}
.dshc-d-mat-sum { color: var(--dsw-alias-label-tertiary); font-size: 9.5px; }
.dshc-d-mat-toggle { margin-left: auto; font-size: 10px; }
.dshc-d-mat-body { padding: 8px 10px 9px; }
.dshc-d-mat-gallery { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.dshc-d-mat-gallery[data-count='1'] { grid-template-columns: 1fr; }
.dshc-d-mat-shot {
  min-width: 0; padding: 0; overflow: hidden; text-align: left; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: inherit;
}
.dshc-d-mat-shot:hover { border-color: var(--dsw-alias-border-l2); }
.dshc-d-mat-shot-img { position: relative; display: block; aspect-ratio: 16 / 10; overflow: hidden; background: #0b0c0e; }
.dshc-d-mat-shot-img img { width: 100%; height: 100%; display: block; object-fit: cover; object-position: top center; }
.dshc-d-mat-shot-zoom {
  position: absolute; right: 5px; bottom: 5px; width: 20px; height: 20px;
  display: grid; place-items: center; border-radius: 5px;
  background: rgba(10, 12, 16, .7); color: #fff; opacity: 0;
  transition: opacity .15s ease;
}
.dshc-d-mat-shot:hover .dshc-d-mat-shot-zoom { opacity: 1; }
.dshc-d-mat-shot-cap { display: block; padding: 5px 7px 6px; }
.dshc-d-mat-shot-cap b { display: block; color: var(--dsw-alias-label-primary); font-size: 10px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-mat-shot-cap small { display: block; margin-top: 1px; color: var(--dsw-alias-label-tertiary); font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-mat-list { margin: 7px 0 0; padding: 0; list-style: none; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-mat-list li { border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-mat-row {
  width: 100%; display: flex; align-items: center; gap: 8px;
  padding: 6px 2px; border: 0; background: transparent; color: inherit;
  text-align: left; cursor: pointer;
}
.dshc-d-mat-row:hover { background: var(--dsw-alias-bg-layer-1); }
.dshc-d-mat-icon {
  width: 23px; height: 23px; flex: none; display: grid; place-items: center;
  border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
}
.dshc-d-mat-icon[data-kind='file'] { color: var(--dsw-alias-state-success-primary); }
.dshc-d-mat-icon[data-kind='image'] { color: var(--dsw-alias-brand-primary); }
.dshc-d-mat-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0; }
.dshc-d-mat-main b { color: var(--dsw-alias-label-primary); font-size: 10.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-mat-main small { color: var(--dsw-alias-label-tertiary); font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-mat-trail { flex: none; display: grid; place-items: center; color: var(--dsw-alias-label-quaternary); }
.dshc-d-mat-row:hover .dshc-d-mat-trail { color: var(--dsw-alias-brand-primary); }
.dshc-d-mat-more {
  width: 100%; height: 26px; margin-top: 5px;
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: var(--dsw-alias-label-tertiary); font-size: 9.5px; cursor: pointer;
}
.dshc-d-mat-more:hover { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); }
.dshc-d-mat-notice { margin: 6px 0 0; padding: 5px 8px; border: 1px solid rgba(234, 179, 8, .35); border-radius: 6px; background: rgba(234, 179, 8, .12); color: #f0c453; font-size: 9.5px; line-height: 1.5; }
.dshc-d-mat-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
.dshc-d-mat-chip {
  display: inline-flex; align-items: center; gap: 3px;
  height: 20px; padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font-family: inherit; font-size: 9.5px; cursor: pointer;
}
.dshc-d-mat-chip:hover { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.dshc-d-mat-chip-more { display: inline-flex; align-items: center; padding: 0 4px; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; }

/* 图片灯箱 */
.dshc-d-lb { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 18px; }
.dshc-d-lb-scrim { position: absolute; inset: 0; border: 0; background: rgba(0, 0, 0, .66); backdrop-filter: blur(3px); cursor: pointer; }
.dshc-d-lb-card { position: relative; z-index: 1; width: min(560px, 100%); max-height: calc(100vh - 36px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 28px 80px rgba(0, 0, 0, .55); }
.dshc-d-lb-head { display: flex; align-items: center; gap: 8px; padding: 9px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-lb-count { padding: 1px 6px; border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary); font-size: 9.5px; }
.dshc-d-lb-kicker { color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 600; }
.dshc-d-lb-close { margin-left: auto; width: 24px; height: 24px; display: grid; place-items: center; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.dshc-d-lb-close:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dshc-d-lb-stage { position: relative; min-height: 0; display: grid; place-items: center; padding: 10px 34px; background: #0b0c0e; }
.dshc-d-lb-stage img { max-width: 100%; max-height: 52vh; display: block; border-radius: 6px; object-fit: contain; }
.dshc-d-lb-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 25px; height: 25px; display: grid; place-items: center; border: 1px solid rgba(255, 255, 255, .18); border-radius: 50%; background: rgba(20, 22, 27, .72); color: #fff; cursor: pointer; }
.dshc-d-lb-nav:hover { background: rgba(20, 22, 27, .95); }
.dshc-d-lb-nav.prev { left: 7px; }
.dshc-d-lb-nav.next { right: 7px; }
.dshc-d-lb-foot { display: flex; align-items: flex-end; gap: 10px; padding: 10px 12px 12px; }
.dshc-d-lb-copy { flex: 1; min-width: 0; }
.dshc-d-lb-copy b { display: block; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-lb-copy small { display: block; margin-top: 1px; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-lb-actions { display: flex; gap: 6px; flex: none; }
.dshc-d-lb-btn { display: inline-flex; align-items: center; gap: 4px; height: 27px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 10.5px; cursor: pointer; }
.dshc-d-lb-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dshc-d-lb-btn.primary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: #fff; }

/* 本地文件预览弹层：按类型渲染（Markdown / HTML sandbox / SVG / 文本），深色可滚动 */
.dshc-d-pv { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 18px; }
.dshc-d-pv-scrim { position: absolute; inset: 0; border: 0; background: rgba(0, 0, 0, .68); backdrop-filter: blur(3px); cursor: pointer; }
.dshc-d-pv-card { position: relative; z-index: 1; width: min(920px, 100%); max-height: calc(100vh - 36px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 28px 80px rgba(0, 0, 0, .55); }
.dshc-d-pv-head { display: flex; align-items: center; gap: 9px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshc-d-pv-main { flex: 1; min-width: 0; }
.dshc-d-pv-main b { display: block; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-pv-main small { display: block; margin-top: 1px; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-pv-tool { flex: none; display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 10px; cursor: pointer; }
.dshc-d-pv-tool:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dshc-d-pv-close { flex: none; width: 24px; height: 24px; display: grid; place-items: center; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.dshc-d-pv-close:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dshc-d-pv-body { flex: 1; min-height: 0; overflow: auto; padding: 12px; background: #0b0c0e; }
.dshc-d-pv-note { margin: 0; padding: 30px 12px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dshc-d-pv-fallback { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px 18px; text-align: center; }
.dshc-d-pv-fallback-icon { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary); }
.dshc-d-pv-fallback b { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 600; }
.dshc-d-pv-fallback[data-state='opened'] .dshc-d-pv-fallback-icon { color: var(--dsw-alias-state-success-primary); }
.dshc-d-pv-fallback[data-state='unavailable'] .dshc-d-pv-fallback-icon { color: var(--dsw-alias-state-warning-primary, #f0c453); }
.dshc-d-pv-path { max-width: 100%; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-family: monospace; font-size: 9.5px; line-height: 1.5; overflow-wrap: anywhere; }
.dshc-d-pv-hint { margin: 0; padding: 7px 10px; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; line-height: 1.55; }
.dshc-d-pv-trunc { margin: 0 0 8px; padding: 5px 8px; border: 1px solid rgba(234, 179, 8, .35); border-radius: 6px; background: rgba(234, 179, 8, .12); color: #f0c453; font-size: 9.5px; line-height: 1.5; }
.dshc-d-pv-md { padding: 2px 6px; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; }
.dshc-d-pv-md :is(h1, h2, h3, h4, h5, h6) { margin: .8em 0 .4em; font-weight: 600; line-height: 1.35; }
.dshc-d-pv-md h1 { font-size: 18px; }
.dshc-d-pv-md h2 { font-size: 15.5px; }
.dshc-d-pv-md h3 { font-size: 13.5px; }
.dshc-d-pv-md :is(ul, ol) { padding-left: 1.4em; }
.dshc-d-pv-md a { color: var(--dsw-alias-brand-primary); }
.dshc-d-pv-md pre { overflow: auto; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-2); font-size: 10.5px; }
.dshc-d-pv-md code { font-family: monospace; font-size: .92em; }
.dshc-d-pv-md :not(pre) > code { padding: 1px 4px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); }
.dshc-d-pv-md table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.dshc-d-pv-md :is(th, td) { padding: 4px 6px; border: 1px solid var(--dsw-alias-border-l1); text-align: left; }
.dshc-d-pv-md img { max-width: 100%; }
.dshc-d-pv-code { margin: 0; padding: 10px 12px; color: var(--dsw-alias-label-primary); font-family: monospace; font-size: 10.5px; line-height: 1.6; white-space: pre; overflow: auto; }
.dshc-d-pv-image { display: block; width: 100%; padding: 0; border: 0; background: transparent; cursor: zoom-in; }
.dshc-d-pv-image img { display: block; max-width: 100%; max-height: 64vh; margin: 0 auto; object-fit: contain; border-radius: 6px; }
.dshc-d-pv-foot { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.dshc-d-pv-foot-path { flex: 1; min-width: 0; color: var(--dsw-alias-label-tertiary); font-family: monospace; font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-d-pv-actions { display: flex; gap: 6px; flex: none; }
.dshc-d-pv-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 27px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 10.5px; text-decoration: none; cursor: pointer; }
.dshc-d-pv-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dshc-d-pv-btn.primary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: #fff; }
.dshc-d-pv-zoom { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 18px; background: rgba(0, 0, 0, .78); cursor: zoom-out; }
.dshc-d-pv-zoom img { max-width: 100%; max-height: 100%; border-radius: 6px; }
@media (max-width: 720px) {
  .dshc-d-lb { padding: 12px; }
  .dshc-d-lb-foot { flex-wrap: wrap; align-items: flex-start; }
  .dshc-d-lb-actions { width: 100%; justify-content: flex-end; }
  .dshc-d-pv { padding: 0; }
  .dshc-d-pv-card { width: 100%; max-height: 100vh; border: 0; border-radius: 0; }
  .dshc-d-pv-foot { flex-wrap: wrap; align-items: flex-start; }
  .dshc-d-pv-foot-path { flex-basis: 100%; }
  .dshc-d-pv-actions { width: 100%; justify-content: flex-end; }
}

/* --------------------------------------------------- settings v4 (layout B) */
/* 单一内容列：页头 + 顶部模块 tab + 可滚动卡片 + 常驻保存条。宿主设置页
   自己提供左侧「DSH 设置」导航，这里不再画第二套导航。 */
.dshc-settings {
  display: flex; flex-direction: column; height: 100%; min-height: 0; max-height: 100%;
  gap: 0; padding: 0; box-sizing: border-box;
  font-size: 13px; color: var(--dsw-alias-label-primary); pointer-events: auto;
}
.dshc-page-head {
  flex: none; display: flex; align-items: flex-start; justify-content: space-between;
  gap: 12px; padding: 2px 2px 12px;
}
.dshc-page-head-copy { min-width: 0; }
.dshc-page-title { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dshc-page-sub { margin: 2px 0 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.dshc-page-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex: none; padding-top: 4px; }

.dshc-settings-tabs {
  flex: none; display: flex; align-items: center; gap: 2px;
  padding: 0 2px 2px; margin-bottom: 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
}
.dshc-settings-tabs::-webkit-scrollbar { display: none; }
.dshc-settings-tab {
  position: relative; display: inline-flex; align-items: center; gap: 6px; flex: none;
  height: 34px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px 8px 0 0;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-family: inherit; font-size: 12px; line-height: 20px; cursor: pointer; white-space: nowrap;
}
.dshc-settings-tab:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-settings-tab[data-active='true'] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--dsw-alias-border-l1);
  border-bottom-color: var(--dsw-alias-bg-layer-1);
  font-weight: 500;
}
.dshc-settings-tab:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: -1px; }
.dshc-settings-tab-dot {
  width: 5px; height: 5px; flex: none; border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary);
}
.dshc-settings-tab-dot[data-dirty='false'] { visibility: hidden; }
.dshc-settings-icon { display: inline-block; flex: none; vertical-align: -2px; }

.dshc-settings-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 14px 2px 16px; }
.dshc-settings-panel { display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 760px; margin: 0 auto; }
.dshc-module-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dshc-module-title { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; }
.dshc-module-desc { margin: 2px 0 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.dshc-module-meta { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }

.dshc-pill {
  display: inline-flex; align-items: center; gap: 5px;
  height: 22px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font-size: 10.5px; line-height: 1; white-space: nowrap;
}
.dshc-pill-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.dshc-pill[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.dshc-pill[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-pill[data-tone='brand'] { color: var(--dsw-alias-brand-primary); }
.dshc-pill[data-tone='danger'] { color: var(--dsw-alias-state-error-primary); }
.dshc-badge {
  display: inline-flex; align-items: center; height: 18px; padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-tertiary);
  font-size: 10px; line-height: 1; font-weight: 400; white-space: nowrap;
}
.dshc-badge[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.dshc-badge[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-badge[data-tone='brand'] { color: var(--dsw-alias-brand-primary); }

.dshc-card-head { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.dshc-card-icon {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; border-radius: 8px;
  color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-card-fill { flex: 1; min-width: 0; }
.dshc-card-extra { flex: none; display: flex; align-items: center; gap: 5px; }
.dshc-card[data-focus] { scroll-margin-top: 12px; }

.dshc-bind-card { gap: 12px; }
.dshc-bind-main { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dshc-orb {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 38px; height: 38px; border-radius: 12px;
  color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
}
.dshc-orb-rotation { color: var(--dsw-alias-brand-primary); }
.dshc-bind-copy { flex: 1; min-width: 0; }
.dshc-bind-name { font-size: 14px; line-height: 20px; font-weight: 600; }
.dshc-bind-meta { margin-top: 1px; font-size: 11.5px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-binding-side { flex: none; display: flex; align-items: center; gap: 8px; }
.dshc-bind-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }
.dshc-bind-stat { min-width: 0; padding-right: 10px; }
.dshc-bind-stat + .dshc-bind-stat { border-left: 1px solid var(--dsw-alias-border-l1); padding-left: 12px; }
.dshc-bind-stat-label { font-size: 10.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.dshc-bind-stat-value { margin-top: 1px; font-size: 12px; line-height: 18px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-mono { font-family: var(--dsh-font-family-code); font-size: 10.5px; }

.dshc-toggle-row { display: flex; align-items: flex-start; gap: 12px; padding: 1px 0; }
.dshc-toggle-row[data-disabled='true'] { opacity: .6; }
.dshc-toggle-copy { flex: 1; min-width: 0; }
.dshc-toggle-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-primary); }
.dshc-toggle-desc { margin-top: 2px; font-size: 10.5px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.dshc-toggle-row .dshc-switch { margin-top: 1px; }
.dshc-details { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; background: var(--dsw-alias-bg-layer-1); }
.dshc-details summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshc-details summary::-webkit-details-marker { display: none; }
.dshc-details summary > span:first-of-type { flex: 1; min-width: 0; }
.dshc-details summary::before { content: '▸'; flex: none; margin-right: 4px; color: var(--dsw-alias-label-quaternary); }
.dshc-details[open] summary::before { content: '▾'; }
.dshc-details-body { display: flex; flex-direction: column; gap: 10px; margin-top: 9px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); }

.dshc-ws-toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-ws-toolbar-count { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.dshc-ws-toolbar-faint { color: var(--dsw-alias-label-tertiary); }
.dshc-ws-toolbar-hint { margin-left: auto; color: var(--dsw-alias-label-quaternary); }
.dshc-ws-list { display: flex; flex-direction: column; }
.dshc-ws-row { display: block; border-top: 1px solid var(--dsw-alias-border-l1); padding: 8px 0; }
.dshc-ws-row:first-child { border-top: 0; padding-top: 2px; }
.dshc-ws-main { display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; gap: 10px; align-items: center; min-height: 32px; }
.dshc-ws-identity { min-width: 0; }
.dshc-ws-title { font-size: 12.5px; line-height: 18px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ws-meta { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: 10.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.dshc-ws-path { max-width: 52%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ws-sep { flex: none; color: var(--dsw-alias-label-quaternary); }
.dshc-ws-summary-preview { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-ws-controls { display: flex; align-items: center; gap: 6px; flex: none; }
.dshc-ws-select {
  width: 104px; height: 28px; padding: 0 6px; box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; outline: none;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  font-family: inherit; font-size: 11px; cursor: pointer;
}
.dshc-ws-select-perm { width: 116px; }
.dshc-ws-select:disabled { opacity: .65; cursor: not-allowed; }
.dshc-ws-select:focus-visible { border-color: var(--dsw-alias-border-selected); }
.dshc-ws-summary-btn { height: 28px; padding: 0 8px; }
.dshc-ws-capability-note { display: flex; align-items: flex-start; gap: 5px; margin: 5px 0 0 46px; font-size: 10px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); }
.dshc-ws-capability-note .dshc-settings-icon { margin-top: 1px; }
.dshc-ws-summary-editor {
  display: flex; flex-direction: column; gap: 7px;
  margin: 8px 0 2px 46px; padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-ws-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; font-weight: 500; }
.dshc-ws-counter { font-size: 10px; font-weight: 400; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-ws-summary-editor .dshc-field-textarea { min-height: 64px; }
.dshc-ws-summary-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-capability-options {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1); font-size: 10.5px; color: var(--dsw-alias-label-tertiary);
}
.dshc-capability-options-label { margin-right: 2px; }
.dshc-capability-option {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px;
  border: 1px dashed var(--dsw-alias-border-l2); border-radius: 5px;
  color: var(--dsw-alias-label-tertiary); text-decoration: line-through;
}
.dshc-capability-options-state { margin-left: auto; color: var(--dsw-alias-state-warn-primary); text-decoration: none; }
.dshc-plugin-warning {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-left: 3px solid var(--dsw-alias-state-warn-primary);
  border-radius: 7px; background: var(--dsw-alias-bg-layer-1);
  font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-secondary);
}
.dshc-plugin-warning > .dshc-settings-icon { margin-top: 1px; color: var(--dsw-alias-state-warn-primary); }
.dshc-plugin-warning strong { display: block; color: var(--dsw-alias-label-primary); font-weight: 600; }
.dshc-plugin-warning span { display: block; margin-top: 1px; }
.dshc-note-subtle { border-left-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary); }

.dshc-history { display: flex; flex-direction: column; }
.dshc-history-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; border-top: 1px solid var(--dsw-alias-border-l1); padding: 9px 0; }
.dshc-history-row:first-child { border-top: 0; padding-top: 2px; }
.dshc-history-row[data-current='true'] {
  margin-bottom: 3px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-history-main { flex: 1; min-width: 0; }
.dshc-history-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dshc-history-generation { font-size: 12.5px; line-height: 18px; font-weight: 600; }
.dshc-history-id { margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-tertiary); }
.dshc-history-meta { margin-top: 2px; font-size: 10.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.dshc-history-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex: none; }

.dshc-flow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-flow-step {
  display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
}
.dshc-flow-value { color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dshc-field-stack { display: flex; flex-direction: column; gap: 14px; }
.dshc-row-actions-start { justify-content: flex-start; }
.dshc-row-between { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }

.dshc-savebar {
  flex: none; display: flex; align-items: center; gap: 10px;
  margin-top: 8px; padding: 9px 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-savebar-copy { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.dshc-savebar-status { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
.dshc-savebar-status[data-tone='muted'] { color: var(--dsw-alias-label-tertiary); }
.dshc-savebar-status[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-savebar-status[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.dshc-savebar-time { font-size: 9.5px; line-height: 13px; color: var(--dsw-alias-label-quaternary); }
.dshc-savebar-actions { display: flex; align-items: center; gap: 6px; flex: none; }

@media (max-width: 640px) {
  .dshc-page-head { flex-direction: column; gap: 6px; padding-bottom: 10px; }
  .dshc-page-title { font-size: 18px; line-height: 26px; }
  .dshc-page-meta { padding-top: 0; }
  .dshc-settings-tab { gap: 5px; padding: 0 8px; font-size: 11.5px; }
  .dshc-settings-tab .dshc-settings-icon { display: none; }
  .dshc-settings-scroll { padding: 12px 2px 14px; }
  .dshc-bind-main { flex-wrap: wrap; }
  .dshc-binding-side { margin-left: 48px; }
  .dshc-bind-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 8px; }
  .dshc-bind-stat:nth-child(3) { grid-column: 1 / -1; border-left: 0; padding-left: 0; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; }
  .dshc-ws-main { grid-template-columns: 36px minmax(0, 1fr); }
  .dshc-ws-controls { grid-column: 2; flex-wrap: wrap; }
  .dshc-ws-summary-btn { margin-left: auto; }
  .dshc-ws-capability-note, .dshc-ws-summary-editor { margin-left: 0; }
  .dshc-ws-toolbar-hint { width: 100%; margin-left: 0; }
  .dshc-history-row { flex-wrap: wrap; }
  .dshc-history-actions { width: 100%; justify-content: flex-end; }
  .dshc-savebar { flex-wrap: wrap; }
  .dshc-savebar-actions { width: 100%; justify-content: flex-end; }
}

/* ============================================================ dependency gate */
/* 卡片第 4 行：只在有入边时出现；单条=链+标题+开关，多条=折叠摘要+展开行。
 * 复用 16px icon 栅格与 6px icon→文本间距；不再使用彩色圆点。 */
.dshc-deps { display: flex; flex-direction: column; gap: 1px; margin-top: 0; min-width: 0; }
.dshc-dep-strip {
  display: flex; align-items: center; gap: var(--dshc-board-identity-x-gap);
  min-height: var(--dshc-board-identity-line); min-width: 0; overflow: hidden;
}
.dshc-dep-strip-icon, .dshc-dep-row-icon {
  flex: none; width: var(--dshc-board-identity-icon); height: var(--dshc-board-identity-icon);
  display: inline-grid; place-items: center; color: var(--dsw-alias-label-quaternary);
}
.dshc-dep-strip-icon svg, .dshc-dep-row-icon svg { width: 14px; height: 14px; }
.dshc-dep-row {
  display: flex; align-items: center; gap: var(--dshc-board-identity-x-gap);
  height: var(--dshc-board-identity-line); min-width: 0; flex: 1 1 auto;
}
.dshc-dep-row-title {
  flex: 1 1 auto; min-width: 0; font-size: 10px; line-height: var(--dshc-board-identity-line);
  color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dshc-dep-row[data-state='done'] .dshc-dep-row-title,
.dshc-dep-row[data-state='report-ready'] .dshc-dep-row-title,
.dshc-dep-row[data-state='cancelled'] .dshc-dep-row-title,
.dshc-dep-row[data-state='missing'] .dshc-dep-row-title { color: var(--dsw-alias-label-tertiary); }
.dshc-dep-row[data-state='done'] .dshc-dep-row-icon,
.dshc-dep-row[data-state='report-ready'] .dshc-dep-row-icon { color: var(--dsw-alias-state-success-primary); }
.dshc-dep-row[data-state='cancelled'] .dshc-dep-row-icon,
.dshc-dep-row[data-state='missing'] .dshc-dep-row-icon { color: var(--dsw-alias-label-quaternary); }
.dshc-dep-state {
  flex: none; font-size: 9px; line-height: var(--dshc-board-identity-line); white-space: nowrap;
}
.dshc-dep-state[data-kind='blocking'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-dep-state[data-kind='waiting'] { color: var(--dshc-col-review); }
.dshc-dep-summary {
  flex: 1 1 auto; display: flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden;
  height: var(--dshc-board-identity-line); padding: 0; border: 0; border-radius: 3px;
  background: none; color: inherit; font-family: inherit; text-align: left; cursor: pointer;
}
.dshc-dep-summary:hover .dshc-dep-count { color: var(--dsw-alias-label-primary); }
.dshc-dep-summary:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-dep-count {
  flex: 0 1 auto; min-width: 0; font-size: 10px; line-height: var(--dshc-board-identity-line);
  color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dshc-dep-sep { flex: none; color: var(--dsw-alias-label-quaternary); font-size: 9px; }
.dshc-dep-sum {
  flex: 0 1 auto; min-width: 0; font-size: 9px; line-height: var(--dshc-board-identity-line);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dshc-dep-sum[data-kind='blocking'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-dep-sum[data-kind='waiting'] { color: var(--dshc-col-review); }
.dshc-dep-sum[data-kind='released'] { color: var(--dsw-alias-state-success-primary); }
.dshc-dep-chev {
  flex: none; width: 0; height: 0; margin-left: auto; color: var(--dsw-alias-label-quaternary);
  border-left: 4px solid currentColor; border-top: 3.5px solid transparent; border-bottom: 3.5px solid transparent;
  transition: transform .12s ease;
}
.dshc-dep-chev[data-open='true'] { transform: rotate(90deg); }
.dshc-dep-list { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dshc-dep-switch {
  flex: none; display: inline-flex; align-items: center; gap: 4px; width: 48px; height: 16px;
  padding: 0 3px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px;
  background: transparent; color: var(--dsw-alias-label-tertiary);
  font-family: inherit; cursor: pointer;
}
.dshc-dep-switch:hover, .dshc-dep-switch:focus-visible {
  border-color: var(--dsw-alias-border-l3); outline: none;
}
.dshc-dep-switch:focus-visible { box-shadow: 0 0 0 1px var(--dsw-alias-border-selected); }
.dshc-dep-switch[data-busy='true'] { opacity: .6; cursor: progress; }
.dshc-dep-switch-label { flex: none; font-size: 8.5px; line-height: 1; white-space: nowrap; }
.dshc-dep-switch-track {
  position: relative; flex: none; margin-left: auto; width: 18px; height: 10px; border-radius: 999px;
  background: var(--dsw-alias-border-l2); transition: background .12s ease;
}
.dshc-dep-switch-track i {
  position: absolute; top: 2px; left: 2px; width: 6px; height: 6px; border-radius: 50%;
  background: var(--dsw-alias-label-secondary); transition: left .12s ease, background .12s ease;
}
.dshc-dep-switch[data-mode='report'] { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 42%, transparent); }
.dshc-dep-switch[data-mode='report'] .dshc-dep-switch-track { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent); }
.dshc-dep-switch[data-mode='report'] .dshc-dep-switch-track i { left: 10px; background: var(--dsw-alias-state-success-primary); }
@container card (max-width: 185px) {
  .dshc-dep-state { display: none; }
  .dshc-dep-summary { gap: 4px; }
  .dshc-dep-count { font-size: 9px; }
  .dshc-dep-sum { font-size: 8.5px; }
}
/* 连线：report 档虚线 + 空心箭头；悬停依赖行时加粗高亮对应入边。 */
.dshc-dep-edge[data-mode='report'] { stroke-dasharray: 6 4; }
.dshc-dep-edge[data-highlight='true'] {
  stroke-width: 3.4; opacity: 1;
  filter: drop-shadow(0 0 4px rgba(245, 158, 11, .7));
}
.dshc-dep-edge[data-state='ready'][data-highlight='true'] { filter: drop-shadow(0 0 4px rgba(87, 217, 163, .7)); }
.dshc-dep-edge-casing[data-highlight='true'] { stroke-width: 8; opacity: .95; }
.dshc-dep-edge[data-dimmed='true'] { opacity: .2; }
.dshc-dep-edge-casing[data-dimmed='true'] { opacity: .1; }
.dshc-dep-label[data-highlight='true'] { filter: drop-shadow(0 0 4px rgba(245, 158, 11, .7)); }
.dshc-dep-label[data-dimmed='true'] { opacity: .25; }

.dshc-gate-toast {
  position: fixed; z-index: 75; left: 50%; bottom: 24px; transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px; padding: 8px 12px;
  border: 1px solid var(--dsw-alias-border-l3); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  font-size: 10.5px; box-shadow: 0 12px 30px var(--dsw-alias-bg-mask-2);
}
.dshc-gate-toast-undo { border: 0; background: none; padding: 0; color: var(--dsw-alias-brand-primary); font-size: 10.5px; font-family: inherit; font-weight: 600; cursor: pointer; }
.dshc-gate-toast-undo:hover { text-decoration: underline; }

/* 抽屉依赖行：锁链 icon + 标题 + 状态/来源 + 行内两档开关（不再打开浮层）。 */
.dshc-dm-dep-row { display: flex; align-items: center; gap: 7px; padding: 7px 8px; border-radius: 7px; background: var(--dsw-alias-bg-layer-1); font-size: 10.5px; }
.dshc-dm-dep-icon { flex: none; display: inline-grid; place-items: center; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-row[data-state='done'] .dshc-dm-dep-icon,
.dshc-dm-dep-row[data-state='report-ready'] .dshc-dm-dep-icon { color: var(--dsw-alias-state-success-primary); }
.dshc-dm-dep-row[data-state='waiting-accept'] .dshc-dm-dep-icon { color: var(--dsw-alias-state-warn-primary); }
.dshc-dm-dep-row[data-state='waiting-report'] .dshc-dm-dep-icon { color: var(--dshc-col-review); }
.dshc-dm-dep-title { flex: 1; min-width: 0; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshc-dm-dep-meta { flex: none; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-source { flex: none; font-size: 8.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-dm-dep-mode { flex: none; font-size: 9px; color: var(--dsw-alias-label-tertiary); border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; padding: 0 5px; }
.dshc-dm-dep-mode[data-mode='report'] { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); }
.dshc-dm-dep-downstream { display: flex; flex-wrap: wrap; gap: 4px 8px; margin-top: 4px; font-size: 9.5px; color: var(--dsw-alias-label-tertiary); }
.dshc-dm-dep-downstream-label { color: var(--dsw-alias-label-secondary); }
.dshc-dm-dep-downstream-item { white-space: nowrap; }
.dshc-dm-dep-downstream-item[data-mode='report'] { color: var(--dsw-alias-state-success-primary); }

/* 会话预览弹层：外壳只负责尺寸/只读提示；消息、工具卡、折叠、图片/文件卡与
   滚动全部来自官方 conversation.content Factory（与正常会话同一套组件）。 */
.dshc-preview-dialog { width: min(960px, 92vw); max-width: min(960px, 92vw); }
.dshc-preview-shell { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.dshc-preview-body {
  display: flex; flex-direction: column; width: 100%; min-width: 0;
  height: min(70vh, 720px); min-height: 320px; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-base);
}
.dshc-preview-chat { display: flex; flex-direction: column; width: 100%; min-width: 0; height: 100%; min-height: 0; }
.dshc-preview-chat > [data-conversation-content] { flex: 1; min-height: 0; }
.dshc-preview-chat [data-conversation-scroll] { overscroll-behavior: contain; }
.dshc-preview-loading,
.dshc-preview-error {
  display: flex; align-items: center; justify-content: center;
  min-height: 180px; padding: 18px; border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.6; text-align: center;
}
.dshc-preview-error { color: var(--dsw-alias-state-error-primary); }
.dshc-preview-readonly {
  flex: none; display: flex; align-items: center; justify-content: center;
  padding: 8px 12px; border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-quaternary);
  font-size: 10px; line-height: 1.4;
}
.dshc-preview-banner {
  margin: 0 0 8px; padding: 7px 10px; border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
  color: var(--dsw-alias-state-warn-primary); font-size: 10.5px; line-height: 1.5;
}
.dshc-preview-chat { position: relative; }
.dshc-preview-fallback {
  position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column;
  min-height: 0; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
}
.dshc-preview-fallback-head {
  flex: none; display: flex; align-items: baseline; gap: 8px; min-width: 0;
  padding: 9px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dshc-preview-fallback-title { flex: none; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshc-preview-fallback-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-preview-fallback-body {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: 10px; padding: 12px 14px;
}
.dshc-preview-fallback-row { display: flex; flex-direction: column; min-width: 0; }
.dshc-preview-fallback-user {
  align-self: flex-end; max-width: 82%; padding: 8px 11px; border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word;
}
.dshc-preview-fallback-assistant { min-width: 0; font-size: 12px; line-height: 1.6; }
.dshc-preview-fallback-images { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.dshc-preview-fallback-images img { max-width: 180px; max-height: 120px; border-radius: 6px; object-fit: contain; border: 1px solid var(--dsw-alias-border-l1); }
.dshc-preview-fallback-empty,
.dshc-preview-fallback-running { padding: 12px 2px; color: var(--dsw-alias-label-quaternary); font-size: 10.5px; }
.dshc-preview-fallback-empty[role='alert'] { color: var(--dsw-alias-state-error-primary); }
.dshc-preview-fallback-actions { flex: none; display: flex; gap: 8px; padding: 7px 12px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.dshc-preview-fallback-actions button {
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 10px; padding: 3px 9px; cursor: pointer;
}
.dshc-preview-fallback-actions button:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

/* ------------------------------------------------- 待验收卡：轮次切换 / 文本定位 / 图标继续派发 */
.dshc-round-well {
  display: flex; align-items: center; gap: 4px; min-width: 0; min-height: 24px; box-sizing: border-box;
  padding: 1px 4px 1px 8px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));
}
.dshc-round-well-label { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 9.5px; line-height: 12px; font-weight: 600; letter-spacing: .06em; white-space: nowrap; }
.dshc-round-switch {
  flex: 0 0 auto; margin-left: 0; display: inline-flex; align-items: center; gap: 0;
  height: 20px; padding: 0; border: 0; border-radius: 0; background: transparent;
}
.dshc-round-step {
  flex: none; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 5px;
  display: inline-flex; align-items: center; justify-content: center;
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.dshc-round-step:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-round-step:disabled { opacity: .28; cursor: default; }
.dshc-round-step:focus-visible, .dshc-round-label:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-round-label {
  flex: none; height: 20px; padding: 0 5px; border: 0; border-radius: 5px;
  background: transparent; color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 10.5px; font-weight: 650; line-height: 1; white-space: nowrap; cursor: pointer;
}
.dshc-round-label:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-label-primary); }
.dshc-round-label[data-viewing='true'] { color: var(--dsw-alias-state-warn-primary); }
.dshc-round-state {
  flex: none; margin-left: auto; padding: 0 6px; border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
  color: var(--dsw-alias-label-tertiary); font-size: 9.5px; line-height: 16px; font-weight: 600; white-space: nowrap;
}
.dshc-round-state[data-history='true'] {
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 25%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 11%, transparent);
  color: var(--dsw-alias-state-warn-primary);
}
/* 历史轮提示条：只改显示；任务当前轮/状态/验收不动。 */
.dshc-round-hint {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; min-width: 0;
  padding: 4px 7px; border-radius: 8px; font-size: 10px; line-height: 14px;
  color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 38%, var(--dsw-alias-label-primary));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, transparent);
}
.dshc-round-hint-dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--dsw-alias-state-warn-primary); }
.dshc-round-hint-text { flex: 1 1 130px; min-width: 0; overflow-wrap: anywhere; }
.dshc-round-hint-back {
  flex: none; margin-left: auto; padding: 0; border: 0; background: transparent;
  color: var(--dsw-alias-state-warn-primary); font: inherit; font-size: 10px; font-weight: 600; cursor: pointer;
}
.dshc-round-hint-back:hover { text-decoration: underline; }
.dshc-round-hint-back:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; border-radius: 3px; }
.dshc-round-empty { font-size: 9.5px; line-height: 15px; color: var(--dsw-alias-label-quaternary); }
.dshc-board-continue-pending {
  display: flex; align-items: center; gap: 4px; flex-wrap: wrap;
  padding: 2px 6px; border-radius: 6px; font-size: 9.5px; line-height: 1.35;
  color: var(--dsw-alias-label-secondary);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 46%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
}
.dshc-board-continue-pending svg { flex: none; color: var(--dsw-alias-state-warn-primary); }
/* 继续派发：与相邻 .dshc-board-card-icon 同款纯图标按钮；hover/focus 用 data-tip 浮出短提示。 */
.dshc-board-card-icon[data-tip] { position: relative; }
.dshc-board-card-icon[data-tip]::after {
  content: attr(data-tip); position: absolute; bottom: calc(100% + 5px); left: 50%; transform: translateX(-50%);
  white-space: nowrap; font-size: 9px; line-height: 1; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2, #171b21); border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 4px; padding: 3px 5px; opacity: 0; pointer-events: none;
  transition: opacity .1s ease; z-index: 6;
}
.dshc-board-card-icon[data-tip]:hover::after,
.dshc-board-card-icon[data-tip]:focus-visible::after { opacity: 1; }
.dshc-board-card-icon[aria-expanded='true'] {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
}
/* 输入区打开时操作行保持显示（由文件末尾 v0.5.36 reveal 规则统一处理）。 */
.dshc-board-continue {
  display: flex; flex-direction: column; gap: 5px; padding: 7px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-card-fill));
  cursor: default;
}
.dshc-board-continue-head { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.dshc-board-continue-head b { font-weight: 600; color: var(--dsw-alias-label-primary); }
.dshc-board-continue-to { color: var(--dsw-alias-brand-primary); font-weight: 600; white-space: nowrap; }
.dshc-board-continue-same { margin-left: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-board-continue-input {
  width: 100%; min-height: 48px; resize: vertical; box-sizing: border-box;
  border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base, var(--dsw-alias-card-fill)); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 11px; line-height: 1.5; padding: 6px 7px;
}
.dshc-board-continue-input:focus { outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 60%, transparent); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary); }
.dshc-board-continue-meta { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 9.5px; color: var(--dsw-alias-label-quaternary); }
.dshc-board-continue-session { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshc-board-continue-count { margin-left: auto; flex: none; font-variant-numeric: tabular-nums; }
.dshc-board-continue-count[data-over='true'] { color: var(--dsw-alias-state-error-primary); }
.dshc-board-continue-hint { font-size: 9px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); }
.dshc-board-continue-hint b { color: var(--dsw-alias-label-secondary); font-weight: 600; }
.dshc-board-continue-hint[data-kind='confirm-empty'] {
  padding: 4px 6px; border-radius: 5px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary);
}
.dshc-board-continue-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
/* 通用评论：所有状态共用；视觉与继续派发输入区一致。 */
.dshc-board-comment {
  display: flex; flex-direction: column; gap: 5px; padding: 7px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-card-fill));
  cursor: default;
}
.dshc-board-comment-input {
  width: 100%; min-height: 48px; resize: vertical; box-sizing: border-box;
  border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base, var(--dsw-alias-card-fill)); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 11px; line-height: 1.5; padding: 6px 7px;
}
.dshc-board-comment-input:focus { outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 60%, transparent); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary); }
.dshc-board-comment-meta { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 9px; color: var(--dsw-alias-label-quaternary); }
.dshc-board-comment-count { margin-left: auto; flex: none; font-variant-numeric: tabular-nums; }
.dshc-board-comment-count[data-over='true'] { color: var(--dsw-alias-state-error-primary); }
.dshc-board-comment-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
/* 任务卡评论区：历史评论列表 + 固定 composer（2026-12-30 设计落地）。
   全用现有 token；外层 .dshc-board-comment 外框/tint 不变，.dshc-ct-* 仅描述新增的历史区。 */
.dshc-ct-head { display: flex; align-items: center; gap: 4px; min-width: 0; }
.dshc-ct-title { display: inline-flex; align-items: center; gap: 5px; min-width: 0; font-size: 10px; font-weight: 600; line-height: 16px; color: var(--dsw-alias-label-primary); }
.dshc-ct-count { display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 5px; font-size: 9px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
.dshc-ct-collapse { margin-left: auto; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-top: -3px; margin-bottom: -3px; margin-right: -3px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.dshc-ct-collapse:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-ct-collapse:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-ct-collapse svg { display: block; width: 12px; height: 12px; }
.dshc-ct-hint { margin: 0; font-size: 9px; line-height: 13px; color: var(--dsw-alias-label-quaternary); }

.dshc-ct-history { position: relative; display: flex; flex-direction: column; min-width: 0; }
.dshc-ct-more-row { display: flex; justify-content: center; padding-bottom: 3px; }
.dshc-ct-more { display: inline-flex; align-items: center; gap: 3px; height: 20px; padding: 0 6px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 9.5px; line-height: 14px; cursor: pointer; }
.dshc-ct-more:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.dshc-ct-more:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-ct-more svg { width: 10px; height: 10px; }

.dshc-ct-scroll { position: relative; display: flex; flex-direction: column; max-height: min(272px, 42vh); overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; margin-right: -2px; }
.dshc-ct-scroll:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; border-radius: 4px; }
.dshc-ct-scroll::-webkit-scrollbar { width: 6px; }
.dshc-ct-scroll::-webkit-scrollbar-track { background: transparent; }
.dshc-ct-scroll::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--dsw-alias-border-l3) 42%, transparent); border-radius: 99px; }
.dshc-ct-scroll::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--dsw-alias-border-l3) 66%, transparent); }

.dshc-ct-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.dshc-ct-thread { padding: 0 0 7px; }
.dshc-ct-thread + .dshc-ct-thread { padding-top: 7px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 80%, transparent); }
.dshc-ct-thread:last-child { padding-bottom: 0; }

.dshc-ct-msg { display: grid; grid-template-columns: 18px minmax(0, 1fr); column-gap: 6px; align-items: start; min-width: 0; border-radius: 6px; }
.dshc-ct-msg[data-fresh='true'] { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
.dshc-ct-msg[data-pending='true'] { opacity: .62; }
.dshc-ct-avatar { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: 0; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); color: var(--dsw-alias-label-tertiary); }
.dshc-ct-avatar svg { display: block; width: 11px; height: 11px; }
.dshc-ct-msg[data-author='user'] .dshc-ct-avatar { color: var(--dshc-session-accent, #c4b5fd); border-color: color-mix(in srgb, var(--dshc-session-accent, #c4b5fd) 30%, transparent); background: color-mix(in srgb, var(--dshc-session-accent, #c4b5fd) 10%, transparent); }
.dshc-ct-msg[data-author='commander'] .dshc-ct-avatar { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 42%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }

.dshc-ct-content { min-width: 0; }
.dshc-ct-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 5px; min-width: 0; min-height: 16px; font-size: 9.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); }
.dshc-ct-who { flex: none; font-size: 10px; font-weight: 600; line-height: 15px; }
.dshc-ct-msg[data-author='user'] .dshc-ct-who { color: var(--dshc-session-accent, #c4b5fd); }
.dshc-ct-msg[data-author='commander'] .dshc-ct-who { color: var(--dsw-alias-brand-primary); }
.dshc-ct-ctx { flex: none; display: inline-flex; align-items: center; height: 14px; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); color: var(--dsw-alias-label-tertiary); font-size: 8.5px; font-weight: 500; line-height: 1; white-space: nowrap; }
.dshc-ct-was { flex: none; display: inline-flex; align-items: center; height: 14px; padding: 0 4px; border-radius: 4px; color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 78%, var(--dsw-alias-label-primary)); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); font-size: 8.5px; font-weight: 500; line-height: 1; white-space: nowrap; }
.dshc-ct-time { margin-left: auto; flex: none; white-space: nowrap; font-size: 9.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dshc-ct-pending-tag { margin-left: auto; font-size: 9px; line-height: 14px; color: var(--dsw-alias-label-tertiary); }
.dshc-ct-text { margin: 2px 0 0; padding: 0; font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; }
.dshc-ct-text[data-clamp='true'] { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; }
.dshc-ct-expand { display: inline-flex; align-items: center; margin: 2px 0 0; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 9.5px; line-height: 14px; cursor: pointer; }
.dshc-ct-expand:hover { text-decoration: underline; }
.dshc-ct-expand:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; border-radius: 3px; }
.dshc-ct-delivery { display: flex; align-items: center; gap: 3px; margin-top: 3px; font-size: 9px; line-height: 13px; }
.dshc-ct-delivery svg { flex: none; width: 9px; height: 9px; }
.dshc-ct-delivery[data-tone='warn'] { color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 82%, var(--dsw-alias-label-primary)); }
.dshc-ct-delivery[data-tone='ok'] { color: var(--dsw-alias-state-success-primary); }

.dshc-ct-replies { display: flex; flex-direction: column; gap: 6px; margin: 5px 0 0 8px; padding-left: 7px; border-left: 1px solid var(--dsw-alias-border-l2); }
.dshc-ct-replies .dshc-ct-msg { grid-template-columns: 16px minmax(0, 1fr); column-gap: 5px; }
.dshc-ct-replies .dshc-ct-avatar { width: 16px; height: 16px; }
.dshc-ct-replies .dshc-ct-avatar svg { width: 10px; height: 10px; }

.dshc-ct-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.dshc-ct-new { position: absolute; left: 50%; bottom: 6px; transform: translateX(-50%); z-index: 2; display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l2)); background: var(--dsw-alias-bg-layer-2, #24282e); color: var(--dsw-alias-brand-primary); font: inherit; font-size: 10px; font-weight: 600; line-height: 1; white-space: nowrap; cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, .35); }
.dshc-ct-new:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-2, #24282e)); }
.dshc-ct-new:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
.dshc-ct-new svg { width: 11px; height: 11px; }

.dshc-ct-state { margin: 0; font-size: 9.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.dshc-ct-empty { padding: 1px 0 1px; }
.dshc-ct-history--state { padding: 1px 0; }
.dshc-ct-loading { display: inline-flex; align-items: center; gap: 5px; }
.dshc-ct-spinner { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid color-mix(in srgb, var(--dsw-alias-label-tertiary) 30%, transparent); border-top-color: var(--dsw-alias-label-secondary); animation: dshc-ct-spin .9s linear infinite; }
@keyframes dshc-ct-spin { to { transform: rotate(360deg); } }
.dshc-ct-error { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.dshc-ct-errtext { display: inline-flex; align-items: center; gap: 4px; color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 82%, var(--dsw-alias-label-primary)); }
.dshc-ct-errtext svg { width: 11px; height: 11px; flex: none; }
.dshc-ct-retry { flex: none; height: 20px; padding: 0 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 9.5px; cursor: pointer; }
.dshc-ct-retry:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dshc-ct-retry:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }

.dshc-ct-compose { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding-top: 5px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 72%, transparent); }

@media (prefers-reduced-motion: reduce) {
  .dshc-ct-spinner { animation: none; }
}
/* v0.5.26：运行中详细卡的上下文占用 chip（会话标题行，紧跟会话标题后）；只显示百分比，未知值仍占位不抖动。 */
.dshc-board-card-context {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  height: 16px; padding: 0 5px; border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent);
  color: var(--dsw-alias-label-tertiary);
  font-size: 9px; line-height: 1; font-weight: 550; font-variant-numeric: tabular-nums; white-space: nowrap;
}
.dshc-board-card-context[data-known='false'] { opacity: .78; }
/* runtime 角标尾部追加本轮 token 数值（只显示 12.3k）：角标仍是顶行统一壳的直接子项；内部分两组，
   空间不足时整组 token 换到角标第二行（不截断、不省略步数或 token）。 */
.dshc-board-card-top .dshc-board-card-flags > .dshc-board-card-run-badge {
  height: auto; min-height: 22px; max-width: 100%;
  flex-wrap: wrap; align-content: center; justify-content: flex-start;
  column-gap: 3px; row-gap: 1px; padding-top: 1px; padding-bottom: 1px; white-space: normal;
}
.dshc-board-card-run-main,
.dshc-board-card-run-tokens { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.dshc-board-card-run-badge .dshc-board-card-tokens { color: inherit; font-variant-numeric: tabular-nums; }
.dshc-board-card-run-badge .dshc-board-card-tokens[data-known='false'] { color: var(--dsw-alias-label-tertiary); }
@container card (max-width: 208px) {
  .dshc-board-card-top .dshc-board-card-flags > .dshc-board-card-run-badge {
    min-height: 20px; column-gap: 2px; row-gap: 1px; padding: 1px 3px;
  }
  .dshc-board-card-run-main,
  .dshc-board-card-run-tokens { gap: 2px; }
  .dshc-board-card-context { height: 15px; padding: 0 4px; font-size: 8.5px; }
}

/* v0.5.28 看板视觉优化（第4轮定稿）：标题下指标带、主题色工作区胶囊、待验收合并面板。 */
/* 1. Type hierarchy: title 15/600/20 · body 12/500/18 · meta 11/400/16 · micro 10/500 */
.dshc-board-card {
  padding: 12px;
  gap: 6px;
}
.dshc-board-card-title {
  font-size: 15px;
  line-height: 20px;
  font-weight: 600;
  /* 标题自然换行：首行填满卡片可用宽度，只有真正放不下才折行，
     不再强制两行等长（v0.5.28 的平衡规则会把截图里的标题配平成两行）。
     两行截断仍由基础规则 -webkit-line-clamp: 2 兜底，超长标题保持 2 行 + 省略号。 */
}
.dshc-board-card-identity { gap: 4px; }
.dshc-board-card-identity-row { height: 18px; gap: 6px; }
.dshc-board-card-identity-text {
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
}
.dshc-board-card-field { border-radius: 4px; }

/* 2. Workspace chip keeps its real theme-colour fill + text + icon; the left rail stays too. */
.dshc-board-card-top { min-height: 22px; gap: 4px 8px; }
.dshc-board-card-top .dshc-ws-chip {
  height: 22px;
  padding: 0 9px 0 7px;
  gap: 5px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
}
.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-text {
  font-size: 11px;
  line-height: 20px;
  font-weight: 500;
  color: inherit;
}
.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon { color: currentColor; }
.dshc-board-card-top .dshc-ws-chip:disabled {
  background: transparent;
  box-shadow: none;
  padding-left: 0;
  border-radius: 0;
  cursor: default;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-board-card-top .dshc-ws-chip:disabled .dshc-board-card-identity-text {
  color: var(--dsw-alias-label-tertiary);
}
/* Only actionable/status badges stay as pills. */
.dshc-board-card-top .dshc-board-card-flags > * {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 600;
}
.dshc-concl-verdict { font-weight: 600; }

/* 3. Priority: plain text, not a second pill; normal is quiet by default. */
.dshc-board-card-identity-status[data-kind='priority'] {
  height: auto;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 11px;
  line-height: 18px;
  font-weight: 500;
}
.dshc-board-card-identity-status[data-kind='priority'][data-priority='normal'] { display: none; }
.dshc-board-card-identity-status[data-kind='priority'][data-priority='low'] { color: var(--dsw-alias-label-tertiary); }
.dshc-board-card-identity-status[data-kind='priority'][data-priority='high'] {
  color: var(--dsw-alias-state-warn-primary);
  font-weight: 600;
}
.dshc-board-card-identity-status[data-kind='priority'][data-priority='urgent'] {
  color: var(--dsw-alias-state-error-primary);
  font-weight: 600;
}

/* 4. Body metrics strip: tinted metric chips. Token count, not a percentage; steps are bare numbers. */
.dshc-card-metrics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
  min-width: 0;
  padding: 0 0 1px;
  font-size: 10.5px;
  line-height: 16px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.dshc-card-metric {
  --dshc-metric-accent: var(--dsw-alias-label-tertiary);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  box-sizing: border-box;
  height: 20px;
  padding: 0 3px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--dshc-metric-accent) 16%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dshc-metric-accent) 7%, transparent);
  color: var(--dshc-metric-accent);
  min-width: 0;
  white-space: nowrap;
}
.dshc-card-metric[data-metric='duration'] { --dshc-metric-accent: var(--dsw-alias-label-tertiary); }
.dshc-card-metric[data-metric='steps'] { --dshc-metric-accent: var(--dshc-board-accent); }
.dshc-card-metric[data-metric='tokens'] { --dshc-metric-accent: var(--dsw-alias-state-warn-primary); }
.dshc-card-metric[data-metric='context'][data-level='low'] { --dshc-metric-accent: var(--dsw-alias-state-success-primary); }
.dshc-card-metric[data-metric='context'][data-level='mid'] { --dshc-metric-accent: var(--dsw-alias-state-warn-primary); }
.dshc-card-metric[data-metric='context'][data-level='high'] { --dshc-metric-accent: var(--dsw-alias-state-error-primary); }
.dshc-card-metric[data-metric='agents'] { --dshc-metric-accent: var(--dsw-alias-label-secondary); }
.dshc-card-metric[data-metric='capability'] { --dshc-metric-accent: var(--dsw-alias-label-secondary); }
.dshc-card-metric[data-metric='priority'][data-level='low'] { --dshc-metric-accent: var(--dsw-alias-label-tertiary); }
.dshc-card-metric[data-metric='priority'][data-level='normal'] { --dshc-metric-accent: var(--dsw-alias-label-secondary); }
.dshc-card-metric[data-metric='priority'][data-level='high'] { --dshc-metric-accent: var(--dsw-alias-state-warn-primary); }
.dshc-card-metric[data-metric='priority'][data-level='urgent'] { --dshc-metric-accent: var(--dsw-alias-state-error-primary); }
.dshc-card-metric-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 10px;
  height: 10px;
  line-height: 0;
}
.dshc-card-metric svg {
  display: block;
  flex: none;
  width: 10px;
  height: 10px;
  color: var(--dshc-metric-accent);
}
.dshc-card-metric-value {
  color: color-mix(in srgb, var(--dshc-metric-accent) 62%, var(--dsw-alias-label-primary));
  font-weight: 500;
}
.dshc-card-metric[data-metric='duration'] .dshc-card-metric-value { color: var(--dsw-alias-label-secondary); }

/* v0.5.58：模型 + 思考强度 chip（模型可截断，思考强度不截断；窄卡不撑破指标行）。 */
.dshc-card-metric[data-metric='model'] { --dshc-metric-accent: var(--dsw-alias-label-secondary); max-width: 100%; }
.dshc-card-metric[data-metric='model'] .dshc-card-metric-value {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  min-width: 0;
  max-width: 100%;
}
/* 模型 id 可截断（完整值在 aria-label / 浮窗），思考强度不截断；窄卡不撑破指标行。 */
.dshc-model-chip-model {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshc-model-chip-sep { flex: none; opacity: .5; }
.dshc-model-chip-effort { flex: none; font-weight: 600; }
.dshc-card-metric.dshc-concl-verdict {
  --dshc-metric-accent: var(--dshc-concl-tone);
  gap: 3px;
  cursor: pointer;
  font-size: 10.5px;
  line-height: 16px;
  font-weight: 500;
}
.dshc-card-metric.dshc-concl-verdict .dshc-concl-verdict-text {
  color: color-mix(in srgb, var(--dshc-concl-tone) 62%, var(--dsw-alias-label-primary));
  font-weight: 500;
}
.dshc-card-metric.dshc-concl-verdict:hover {
  background: color-mix(in srgb, var(--dshc-concl-tone) 12%, transparent);
  border-color: color-mix(in srgb, var(--dshc-concl-tone) 32%, var(--dsw-alias-border-l1));
}

/* 5. Footer: task time + only the meaningful no-selection capability count. */
.dshc-board-card-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding-top: 8px;
  gap: 4px 6px;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-board-card-time-metric {
  flex: 0 0 auto;
  white-space: nowrap;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-board-card-when { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dshc-board-card-cap {
  margin-left: auto;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-round-metric {
  margin-left: 0;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}

/* 6. Review: one panel = round switcher header + conclusion keywords body. */
.dshc-review-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));
}
.dshc-review-panel > .dshc-round-well {
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 8%, var(--dsw-alias-border-l1));
  border-radius: 0;
  background: transparent;
  padding: 0 0 6px;
  min-height: 22px;
  gap: 6px;
}
.dshc-review-panel > .dshc-concl-kw--board {
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 0;
  gap: 4px 6px;
}
.dshc-round-well-label { font-size: 10px; font-weight: 500; letter-spacing: 0; color: var(--dsw-alias-label-tertiary); }
.dshc-round-label { height: 22px; font-size: 11px; font-weight: 600; }
.dshc-round-state { background: transparent; padding: 0; font-size: 10px; font-weight: 500; color: var(--dsw-alias-label-tertiary); }
.dshc-concl-kw-chip {
  padding: 1px 4px 1px 7px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4.5%, transparent);
  font-size: 10px;
  font-weight: 500;
}

/* 7. Lower-frequency controls: no extra boxes; activity stays a plain row. */
.dshc-activity {
  border: 0;
  background: transparent;
  border-radius: 0;
}
.dshc-activity:hover {
  border-color: transparent;
  background: var(--dsw-alias-interactive-bg-hover);
}
.dshc-activity-line { height: 24px; padding: 0 2px; }
.dshc-activity-name { font-size: 10.5px; font-weight: 600; }
.dshc-activity-detail,
.dshc-activity-status,
.dshc-activity-time { font-size: 10px; }
/* Timeline keeps the existing interactive badge; only radius and key text sizes follow the scale. */
.dshc-wtl-badge { border-radius: 6px; }
.dshc-wtl-brand { font-size: 11px; font-weight: 600; }
.dshc-wtl-focus-prefix { font-size: 10px; }
.dshc-wtl-focus-title { font-size: 11px; font-weight: 500; }

/* 8. Toolbar: cap search width; show only active filter badge / clear action. */
.dshc-board-filter-keyword { flex: 0 1 380px; max-width: 380px; }
.dshc-board-filter-input {
  padding-left: 28px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2394a3b8' stroke-width='1.4' stroke-linecap='round'%3E%3Ccircle cx='7' cy='7' r='4.5'/%3E%3Cpath d='m10.5 10.5 3 3'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: 8px center;
  background-size: 12px;
}
.dshc-board-filter-active[data-empty='true'] { display: none; }
.dshc-board-filter-clear:disabled { display: none; }
.dshc-board-filter-toggle { gap: 6px; }
.dshc-board-column-empty {
  padding: 24px 0;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary);
}

/* Narrow board: step down one type size rather than adding more pills or clipping. */
@container card (max-width: 208px) {
  .dshc-board-card-title { font-size: 14px; line-height: 19px; }
  .dshc-board-card-identity-text { font-size: 11px; line-height: 17px; }
  .dshc-board-card-foot { gap: 4px 5px; font-size: 10.5px; }
  .dshc-board-card-time-metric,
  .dshc-board-card-when,
  .dshc-board-card-cap,
  .dshc-round-metric { font-size: 10.5px; }
  .dshc-card-metrics { gap: 3px; font-size: 10.5px; }
  .dshc-card-metric { height: 19px; padding: 0 3px; gap: 3px; border-radius: 5px; }
  .dshc-card-metric svg { width: 10px; height: 10px; }
  .dshc-review-panel { gap: 4px; padding: 5px 6px; }
  .dshc-review-panel > .dshc-round-well { padding-bottom: 4px; }
}

/* ---------------------------------------------------------------------------
 * v0.5.36 · 卡片底部操作条对齐（修「悬停/覆盖快捷操作位置偏移」）
 *
 * 根因：v0.5.28 把卡片 padding 改为 12px、footer 行高改为 16px（review 14px），
 * 但 .dshc-board-card-actions 仍用旧布局的 right:7px / bottom:4px，且定位锚点是
 * 卡片 padding-box 而不是 footer 内容盒：右缘比 footer 内容右缘多出 5px、底缘比
 * 文字行底低 8px（旧 8/10 padding 时代留下的偏移）；同时 hover 只淡出能力计数，
 * 没有接管轮次标签，窄卡/待验收卡的操作条还会压到左侧时间文字。
 *
 * 修复：actions 是 footer 的最后一个子项，footer 作为定位锚点：
 * - 绝对定位在 footer padding-box：right:0（= 内容右缘）、top:calc(50% + 4px) +
 *   translateY(-50%)（= footer 文字行中线：padding-top 8 使中线 +4）。
 * - hover / focus-visible / focus-within / composer 打开：opacity 1、可交互；
 *   「接管」右侧元数据：轮次标签与能力计数淡出为 opacity:0（保留原占位与 footer
 *   高度，布局零跳动）；能力计数原规则本来就在 hover 淡出，这里补轮次标签。
 * - 容器放不下时（review ≤340 内容宽；其余 ≤200）：左时间 opacity:0 收起（保留
 *   占位/高度不变，不叠字、不撑高卡片）。
 * - 最窄 ≤165 内容宽：18px 按钮 / gap 0 / sep margin 1px / padding-left 0，7 个按钮
 *   也放得下；操作条不超出 footer 内容盒、不被裁剪。
 * - composer 打开时 actions 仍锚在 footer（不会压住下方 composer）。
 * ------------------------------------------------------------------------- */
.dshc-board-card-foot { position: relative; }
.dshc-board-card:hover .dshc-board-card-actions,
.dshc-board-card:focus-visible .dshc-board-card-actions,
.dshc-board-card:focus-within .dshc-board-card-actions,
.dshc-board-card[data-continue-open='true'] .dshc-board-card-actions { opacity: 1; pointer-events: auto; }
.dshc-board-card[data-comment-open='true'] .dshc-board-card-actions { opacity: 1; pointer-events: auto; }
/* 操作条接管右侧元数据位：能力计数（既有）与轮次标签（v0.5.36 补）淡出；保留占位。 */
.dshc-board-card:hover .dshc-board-card-foot > .dshc-round-metric,
.dshc-board-card:focus-visible .dshc-board-card-foot > .dshc-round-metric,
.dshc-board-card:focus-within .dshc-board-card-foot > .dshc-round-metric,
.dshc-board-card[data-continue-open='true'] .dshc-board-card-foot > .dshc-round-metric,
.dshc-board-card[data-comment-open='true'] .dshc-board-card-foot > .dshc-round-metric,
.dshc-board-card:hover .dshc-board-card-foot > .dshc-board-card-cap,
.dshc-board-card:focus-visible .dshc-board-card-foot > .dshc-board-card-cap,
.dshc-board-card:focus-within .dshc-board-card-foot > .dshc-board-card-cap,
.dshc-board-card[data-continue-open='true'] .dshc-board-card-foot > .dshc-board-card-cap { opacity: 0; }
.dshc-board-card[data-comment-open='true'] .dshc-board-card-foot > .dshc-board-card-cap { opacity: 0; }

@container card (max-width: 340px) {
  /* 待验收的轮次窗口文字长（跨夜可达 ~147px），加上最多 7 个操作按钮在 ≤340 内容宽
     无法同行；淡出左时间（保持占位与高度），仅显示右对齐操作条。 */
  .dshc-board-card[data-status='review']:hover .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card[data-status='review']:focus-visible .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card[data-status='review']:focus-within .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card[data-status='review'][data-continue-open='true'] .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card[data-status='review'][data-comment-open='true'] .dshc-board-card-foot > .dshc-board-card-run-group { opacity: 0; }
}

@container card (max-width: 200px) {
  /* 220 卡内容宽 194 / 196 卡 170 / 164 卡 138 / 1024 自然列 ~143：放不下「时间 + 操作条」
     时不让两者叠字；time 淡出（保持占位/高度），只露右对齐操作条。 */
  .dshc-board-card:hover .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card:focus-visible .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card:focus-within .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card[data-continue-open='true'] .dshc-board-card-foot > .dshc-board-card-run-group,
  .dshc-board-card[data-comment-open='true'] .dshc-board-card-foot > .dshc-board-card-run-group { opacity: 0; }
}

@container card (max-width: 165px) {
  /* 164 卡（内容 138）与 1024 自然列：最多 7 按钮也放得下（7*18 + 3 = 129 ≤138）。 */
  .dshc-board-card-actions { gap: 0; padding-left: 0; }
  .dshc-board-card-actions .dshc-board-card-icon { width: 18px; height: 18px; }
  .dshc-board-card-actions .dshc-board-card-icon svg { width: 11px; height: 11px; }
  .dshc-board-card-actions .dshc-board-card-action-sep { margin: 0 1px; }
}

/* ---------------------------------------------------------------------------
 * v0.5.44 · 计时胶囊按文本占位长度预设固定宽 + 数字左靠（第 3 轮返工）
 *
 * v0.5.43 用 min-width:max-content 让宽度完全取决于当前文本实际宽度；即使有
 * tabular-nums，自定义字体/回退字体或子像素取整仍会让数字宽度参与外宽，用户
 * 看到右侧抖动。本轮改为：当前文本生成等长隐藏占位（durationWidthPlaceholder，
 * 数字→当前字体最宽数字 4、保留冒号），用 grid 同格叠加让胶囊宽等于「该占位长度的预设宽」，
 * 与当前实际数字无关；同一档内 width/right 恒定，跨 4/5/7/8/9… 字符档才按预设
 * 值增长。实际文本从固定左起点左对齐，不压缩、不变形、不裁剪；隐藏占位来自
 * CSS ::before 的 attr()，不进入 textContent/aria。
 * ------------------------------------------------------------------------- */
.dshc-card-metric[data-metric='duration'] { flex: 0 0 auto; }
.dshc-card-metric[data-metric='duration'] .dshc-board-card-run {
  display: inline-grid;
  align-items: center;
  justify-items: start;
  flex: none;
  gap: 0;
  min-width: max-content;
  overflow: visible;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  text-align: left;
  white-space: nowrap;
}
.dshc-card-metric[data-metric='duration'] .dshc-board-card-run::before {
  content: attr(data-duration-placeholder);
  grid-area: 1 / 1;
  visibility: hidden;
  pointer-events: none;
  white-space: nowrap;
}
.dshc-card-metric[data-metric='duration'] .dshc-duration-value {
  grid-area: 1 / 1;
  justify-self: start;
  min-width: 0;
  overflow: visible;
  text-align: left;
  text-overflow: clip;
  white-space: nowrap;
  font-variant-numeric: inherit;
}
/* 旧的运行角标规则用了可收缩 + ellipsis；固定档位槽必须覆盖它，不能裁剪数字。 */
.dshc-card-metric[data-metric='duration'] .dshc-board-card-run .dshc-duration-value {
  min-width: 0;
  overflow: visible;
  text-overflow: clip;
}

/* ---------------------------------------------------------------------------
 * v0.5.42 · 「看板 / 回收站」视图切换移入筛选行最右侧（释放顶部独立一行）
 *
 * 结构：删掉顶部独立 header 行；.dshc-board-filters 在两种视图下都渲染。看板视图
 * 左侧是原筛选行（筛选折叠按钮 + 搜索 + 清空 + 详细/紧凑），最右侧 filter-tail
 * 的末项是视图切换；回收站视图同一行只保留右侧的视图切换（筛选/搜索/密度是看板
 * 的控件，回收站有自己的筛选/搜索）。
 *
 * 布局：宽屏单行——关键词弹性收缩（70–380px），尾组（清空 / 密度 / 视图切换）
 * 靠右紧挨。视图切换在基础样式里压到行高 24px（与筛选、密度、清空同高），
 * 所以省下的就是整条顶部 header。≤500px：尾组整组换到第二行并右对齐（关键词
 * 第一行吃满）；极窄时尾组内部可再换行。焦点：视图切换跨视图复用同一 DOM
 * 节点，点击后焦点留在原按钮上。
 * ------------------------------------------------------------------------- */
.dshc-board-filter-head { flex-wrap: nowrap; }
.dshc-board-filter-keyword { flex: 1 1 70px; min-width: 70px; max-width: 380px; }
.dshc-board-filter-tail {
  display: flex; align-items: center; justify-content: flex-end; gap: 8px;
  flex: none; margin-left: auto; min-width: 0;
}
.dshc-board-filter-tail > .dshc-board-filter-actions { flex: none; flex-wrap: nowrap; margin-left: 0; }
/* 旧规则在「筛选展开 + ≤600px」时把 actions 整行撑满；现在它在尾组里，不能再撑开。 */
@container board-filters (max-width: 600px) {
  .dshc-board-filters[data-open='true'] .dshc-board-filter-tail .dshc-board-filter-actions {
    width: auto; margin-left: 0;
  }
}
@container board-filters (max-width: 500px) {
  .dshc-board-filter-head { flex-wrap: wrap; }
  .dshc-board-filter-tail { flex: 1 1 100%; margin-left: 0; }
}
@container board-filters (max-width: 330px) {
  .dshc-board-filter-tail { flex-wrap: wrap; row-gap: 6px; }
}
/* ---------------------------------------------------------------------------
 * 任务卡元信息 chip 悬停浮窗（v0.5.58 起 8 类：原 7 类 + 会话模型，只读；
 * docs/design/task-card-metric-tooltips-2026-12-30 §2/§4）。
 *
 * 固定定位在 BoardPage 根节点内（列滚动容器之外），z-index 35 与 WorkTimeline 同层，
 * 低于详情遮罩 40。紧凑 288px / 列表 336px；max-width 收窄；主题 token 保证浅色适配。
 *
 * v0.5.60：底色/文字对比度修复（用户反馈「底色和文字看着模糊掉了」）。
 * 根因是 .dshc-metric-tip 用 --dsw-alias-bg-overlay 当浮层底色：DSH 深色主题里它是
 * 中灰 rgb(97,102,107)=#61666b（浅色 #e9ecf2），而浮窗文字仍是按深色表面设计的
 * label-primary/secondary/tertiary → 深色下 label-tertiary 对比度仅 2.7:1、secondary
 * 3.9:1，像蒙了一层雾（并非半透明/滤镜：实测 backdrop-filter/filter/text-shadow 均为 none）。
 * 修复：改用与 DSH 弹出面板同源的实色表面 --dsw-alias-bg-layer-2（深色 #2c2c2e /
 * 浅色 #fff），并让标签/说明提到 secondary、值提到 primary；同时去掉入场动画的
 * scale 变形（140ms 内亚像素缩放会让文字临时发虚），只保留 opacity 淡入。
 * ------------------------------------------------------------------------- */
.dshc-card-metric[tabindex='0']:focus-visible {
  outline: 2px solid var(--dsw-alias-border-selected, var(--dsw-alias-brand-primary));
  outline-offset: 1px;
}
.dshc-metric-tip {
  --arrow-x: 24px;
  position: fixed;
  z-index: 35;
  box-sizing: border-box;
  width: 288px;
  max-width: calc(100vw - 24px);
  padding: 12px 12px 10px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 24px 64px rgba(0, 0, 0, .24), 0 3px 10px rgba(0, 0, 0, .10);
  font-family: inherit;
  text-align: left;
  pointer-events: auto;
  animation: dshc-metric-tip-in 140ms cubic-bezier(.2, .8, .2, 1);
}
.dshc-metric-tip[data-kind='tokens'],
.dshc-metric-tip[data-kind='agents'],
.dshc-metric-tip[data-kind='capability'] { width: 336px; }
@keyframes dshc-metric-tip-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .dshc-metric-tip { animation: none; }
}
.dshc-metric-tip::before {
  content: '';
  position: absolute;
  left: var(--arrow-x);
  width: 10px;
  height: 10px;
  background: var(--dsw-alias-bg-layer-2);
  border-left: 1px solid var(--dsw-alias-border-l2);
  border-top: 1px solid var(--dsw-alias-border-l2);
  transform: translateX(-50%) rotate(45deg);
}
.dshc-metric-tip[data-placement='bottom']::before { top: -6px; }
.dshc-metric-tip[data-placement='top']::before {
  top: auto;
  bottom: -6px;
  border-left: 0;
  border-top: 0;
  border-right: 1px solid var(--dsw-alias-border-l2);
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.dshc-metric-tip-head {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 12px;
  line-height: 17px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}
.dshc-metric-tip-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-metric-tip-icon svg { display: block; width: 12px; height: 12px; }
.dshc-metric-tip[data-kind='steps'] .dshc-metric-tip-icon { color: var(--dshc-board-accent); }
.dshc-metric-tip[data-kind='tokens'] .dshc-metric-tip-icon { color: var(--dsw-alias-state-warn-primary); }
.dshc-metric-tip[data-kind='agents'] .dshc-metric-tip-icon,
.dshc-metric-tip[data-kind='capability'] .dshc-metric-tip-icon { color: var(--dsw-alias-label-secondary); }
.dshc-metric-tip[data-kind='model'] .dshc-metric-tip-icon { color: var(--dsw-alias-label-secondary); }
.dshc-metric-tip[data-kind='context'][data-level='low'] .dshc-metric-tip-icon { color: var(--dsw-alias-state-success-primary); }
.dshc-metric-tip[data-kind='context'][data-level='mid'] .dshc-metric-tip-icon { color: var(--dsw-alias-state-warn-primary); }
.dshc-metric-tip[data-kind='context'][data-level='high'] .dshc-metric-tip-icon { color: var(--dsw-alias-state-error-primary); }
.dshc-metric-tip-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshc-metric-tip-kicker {
  flex: none;
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 15px;
  font-weight: 500;
  white-space: nowrap;
}
.dshc-metric-tip-hero {
  margin-top: 3px;
  color: var(--dsw-alias-label-primary);
  font-size: 22px;
  line-height: 28px;
  font-weight: 650;
  letter-spacing: -.02em;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dshc-metric-tip-rule { height: 1px; margin: 9px 0 8px; background: var(--dsw-alias-border-l1); }
.dshc-metric-tip-rule--list { margin-top: 8px; margin-bottom: 6px; }
.dshc-metric-tip-row {
  display: grid;
  grid-template-columns: 78px minmax(0, 1fr);
  column-gap: 10px;
  align-items: start;
  font-size: 11.5px;
  line-height: 17px;
}
.dshc-metric-tip-row + .dshc-metric-tip-row { margin-top: 4px; }
.dshc-metric-tip-label { color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dshc-metric-tip-value {
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
/* 优先级浮窗：含义 / 档位 / 来源是短标签 + 可能很长的值（档位全文）。
   固定 78px 标签列只剩 174px，中文档位全文 182px 会把「低」挤成孤行（第 7 轮实机 P3）。
   改用可换行 flex 行：label 取自然宽，value 占满剩余；中文档位全文在 288px 内单行，
   英文更长时整段值换到下一行（仍单行、不截断、不省略、不溢出）。 */
.dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 10px;
  row-gap: 2px;
}
.dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-label { flex: none; }
.dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-value { flex: 1 1 auto; }
.dshc-metric-tip[data-kind='tokens'] .dshc-metric-tip-row,
.dshc-metric-tip[data-kind='agents'] .dshc-metric-tip-row { grid-template-columns: minmax(0, 1fr) auto; }
.dshc-metric-tip[data-kind='tokens'] .dshc-metric-tip-label,
.dshc-metric-tip[data-kind='agents'] .dshc-metric-tip-label { white-space: normal; }
.dshc-metric-tip[data-kind='tokens'] .dshc-metric-tip-value,
.dshc-metric-tip[data-kind='agents'] .dshc-metric-tip-value {
  color: var(--dsw-alias-label-primary);
  font-weight: 550;
  white-space: nowrap;
}
.dshc-metric-tip-note {
  margin-top: 5px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 15px;
}
.dshc-metric-tip-token-list {
  max-height: 220px;
  overflow-y: auto;
  scrollbar-width: thin;
  overscroll-behavior: contain;
}
.dshc-metric-tip-token-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 12px;
  align-items: baseline;
  padding: 3px 0;
  font-size: 11.5px;
  line-height: 17px;
}
.dshc-metric-tip-token-name {
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.dshc-metric-tip-token-value {
  color: var(--dsw-alias-label-primary);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dshc-metric-tip-agent-list {
  max-height: 372px;
  overflow-y: auto;
  scrollbar-width: thin;
  overscroll-behavior: contain;
}
.dshc-metric-tip-agent { padding: 4px 0; }
.dshc-metric-tip-agent + .dshc-metric-tip-agent { border-top: 1px solid var(--dsw-alias-border-l1); }
.dshc-metric-tip-agent-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11.5px;
  line-height: 17px;
}
.dshc-metric-tip-agent-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  box-sizing: border-box;
  background: var(--dsw-alias-label-tertiary);
}
.dshc-metric-tip-agent-dot[data-tone='working'] {
  background: var(--dshc-col-running, #4fd1e0);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dshc-col-running, #4fd1e0) 18%, transparent);
}
.dshc-metric-tip-agent-dot[data-tone='idle'] {
  background: transparent;
  border: 1.5px solid var(--dsw-alias-label-tertiary);
}
.dshc-metric-tip-agent-dot[data-tone='unknown'] {
  background: transparent;
  border: 1px dashed var(--dsw-alias-label-tertiary);
}
.dshc-metric-tip-agent-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dshc-metric-tip-agent-status {
  flex: none;
  margin-left: auto;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 15px;
  white-space: nowrap;
}
.dshc-metric-tip-agent[data-tone='working'] .dshc-metric-tip-agent-status {
  color: var(--dshc-col-running, #4fd1e0);
}
.dshc-metric-tip-teammate {
  flex: none;
  padding: 0 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  line-height: 14px;
}
.dshc-metric-tip-agent-task,
.dshc-metric-tip-agent-sub {
  padding-left: 12px;
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  line-height: 15px;
  color: var(--dsw-alias-label-secondary);
}
.dshc-metric-tip-agent-task[data-tone='running'] { color: var(--dshc-col-running, #4fd1e0); }
.dshc-metric-tip-agent-task[data-tone='pending'] { color: var(--dshc-col-review, #f2c15c); }
.dshc-metric-tip-agent-task[data-tone='done'] { color: var(--dshc-col-done, #57d9a3); }
.dshc-metric-tip-agent-task[data-tone='claimed'] { color: var(--dsw-alias-label-secondary); }
.dshc-metric-tip-agent-task[data-tone='none'] { color: var(--dsw-alias-label-secondary); }
.dshc-metric-tip-agent-sub {
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
}
.dshc-metric-tip-capability-list {
  display: flex;
  flex-direction: column;
  max-height: 420px;
  overflow-y: auto;
  scrollbar-width: thin;
  overscroll-behavior: contain;
}
.dshc-metric-tip-capability-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  padding: 3px 0;
}
.dshc-metric-tip-capability-row + .dshc-metric-tip-capability-row {
  border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 72%, transparent);
}
.dshc-metric-tip-capability-name {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 11.5px;
  line-height: 16px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dshc-metric-tip-cap-tag {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent);
  font-size: 9.5px;
  line-height: 15px;
  font-weight: 500;
  letter-spacing: .015em;
  white-space: nowrap;
}
.dshc-metric-tip-cap-tag[data-scope='project'] {
  color: var(--dsw-alias-brand-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 36%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
}
.dshc-metric-tip-cap-tag[data-scope='external'] {
  color: var(--dsw-alias-label-secondary);
  border-style: dashed;
  border-color: var(--dsw-alias-label-quaternary);
  background: transparent;
}
.dshc-metric-tip-cap-tag[data-scope='unknown'] {
  border-style: dashed;
  color: var(--dsw-alias-label-secondary);
  background: transparent;
}
.dshc-metric-tip-type-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 12px;
  height: 12px;
  color: var(--dsw-alias-label-tertiary);
}
.dshc-metric-tip-type-icon svg { display: block; flex: none; }
.dshc-metric-tip-type-icon[data-kind='MCP'] { color: var(--dsw-alias-state-success-primary); }
.dshc-metric-tip-type-icon[data-kind='SKILL'] { color: var(--dsw-alias-brand-primary); }
.dshc-metric-tip-type-icon[data-kind='Plugin'] { color: #a78bfa; }
.dshc-metric-tip-type-icon[data-kind='unknown'] { color: var(--dsw-alias-label-tertiary); }
.dshc-metric-tip-type-counts {
  display: inline-flex;
  align-items: center;
  gap: 9px;
}
.dshc-metric-tip-type-count {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 15px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.dshc-metric-tip-token-list::-webkit-scrollbar,
.dshc-metric-tip-agent-list::-webkit-scrollbar,
.dshc-metric-tip-capability-list::-webkit-scrollbar { width: 6px; }
.dshc-metric-tip-token-list::-webkit-scrollbar-thumb,
.dshc-metric-tip-agent-list::-webkit-scrollbar-thumb,
.dshc-metric-tip-capability-list::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary) 32%, transparent);
}
${DSH_UI_STYLES}
`
