# 本批插件安装报告（desktop profile）

- 时间：2026-12-04 00:05 CST
- 范围：`dsh-commander` 0.2.30、`dsh-trace-inspect` 0.12.19，均从各自仓库**当前工作区**构建
- 结论：两个插件均已 `remove_bundle → install_bundle file:<仓库>` 安装成功，安装副本与仓库构建产物逐文件一致；profle 返回 `restart-required`，等待一次延迟重启生效

## 1. 安装结果

| 插件 | 仓库 | 版本 | profile 依赖声明 | 安装返回 |
|---|---|---|---|---|
| dsh-commander | `/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander` | 0.2.30（未 bump） | `file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander` | `application: restart-required` |
| dsh-trace-inspect | `/Users/lzx/Documents/GitHub/dsh-trace-inspect` | 0.12.19（原 0.12.18） | `file:/Users/lzx/Documents/GitHub/dsh-trace-inspect` | `application: restart-required` |

安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/{dsh-commander,dsh-trace-inspect}`（真实目录，非符号链接）。

## 2. 备份与回滚

- 备份目录：`/Users/lzx/.dsh/backups/plugins-20261203-2358`
  - `dsh-commander/`（旧安装整目录）
  - `dsh-trace-inspect/`（旧安装整目录）
  - `profile-package.json`（安装前 profile 清单）
  - `before-sha256.txt`（旧安装 6 个关键产物 SHA）

旧安装 SHA（备份时）：

| 产物 | SHA-256 |
|---|---|
| commander `lib/host/index.js` | `ed971905bdc2abdcc6dca30a0f3327c229d3f4a31186bcf9ab411a199c8cbc0c` |
| commander `lib/client.js` | `46458107b51ab1a3eacc43827be0b8e2cfc13b940e2147a54f2805dca76e6b8d` |
| commander `lib/window.js` | `cbc84f939604128d2765891fcc21eebf18644ac22a73e255e7147746874192f8` |
| commander 原生壳 | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88` |
| trace `lib/index.js` | `7379e7bef6a77d47ba5ddf9b5c57fc276d0acb63946deede039e737f70e1bf05` |
| trace `lib/client.js` | `9924210b512b7f0b08d81b1d3fa9d8f29900a1f4eac8cd7692df1c3ee2087fbf` |

回滚命令（任一插件需要回退时执行，再重启一次）：

```bash
# commander 回滚到发布 tarball v0.2.30
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.30/dsh-commander-0.2.30-release.tgz

# trace 回滚到 v0.12.18
plugin_manager remove_bundle dsh-trace-inspect
plugin_manager install_bundle github:xx529/dsh-trace-inspect#v0.12.18

# 离线兜底：用备份目录回滚
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle file:/Users/lzx/.dsh/backups/plugins-20261203-2358/dsh-commander
plugin_manager remove_bundle dsh-trace-inspect
plugin_manager install_bundle file:/Users/lzx/.dsh/backups/plugins-20261203-2358/dsh-trace-inspect
```

## 3. 构建与安装记录

构建（未改代码，只跑构建）：

```bash
cd /Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander
./node_modules/.bin/tsc -p tsconfig.host.json
./node_modules/.bin/tsdown
node ../../tools/dev/wrap-client.mjs dsh-commander lib/client.cjs lib/client.js
./node_modules/.bin/tsdown --config tsdown.window.config.ts && mv lib/window.iife.js lib/window.js
bash native/build.sh          # 原生壳（main.rs 有五列改动，已重编）

cd /Users/lzx/Documents/GitHub/dsh-trace-inspect
node build.mjs                # host + desc-inject + client
```

安装命令（经 `plugin_manager`，先 remove 再 install）：

```text
remove_bundle  dsh-commander
install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander
remove_bundle  dsh-trace-inspect
install_bundle file:/Users/lzx/Documents/GitHub/dsh-trace-inspect
```

plugin_manager 原始 pnpm 日志（已归档）：

- `plugin-manager-logs/operation-gojijP-pnpm.log`（remove commander）
- `plugin-manager-logs/operation-NAc1ra-pnpm.log`（install commander，25.5s）
- `plugin-manager-logs/operation-86phvn-pnpm.log`（remove trace）
- `plugin-manager-logs/operation-Gux5nu-pnpm.log`（install trace，7.3s）

原始日志目录：`/Users/lzx/.dsh/profiles/desktop/.plugin-manager/logs/`

## 4. SHA 对照（仓库构建产物 vs 安装副本）

| 产物 | SHA-256（两侧一致） |
|---|---|
| commander `lib/host/index.js` | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185` |
| commander `lib/client.js` | `8f805238201df9aea5a7b49d7e03fd110ae2ceec7ce542bac56a004a3f572038` |
| commander `lib/window.js` | `29ab97366045d372996c2f68e4cb4669caa9cf5662ce2d76eeb79caf339c0063` |
| commander 原生壳 `native/dist/darwin-arm64/dsh-commander-shell` | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |
| trace `lib/index.js` | `1ea03d4064be728becd0067ff9847d6696c8f1a43132e99da08032a0c68b624e` |
| trace `lib/desc-inject.js` | `46c080d33bfd65ba5fd8c863d70d98f8e6cae3ff4b45cbc51a90d569a0a2038b` |
| trace `lib/client.js` | `407284a33363a48aa9f225fed3fc0922acb285b16800525daf6603e5c9caaad6` |

- `diff -r` 全量比对：commander `lib/`、`native/dist/`、trace `lib/` 全部 `IDENTICAL`
- 安装副本批次标记抽查：`排队中`=2、`补投回报`=3、`已运行`=3、Host `TaskView.runtime` 命中、`timeline` 命中；trace `正在读取…`、`正在读取事件流…` 命中
- 完整对照日志：`/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/install-2026-12-04/sha-compare.log`

## 5. 重启

- 重启作业 label：`com.dsh.desktop.restart.20261204`
- 实际执行的脚本：`/Users/lzx/.dsh/bin/restart-desktop-20261204.sh`（工作区留档副本：`/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/install-2026-12-04/restart-dsh.sh`）
- 健康检查日志：`/Users/lzx/.dsh/logs/restart-desktop-20261204.log`
- 方式：`launchctl submit` 独立作业，延迟 120s；先 SIGTERM 旧主进程（45s 超时后 SIGKILL），`open -a "/Applications/DeepSeek Harness.app"`，最多轮询 120s，判据为 `GET http://127.0.0.1:62714/` 返回 200 且 62714 有新监听进程；日志同时记录重装后插件版本
- 查看：`launchctl list | grep com.dsh.desktop.restart.20261204`；日志末尾 `healthcheck=PASS|FAIL`
- 清理：`launchctl remove com.dsh.desktop.restart.20261204`
- 备注：首次从 `~/Documents` 提交时 launchd 作业因 TCC 读不到脚本，退出码 126（未执行任何重启动作）；改为 `~/.dsh` 后重新提交，作业已运行（PID 见 `launchctl list`）

## 6. 边界与说明

- 工作区未提交改动全部保留：未 `git reset/checkout/stash`，未 `git add`，未 commit/tag/push
- 只构建与安装，未改任何逻辑代码
- 仓库 `AGENTS.md` 的常规约定是「安装后不自动重启」；本次按任务明确要求执行**一次**延迟重启，未创建定时/重复任务
- profile 的 `dependencies` 已按任务要求改为 `file:` 仓库路径；仓库产物后续变动不会自动进入 profile，需重新安装
