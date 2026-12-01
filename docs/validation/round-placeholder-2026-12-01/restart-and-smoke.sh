#!/bin/bash
# 轮次文案修复（第 1 轮）安装后重启 + 冒烟；launchd 延迟执行，避免杀掉当前会话。
set -u
export PATH=/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:$PATH
DIR=/tmp/dshcn-round-restart
LOG=$DIR/restart-smoke.log
OUT=/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/round-placeholder-2026-12-01
exec >>"$LOG" 2>&1
echo "=== $(date '+%F %T') round-label restart begin ==="
OLD_PORT=65438
OLD_PID=81920
echo "backup=$(cat /tmp/dshcn-round-backup-path.txt 2>/dev/null || echo unknown)"

# 1) 等最终消息落地（安装/报告/commit 均应已完成）
sleep 120

# 2) 去重：旧端口监听者不是预期进程，说明别的作业已重启，只验证不重复重启/退出
CUR_PID=$(lsof -nP -iTCP:$OLD_PORT -sTCP:LISTEN 2>/dev/null | awk 'NR==2{print $2}')
echo "old_port_listener_now=${CUR_PID:-none} expected=$OLD_PID"
ALREADY=0
if [ -n "${CUR_PID:-}" ] && [ "$CUR_PID" != "$OLD_PID" ]; then
  echo "DEDUP: 端口已由 $CUR_PID 接管，跳过重启"
  ALREADY=1
fi

if [ "$ALREADY" = "0" ]; then
  # 3) 优雅退出（超时后才 TERM/KILL）
  osascript -e 'tell application "DeepSeek Harness" to quit' >/dev/null 2>&1 || true
  for i in $(seq 1 20); do
    lsof -nP -iTCP:$OLD_PORT -sTCP:LISTEN >/dev/null 2>&1 || break
    sleep 1
  done
  if lsof -nP -iTCP:$OLD_PORT -sTCP:LISTEN >/dev/null 2>&1; then
    echo "graceful quit timed out -> TERM"
    pkill -TERM -x "DeepSeek Harness" 2>/dev/null || true
    sleep 5
  fi
  if lsof -nP -iTCP:$OLD_PORT -sTCP:LISTEN >/dev/null 2>&1; then
    echo "TERM timed out -> KILL"
    pkill -KILL -x "DeepSeek Harness" 2>/dev/null || true
    sleep 3
  fi
  echo "restarting app"
  open -a "DeepSeek Harness"
fi

# 4) 轮询所有 DeepSeek 端口的 /commander/health，等 nativeShell running
FOUND=""
for i in $(seq 1 90); do
  for p in $(seq 65430 65480); do
    H=$(curl -s -m 1 "http://127.0.0.1:$p/commander/health" 2>/dev/null || true)
    case "$H" in
      *'"nativeShell":"running"'*)
        FOUND=$p
        echo "health@$p: $H"
        break 2
        ;;
    esac
  done
  sleep 2
done

if [ -z "$FOUND" ]; then
  echo "FAIL: 90 次轮询内没有 nativeShell running 的健康端口"
  echo "=== $(date '+%F %T') end (fail) ==="
  exit 1
fi

# 5) 证据
NEW_PID=$(lsof -nP -iTCP:$FOUND -sTCP:LISTEN 2>/dev/null | awk 'NR==2{print $2}')
echo "new_dsh_port=$FOUND new_dsh_pid=${NEW_PID:-?}"
curl -s "http://127.0.0.1:$FOUND/commander/health" > "$DIR/health-after-restart.json"
echo "--- health after restart ---"; cat "$DIR/health-after-restart.json"; echo
echo "--- installed window.js sha (must be 028015d1...) ---"
shasum -a 256 ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/window.js
echo "--- installed shell sha (must be 57aa70e8...) ---"
shasum -a 256 ~/.dsh/profiles/desktop/node_modules/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell
echo "--- shell strings open_board count ---"
strings ~/.dsh/profiles/desktop/node_modules/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell | grep -c open_board || true
echo "--- SSE connections (WebKit/Electron to commander ports) ---"
lsof -nP -iTCP 2>/dev/null | grep -E "6543[0-9]|6544[0-9]|6545[0-9]" | grep ESTABLISHED | wc -l

# 6) 回填证据目录
mkdir -p "$OUT" 2>/dev/null || true
cp "$LOG" "$OUT/" 2>/dev/null || true
cp "$DIR/health-after-restart.json" "$OUT/" 2>/dev/null || true
screencapture -x "$OUT/after-restart.png" >/dev/null 2>&1 || true
echo "=== $(date '+%F %T') done ==="
