#!/usr/bin/env bash
# 看板关键词模糊匹配 + 泳道折叠：三档几何测量与截图。
# 夹具用真实 lib/client.js + 真实 STYLES；只读本地 HTML，只写本目录 shots/ 与 metrics-*.json。
set -euo pipefail
cd "$(dirname "$0")/../../.."
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
OUT="docs/validation/board-keyword-collapse-2026-12-09"
HTML="packages/dsh-commander/tests/artifacts/board-keyword-collapse"

node packages/dsh-commander/tests/client/harness/board-keyword-collapse-shot.mjs >/dev/null

shot() { # name html width height [extra...]
  local name="$1" html="$2" w="$3" h="$4"; shift 4
  node tools/dev/board-align-shot.mjs --html "$HTML/$html" --out "$OUT/shots/$name.png" \
    --width "$w" --height "$h" "$@" >/dev/null
}

measure() { # state width
  node tools/dev/board-align-shot.mjs --html "$HTML/$1.html" --out "/tmp/kw-$1-$2.png" \
    --width "$2" --height 900 --json "$OUT/metrics-$2-$1.json" >/dev/null
}

mkdir -p "$OUT/shots"
for w in 1440 1100 570; do
  measure rest "$w"
  measure collapsed "$w"
done
measure collapsed-keyword 1440

shot 01-rest-1440 rest.html 1440 900
shot 02-keyword-title-1440 keyword-title.html 1440 900
shot 03-keyword-title-zoom-1440 keyword-title.html 1440 900 --clip 0,53,790,42 --scale 2
shot 04-keyword-requirement-1440 keyword-requirement.html 1440 900
shot 05-keyword-session-1440 keyword-session.html 1440 900
shot 06-keyword-and-workspace-1440 keyword-and-workspace.html 1440 900
shot 07-collapsed-1440 collapsed.html 1440 900
shot 08-collapsed-keyword-1440 collapsed-keyword.html 1440 900
shot 09-refresh-collapsed-1440 refresh-collapsed.html 1440 900
shot 10-rest-1100 rest.html 1100 900
shot 11-collapsed-1100 collapsed.html 1100 900
shot 12-rest-570 rest.html 570 900
shot 13-collapsed-570 collapsed.html 570 900
shot 14-keyword-bar-570 keyword-title.html 570 900 --clip 0,53,570,100 --scale 2
shot 15-collapse-head-1440 collapsed.html 1440 900 --clip 0,95,315,55 --scale 2
shot 16-collapse-head-570 collapsed.html 570 900 --clip 0,148,400,60 --scale 2
echo "shots -> $OUT/shots"
