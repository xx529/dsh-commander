#!/bin/bash
# 独立 launchd 作业：终止当前 DSH → 重新启动 → 采集安装/重启证据。
# 由 launchctl 在最终消息后运行；脚本先 sleep 90s，给 agent 写完最终回复。
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/bubble-board-counts-2026-12-01"
LOG="$DIR/restart-smoke.log"
exec >>"$LOG" 2>&1
echo "============================================================"
echo "[restart-smoke] start $(date '+%Y-%m-%d %H:%M:%S %z')"
sleep 90
OLD_PORT="${1:-56509}"
OLD_PID=$(lsof -tiTCP:"$OLD_PORT" -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] old port=$OLD_PORT pid=$OLD_PID"
osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
for i in $(seq 1 20); do if [ -z "$OLD_PID" ] || ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi; sleep 1; done
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -TERM "$OLD_PID" 2>/dev/null || true; sleep 3; fi
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then kill -KILL "$OLD_PID" 2>/dev/null || true; sleep 2; fi
echo "[restart-smoke] launching DeepSeek Harness"
open -a "DeepSeek Harness" || true
PORT=""; BODY=""
for i in $(seq 1 120); do
  PORTS=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u)
  for p in $PORTS; do b=$(curl -sS --max-time 2 "http://127.0.0.1:$p/commander/health" 2>/dev/null || true); if printf '%s' "$b" | grep -q '"ok":true'; then PORT="$p"; BODY="$b"; break; fi; done
  [ -n "$PORT" ] && break; sleep 1
done
if [ -z "$PORT" ]; then echo "[restart-smoke] FAIL: no /commander/health after 120s"; exit 1; fi
echo "$PORT" > "$DIR/after-port.txt"
echo "[restart-smoke] port=$PORT health=$BODY"
for i in $(seq 1 60); do if printf '%s' "$BODY" | grep -q '"nativeShell":"running"'; then break; fi; sleep 1; BODY=$(curl -sS --max-time 2 "http://127.0.0.1:$PORT/commander/health" 2>/dev/null || true); done
echo "$BODY" > "$DIR/health-after-restart.json"
echo "[restart-smoke] final health=$BODY"
# 本轮新增路由必须在新 Host 上可用（同一条 SSE 广播 native.board；无客户端时也返回 200）。
echo "[restart-smoke] POST /commander/native/board:"
curl -sS --max-time 3 -X POST -H 'content-type: application/json' -d '{"column":"done"}' "http://127.0.0.1:$PORT/commander/native/board" | tee "$DIR/native-board-after.json"; echo
# 安装副本与运行中的壳 SHA。
INSTALLED="$HOME/.dsh/profiles/desktop/node_modules/dsh-commander"
{ shasum -a 256 "$INSTALLED/lib/window.js" "$INSTALLED/lib/client.js" "$INSTALLED/native/dist/darwin-arm64/dsh-commander-shell" 2>&1; } | tee "$DIR/installed-sha.txt"
echo "[restart-smoke] shells:"
pgrep -fl 'dsh-commander-shell' | tee "$DIR/shell-after.txt"
echo "[restart-smoke] webkit connections:"
lsof -nP -iTCP:"$PORT" 2>/dev/null | awk '/com.apple/ {print $1,$2,$9}' | tee "$DIR/webkit-connections-after.txt"
echo "[restart-smoke] count: $(lsof -nP -iTCP:"$PORT" 2>/dev/null | awk '/com.apple/ {print $1,$2,$9}' | wc -l)"
cat "$HOME/.dsh/commander/native/bubble-state.json" 2>/dev/null | tee "$DIR/bubble-state-after.json"; echo
if screencapture -x "$DIR/after-restart.png" >/dev/null 2>&1; then echo "[restart-smoke] screenshot=$DIR/after-restart.png"; else echo "[restart-smoke] screenshot unavailable"; fi
echo "[restart-smoke] USER RETEST: hover ball 0.8s → 6 color count badges (0 hidden); numbers update; click a number → DSH front + board focused column; peek/quick input intact."
echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
