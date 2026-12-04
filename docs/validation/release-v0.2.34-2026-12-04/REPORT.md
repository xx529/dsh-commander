# dsh-commander v0.2.34 发布与 Desktop 安装记录（2026-12-04）

> **后续修复（v0.2.35）**：本文描述的侧栏卡片点击行为（切主面板 + 关页签）已被 v0.2.35 修正为「在右侧栏页签内直接渲染 BoardPage，不触碰主区域」。修复说明见 [`../board-card-sidebar-fix-2026-12-04/REPORT.md`](../board-card-sidebar-fix-2026-12-04/REPORT.md)。

> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`（发布构建在干净 worktree `/tmp/dshc-release-v0.2.34`，从 tag `v0.2.33` 切出）。
> 版本：**0.2.34**（patch；新功能：better-sidebar 快捷入口「任务看板」，仅指挥官会话显示）。
> 安装结果：Desktop profile 已装 **0.2.34**，plugin_manager 返回 `restart-required`；**未自动重启**，由用户手动重启。
> 约束遵守：未 force push、未改宿主、未动其它插件、未自动重启。

## 1. 版本与发布物

| 项 | 值 |
|---|---|
| 发布分支 | `release/0.2.34`（从 `v0.2.33` / `391cb6f` 切出） |
| 功能提交 | `03974f30e3b4eb508e04b45bd97b166c62bab3a6`（`feat(client): better-sidebar 快捷入口「任务看板」卡片（仅指挥官会话）`） |
| 版本提交 | `d487dbe0d14ff841db0bb1a845c537c26357dd3a`（`chore: release v0.2.34`，仅 `packages/dsh-commander/package.json`） |
| Tag | annotated `v0.2.34`（tag object `276f36161ba48306b5f39e2efb3251ff5c3f4235`，指向 `d487dbe`） |
| 代码 head（master / release 分支） | `c987d29601b9c621e1259ebcf80c9342041d0d6d`（合并 v0.2.33 发布文档后快进；未 force push；本报告作为其上的 docs 提交推送） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.34 |

Release 资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.34-release.tgz` | 2,748,489 | `a2b3a44de6b2705689096f3ddecf7f8a843c8ff2b428767f1e4b64127142e702` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `d2e575d8235ff81916156e3a234a34badc7411aa7c8035dc946bca66103ef290` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容为上行的 shell 哈希 |

Tarball 内（`package/` 前缀）已校验：

- `package.json` version=`0.2.34`，**无 `scripts.prepare`**；
- `lib/client.js` SHA-256 = `0a848e5eef99d6987c72e8e0ebf4ac0ffb3dbcc73a23a828c63f07f82d4e7ac7`；
- `lib/window.js` SHA-256 = `931f13c652e946ff6f82b70bc2c8508785600d340561d48931cbff59bbc7b09f`；
- `native/dist/darwin-arm64/dsh-commander-shell` SHA-256 = `d2e575…ef290`（d2e575 开头同 shell 资产）。

## 2. 门禁（干净 worktree，提交后复跑）

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS |
| 全量单测 | `pnpm --filter dsh-commander test` | **789 / 789 PASS**（复跑确认） |
| Host/Client/Window 构建 | `pnpm --filter dsh-commander build` | PASS |
| Client 单独构建 | `pnpm --filter dsh-commander build:client` | PASS |
| Bundle 契约 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS（`ok:true`，无失败项） |
| Client harness | 15 个脚本 | **PASS**：smoke 53/53、interact 245/245、bubble 6/6、counts 34/34、board-panel 48/48、attention 64/64、open-session-main 10/10、window-ball 7/7 等 |
| native 构建 | `pnpm install` 的 `prepare` 触发 `build:native` | PASS（Mach-O arm64，5,783,248 bytes） |

已知偶发：`tests/integration/session-prewarm.test.ts` 的 `endedAt records the end of the run` 时序断言在首次并发跑时失败一次；单跑 15/15、整体复跑 789/789 全绿，与本次改动无关（v0.2.33 既有测试）。

## 3. Desktop profile 安装前后对照

| 项 | 安装前（0.2.33） | 安装后（0.2.34） |
|---|---|---|
| `~/.dsh/profiles/desktop/package.json` 依赖 | `.../download/v0.2.33/dsh-commander-0.2.33-release.tgz` | `.../download/v0.2.34/dsh-commander-0.2.34-release.tgz` |
| `dsh.profile.bundles` | 含 `dsh-commander` | 含 `dsh-commander`（remove + install 后仍在） |
| `node_modules/dsh-commander/package.json` version | 0.2.33 | **0.2.34** |
| `lib/client.js` SHA-256 | `605ce062…bb3ef0` | `0a848e5e…4e7ac7` |
| `lib/window.js` SHA-256 | `87954b5d…8bc05` | `931f13c6…b09f` |
| native shell SHA-256 | `b46de866…ec0a1b` | `d2e575d8…ef290` |
| `pnpm-lock.yaml` specifier/version | v0.2.33 URL | v0.2.34 URL（含 integrity `sha512-7xdf…93Q==` / tarball URL） |

安装命令与结果：

```text
plugin_manager remove_bundle dsh-commander   → applied（移除 0.2.33）
plugin_manager install_bundle <v0.2.34 release URL>
  → enabled=true, application=restart-required, version=0.2.34
  → nextStep: “Tell the user to restart DSH …”
```

备份（回退用）：`/tmp/dsh-commander-before-v0.2.34-20261204-162831/`，含旧 `dsh-commander/` 目录、`package.json`、`pnpm-lock.yaml`。

## 4. 重启后验证路径（由用户手动执行）

1. 手动重启 DSH（不要由 Agent 触发）。
2. 打开/新建一个**指挥官会话**（`binding.sessionId` 指向的会话），打开右侧 better sidebar 开始页：
   - 快捷入口网格应出现「任务看板」卡片（图标为三栏看板，描述「查看派发任务与验收状态」/英文「Review dispatched tasks and acceptance」）。
3. 点击卡片：
   - 主区域切到 commander 的看板主面板（六列，复用 `BoardPage`）；
   - 右侧栏不应遗留空白页签（代理页会调用 `ctx.sidebarRight.close` 关闭临时页签）。
4. 切到一个**普通工作会话**：同一位置不应出现「任务看板」卡片；切回指挥官会话应重新出现。
5. 若 better-sidebar 被停用/未安装：commander 其它入口照常工作，只是没有这张卡片（可选依赖，静默降级）。

## 5. 回退方法

任选其一：

1. **按 URL 回退（推荐）**：用 plugin_manager 重装 v0.2.33 Release tarball：
   `https://github.com/xx529/dsh-commander/releases/download/v0.2.33/dsh-commander-0.2.33-release.tgz`，然后手动重启。
2. **按本地备份回退**：停 DSH 后，把 `/tmp/dsh-commander-before-v0.2.34-20261204-162831/dsh-commander` 覆盖回
   `~/.dsh/profiles/desktop/node_modules/dsh-commander`，并把备份的 `package.json` / `pnpm-lock.yaml` 覆盖回
   `~/.dsh/profiles/desktop/`；再启动 DSH。
3. 若只想关掉卡片：在 better-sidebar 的 Side card 设置里禁用 `commander-board`，无需回退版本。

## 6. 已知限制（随功能发布）

- 切会话时卡片注册状态可能有一帧延迟（better-sidebar 在 React effect 里更新会话）。
- 非指挥官会话里该页签类型会一并从 better-sidebar 的「+」菜单/设置列表消失；这是没有 per-session 卡片 API 的直接结果。
- 详细实现与扩展点依据见 `docs/validation/task-board-sidebar-entry-2026-12-04/REPORT.md`。
