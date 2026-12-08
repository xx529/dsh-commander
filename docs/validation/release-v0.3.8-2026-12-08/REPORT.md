# dsh-commander v0.3.8 发布与 Desktop 安装记录（2026-12-08）

> 任务：会话行标题三态 + 快照补读重试（task_mxe3fe5z926dcf）。
> 边界：只改标题快照派生与卡片显示；未改任务状态机 / 派发 / 存储 / 布局；未 force push；未 kill 宿主、未自动重启。

## 1. 提交与发布

| 项 | 值 |
|---|---|
| 功能提交 | `f56f171` `fix(board): 会话标题三态、补读重试与快照防覆盖` |
| 发布提交 | `c4f8cf5` `chore: release v0.3.8` |
| 截图文档提交 | `d661feb` `docs: 刷新会话三态截图` |
| master | `d661feb`（已推送） |
| Tag | annotated `v0.3.8`，tag object `7378ad47…`，指向 `c4f8cf5` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.8 |
| 资产 | tgz / native shell / sha256 均 `uploaded` |

## 2. 门禁

| 命令 | 结果 |
|---|---|
| typecheck | PASS |
| test | **869/869 PASS** |
| build | PASS |
| build:native | PASS |
| verify-bundle | `ok:true`, `failed:[]` |
| interact | **256/256** |
| board-panel | **56/56** |
| board-card | **13/13** |
| board-motion | **28/28** |

## 3. 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 856,438 | `fa88725584177d05cc9e4fd5d1747c6441ea34f984e5dedacf9f2e5e73c39927` |
| `lib/window.js` | 913,292 | `b1e80bcd7e6e13db1d0f675ea1bccbeda42d68ab41fb8638204f364fbba54955` |
| `lib/host/index.js` | 28,819 | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185` |
| native shell | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`（未变） |
| Release tgz | 2,945,292 | `b4863ab5e416268daeceabcf6dfd85941283b67d5bf445dfb5b52555945d7194` |

塔包：87 files，`version=0.3.8`，`scripts.prepare` 已移除。

> 本次直连 GitHub 做 curl 复核时遇到 SSL/ECONNRESET；`install_bundle` 内部 pnpm 重试后下载成功，安装副本 SHA 与本地构建逐项一致，`gh release view` 三个资产均 `uploaded`。

## 4. Desktop 安装

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-038-20261208-110401/dsh-commander`（旧 0.3.7） |
| 安装方式 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.8/dsh-commander-0.3.8-release.tgz` |
| 结果 | 版本 **0.3.8**，`application=restart-required`，`restartReason=unmanaged-plugin` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.8 Release URL |
| 安装 SHA | client `fa887255…`、window `b1e80bcd…`、host `c6108825…`、native `1c5c6e67…`，与塔包一致 |

未 kill 宿主、未自动重启。

## 5. 生效方式（用户手动）

1. 菜单栏 DSH → 退出（`Cmd+Q`），再重新打开。
2. 或执行 `osascript -e 'quit app "DeepSeek Harness"'` 后手动重开。

重启后确认：

- 有标题：正常显示标题；
- 已有会话但标题暂未进快照：显示「标题加载中」，补读后自动变标题；
- 会话不存在/已删除：显示 `#末四位`，tooltip 保留完整 session ID；
- 未绑定会话：仍显示「未绑定会话」。

完整实现验证：`docs/validation/board-card-session-title-2026-12-08/REPORT.md`。
