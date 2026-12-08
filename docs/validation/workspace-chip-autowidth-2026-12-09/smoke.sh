#!/usr/bin/env bash
# 工作区 chip 宽度随文本自适应 + 全板统一上限：三档几何测量与截图。
# 夹具用真实 lib/client.js + 真实 STYLES；只读本地 HTML，只写本目录 shots/ 与 metrics-*.json。
set -euo pipefail
cd "$(dirname "$0")/../../.."
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
OUT="docs/validation/workspace-chip-autowidth-2026-12-09"
HTML="packages/dsh-commander/tests/artifacts/board-chip"

node packages/dsh-commander/tests/client/harness/board-chip-shot.mjs >/dev/null

shot() { # name html width height [extra...]
  local name="$1" html="$2" w="$3" h="$4"; shift 4
  node tools/dev/board-align-shot.mjs --html "$HTML/$html" --out "$OUT/shots/$name.png" \
    --width "$w" --height "$h" "$@" >/dev/null
}

measure() { # width
  node tools/dev/board-align-shot.mjs --html "$HTML/rest.html" --out /tmp/chip-width-$1.png \
    --width "$1" --height 900 --card chip_short --json "$OUT/metrics-$1.json" >/dev/null
}

measure 1440; measure 1100; measure 570

shot 01-rest-1440 rest.html 1440 900
shot 02-align-short-1440 rest.html 1440 900 --guides 1 --card chip_short --clip 20,140,275,145 --scale 2
shot 03-align-long-1440 rest.html 1440 900 --guides 1 --card chip_long --clip 20,398,275,145 --scale 2
shot 04-short-vs-long-1440 rest.html 1440 900 --clip 20,140,270,530
shot 05-unread-1440 rest.html 1440 900 --clip 866,140,275,165 --scale 2
shot 06-rest-1100 rest.html 1100 900
shot 07-align-zoom-1100 rest.html 1100 900 --guides 1 --card chip_short --clip 20,172,215,140 --scale 2
shot 08-rest-570 rest.html 570 900
shot 09-align-zoom-570 rest.html 570 900 --guides 1 --card chip_short --clip 12,200,180,140 --scale 2
shot 10-focus-requirement-1440 focus-requirement.html 1440 900
shot 11-focus-session-1440 focus-session.html 1440 900
shot 12-filter-workspace-1440 filter-workspace.html 1440 900
echo "shots -> $OUT/shots"
