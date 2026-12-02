# dsh-commander v0.2.16 发布与安装验收（2026-12-02）

> 任务：`task_mx5yoo4sd37117` 第 2 轮（发布 0.2.16，把看板同会话高亮合入并安装）。
> 决策：不自动重启 DSH；安装返回 `restart-required` 后由用户自行决定重启时机。

## 1. 发布结果

| 项 | 值 |
|---|---|
| 版本 | `0.2.16` |
| 发布分支 | `release/0.2.16`（从 `release/0.2.15` 的 `cf38a77` 切出） |
| 提交 | `277038b` 看板：悬停/键盘聚焦高亮共享 session 的任务卡；`f85b410` chore: release v0.2.16 |
| Tag | `v0.2.16`（annotated，指向 `f85b410`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.16 |
| Release tarball | `dsh-commander-0.2.16-release.tgz`，SHA256 `9dcfccbe4c8d82e6d8be972b162791905183f78d5ed14b600062e2bb3b155d59`（2800367 bytes） |
| 原生壳资产 | `dsh-commander-shell-darwin-arm64` + `.sha256` |
| 安装方式 | `plugin_manager remove_bundle` + `install_bundle` GitHub Release tarball |
| 安装结果 | version **0.2.16**，enabled=true，**`application: restart-required`** |
| 重启 | **未自动重启**；未创建 launchd/定时作业，未 spawn 重启脚本，未执行 `osascript quit/open -a` |

## 2. 三产物 SHA（与安装副本逐项一致）

| 产物 | SHA-256 | 与 0.2.15 |
|---|---|---|
| `lib/window.js` | `da2a075c84306a1021ade345fd6941790e703005fe311a2fcdb04ac91b6d0c25` | 变化（`window.tsx` 复用 `styles.ts`，看板样式进入窗口页） |
| `lib/client.js` | `46c953591d6dfa63985fb60953f862f9d37b26b78b3524765a19973d6dd0e790` | 变化（看板会话高亮） |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88` | 不变（与 0.2.15 字节一致） |

安装副本核对：

```text
$ ~/.dsh/profiles/desktop/node_modules/dsh-commander
46c95359…  lib/client.js
da2a075c…  lib/window.js
35d1ef9f…  native/dist/darwin-arm64/dsh-commander-shell
version 0.2.16  prepare False
```

## 3. 0.2.15 内容保留核对

- `git diff --stat v0.2.15..v0.2.16`：只有看板 Client/样式/i18n/测试、版本号、看板验收文档；**没有任何 Host 源码变化**。
- 安装副本 `lib/host` 与 0.2.15 备份逐文件 `diff -rq`：**无差异**。
- 安装副本 `native` 与 0.2.15 备份 `cmp`：**字节一致**。
- 0.2.15 的缓存/预热产物仍在：`lib/host/session/prewarm.js`、`lib/host/session/session-content.js`、`lib/host/config.js` 中 15 处 `SESSION_CACHE` 引用。
- 合并关系：`release/0.2.16` 是 `release/0.2.15` 的**快进（fast-forward）+ 2 个提交**（`0 2`）；`v0.2.15` 是 `release/0.2.16` 的祖先。0.2.15 tag 之后的 docs 修正 `cf38a77` 一并保留。
- 看板逻辑确实进入产物：安装副本 `lib/client.js` 中 `data-session-chain` ×2、`sharedSessionHint` ×3；`lib/window.js` 中 `data-session-chain` ×2。

## 4. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **659/659 PASS** |
| `pnpm --filter dsh-commander build` | PASS |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，0.55s 增量） |
| client harness 全量 | PASS；`smoke` 53/53、`interact` 218/218、其余脚本全 PASS |
| `m1-e2e.mjs` | **54/54 PASS**，0 FAIL，0 BLOCKED |
| `m1r-e2e.mjs` | **33/33 PASS**，0 FAIL（1 INFO：archived fixture 由集成测试覆盖） |

## 5. 安装与备份

- 安装前备份：`/tmp/dsh-commander-before-0.2.16-20261202-183655/dsh-commander`（0.2.15，三 SHA `66945… / 114ea… / 35d1…`）。
- `plugin_manager remove_bundle dsh-commander` → 成功；`install_bundle` Release tarball → `0.2.16`，`application: restart-required`，`restartReason: unmanaged-plugin`。
- 未做任何重启动作；当前 live DSH 进程仍运行旧版，重启后生效。
- 只读核对：live DSH 主进程 PID `57478` 启动于 `2026-12-02 14:13:55`，安装前后未变化；本流程未执行 restart/spawn/`osascript` 命令，`launchctl list` 无 `dsh-commander*restart` 作业。安装后 `18:41:07` 观察到运行中的 Host 拉起一个 native shell 子进程（PPID=`57478`），属插件窗口进程，不是 DSH 进程重启。

## 6. 重启后建议验证清单

1. 插件列表版本显示 `0.2.16`，client/window/native 三 SHA 与上表一致。
2. 看板悬停一张有共享会话的卡：同会话卡紫色描边 + 顶部「共享会话 …会话号 · N 张卡」，无关卡淡化；移出/失焦恢复。
3. 键盘 Tab 聚焦卡片：高亮与鼠标悬停一致。
4. 依赖 + 会话叠加：依赖蓝边/连线与会话紫描边并存；依赖链外的同会话卡不被误淡。
5. 无关联卡悬停：整板保持原样。
6. 回收站里的同会话卡不触发整板淡化（边界）。
7. 0.2.15 回归：会话读取缓存命中、启动预热、stale 后台刷新仍工作（Host 源码与 0.2.15 逐字节一致）。
8. 控制台无 slot/SSE 报错；打开/关闭详情抽屉、切回收站、列宽拖动后悬停仍正确。

## 7. 工作区状态

- 本次发布相关改动已全部提交并推送到 `origin/release/0.2.16` 与 tag `v0.2.16`。
- 工作区仍有**其它任务遗留**（未纳入本次提交）：`docs/validation/capability-filter-v0.2.9-2026-12-02/restart-and-smoke.sh`、`docs/validation/open-session-entry-convergence-2026-12-02/REPORT.md` 及一批未跟踪的旧验证产物/设计目录。它们不属于 0.2.16，未改动、未提交。
- Release tarball 与验证下载均放在 `/tmp/dshc-release-0216/`，未写入仓库。
