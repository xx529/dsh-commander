#!/bin/bash
# v0.2.11 入口收敛重启 + 健康检查 + 跨窗口路由探测（300s 延迟，给用户提前告知窗口）。
# 独立会话后台执行；重启后自动调用 post-restart-check.py 回填 REPORT.md §7。
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/open-session-entry-convergence-2026-12-02"
LABEL="${1:-com.dsh.commander.opensession.v0211.restart.20261202}"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
exec >>"$DIR/restart-smoke.log" 2>&1
cleanup() {
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST" 2>/dev/null || true
}
trap cleanup EXIT
echo "============================================================"
echo "[restart-smoke] start $(date '+%Y-%m-%d %H:%M:%S %z') label=$LABEL"
echo "[restart-smoke] waiting 300s before restart (window will close briefly)"
sleep 300

# 旧端口/进程只用于日志；退出用 osascript，失败再 TERM/KILL。
OLD_PORT=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u | head -1)
OLD_PID=$(lsof -tiTCP:"${OLD_PORT:-0}" -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] old port=${OLD_PORT:-?} pid=${OLD_PID:-?}"
osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
for i in $(seq 1 20); do
  if [ -z "$OLD_PID" ] || ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi
  sleep 1
done
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -TERM "$OLD_PID" 2>/dev/null || true; sleep 3; fi
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -KILL "$OLD_PID" 2>/dev/null || true; sleep 2; fi
echo "[restart-smoke] launching $(date '+%Y-%m-%d %H:%M:%S %z')"
open -a "DeepSeek Harness" || true

PORT=""
BODY=""
for i in $(seq 1 120); do
  PORTS=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u)
  for p in $PORTS; do
    b=$(curl -sS --max-time 2 "http://127.0.0.1:$p/commander/health" 2>/dev/null || true)
    if printf '%s' "$b" | grep -q '"ok":true'; then PORT="$p"; BODY="$b"; break; fi
  done
  [ -n "$PORT" ] && break
  sleep 1
done
if [ -z "$PORT" ]; then echo "[restart-smoke] FAIL: no health after restart"; exit 1; fi
echo "$PORT" > "$DIR/after-port.txt"
echo "[restart-smoke] port=$PORT health=$BODY"
for i in $(seq 1 60); do
  if printf '%s' "$BODY" | grep -q '"nativeShell":"running"'; then break; fi
  sleep 1
  BODY=$(curl -sS --max-time 2 "http://127.0.0.1:$PORT/commander/health" 2>/dev/null || true)
done
echo "[restart-smoke] final health=$BODY"
for i in $(seq 1 60); do
  if pgrep -f 'dsh-commander-shell' >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "[restart-smoke] shells:"
pgrep -fl 'dsh-commander-shell' || true
python3 "$DIR/post-restart-check.py" "$PORT" || echo "[restart-smoke] post-restart-check.py failed"
if screencapture -x "$DIR/after-restart.png" >/dev/null 2>&1; then echo "[restart-smoke] screenshot=$DIR/after-restart.png"; fi
echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
