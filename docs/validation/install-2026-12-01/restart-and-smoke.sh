#!/bin/bash
# Detached restart + smoke for desktop profile. Runs outside the Electron process.
set -uo pipefail
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/install-2026-12-01"
LOG="$DIR/restart-smoke.log"
PORT_FILE="$DIR/after-port.txt"
exec >>"$LOG" 2>&1
echo "============================================================"
echo "[restart-smoke] start $(date '+%Y-%m-%d %H:%M:%S %z')"
echo "[restart-smoke] waiting 90s so the agent can finish its final message"
sleep 90

OLD_PID=$(lsof -tiTCP:49287 -sTCP:LISTEN 2>/dev/null | head -1)
OLD_PORT=49287
echo "[restart-smoke] old pid=$OLD_PID port=$OLD_PORT"
pgrep -fl 'dsh-commander-shell' || true

echo "[restart-smoke] quitting DeepSeek Harness $(date '+%H:%M:%S')"
osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
for i in $(seq 1 20); do
  if [ -z "$OLD_PID" ] || ! kill -0 "$OLD_PID" 2>/dev/null; then break; fi
  sleep 1
done
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
  echo "[restart-smoke] graceful quit timed out; TERM $OLD_PID"
  kill -TERM "$OLD_PID" 2>/dev/null || true
  sleep 3
fi
if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
  echo "[restart-smoke] still alive; KILL $OLD_PID"
  kill -KILL "$OLD_PID" 2>/dev/null || true
  sleep 2
fi

echo "[restart-smoke] launching DeepSeek Harness $(date '+%H:%M:%S')"
open -a "DeepSeek Harness" || true

PORT=""
BODY=""
for i in $(seq 1 120); do
  PORTS=$(lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | awk '/DeepSeek/ {split($9,a,":"); print a[2]}' | sort -u)
  for p in $PORTS; do
    b=$(curl -sS --max-time 2 "http://127.0.0.1:$p/commander/health" 2>/dev/null || true)
    if printf '%s' "$b" | grep -q '"ok":true'; then
      PORT="$p"; BODY="$b"; break
    fi
  done
  [ -n "$PORT" ] && break
  sleep 1
done

if [ -z "$PORT" ]; then
  echo "[restart-smoke] FAIL: no /commander/health after 120s"
  echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
  exit 1
fi
echo "$PORT" > "$PORT_FILE"
echo "[restart-smoke] port=$PORT body=$BODY"

# Wait for native shell to come up (Host spawns it after boot).
for i in $(seq 1 60); do
  if printf '%s' "$BODY" | grep -q '"nativeShell":"running"'; then break; fi
  sleep 1
  BODY=$(curl -sS --max-time 2 "http://127.0.0.1:$PORT/commander/health" 2>/dev/null || true)
done
echo "[restart-smoke] final health: $BODY"
echo "[restart-smoke] native shells:"
pgrep -fl 'dsh-commander-shell' || true
echo "[restart-smoke] bubble-state:"
cat /Users/lzx/.dsh/commander/native/bubble-state.json 2>/dev/null || echo 'missing'
echo "[restart-smoke] installed package:"
ls -l /Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/lib/window.js 2>/dev/null || true
shasum -a 256 /Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell 2>/dev/null || true

# Capture the desktop if allowed; failure is non-fatal.
SCREEN="$DIR/after-restart.png"
if screencapture -x "$SCREEN" >/dev/null 2>&1; then
  echo "[restart-smoke] screenshot: $SCREEN"
else
  echo "[restart-smoke] screenshot skipped (screen capture permission)"
fi

echo "[restart-smoke] RESULT: restarted; health reachable; nativeShell=$([ -n "$BODY" ] && printf '%s' "$BODY" | grep -o '"nativeShell":"[^"]*"' | head -1 || echo unknown)"
echo "[restart-smoke] UI manual checks: peek 336x124 -> card 380x520; Esc; approval/question/dispatch actions"
echo "[restart-smoke] done $(date '+%Y-%m-%d %H:%M:%S %z')"
