# 取消 dsh-commander 自动重启（2026-12-02 10:40）

用户要求：dsh-commander 发布/安装后**不要自动重启 DSH，由用户手动重启**。

## 取消对象

- label：`com.dsh.commander.injection.restart.20261202`
- 原定执行：2026-12-02 10:42:51 +0800（600s 延迟）
- 原 PID：30210
- 运行脚本：`/tmp/dshc-restart-injection/restart-and-smoke.sh`（已删除）

## launchctl 输出

取消前（10:40:20）：

```text
30210  -15  com.dsh.commander.injection.restart.20261202
30210  /bin/bash /tmp/dshc-restart-injection/restart-and-smoke.sh
dsh_pid_before=10465
```

执行：

```bash
pkill -f '/tmp/dshc-restart-injection/restart-and-smoke.sh'
launchctl bootout gui/$(id -u)/com.dsh.commander.injection.restart.20261202
```

取消后：

```text
not-in-list
no-restart-proc
dsh_pid_after=10465
```

二次确认：

```text
launchctl print gui/$(id -u) | grep com.dsh.commander.injection.restart
→ label absent
launchctl bootout gui/$(id -u)/com.dsh.commander.injection.restart.20261202
→ Boot-out failed: 3: No such process
```

## 文件清理

- 删除：`/tmp/dshc-restart-injection/`（脚本、探针与日志目录）
- 保留证据：本目录 `restart-cancelled.log`（取消前脚本日志）
- 本目录 `restart-and-smoke.sh` 已改为拒绝执行的事故证据（`exit 1`），不可用于自动重启
- plist：无（`launchctl submit` 一次性作业，不落 `~/Library/LaunchAgents`）
- 同类 `com.dsh.commander.*restart*` / 注入探针作业与 plist：均无匹配

## DSH 状态

- 当前监听进程 PID **10465**（端口 54735），与取消前一致。
- 未执行 `quit` / `open -a`，重启脚本日志没有 `launching` 行。
- 越过原定触发时间 **10:42:51** 后复核（10:43:02）：PID 仍为 `10465`，label 不存在，无重启进程。
- **DSH 未被重启，等待用户手动重启使 v0.2.12 Host/Client 生效。**

## 规则

已在工作区 `AGENTS.md` 增加「重启规则（强制）」：安装后只提示需要重启，不创建 launchd/定时重启、不 spawn 重启脚本、不杀 DSH 进程；重启时机由用户决定。
