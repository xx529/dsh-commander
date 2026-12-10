#!/bin/bash
# 生成依赖门禁行内切换交互方案图（Chrome headless，2x）。
set -euo pipefail
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE="$(mktemp -d /tmp/dshc-inline-shots.XXXXXX)"
trap 'rm -rf "$PROFILE"' EXIT
mkdir -p shots
shot() {
  local name="$1" w="$2" h="$3" scene="$4"
  "$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --user-data-dir="$PROFILE" --window-size="$w,$h" --force-device-scale-factor=2 \
    --virtual-time-budget=2000 --screenshot="shots/${name}.png" \
    "file://$PWD/mock.html?scene=${scene}&w=${w}" >/dev/null 2>&1
  echo "shots/${name}.png"
}
shot 01-cards-1440 1440 900 cards
shot 02-cards-570 570 1500 cards-570
shot 03-settings-1440 1440 760 settings
shot 04-hover-1440 1440 520 hover
