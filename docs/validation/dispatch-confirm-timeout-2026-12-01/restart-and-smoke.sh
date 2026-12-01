#!/bin/bash
# 本轮：派发确认超时可配置。最终消息后延迟重启 DSH，并验证新 Host 暴露 jev.confirmTimeoutMinutes。
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin"
DIR="/tmp/dshc-round1"
DOC="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/dispatch-confirm-timeout-2026-12-01"
LOG="$DIR/restart-smoke.log"
BASE_PID="23864"
exec >>"$LOG" 2>&1
echo "============================================================"
echo "[restart-smoke] start $(date '+%F %T %z')"
echo "[restart-smoke] waiting 120s for the agent final message"
sleep 120
# 若已有别的重启先执行过（监听 PID 变了），只做验证，不重复重启。
PID_NOW=$(lsof -tiTCP:56509 -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] base pid=$BASE_PID current pid=$PID_NOW"
if [ -n "$PID_NOW" ] && [ "$PID_NOW" != "$BASE_PID" ]; then
  echo "[restart-smoke] DSH already restarted by another job; verify only"
else
  echo "[restart-smoke] quitting DeepSeek Harness"
  osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
  for i in $(seq 1 25); do
    kill -0 "$BASE_PID" 2>/dev/null || break
    sleep 1
  done
  if kill -0 "$BASE_PID" 2>/dev/null; then
    echo "[restart-smoke] graceful quit timed out; TERM"
    kill -TERM "$BASE_PID" 2>/dev/null || true
    sleep 3
  fi
  if kill -0 "$BASE_PID" 2>/dev/null; then
    echo "[restart-smoke] still alive; KILL"
    kill -KILL "$BASE_PID" 2>/dev/null || true
    sleep 2
  fi
  echo "[restart-smoke] launching DeepSeek Harness"
  open -a "DeepSeek Harness" || true
fi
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
if [ -z "$PORT" ]; then
  echo "[restart-smoke] FAIL: no /commander/health after 120s"
  echo "[restart-smoke] done $(date '+%F %T %z')"
  exit 1
fi
echo "$PORT" > "$DIR/after-port.txt"
echo "[restart-smoke] port=$PORT health=$BODY"
for i in $(seq 1 60); do
  if printf '%s' "$BODY" | grep -q '"nativeShell":"running"'; then break; fi
  sleep 1
  BODY=$(curl -sS --max-time 2 "http://127.0.0.1:$PORT/commander/health" 2>/dev/null || true)
done
echo "[restart-smoke] final health=$BODY"
curl -sS --max-time 3 "http://127.0.0.1:$PORT/commander/config" > "$DIR/config-after-restart.json" 2>/dev/null || true
if grep -q '"confirmTimeoutMinutes":30' "$DIR/config-after-restart.json" 2>/dev/null; then
  echo "[restart-smoke] PASS: host serves jev.confirmTimeoutMinutes=30"
else
  echo "[restart-smoke] FAIL: confirmTimeoutMinutes missing; config=$(head -c 400 "$DIR/config-after-restart.json" 2>/dev/null)"
fi
NEW_PID=$(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] new dsh pid=$NEW_PID (old $BASE_PID)"
echo "[restart-smoke] installed client.js $(shasum -a 256 "/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js" | awk '{print $1}')"
echo "[restart-smoke] installed window.js $(shasum -a 256 "/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/lib/window.js" | awk '{print $1}')"
echo "[restart-smoke] native shells:"; pgrep -fl dsh-commander-shell || true
echo "[restart-smoke] webkit connections: $(lsof -nP -iTCP:"$PORT" 2>/dev/null | awk '/com.apple/ {print $2}' | wc -l | tr -d ' ')"
if screencapture -x "$DIR/after-restart.png" >/dev/null 2>&1; then echo "[restart-smoke] screenshot=$DIR/after-restart.png"; fi
# 尝试回填仓库证据目录（launchd/TCC 可能拒绝，失败不致命）
mkdir -p "$DOC" 2>/dev/null && cp "$LOG" "$DIR/config-after-restart.json" "$DIR/after-port.txt" "$DOC/" 2>/dev/null \
  && echo "[restart-smoke] copied evidence to $DOC" || echo "[restart-smoke] WARN: cannot write $DOC (TCC); evidence in $DIR"
echo "[restart-smoke] USER RETEST: hard refresh -> Settings -> Commander -> Dispatch & Jev -> timeout minutes default 30; set 1 -> new card reminds after ~1min, no auto dispatch; invalid 0/1441/1.5 -> explicit error."
echo "[restart-smoke] done $(date '+%F %T %z')"
