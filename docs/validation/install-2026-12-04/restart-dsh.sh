#!/bin/bash
# 一次性延迟重启（用户 2026-12-03 任务明确要求：只重启一次、延迟执行、带健康检查）。
# 由 launchctl submit 以独立作业运行，DSH 退出不会连带杀掉本脚本。
LABEL="com.dsh.desktop.restart.20261204"
DIR="/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/install-2026-12-04"
LOG="$DIR/restart-2026-12-04.log"
APP="/Applications/DeepSeek Harness.app"
PORT=62714
URL="http://127.0.0.1:${PORT}/"
DELAY="${RESTART_DELAY:-120}"

exec >>"$LOG" 2>&1
log() { echo "[$(date '+%F %T')] $*"; }

http_code() { curl -sL -o /dev/null -m 3 -w '%{http_code}' "$URL" 2>/dev/null || echo 000; }
listener_pid() { lsof -nP -iTCP:${PORT} -sTCP:LISTEN -t 2>/dev/null | head -1; }

log "==== job=$LABEL start, delay=${DELAY}s ===="
sleep "$DELAY"

OLD_PID="$(listener_pid)"
log "pre: listener_pid=${OLD_PID:-none} http=$(http_code)"
if [ -z "$OLD_PID" ]; then
  OLD_PID="$(pgrep -f "${APP}/Contents/MacOS/DeepSeek Harness$" | head -1)"
  log "pre: lsof 无监听，pgrep fallback pid=${OLD_PID:-none}"
fi

if [ -n "$OLD_PID" ]; then
  log "quit: SIGTERM -> pid=$OLD_PID"
  kill -TERM "$OLD_PID" 2>/dev/null
  for _ in $(seq 1 45); do
    if ! kill -0 "$OLD_PID" 2>/dev/null && [ -z "$(listener_pid)" ]; then break; fi
    sleep 1
  done
  if kill -0 "$OLD_PID" 2>/dev/null; then
    log "quit: SIGTERM 超时，SIGKILL pid=$OLD_PID"
    kill -9 "$OLD_PID" 2>/dev/null
    sleep 3
  fi
fi
log "quit: old process gone, port_listener=$(listener_pid)"

log "start: open -a \"$APP\""
open -a "$APP"

STATUS=FAIL
NEW_PID=""
CODE=000
for _ in $(seq 1 120); do
  CODE="$(http_code)"
  NEW_PID="$(listener_pid)"
  if [ "$CODE" = "200" ] && [ -n "$NEW_PID" ]; then STATUS=PASS; break; fi
  sleep 1
done
log "post: http=$CODE new_pid=${NEW_PID:-none} status=$STATUS"

log "versions:"
python3 - "$HOME/.dsh/profiles/desktop/node_modules" >>"$LOG" 2>&1 <<'PY'
import json, sys
base = sys.argv[1]
for name in ("dsh-commander", "dsh-trace-inspect"):
    p = f"{base}/{name}/package.json"
    try:
        d = json.load(open(p))
        print(f"- {d['name']} {d['version']}")
    except Exception as e:
        print(f"- {name} READ FAIL: {e}")
PY

log "healthcheck=${STATUS} label=${LABEL} log=$LOG"
log "==== job=$LABEL end ===="
[ "$STATUS" = "PASS" ]
