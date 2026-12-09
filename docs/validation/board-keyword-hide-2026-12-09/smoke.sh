#!/usr/bin/env bash
# 看板整列隐藏泳道（含列头）+ 一键恢复：三档几何测量与截图。
# 夹具用真实 lib/client.js + 真实 STYLES；只读本地 HTML，只写本目录 shots/ 与 metrics-*.json。
set -euo pipefail
cd "$(dirname "$0")/../../.."
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
OUT="docs/validation/board-keyword-hide-2026-12-09"
HTML="packages/dsh-commander/tests/artifacts/board-keyword-hide"

node packages/dsh-commander/tests/client/harness/board-keyword-hide-shot.mjs >/dev/null

shot() { # name html width height [extra...]
  local name="$1" html="$2" w="$3" h="$4"; shift 4
  node tools/dev/board-align-shot.mjs --html "$HTML/$html" --out "$OUT/shots/$name.png" \
    --width "$w" --height "$h" "$@" >/dev/null
}

measure() { # state width
  node tools/dev/board-align-shot.mjs --html "$HTML/$1.html" --out "/tmp/hide-$1-$2.png" \
    --width "$2" --height 900 --json "$OUT/metrics-$2-$1.json" >/dev/null
}

mkdir -p "$OUT/shots"
for w in 1440 1100 570; do
  measure rest "$w"
  measure hidden "$w"
done
measure hidden-three 570
measure hidden-keyword 1440
measure refresh-hidden 1440

shot 01-rest-1440 rest.html 1440 900
shot 02-hidden-1440 hidden.html 1440 900
shot 03-hidden-keyword-1440 hidden-keyword.html 1440 900
shot 04-refresh-hidden-1440 refresh-hidden.html 1440 900
shot 05-restored-1440 restored.html 1440 900
shot 06-keyword-title-1440 keyword-title.html 1440 900
shot 07-keyword-session-1440 keyword-session.html 1440 900
shot 08-hidden-restore-zoom-1440 hidden.html 1440 900 --clip 760,53,680,42 --scale 2
shot 09-rest-1100 rest.html 1100 900
shot 10-hidden-1100 hidden.html 1100 900
shot 11-hidden-keyword-1100 hidden-keyword.html 1100 900
shot 12-refresh-hidden-1100 refresh-hidden.html 1100 900
shot 13-restored-1100 restored.html 1100 900
shot 14-rest-570 rest.html 570 900
shot 15-hidden-570 hidden.html 570 900
shot 16-hidden-keyword-570 hidden-keyword.html 570 900
shot 17-refresh-hidden-570 refresh-hidden.html 570 900
shot 18-restored-570 restored.html 570 900
shot 19-hidden-three-570 hidden-three.html 570 900
shot 20-hidden-restore-zoom-570 hidden.html 570 900 --clip 0,53,570,110 --scale 2
shot 21-hidden-columns-zoom-570 hidden.html 570 900 --clip 0,148,570,110 --scale 2
echo "shots -> $OUT/shots"
