#!/bin/bash
# 重新生成原型截图（Chrome 无头、1440×900、关闭原型控制条）。
set -euo pipefail
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
shot() {
  local name="$1" file="$2" query="$3"
  "$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --window-size=1440,900 --screenshot="shots/${name}.png" \
    --virtual-time-budget=1600 "file://$PWD/${file}?${query}" >/dev/null 2>&1
  echo "shots/${name}.png"
}
shot a-hover-dark      variant-a-capsules.html    'theme=dark&state=hover&ui=0&focus=running'
shot a-hover-light     variant-a-capsules.html    'theme=light&state=hover&ui=0&focus=running'
shot a-many-dark       variant-a-capsules.html    'theme=dark&state=hover&ui=0&data=many'
shot a-panel-dark      variant-a-capsules.html    'theme=dark&state=panel&ui=0&column=running'
shot b-hover-dark      variant-b-spectrum.html    'theme=dark&state=hover&ui=0&focus=running'
shot b-hover-light     variant-b-spectrum.html    'theme=light&state=hover&ui=0&focus=running'
shot b-many-dark       variant-b-spectrum.html    'theme=dark&state=hover&ui=0&data=many'
shot b-panel-dark      variant-b-spectrum.html    'theme=dark&state=panel&ui=0&column=review'
shot c-hover-dark      variant-c-folded-dock.html 'theme=dark&state=hover&ui=0'
shot c-hover-light     variant-c-folded-dock.html 'theme=light&state=hover&ui=0'
shot c-empty-dark      variant-c-folded-dock.html 'theme=dark&state=hover&ui=0&data=empty'
shot c-panel-dark      variant-c-folded-dock.html 'theme=dark&state=panel&ui=0&column=done'
# 局部特写（画廊卡片）+ 画廊整页截图
python3 make-previews.py
"$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --window-size=1440,2400 --screenshot=shots/index.png \
  --virtual-time-budget=1200 "file://$PWD/index.html" >/dev/null 2>&1 || true
echo "shots/index.png"
