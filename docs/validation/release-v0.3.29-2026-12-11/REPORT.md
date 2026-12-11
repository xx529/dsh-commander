# v0.3.29 发版与 Desktop 安装校验（2026-12-11）

> 内容：任务板「需求 / 对话」行命中区收窄到内容宽度。
> 基线：`5897498`（v0.3.28）。功能提交 `348aed4`，发布提交 `67c380e`。
> 结论：**发版、Release 资产核对、Desktop live 安装、版本与样式校验全部完成；按硬边界未重启 DSH，重启后生效。**

---

## 1. 版本与 Release

| 项 | 值 |
|---|---|
| 版本 | **0.3.29** |
| 发布提交 | `67c380e` `chore: release v0.3.29` |
| Tag | annotated `v0.3.29`，tag object `4d306305…` → commit `67c380e2…` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.29 |
| 塔包 | `dsh-commander-0.3.29-release.tgz`（2,935,331 B，SHA-256 `5c1221169b54c1344377fa1b37a1a73f050abb9b86c0b06d1ed934279565acb4`） |
| 原生壳 | `dsh-commander-shell-darwin-arm64`（5,799,664 B，SHA-256 `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`） |
| 资产状态 | 三个资产均 `uploaded`；回下载的 tgz / shell 与本地 `cmp` 一致，`.sha256` 校验 `OK` |

## 2. 构建与测试

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1035/1035 PASS，0 FAIL** |
| `pnpm --filter dsh-commander build` | PASS |
| `pnpm --filter dsh-commander build:native` | PASS（Rust 未改，shell SHA 与 v0.3.28 相同） |
| 全量 client harness（`run-harness.mjs`） | PASS（27 个脚本，含 board-panel 字段点击 / board-keyword-hide / board-density 等） |
| 真实 Chrome 命中区探针 `tools/dev/board-field-hit-probe.mjs` | **20/20 PASS**（2560px / 900px 两档；详见 `docs/validation/board-field-hit-2026-12-11/REPORT.md`） |

### 2.1 构建产物 SHA-256

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `f149ca5c0396b20c7efcf39c7c2fe6eaaea00d7c171d0057935dadf06e804945` |
| `lib/window.js` | `08be6ce666bc71f5f009aa75fa961acfb795cf710b74e225cb9bcad571978d08` |
| `lib/host/index.js` | `3b9891f01c19acdd584a8605beb0e6112e31eda75391b4a92d94f7f994a731c6` |
| native shell | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |

## 3. Release 塔包核对

- 打包方式：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → `tar -czf` 重打；保留 `package/` 顶层布局与 native shell 可执行位。
- **92 个文件**；`package.json` 中 `version=0.3.29`，`scripts.prepare` 不存在；无 `tests/artifacts`。
- 包内 `lib/client.js` / `lib/window.js` / `lib/host/index.js` / native shell 与仓库构建逐字节一致（4/4）。

## 4. Desktop 安装

| 项 | 值 |
|---|---|
| 目标 profile | `/Users/lzx/.dsh/profiles/desktop` |
| 安装位 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| 旧包备份 | `/tmp/dsh-commander-before-release-0329-20261211-1051/dsh-commander`（v0.3.28；`sha256.txt` 含 3 个产物） |
| 安装 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.29/dsh-commander-0.3.29-release.tgz` |
| 结果 | `version=0.3.29`、`application=restart-required`、`restartReason=unmanaged-plugin`；按硬边界**未执行重启** |
| profile 依赖 | `package.json` 中 33 个其它依赖均未改版本；33/33 目录存在 |

## 5. 安装后校验

### 5.1 版本号

```text
$ node -e "const p=require('/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json');console.log(p.version)"
0.3.29
```

`scripts.prepare` 为 `null`（不存在，安装不会触发构建）。

### 5.2 bundle 含本次样式

安装后的 `lib/client.js` SHA-256 = `f149ca5c…`，与仓库构建 **逐字节一致**。包内 CSS 原文核对 4/4 OK：

- `.dshc-board-card-field`：`flex: 0 1 auto; min-width: 0; width: max-content;`
- `.dshc-board-card-field`：`margin: 0; padding: 0;`
- `.dshc-board-card-field .dshc-board-card-identity-text`：`flex: 1 1 auto;`
- `.dshc-board-card-identity-status`：`margin-left: auto;`

### 5.3 未重启

DSH 主进程 PID `2996` 启动时间仍为 `Fri Dec 11 10:05:56 2026`，安装动作前后未变；本会话未中断。当前内存里运行的仍是旧 bundle，重启后才加载 0.3.29。

## 6. 生效与回滚

- **生效**：退出并重新打开 DeepSeek Harness（或用户惯用的重启方式）后加载 0.3.29。重启时机由用户决定，agent 不自动重启。
- **重启后确认**：设置页 / 插件详情应显示 `0.3.29`；看板任务卡「需求 / 对话」行 hover 只有 icon + 文本底色。
- **回滚**（任选其一，均需重启）：
  1. `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.28/dsh-commander-0.3.28-release.tgz`；
  2. 使用备份 `/tmp/dsh-commander-before-release-0329-20261211-1051/dsh-commander`（v0.3.28，client SHA `bd30c7d8…`）恢复安装位后再重启。
- 不要在 DSH 运行中手工改写安装目录来「热回滚」；安装/回滚均走插件管理并重启。

## 7. 边界

- 未重启 DSH GUI / Desktop，未杀 DSH 进程。
- 未改其它插件版本与无关 profile 配置；未碰 live 会话数据与任务记录。
- 只改版本号、构建产物、Release 塔包与当前插件安装位。
