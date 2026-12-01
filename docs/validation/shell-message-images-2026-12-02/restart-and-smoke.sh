#!/bin/bash
# 延迟重启 DSH 并做健康检查（launchctl submit 启动，独立于当前会话进程树）。
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/shell-message-images-2026-12-02"
exec >>"$DIR/restart-smoke.log" 2>&1
echo "============================================================"
echo "[restart-smoke] start $(date '+%Y-%m-%d %H:%M:%S %z')"
sleep 90
OLD_PORT="${1:-54303}"
OLD_PID=$(lsof -tiTCP:"$OLD_PORT" -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] old port=$OLD_PORT pid=$OLD_PID"
osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
for i in $(seq 1 20); do
  if [ -z "$OLD_PID" ] || ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi
  sleep 1
done
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -TERM "$OLD_PID" 2>/dev/null || true; sleep 3; fi
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -KILL "$OLD_PID" 2>/dev/null || true; sleep 2; fi
echo "[restart-smoke] launching"
open -a "DeepSeek Harness" || true
PORT=""; BODY=""
for i in $(seq 1 120); do
  PORTS=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u)
  for p in $PORTS; do
    b=$(curl -sS --max-time 2 "http://127.0.0.1:$p/commander/health" 2>/dev/null || true)
    if printf '%s' "$b" | grep -q '"ok":true'; then PORT="$p"; BODY="$b"; break; fi
  done
  [ -n "$PORT" ] && break
  sleep 1
done
if [ -z "$PORT" ]; then echo "[restart-smoke] FAIL: no health"; exit 1; fi
echo "$PORT" > "$DIR/after-port.txt"
echo "[restart-smoke] port=$PORT health=$BODY"
for i in $(seq 1 60); do
  if printf '%s' "$BODY" | grep -q '"nativeShell":"running"'; then break; fi
  sleep 1
  BODY=$(curl -sS --max-time 2 "http://127.0.0.1:$PORT/commander/health" 2>/dev/null || true)
done
echo "[restart-smoke] final health=$BODY"
echo "[restart-smoke] shells:"
pgrep -fl 'dsh-commander-shell' || true
python3 - <<'PY'
import json
from pathlib import Path
p=Path.home()/'.dsh/profiles/desktop/node_modules/dsh-commander/package.json'
print('[restart-smoke] installed version', json.loads(p.read_text()).get('version'))
window=Path.home()/'.dsh/profiles/desktop/node_modules/dsh-commander/lib/window.js'
text=window.read_text()
print('[restart-smoke] window.js image marker', 'dshcn-image-lightbox' in text)
PY
curl -sS --max-time 3 "http://127.0.0.1:$PORT/commander/health" > "$DIR/health-after-restart.json" 2>/dev/null || true
echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
