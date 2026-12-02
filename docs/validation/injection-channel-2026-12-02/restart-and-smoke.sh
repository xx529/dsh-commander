#!/bin/bash
# v0.2.12 注入通道修复：延迟重启 DSH + 健康检查 + 真实会话注入探针。
# 由 launchctl submit 启动，独立于当前会话进程树；重启会短暂关闭 DSH 窗口。
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/injection-channel-2026-12-02"
LABEL="${1:-com.dsh.commander.injection.restart.20261202}"
exec >>"$DIR/restart-smoke.log" 2>&1
echo "============================================================"
echo "[restart-smoke] start $(date '+%Y-%m-%d %H:%M:%S %z') label=$LABEL"
echo "[restart-smoke] waiting 240s before restart (window will close briefly)"
sleep 240

OLD_PORT=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u | head -1)
OLD_PID=$(lsof -tiTCP:"${OLD_PORT:-0}" -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] old port=${OLD_PORT:-?} pid=${OLD_PID:-?}"
osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
for _ in $(seq 1 20); do
  if [ -z "$OLD_PID" ] || ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi
  sleep 1
done
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -TERM "$OLD_PID" 2>/dev/null || true; sleep 3; fi
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -KILL "$OLD_PID" 2>/dev/null || true; sleep 2; fi
echo "[restart-smoke] launching $(date '+%Y-%m-%d %H:%M:%S %z')"
open -a "DeepSeek Harness" || true

PORT=""
BODY=""
for _ in $(seq 1 120); do
  PORTS=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u)
  for p in $PORTS; do
    body=$(curl -sS --max-time 2 "http://127.0.0.1:$p/commander/health" 2>/dev/null || true)
    if printf '%s' "$body" | grep -q '"ok":true'; then PORT="$p"; BODY="$body"; break; fi
  done
  [ -n "$PORT" ] && break
  sleep 1
done
if [ -z "$PORT" ]; then echo "[restart-smoke] FAIL: no health after restart"; exit 1; fi
echo "$PORT" > "$DIR/after-port.txt"
echo "[restart-smoke] port=$PORT health=$BODY"
for _ in $(seq 1 60); do
  if printf '%s' "$BODY" | grep -q '"nativeShell":"running"'; then break; fi
  sleep 1
  BODY=$(curl -sS --max-time 2 "http://127.0.0.1:$PORT/commander/health" 2>/dev/null || true)
done
echo "[restart-smoke] final health=$BODY"
for _ in $(seq 1 60); do
  if pgrep -f 'dsh-commander-shell' >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "[restart-smoke] shells:"
pgrep -fl 'dsh-commander-shell' || true
python3 "$DIR/post-restart-check.py" "$PORT" "$DIR" || echo "[restart-smoke] post-restart-check.py failed"

# 把主窗口切到指挥官会话并截取修复后的上下文卡（坐标沿用 1920x1080 主窗口）。
if command -v cliclick >/dev/null 2>&1; then
  cliclick c:560,18 >/dev/null 2>&1 || true
  sleep 1
  cliclick c:900,500 >/dev/null 2>&1 || true
  cliclick kp:end >/dev/null 2>&1 || true
  sleep 1
fi
if screencapture -x "$DIR/after-restart.png" >/dev/null 2>&1; then
  echo "[restart-smoke] screenshot=$DIR/after-restart.png"
fi
echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
