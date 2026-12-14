# v0.4.2 发版与 Desktop 安装校验 · 2026-12-15

- 任务：`task_mxnhu82s20d830`（dsh-commander 发布与安装）
- 来源批次：`task_mxnhcmmlf60183`（Client 端任务卡复制引用、`@` 看板任务引用、明细弹框关闭优先）
- 范围：提交本批改动 → 全量验证 → 升版本/CHANGELOG → 构建 Release tarball → push master / tag `v0.4.2` / GitHub Release → 安装到 desktop profile → 版本、产物与 SQLite 数据校验
- 结论：**发布与安装完成**；安装包版本 `0.4.2`，四份产物 SHA 与仓库构建一致；安装返回 `application=restart-required`（`restartReason=unmanaged-plugin`），未自动重启 DSH，需用户手动重启后生效；SQLite 数据原地保留且只读查询正常；`prototype/project-dimension/` 未提交。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.1` → **`0.4.2`**（patch：仅 Client 半改动） |
| 功能提交 | `d51f06a` feat(client): 任务卡标题复制引用、@ 看板任务引用与明细弹框关闭优先（task_mxnhcmmlf60183） |
| 发版提交 | `f8f068e` chore: release v0.4.2（`packages/dsh-commander/package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.2`（annotated，对象 `bf540b3541af19f4e74cb9abbedd59f97542cacf`，指向 `f8f068e`） |
| master（push 时） | `f8f068e`（已推送；`6c4449a..f8f068e`，未 force push） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.2 （非 draft / 非 prerelease） |

## 2. 工作区核对

- 发版前工作区只包含本批 12 个改动文件与未跟踪的 `prototype/project-dimension/`；后者与本批无关，保持原样未提交。
- 本批改动源码全部位于 Client 半：`BoardPage.tsx`、`board.ts`、`index.tsx`、`locales.ts`、`styles.ts`、`task-mention.ts`（新增）及对应测试/harness/验证文档；未改 Host、存储、路由、DSH 宿主或其他插件。
- 仓库根 `package.json` 无独立 `lint` 脚本，静态检查以 `typecheck`（host + client）为准。
- SQLite 数据文件继续由 `.gitignore` 忽略（`*.sqlite3` / `-wal` / `-shm` / `-journal` / `.lock`）；`git ls-files | grep -Ei '\.sqlite3'` 为空；提交与 tarball 均未包含数据文件。

## 3. 质量门禁

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1170/1170 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS（release，0.71s，原生源码未改） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，11 项检查全过（sizeBytes 1059814） |
| Client harness `board-task-reference.mjs` | **11/11 PASS** |
| Client harness `workspace-mention.mjs` | **26/26 PASS** |
| Client harness 全量 `run-harness.mjs` | 除 2 个既有基线失败外全部 PASS |

- 构建产物包含三项改动标记：`commander-tasks`、`titleCopyHint`、`at.tasksSection`、`taskReferenceText` 均存在于 `lib/client.js`。
- 全量 harness 中两个既有基线失败与本批无关（同 v0.4.1 报告）：`interact.mjs` 269/270（夹具缺 workspaceId）、`counts.mjs`（jsdom 下 TypeError）。相关回归均通过：`board-density 43/43`、`board-drawer-input 14/14`、`board-panel 110/110`、`board-filter-scroll 42/42` 等。

## 4. 构建产物 SHA（安装校验基准）

```text
8aece1fcd58d84c7ead68f90be2738970bd61d83d4dc94a8c8507af567c7e61a  lib/host/index.js
3d3f2009a00c07a6fda2784c1ad56b85397595aa82d20f4da39a3604e002e12a  lib/client.js
5075d68a0eacc82fa78631369deaae039a43ee1afd4cd7d48e3ec6dc3dfb6c57  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- 与 v0.4.1 相比：`lib/host/index.js` 与原生壳 SHA 不变（Host/Rust 源码未改）；`lib/client.js` 与共享 Client 代码打包的 `lib/window.js` 更新。

## 5. Release 资产（上传后回查 digest）

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.4.2-release.tgz` | 3,091,360 | `35fb697d6472d3f45eb33e803609def5f0003bc4c12edad7e771e17538fea920` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；共 **107 个文件**，`package.json` 版本 `0.4.2`、无 `scripts.prepare`；解包复核四份产物 SHA 与仓库构建逐项一致；包内无 `*.sqlite3*` 数据文件。

## 6. 安装到当前 desktop profile

- 备份：`/tmp/dsh-commander-before-release-042-20261215-004657/`（旧 `dsh-commander/` 0.4.1、`profile-package.json`、`profile-pnpm-lock.yaml`）
- 卸载：`plugin_manager remove_bundle dsh-commander` → `changed=true`、`application=applied`，pnpm 移除 `dsh-commander 0.4.1`
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.2/dsh-commander-0.4.2-release.tgz`
  - 结果：`enabled=true`、`changed=true`、`version=0.4.2`、`application=restart-required`
  - `restartReason=unmanaged-plugin`；`nextStep`：提示用户重启 DSH 以应用变更
  - pnpm：`+ dsh-commander 0.4.2`（15.1s）
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`"dsh-commander": "https://github.com/xx529/dsh-commander/releases/download/v0.4.2/dsh-commander-0.4.2-release.tgz"`

校验 1｜版本与产物：

```text
dsh-commander 0.4.2  (no scripts.prepare)

MATCH  lib/host/index.js                          8aece1fc…
MATCH  lib/client.js                              3d3f2009…
MATCH  lib/window.js                              5075d68a…
MATCH  native/dist/darwin-arm64/dsh-commander-shell 07ac6104…
```

校验 2｜安装后 live 只读检查：

- `GET http://127.0.0.1:65102/commander/health` → 200，`ok=true`、`panel=present`、`binding=bound`
- 安装后观察到插件重新 apply 信号：`timeline.applyStartedAt` 由 `1797264453321` 变为 `1797266878335`，`nativeShellPid` 由 `52753` 变为 `65209`，并收到新的客户端 `clientTiming`；`processStartedAt` 未变（DSH 主进程未重启）
- 但 `plugin_manager` 返回 `application=restart-required`（`unmanaged-plugin`），因此**以手动重启 DSH 为生效前提**；本轮未自动重启、未创建任何定时/重启任务
- 本轮为 Web Client 改动：用户手动重启 DSH 后，再对页面做一次硬刷新（`Cmd+R`）以加载新 Client 产物

## 7. SQLite 数据保留验证

- DB 路径与 inode 不变：`/Users/lzx/.dsh/storages/commander/commander.sqlite3`（inode `209384613`）
- 安装前 size `18,972,672` / WAL `1,664,512`；安装后 size `19,058,688` / WAL checkpoint 为 `0`
- 只读打开校验（`node:sqlite`）：
  - 计数：tasks **485**、dispatches **667**、sessions **395**、workspaces **35**、board_edits **7**（与安装前一致）
  - meta：`schema_version=1`、`json_migration_state=active`
- 旧 JSON 备份仍在 `/Users/lzx/.dsh/storages/commander-backups/`。

## 8. 用户自测要点

1. **任务卡标题复制引用**：点击看板任务卡标题 → 粘贴应为 `任务标题 taskId`，页面短暂提示「已复制」，且**不打开**任务明细；点击卡片其他区域仍打开明细。
2. **输入框 `@` 看板任务引用**：在绑定的指挥官会话输入 `@` → 出现「看板任务」组，列出当前看板活跃任务（回收站任务不出现）；继续输入标题或任务 ID 片段可过滤；回车/点击选中后输入框插入 `任务标题 taskId ` 且光标在末尾；普通会话不出现该组、原生 `@` 菜单不受影响。
3. **明细弹框关闭优先**：打开任务明细（可用 DevTools 限速/延迟 `GET /commander/tasks/:id`）→ 加载态按 Esc 关闭 → 等待请求返回，弹框保持关闭；再次主动点击卡片才重新打开并展示详情。
4. **既有交互回归**：卡片点击打开明细、筛选、依赖连线、快速验收/取消/归档、看板输入框等不回归。

## 9. 遗留与回滚

- 本批功能改动由前序任务交付、尚未经用户验收；按用户要求先发版安装，由用户统一验收。
- 两个 Client harness 既有基线失败未改代码（非本批引入）；仓库无独立 `lint` 脚本。
- `prototype/project-dimension/` 未跟踪、未提交、未打包。
- `node:sqlite` 仍属 Node experimental。
- 需用户手动重启 DSH 后生效（安装返回 `restart-required`）；重启后硬刷新页面验证 Client 改动。本 Agent 未自动重启 DSH、未创建定时任务。
- 回滚：重新安装 v0.4.1 Release（`https://github.com/xx529/dsh-commander/releases/download/v0.4.1/dsh-commander-0.4.1-release.tgz`）或恢复本地备份 `/tmp/dsh-commander-before-release-042-20261215-004657/dsh-commander`；SQLite 数据无需回滚（两版共用同一 schema）。
