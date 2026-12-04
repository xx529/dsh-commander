#!/bin/bash
# 重新生成原型截图（Chrome 无头；2x 输出卡片特写，1x 输出画廊整页）。
# 用法：bash docs/design/board-card-layout/shots.sh
# 依赖：本机 Chrome；CHROME=/path/to/Chrome 可覆盖。
set -euo pipefail
cd "$(dirname "$0")"

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE="$PWD/.chrome-profile"
mkdir -p shots "$PROFILE"

shot() {
  local name="$1" file="$2" size="$3" query="$4"
  "$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --user-data-dir="$PROFILE" --window-size="$size" --force-device-scale-factor=2 \
    --virtual-time-budget=1800 --screenshot="shots/${name}.png" \
    "file://$PWD/${file}?${query}" >/dev/null 2>&1
  echo "shots/${name}.png"
}

# 单列特写（solo=1 去掉页头与侧栏）· 统一 300px 列宽
shot a-default  variant-a-layered.html '360,480' 'ui=0&solo=1&w=300'
shot a-hover    variant-a-layered.html '360,480' 'ui=0&solo=1&w=300&state=hover'
shot b-default  variant-b-dense.html   '360,320' 'ui=0&solo=1&w=300'
shot b-hover    variant-b-dense.html   '360,320' 'ui=0&solo=1&w=300&state=hover'
shot c-default  variant-c-focus.html   '360,480' 'ui=0&solo=1&w=300'
shot c-hover    variant-c-focus.html   '360,480' 'ui=0&solo=1&w=300&state=hover'

# 单卡特写（用于画廊第 1 节）· 统一 340x220 画幅，三张图等高等宽
shot a-card     variant-a-layered.html '340,220' 'ui=0&solo=1&w=300&one=1&state=hover'
shot b-card     variant-b-dense.html   '340,220' 'ui=0&solo=1&w=300&one=1'
shot c-card     variant-c-focus.html   '340,220' 'ui=0&solo=1&w=300&one=1&state=hover'

# 窄列压力测试（240px）
shot a-narrow   variant-a-layered.html '320,480' 'ui=0&solo=1&w=240'
shot b-narrow   variant-b-dense.html   '320,320' 'ui=0&solo=1&w=240&state=hover'
shot c-narrow   variant-c-focus.html   '320,480' 'ui=0&solo=1&w=240&state=hover'

# 画廊整页：先量真实高度再截，避免底部大片空白（独立 profile，失败重试三次）
DUMP_PROFILE="$PWD/.chrome-profile-dump"
PAGE_H=""
for _ in 1 2 3; do
  PAGE_H=$("$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --user-data-dir="$DUMP_PROFILE" --window-size=1440,1000 --virtual-time-budget=2500 \
    --dump-dom "file://$PWD/index.html" 2>/dev/null \
    | sed -n 's/.*data-page-height="\([0-9]*\)".*/\1/p' | head -1)
  [ -n "$PAGE_H" ] && break
  sleep 1
done
PAGE_H=${PAGE_H:-3000}
echo "index height: ${PAGE_H}"

"$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --user-data-dir="$PROFILE" --window-size="1440,${PAGE_H}" --force-device-scale-factor=1 \
  --virtual-time-budget=2500 --screenshot="shots/index.png" \
  "file://$PWD/index.html" >/dev/null 2>&1
echo "shots/index.png"
