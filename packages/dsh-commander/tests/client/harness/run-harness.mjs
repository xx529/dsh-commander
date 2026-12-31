#!/usr/bin/env node
/**
 * Run the Client + native-window bundle harnesses:
 *   1. smoke.mjs    — fake module loader + react-dom/server: loader id, exports,
 *                     slot registrations/inject faces, SSR render of ball + settings.
 *   2. interact.mjs — jsdom: click ball → open panel → type → Enter/click send →
 *                     assistant reply renders → Escape closes; settings mounts,
 *                     loads config, saves workspaces.
 *   3. bubble.mjs   — jsdom on lib/window.js: snapshot/SSE activity text,
 *                     120-char `...` truncation, null fallback, success copy.
 *   4. quick.mjs    — jsdom on lib/window.js: idle hover opens the quick input,
 *                     focus + no bubble underneath, close returns to empty.
 *   5. attention.mjs — jsdom on lib/window.js: peek→card→approval single-click allow,
 *                     question draft survives collapse, batch question POST.
 *   6. approval-reject.mjs — single-click reject posts once and closes the card.
 *   7. counts.mjs   — hover quick bubble: 五列玉衡胶囊 (0 hidden, queued merged
 *                     into running), SSE updates, click → open_board (shell
 *                     panel), empty 76 / wrap 150.
 *   8. board-panel.mjs — role=panel: commander:board-open switches to board and
 *                     focuses the requested five-column id (no DSH / no extra
 *                     SSE); queued card sits in running with the 排队中 badge.
 *
 * Optional runtime deps (react, react-dom, jsdom) are resolved from
 * `DSH_COMMANDER_HARNESS_MODULES` or from the package node_modules — they are
 * intentionally NOT Client dependencies (the shipped bundle keeps zero runtime
 * dependencies; see README.md).
 *
 * Usage:
 *   pnpm --filter dsh-commander build
 *   DSH_COMMANDER_HARNESS_MODULES=<dir-with-node_modules> \
 *     node packages/dsh-commander/tests/client/harness/run-harness.mjs [lib/client.js]
 */
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
const env = {
  ...process.env,
  ...(modules === undefined || modules === '' ? {} : { DSH_COMMANDER_HARNESS_MODULES: resolve(modules) }),
}

const scripts = [
  { name: 'smoke.mjs', args: [clientPath] },
  { name: 'board-card.mjs', args: [clientPath] },
  { name: 'board-density.mjs', args: [clientPath] },
  { name: 'board-density-unified.mjs', args: [clientPath] },
  { name: 'board-density-toggle-chip.mjs', args: [clientPath] },
  { name: 'board-title-wrap.mjs', args: [clientPath] },
  { name: 'board-work-timeline.mjs', args: [clientPath] },
  { name: 'board-conclusion-tags.mjs', args: [clientPath] },
  { name: 'board-unified-card.mjs', args: [clientPath] },
  { name: 'board-session-members.mjs', args: [clientPath] },
  { name: 'board-round-time.mjs', args: [clientPath] },
  { name: 'board-round-tokens.mjs', args: [clientPath] },
  { name: 'board-metric-tooltip.mjs', args: [clientPath] },
  { name: 'board-session-model.mjs', args: [clientPath] },
  { name: 'board-duration-width.mjs', args: [clientPath] },
  { name: 'board-view-tabs.mjs', args: [clientPath] },
  { name: 'board-round-switch.mjs', args: [clientPath] },
  { name: 'board-comment-history.mjs', args: [clientPath] },
  { name: 'board-work-timeline-responsive.mjs', args: [] },
  { name: 'board-motion.mjs', args: [clientPath] },
  { name: 'board-hover.mjs', args: [clientPath] },
  { name: 'board-drawer-input.mjs', args: [clientPath] },
  { name: 'board-task-reference.mjs', args: [clientPath] },
  { name: 'board-dependency-gate.mjs', args: [clientPath] },
  { name: 'board-edge-label.mjs', args: [clientPath] },
  { name: 'board-filter-edges.mjs', args: [clientPath] },
  { name: 'board-filter-scroll.mjs', args: [clientPath] },
  { name: 'board-keyword-hide.mjs', args: [clientPath] },
  { name: 'foreign-sessions.mjs', args: [clientPath] },
  { name: 'board-activity-shot.mjs', args: [clientPath] },
  { name: 'interact.mjs', args: [clientPath] },
  { name: 'settings-v4.mjs', args: [clientPath] },
  { name: 'bubble.mjs', args: [] },
  { name: 'quick.mjs', args: [] },
  { name: 'counts.mjs', args: [] },
  { name: 'board-panel.mjs', args: [] },
  { name: 'attention.mjs', args: [] },
  { name: 'approval-reject.mjs', args: [] },
  { name: 'peek-actions.mjs', args: [] },
  { name: 'expired-click.mjs', args: [] },
  { name: 'transcript-scroll.mjs', args: [] },
  { name: 'message-images.mjs', args: [] },
  { name: 'dispatch-timeout.mjs', args: [] },
  { name: 'open-session-main.mjs', args: [clientPath] },
  { name: 'workspace-mention.mjs', args: [clientPath] },
  { name: 'injection-titles.mjs', args: [clientPath] },
  { name: 'window-ball.mjs', args: [] },
  { name: 'hover-trigger.mjs', args: [] },
  { name: 'dsh-ui.mjs', args: [] },
  { name: 'dsh-ui-overlay.mjs', args: [] },
]
let failed = 0
for (const script of scripts) {
  console.log(`\n== ${script.name}${script.name === 'bubble.mjs' ? '' : ` (client=${clientPath})`}`)
  const result = spawnSync(process.execPath, [resolve(here, script.name), ...script.args], { env, stdio: 'inherit' })
  if (result.status !== 0) failed += 1
}

console.log(failed === 0 ? '\n[harness] PASS (smoke + board-card + board-density + board-work-timeline + board-conclusion-tags + board-round-time + board-round-switch + board-work-timeline-responsive + board-motion + board-hover + board-drawer-input + board-task-reference + board-dependency-gate + board-edge-label + board-filter-edges + board-filter-scroll + board-keyword-hide + board-activity + interact + bubble + quick + counts + board-panel + attention + approval-reject + peek-actions + expired-click + transcript-scroll + message-images + dispatch-timeout + open-session-main + workspace-mention + injection-titles + window-ball + hover-trigger)' : `\n[harness] FAIL (${failed} script(s))`)
process.exit(failed === 0 ? 0 : 1)
