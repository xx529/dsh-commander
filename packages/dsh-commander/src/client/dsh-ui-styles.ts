/**
 * ```dsh-ui 围栏组件的共享样式（页内浮层与原生壳窗口共用）。
 *
 * 只使用 DSH 主题 token（`--dsw-alias-*`）：原生壳窗口在 :root 里声明了同名的
 * 兜底值，页内浮层直接用宿主主题，所以明暗主题都能跟随。类名统一 `dshui-` 前缀，
 * 不触碰既有 markdown 类。
 */
export const DSH_UI_STYLES = `
.dshui-fallback { display: flex; flex-direction: column; gap: 6px; margin: 6px 0; }
.dshui-hint {
  display: flex; align-items: flex-start; gap: 6px; padding: 5px 8px;
  border: 1px dashed var(--dsw-alias-state-warn-primary, #d97706); border-radius: 7px;
  color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45;
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 8%, transparent);
}
.dshui-hint-mark {
  flex: 0 0 auto; display: inline-grid; place-items: center; width: 14px; height: 14px;
  margin-top: 1px; border-radius: 50%; font-size: 10px; font-weight: 700; line-height: 1;
  color: var(--dsw-alias-label-on-color, #fff); background: var(--dsw-alias-state-warn-primary, #d97706);
}
.dshui-block {
  display: flex; flex-direction: column; gap: 8px; margin: 6px 0; min-width: 0;
  font-size: 12.5px; line-height: 1.55; color: var(--dsw-alias-label-primary, #171a1f);
}
.dshui-title { font-size: 13px; font-weight: 650; }
.dshui-row { display: flex; flex-wrap: wrap; align-items: stretch; gap: 8px; min-width: 0; }
.dshui-row > * { flex: 1 1 120px; min-width: 0; }
.dshui-col { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dshui-grid { display: grid; gap: 8px; min-width: 0; }
.dshui-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.dshui-text[data-size='caption'] { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dshui-text[data-size='muted'] { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshui-text[data-size='h1'] { font-size: 16px; font-weight: 650; }
.dshui-text[data-size='h2'] { font-size: 14px; font-weight: 650; }
.dshui-text[data-size='h3'] { font-size: 13px; font-weight: 650; }
.dshui-text[data-tone='danger'] { color: var(--dsw-alias-state-error-primary, #dc2626); }
.dshui-text[data-tone='success'] { color: var(--dsw-alias-state-success-primary, #22c55e); }
.dshui-text[data-tone='warning'] { color: var(--dsw-alias-state-warn-primary, #d97706); }
.dshui-text[data-tone='muted'] { color: var(--dsw-alias-label-secondary); }
.dshui-divider {
  display: flex; align-items: center; gap: 8px; font-size: 11px;
  color: var(--dsw-alias-label-tertiary); margin: 2px 0;
}
.dshui-divider::before, .dshui-divider::after {
  content: ""; flex: 1 1 auto; height: 1px; background: var(--dsw-alias-border-l2, #e5e7eb);
}
.dshui-divider:not(:has(span))::before { display: none; }

.dshui-callout {
  display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px;
  border-left: 3px solid var(--dsw-alias-brand-primary, #3b82f6); border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 9%, transparent);
}
.dshui-callout[data-tone='success'] {
  border-left-color: var(--dsw-alias-state-success-primary, #22c55e);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 10%, transparent);
}
.dshui-callout[data-tone='warning'] {
  border-left-color: var(--dsw-alias-state-warn-primary, #d97706);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 10%, transparent);
}
.dshui-callout[data-tone='error'] {
  border-left-color: var(--dsw-alias-state-error-primary, #dc2626);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 10%, transparent);
}
.dshui-callout-icon {
  flex: 0 0 auto; display: inline-grid; place-items: center; width: 16px; height: 16px;
  margin-top: 1px; border-radius: 50%; font-size: 10px; font-weight: 700; line-height: 1;
  color: var(--dsw-alias-label-on-color, #fff); background: var(--dsw-alias-brand-primary, #3b82f6);
}
.dshui-callout[data-tone='success'] .dshui-callout-icon { background: var(--dsw-alias-state-success-primary, #22c55e); }
.dshui-callout[data-tone='warning'] .dshui-callout-icon { background: var(--dsw-alias-state-warn-primary, #d97706); }
.dshui-callout[data-tone='error'] .dshui-callout-icon { background: var(--dsw-alias-state-error-primary, #dc2626); }
.dshui-callout-body { min-width: 0; }
.dshui-callout-title { font-weight: 650; margin-bottom: 1px; }
.dshui-callout-content { white-space: pre-wrap; overflow-wrap: anywhere; }

.dshui-table-wrap { max-width: 100%; overflow-x: auto; border: 1px solid var(--dsw-alias-border-l2, #e5e7eb); border-radius: 8px; }
.dshui-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.dshui-table th, .dshui-table td {
  padding: 5px 8px; text-align: left; vertical-align: top;
  border-bottom: 1px solid var(--dsw-alias-border-l2, #e5e7eb);
  overflow-wrap: anywhere;
}
.dshui-table th { font-weight: 650; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); white-space: nowrap; }
.dshui-table tbody tr:last-child td { border-bottom: 0; }
.dshui-table-num { text-align: right; font-variant-numeric: tabular-nums; }

.dshui-kv { margin: 0; border: 1px solid var(--dsw-alias-border-l2, #e5e7eb); border-radius: 8px; overflow: hidden; }
.dshui-kv-row { display: flex; gap: 10px; padding: 5px 9px; border-bottom: 1px solid var(--dsw-alias-border-l2, #e5e7eb); }
.dshui-kv-row:last-child { border-bottom: 0; }
.dshui-kv dt { flex: 0 0 34%; min-width: 64px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dshui-kv dd { margin: 0; flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }

.dshui-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.dshui-step { display: flex; align-items: flex-start; gap: 8px; }
.dshui-step-index {
  flex: 0 0 auto; display: inline-grid; place-items: center; width: 18px; height: 18px;
  margin-top: 1px; border-radius: 50%; font-size: 10.5px; font-weight: 650; line-height: 1;
  border: 1px solid var(--dsw-alias-border-l3, #9aa1ab); color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-1, transparent);
}
.dshui-step[data-state='done'] .dshui-step-index { border-color: var(--dsw-alias-state-success-primary, #22c55e); color: var(--dsw-alias-state-success-primary, #22c55e); }
.dshui-step[data-state='current'] .dshui-step-index { border-color: var(--dsw-alias-brand-primary, #3b82f6); background: var(--dsw-alias-brand-primary, #3b82f6); color: var(--dsw-alias-label-on-color, #fff); }
.dshui-step-body { min-width: 0; }
.dshui-step-title { font-weight: 600; overflow-wrap: anywhere; }
.dshui-step[data-state='current'] .dshui-step-title { color: var(--dsw-alias-brand-primary, #3b82f6); }
.dshui-step[data-state='todo'] .dshui-step-title { color: var(--dsw-alias-label-secondary); }
.dshui-step-desc { color: var(--dsw-alias-label-secondary); font-size: 11.5px; white-space: pre-wrap; overflow-wrap: anywhere; }

.dshui-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
.dshui-list li { overflow-wrap: anywhere; }
.dshui-list-title { font-weight: 600; }
.dshui-list-desc { color: var(--dsw-alias-label-secondary); font-size: 11.5px; white-space: pre-wrap; }
.dshui-list-node { list-style: none; margin-left: -18px; }

.dshui-card {
  border: 1px solid var(--dsw-alias-border-l2, #e5e7eb); border-radius: 10px;
  padding: 9px 10px; background: var(--dsw-alias-bg-layer-1, transparent); min-width: 0;
}
.dshui-card[data-tone='info'] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 45%, transparent); }
.dshui-card[data-tone='success'] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 45%, transparent); }
.dshui-card[data-tone='warning'] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 45%, transparent); }
.dshui-card[data-tone='danger'] { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 45%, transparent); }
.dshui-card-head { margin-bottom: 6px; }
.dshui-card-eyebrow { font-size: 10px; letter-spacing: .04em; text-transform: uppercase; color: var(--dsw-alias-label-tertiary); }
.dshui-card-title { font-size: 12.5px; font-weight: 650; }
.dshui-card-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }

.dshui-stat {
  display: flex; flex-direction: column; gap: 1px; padding: 7px 9px; min-width: 0;
  border-radius: 9px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08));
}
.dshui-stat-label { font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dshui-stat-value { font-size: 18px; font-weight: 700; line-height: 1.25; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dshui-stat[data-size='hero'] .dshui-stat-value { font-size: 24px; }
.dshui-stat-delta { font-size: 11px; font-weight: 600; }
.dshui-stat-delta[data-sign='up'] { color: var(--dsw-alias-state-success-primary, #22c55e); }
.dshui-stat-delta[data-sign='down'] { color: var(--dsw-alias-state-error-primary, #dc2626); }
.dshui-spark { width: 64px; height: 18px; color: var(--dsw-alias-brand-primary, #3b82f6); display: block; }

.dshui-badge {
  display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px;
  font-size: 10.5px; font-weight: 600; line-height: 1.6; white-space: nowrap;
  align-self: flex-start;
  color: var(--dsw-alias-brand-primary, #3b82f6);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 13%, transparent);
}
.dshui-badge[data-tone='success'] { color: var(--dsw-alias-state-success-primary, #22c55e); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 13%, transparent); }
.dshui-badge[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary, #d97706); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 13%, transparent); }
.dshui-badge[data-tone='danger'] { color: var(--dsw-alias-state-error-primary, #dc2626); background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 13%, transparent); }

.dshui-progress { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dshui-progress-head { display: flex; justify-content: space-between; gap: 8px; font-size: 11.5px; }
.dshui-progress-label { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dshui-progress-value { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshui-progress-track {
  position: relative; height: 6px; border-radius: 999px;
  background: var(--dsw-alias-border-l2, #e5e7eb); overflow: hidden;
}
.dshui-progress-fill {
  height: 100%; border-radius: 999px;
  background: var(--dsw-alias-brand-primary, #3b82f6);
  transition: width .2s ease;
}
.dshui-progress-target { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--dsw-alias-label-tertiary, #6b7280); }
.dshui-progress--ring { align-items: center; gap: 4px; }
.dshui-progress-ring {
  display: grid; place-items: center; width: 54px; height: 54px; border-radius: 50%;
}
.dshui-progress-ring-value {
  display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%;
  font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;
  background: var(--dsw-alias-bg-layer-1, #fff); color: var(--dsw-alias-label-primary, #171a1f);
}

.dshui-chart { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.dshui-chart-empty { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.dshui-chart-bars { display: flex; align-items: flex-end; gap: 6px; height: 112px; }
.dshui-chart-col { flex: 1 1 0; min-width: 0; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 2px; }
.dshui-chart-value { font-size: 9.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshui-chart-bar { display: block; width: 62%; max-width: 26px; min-height: 2px; border-radius: 3px 3px 0 0; }
.dshui-chart-labels { display: flex; gap: 6px; }
.dshui-chart-labels > span { flex: 1 1 0; min-width: 0; text-align: center; font-size: 9.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshui-hbar { display: flex; align-items: center; gap: 6px; font-size: 11px; }
.dshui-hbar-label { flex: 0 0 30%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); }
.dshui-hbar-track { flex: 1 1 auto; height: 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.1)); overflow: hidden; }
.dshui-hbar-fill { display: block; height: 100%; border-radius: 999px; }
.dshui-hbar-value { flex: 0 0 auto; font-variant-numeric: tabular-nums; }
.dshui-chart-line { width: 100%; height: 96px; display: block; overflow: visible; }
.dshui-chart-legend { display: flex; flex-wrap: wrap; gap: 10px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.dshui-chart-legend-item { display: inline-flex; align-items: center; gap: 4px; }
.dshui-chart-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: 0 0 auto; }
.dshui-chart-group { display: flex; flex-direction: column; gap: 8px; }
.dshui-chart-series-label { font-size: 10.5px; color: var(--dsw-alias-label-secondary); margin-bottom: 2px; }
.dshui-donut-wrap { flex-direction: row; align-items: center; gap: 12px; flex-wrap: wrap; }
.dshui-donut { position: relative; width: 84px; height: 84px; border-radius: 50%; flex: 0 0 auto; }
.dshui-donut-hole {
  position: absolute; inset: 16px; border-radius: 50%; display: grid; place-items: center;
  background: var(--dsw-alias-bg-layer-1, #fff); font-size: 11px; font-weight: 700;
  font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary, #171a1f);
}
.dshui-donut-legend { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 110px; }
.dshui-donut-legend-row { display: flex; align-items: center; gap: 5px; font-size: 10.5px; }
.dshui-donut-legend-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); }
.dshui-donut-legend-value { flex: 0 0 auto; font-variant-numeric: tabular-nums; }

.dshui-hero {
  display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: 10px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 25%, transparent);
}
.dshui-hero[data-tone='success'] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 9%, transparent); }
.dshui-hero[data-tone='danger'] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 9%, transparent); }
.dshui-hero-label { font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.dshui-hero-value { font-size: 24px; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.dshui-hero-title { font-size: 13px; font-weight: 650; }
.dshui-hero-subtitle { font-size: 11.5px; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; }
`
