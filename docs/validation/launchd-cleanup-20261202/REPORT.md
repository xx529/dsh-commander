# launchd 与 /tmp 临时产物清理报告（2026-12-02）

第 1 轮清理。触发：用户要求「刚刚那些工作有些用 launchctl 设置了很多后台任务，这个在以上工作结束后统一安排清理」，并补充「可以吧 /tmp 里的一起删除」。
前置条件：壳卡主线、胶囊、派发卡、发布 v0.2.7 均已验收。

范围：仅 `com.dsh.commander.*` 与 `com.lzx.dsh-trace-inspect-restart*` 两个命名空间，以及本轮工作产生的 /tmp 目录。不重启 DSH、不改插件安装、不推远端。

## 1. 清理前清单

### 1.1 LaunchAgents 内存在 plist 的作业（8 个）

| label | plist | 清理前 loaded |
|---|---|---|
| com.dsh.commander.colrestart.20261201 | ~/Library/LaunchAgents/com.dsh.commander.colrestart.20261201.plist | 是 |
| com.dsh.commander.configtimeout.restart.20261201 | ~/Library/LaunchAgents/com.dsh.commander.configtimeout.restart.20261201.plist | 是 |
| com.dsh.commander.contrast.restart.20261201 | ~/Library/LaunchAgents/com.dsh.commander.contrast.restart.20261201.plist | 是 |
| com.dsh.commander.counts.r3.restart.20261201 | ~/Library/LaunchAgents/com.dsh.commander.counts.r3.restart.20261201.plist | 是 |
| com.dsh.commander.counts.restart.20261201 | ~/Library/LaunchAgents/com.dsh.commander.counts.restart.20261201.plist | 否（已 bootout，plist 残留） |
| com.dsh.commander.roundlabel.restart.20261201 | ~/Library/LaunchAgents/com.dsh.commander.roundlabel.restart.20261201.plist | 是 |
| com.lzx.dsh-trace-inspect-restart | ~/Library/LaunchAgents/com.lzx.dsh-trace-inspect-restart.plist | 否 |
| com.lzx.dsh-trace-inspect-restart-tag | ~/Library/LaunchAgents/com.lzx.dsh-trace-inspect-restart-tag.plist | 否 |

### 1.2 仍在 gui domain 加载、但 plist 已不存在的残留作业（26 个）

全部 `com.dsh.commander.*.restart.20261201`（install/fix/ux/workspace/hover/realhover/height/height1200/width/b/stack/compact/ultra/quick/peek/approval/freetext/progress/lastskip/dispatchfix/dispatchselect/sessions/opensession/transcriptscroll/release）加 `com.dsh.commander.test.25888`。
状态：`state = spawn scheduled`，`runs = 1`，`last exit code = 126`（脚本已在 /tmp，执行时找不到，launchd 仍会重试），pid 为 `-`。

### 1.3 /tmp 目录（清理前）

| 类别 | 条目数 | 大小 |
|---|---|---|
| dshc-*（chrome 配置、cdp、npm-cache、harness-modules、rounds 等） | 33 | 约 485M |
| dshcn-*（chrome、cdp、restart 脚本目录、build 日志） | 24 | 约 300M |
| dsh-commander-before-*（安装备份） | 30 | 约 227M |
| dsh-profile-*（profile 备份） | 2 | 约 384K |
| skills-install-* | 2 | 63M |
| dsh-trace-inspect-*（含 108M 备份、restart 脚本与日志） | 5 | 约 108M |
| **小计** | | **约 1.0G** |

另有本轮散件（清理前未列入六类通配）：`dsh-commander-*.tgz/tar.gz`、`dsh-commander-*.err/out`、`dsh-commander-shell-darwin-arm64*`、`dsh-commander-pack`、`dsh-commander-round*-backup-path`、`com.dsh.commander.*.log`、`dshcn2..6-*`、`commander-state-before.json`、`recheck-commander.txt`，合计约 209M。

## 2. 执行命令与结果

```bash
uid=$(id -u)
# 1) 逐个 bootout 已加载作业
launchctl bootout "gui/$uid/<label>"
# 2) 删除 plist（已先备份到本目录 plists/）
rm -f ~/Library/LaunchAgents/com.dsh.commander.*.plist \
      ~/Library/LaunchAgents/com.lzx.dsh-trace-inspect-restart*.plist
# 3) 删除 /tmp
rm -rf /tmp/dshc-* /tmp/dshcn-* /tmp/dsh-commander-before-* \
       /tmp/dsh-profile-* /tmp/skills-install-* /tmp/dsh-trace-inspect-*
# 4) 清理 plist 缺失但仍加载的 26 个残留（按 launchctl list 枚举后逐个 bootout）
```

结果：
- plist 删除 8 个，全部成功（首次在 workspace-write 策略下被沙箱拒绝，提权后 exit=0）。
- bootout：5 个已加载作业 + 26 个残留作业 = 31 个，全部返回成功，失败 0。
- /tmp：六类通配与散件全部删除，无残留。

## 3. 清理后核对

| 核对项 | 命令 | 结果 |
|---|---|---|
| 本项目作业 | `launchctl list \| grep -Ei 'dsh\|commander'` | 仅剩 `com.dsh.doctor`、`com.lzx.dsh-macmini-tunnel`、`application.com.deepseek.dsh.*`（均非本项目，见 §4） |
| gui domain 扫描 | `launchctl print gui/$(id -u) \| grep -E 'com\.dsh\.\|com\.lzx\.dsh'` | 仅 `com.dsh.doctor`、`com.lzx.dsh-macmini-tunnel` |
| system domain | `launchctl print system \| grep -E 'com\.dsh\.commander\|dsh-trace-inspect'` | 无 |
| LaunchAgents | `ls ~/Library/LaunchAgents` | 无 `com.dsh.commander*`、无 `dsh-trace-inspect*` |
| /tmp | 六类通配 + 散件复查 | 无 |

## 4. 保留项与不动项

- 保留：`docs/validation/**` 全部报告与截图；`~/.dsh`（6.0G，profile 与 storage 未触碰）；插件安装保持 `dsh-commander 0.2.7` 未改。
- 不动（非本项目命名空间）：`com.dsh.doctor`（DSH doctor 插件 supervisor）、`com.lzx.dsh-macmini-tunnel`（SSH 隧道）、`application.com.deepseek.dsh.*`（DSH 应用自身）。
- 未删的 /tmp 疑似其它工作留物：`/tmp/dshsrc`（session-persistence 源码副本）、`/tmp/dshb*`（B2-quiz 系列 chrome 配置）、`/tmp/dsh-app`、`/tmp/dsh-asar`、`/tmp/dsh-attn-*`、`/tmp/dsh-eval`、`/tmp/dsh-perf`、`/tmp/dsh-release-*` 等，命名不属于本轮工作，待用户确认后再处理。

## 5. 异常与说明

1. **26 个隐性残留**：plist 早已不存在，作业却仍以 `spawn scheduled` 留在 gui domain，`last exit code = 126`，属于会持续重试的僵尸作业。首次 `launchctl list | grep` 未显示，第二次才枚举出来，说明按 plist 枚举不足以发现残留，必须按 `launchctl list` 反查。
2. **privacy 拒绝**：`ps aux` 返回 `/bin/ps: Operation not permitted`，无法用 ps 确认无进程占用；改以目录内容与 launchd 状态判断。
3. bootout 全部成功，无失败项。
