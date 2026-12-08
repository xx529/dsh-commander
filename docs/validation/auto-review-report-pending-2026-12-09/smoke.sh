#!/usr/bin/env bash
# 「待报」徽标验证截图：真实 lib/client.js + 真实 STYLES，无头 Chrome 渲染「待验收」列。
# 三张卡同列：自动进 review 的待报卡（待报+未读）、报告已整理卡（无徽标）、只有未读的普通待验收卡。
set -euo pipefail
cd "$(dirname "$0")/../../.."
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
OUT="docs/validation/auto-review-report-pending-2026-12-09"
HTML="packages/dsh-commander/tests/artifacts/board-report-pending/review-column.html"

node packages/dsh-commander/tests/client/harness/board-report-pending-shot.mjs >/dev/null

node tools/dev/board-align-shot.mjs --html "$HTML" --out "$OUT/shots/01-review-column-1440.png" --width 1440 --height 900 >/dev/null
node tools/dev/board-align-shot.mjs --html "$HTML" --out "$OUT/shots/02-review-column-zoom-1440.png" --width 1440 --height 900 --clip 860,90,290,400 --scale 2 >/dev/null
echo "shots -> $OUT/shots"
