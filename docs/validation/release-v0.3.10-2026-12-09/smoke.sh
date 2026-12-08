#!/usr/bin/env bash
# v0.3.10 冒烟：chip 等宽 + 三行栅格对齐 + 未读右缘 + 窄宽不折叠 + 筛选 + 轨道/暗淡。
# 只读本地夹具 HTML，只写本目录 shots/ 与 metrics-*.json；无头 Chrome 临时 profile，结束即关。
set -euo pipefail
cd "$(dirname "$0")/../../.."
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
OUT="docs/validation/release-v0.3.10-2026-12-09"
HTML="packages/dsh-commander/tests/artifacts/board-chip"

node packages/dsh-commander/tests/client/harness/board-chip-shot.mjs >/dev/null

shot() { # name html width height [extra...]
  local name="$1" html="$2" w="$3" h="$4"; shift 4
  node tools/dev/board-align-shot.mjs --html "$HTML/$html" --out "$OUT/shots/$name.png" \
    --width "$w" --height "$h" "$@" >/dev/null
}

measure() { # width
  node tools/dev/board-align-shot.mjs --html "$HTML/rest.html" --out /tmp/align-$1.png \
    --width "$1" --height 900 --card chip_short --json "$OUT/metrics-$1.json" >/dev/null
}

measure 1440; measure 1100; measure 570

shot 01-rest-1440 rest.html 1440 900
shot 02-align-zoom-1440 rest.html 1440 900 --guides 1 --card chip_short --clip 20,140,275,145 --scale 2
shot 03-short-long-1440 rest.html 1440 900 --clip 20,140,275,400 --scale 2
shot 04-unread-1440 rest.html 1440 900 --clip 866,140,275,165 --scale 2
shot 05-rest-1100 rest.html 1100 900
shot 06-align-zoom-1100 rest.html 1100 900 --guides 1 --card chip_short --clip 20,172,215,140 --scale 2
shot 07-rest-570 rest.html 570 900
shot 08-align-zoom-570 rest.html 570 900 --guides 1 --card chip_short --clip 12,200,180,140 --scale 2
shot 09-focus-requirement-1440 focus-requirement.html 1440 900
shot 10-focus-session-1440 focus-session.html 1440 900
shot 11-filter-workspace-1440 filter-workspace.html 1440 900
echo "shots -> $OUT/shots"
