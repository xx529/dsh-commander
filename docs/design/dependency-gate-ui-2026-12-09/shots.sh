#!/bin/bash
# 生成依赖档位（chip 浮层，两档）效果图。Chrome headless，2x 输出。
# 用法：bash docs/design/dependency-gate-ui-2026-12-09/shots.sh
# 覆盖：CHROME=/path/to/Chrome
set -euo pipefail
cd "$(dirname "$0")"

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE="$(mktemp -d /tmp/dshc-gate-shots.XXXXXX)"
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

# 卡片两档（三档宽度）
shot 01-cards-1440 1440 640 cards
shot 02-cards-1100 1100 640 cards
shot 03-cards-570  570 1600 cards

# 1440 浮层序列
shot 04-popover-before-1440  1440 560  before
shot 05-popover-open-1440    1440 760  open
shot 06-popover-confirm-1440 1440 760  confirm
shot 07-popover-after-1440   1440 500  after
shot 08-popover-undo-1440    1440 760  undo
shot 09-popover-reset-1440   1440 760  reset

# 缺省 vs 人设 + 完整抽屉
shot 10-compare-1440 1440 820  compare
shot 11-drawer-1440  1440 1000 drawer

# 1100 同套（窗口 640 高，浮层自动翻到 chip 上方）
shot 12-popover-before-1100  1100 640 before
shot 13-popover-open-1100    1100 640 open
shot 14-popover-confirm-1100 1100 640 confirm
shot 15-popover-after-1100   1100 500 after
shot 16-popover-undo-1100    1100 640 undo

# 570 底部面板
shot 17-sheet-open-570    570 900 sheetOpen
shot 18-sheet-confirm-570 570 900 sheetConfirm
shot 19-sheet-after-570   570 900 sheetAfter

# 三档对照（仅回溯） + 两档抽屉（1100/570）
shot 20-three-tier-compare-1440 1440 760 three
shot 21-drawer-1100 1100 900 drawer
shot 22-drawer-570  570 900 drawer
