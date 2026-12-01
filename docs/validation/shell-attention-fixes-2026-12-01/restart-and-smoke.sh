#!/bin/bash
# Round-5 detached restart + smoke (runs outside Electron).
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/shell-attention-fixes-2026-12-01"
LOG="$DIR/restart-smoke.log"
exec >>"$LOG" 2>&1
echo "============================================================"
echo "[restart-smoke] start $(date '+%Y-%m-%d %H:%M:%S %z')"
echo "[restart-smoke] waiting 90s for the agent final message"
sleep 90

OLD_PID=$(lsof -tiTCP:63802 -sTCP:LISTEN 2>/dev/null | head -1)
echo "[restart-smoke] old pid=$OLD_PID"
echo "[restart-smoke] old webkit connections:"
lsof -nP -iTCP:63802 2>/dev/null | awk '/com.apple/ {print $1,$2,$9}' | wc -l

echo "[restart-smoke] quitting DeepSeek Harness"
osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
for i in $(seq 1 20); do
  if [ -z "$OLD_PID" ] || ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi
  sleep 1
done
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
  echo "[restart-smoke] graceful quit timed out; TERM"
  kill -TERM "$OLD_PID" 2>/dev/null || true
  sleep 3
fi
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
  echo "[restart-smoke] still alive; KILL"
  kill -KILL "$OLD_PID" 2>/dev/null || true
  sleep 2
fi

echo "[restart-smoke] launching DeepSeek Harness"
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
if [ -z "$PORT" ]; then
  echo "[restart-smoke] FAIL: no /commander/health after 120s"
  echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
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
echo "[restart-smoke] native shells:"
pgrep -fl 'dsh-commander-shell' || true
echo "[restart-smoke] webkit connections to host:"
lsof -nP -iTCP:"$PORT" 2>/dev/null | awk '/com.apple/ {print $1,$2,$9}'
echo "[restart-smoke] connection count:"
lsof -nP -iTCP:"$PORT" 2>/dev/null | awk '/com.apple/ {print $1,$2,$9}' | wc -l
echo "[restart-smoke] bubble-state:"
cat /Users/lzx/.dsh/commander/native/bubble-state.json 2>/dev/null || echo missing
echo "[restart-smoke] last-mode:"
cat /Users/lzx/.dsh/commander/native/last-mode.json 2>/dev/null || true
if screencapture -x "$DIR/after-restart.png" >/dev/null 2>&1; then
  echo "[restart-smoke] screenshot=$DIR/after-restart.png"
else
  echo "[restart-smoke] screenshot skipped (screen capture permission)"
fi
echo "[restart-smoke] USER RETEST: question submit closes; shell Enter returns; approval/question/dispatch actions; peek 336x124 <-> card 380x520; Esc."
echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
