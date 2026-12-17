# v0.4.3 发版与 Desktop 安装校验 · 2026-12-17

- 任务：`task_mxrkchp3874aa3`（受阻任务卡仍显示停止按钮）+ 并行任务 `task_mxrkatvzcd7726`（去掉运行中卡片「较久无新事件」提示）
- 范围：保留并提交上一任务的 6 个未提交改动 → 实现受阻/会话已停任务卡暂停按钮修复 → 全量验证 → 升版本/CHANGELOG → 构建 Release tarball → push master / tag `v0.4.3` / GitHub Release → 安装到 desktop profile → 版本、产物与 SQLite 校验
- 结论：**发布与安装完成**；本批两项修复均已提交、打 tag 并上传 Release 资产；desktop profile 安装版本 `0.4.3`，四份产物 SHA 与仓库构建逐项一致；安装返回 `application=restart-required`（`restartReason=unmanaged-plugin`），未自动重启 DSH；本轮观察到 Host 已重新 apply 且 live `/commander/state` 已带 `sessionLive` / `sessionRunning` 新字段；SQLite 数据原地保留；`prototype/project-dimension/` 未提交。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.2` → **`0.4.3`**（patch：两项看板任务卡修复） |
| 功能提交 1（上一任务） | `c320a5b` fix(client): 移除运行中卡片「较久无新事件」提示（task_mxrkatvzcd7726） |
| 功能提交 2（本任务） | `289ed99` fix(board): 受阻且会话已停止的任务卡不显示暂停按钮（task_mxrkchp3874aa3） |
| 发版提交 | `fa16913` chore: release v0.4.3（`packages/dsh-commander/package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.3`（annotated，对象 `cba32749cd96d0e0134e1574ec115d1498151c88`，指向 `fa16913`） |
| master（push 时） | `fa16913`（已推送；`84a8e58..fa16913`，未 force push） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.3 （非 draft / 非 prerelease） |

## 2. 修复内容

### 2.1 受阻且会话已停的任务卡不显示暂停按钮（`task_mxrkchp3874aa3`）

- 根因：`canPauseTask` 只看 `running/queued/blocked + primarySessionId`，不看会话是否实际还在跑；blocked 卡片默认 block 已停会话后仍永久显示「暂停会话」。
- Host：新增 `src/host/query/session-state.ts`，为 `running/queued/blocked` 且有主会话的任务派生 `sessionLive` / `sessionRunning`（`running` 复用 runtime；其余按 sessions live、`agents.status`、当前轮 turn 边界、work link 状态；blocked 下 work link 已收敛 `idle` 视为明确停止，避免 cancel 后短暂状态滞后导致按钮闪现），随快照 `tasks[]` 与 SSE `task.updated` 下发。契约补充见 `docs/architecture/board-card-runtime-contract-patch.md` §3.1。
- Client：`canPauseTask` 改为按会话实际运行状态判定：`running` 需会话 live 且回合在跑；`queued` 需会话 live；`blocked` 仅在 `keepSession` 残留会话仍在跑时显示补停；旧 Host 缺字段时 `running` 保留旧行为、`blocked` 保守隐藏。卡片操作区与详情菜单共用同一判定。
- 测试：`tests/client/board.test.ts` 覆盖 running/queued/blocked 各状态与旧 Host 兼容；`tests/integration/board-pause-visibility.test.ts` 覆盖 blocked 已停/已不 live/keepSession/事件边界/queued 与 pause 后 SSE 字段；`tests/integration/task-runtime.test.ts` 断言快照新字段；`tests/client/harness/interact.mjs` 断言 blocked 已停无暂停按钮、keepSession 仍可暂停、running 回合结束/在跑的暂停按钮一致性。

### 2.2 移除运行中卡片「较久无新事件」提示（`task_mxrkatvzcd7726`，保留上一任务改动）

- 提交上一任务的 6 个改动：移除 `activity.ts` stall 判定/降级分支、`BoardActivity.tsx` 停顿定时器与提示条件、`styles.ts` stalled 样式、`locales.ts` 中英文文案，更新 `activity.test.ts` 与 `docs/architecture/board-card-activity-contract-patch.md`。
- 产物复核：`lib/client.js` / `lib/window.js` 中 `board.activity.stalled` / `较久无新事件` 出现次数均为 0。

## 3. 工作区核对

- 提交前工作区只包含两任务的改动与未跟踪的 `prototype/project-dimension/`；后者与本批无关，保持原样未提交、未打包。
- 未改动无关文件、状态机迁移图、存储 schema、路由鉴权与原生壳 Rust 代码。

## 4. 质量门禁

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1177/1177 PASS**，0 fail（新增 6 条集成 + 更新单元测试） |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS（release，0.83s，原生源码未改） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，全部检查通过（sizeBytes 1059420） |
| Client harness `interact.mjs` | **273/274 PASS**（唯一失败为既有基线夹具问题：`current-round session row shows workspace and session title`，与 v0.4.2 报告一致，非本批引入；本批新增暂停按钮断言全过） |
| Client harness 全量 `run-harness.mjs` | 除上述 `interact.mjs` 既有基线失败外全部 PASS（含 smoke 58/58、board-panel 110/110、counts 34/34 等） |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS**，0 FAIL，2 INFO |
| `node packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | **32/32 PASS** |

## 5. 构建产物 SHA（安装校验基准）

```text
de6e00597ed821913d05f4560431253974b82b908bd84fa42ad9db8e65c8c388  lib/host/index.js
94f5287dceb07149d69a26de5794be88a2f65ea63788f7bed4e036475ee26ba1  lib/client.js
ba8a3822c2eed5c4b31ca9f2fed7ea6a77f1ff680c995a96617d96d0154e41d0  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- 与 v0.4.2 相比：`lib/host/index.js`、`lib/client.js`、`lib/window.js` 更新；原生壳 SHA 不变。

## 6. Release 资产（上传后回查）

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.4.3-release.tgz` | 2,989,478 | `beea447392b3ae53722f4f6c7fe03bdea5a91dede12c1db087254fa5cb29bc11` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；npm pack 共 **108 个文件**（新增 `lib/host/query/session-state.js`），`package.json` 版本 `0.4.3`、无 `scripts.prepare`；解包复核四份产物 SHA 与仓库构建逐项一致；包内无 `*.sqlite3*` 数据文件。

## 7. 安装到当前 desktop profile

- 备份：`/tmp/dsh-commander-before-release-043-20261217-212816/`（旧 `dsh-commander/` 0.4.2、`profile-package.json`、`profile-pnpm-lock.yaml`）
- 卸载：`plugin_manager remove_bundle dsh-commander` → `changed=true`、`application=applied`，pnpm 移除 `dsh-commander 0.4.2`
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.3/dsh-commander-0.4.3-release.tgz`
  - 结果：`enabled=true`、`changed=true`、`version=0.4.3`、`application=restart-required`
  - `restartReason=unmanaged-plugin`；`nextStep`：提示用户重启 DSH 以应用变更
  - pnpm：`+ dsh-commander 0.4.3`（37.4s）
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`"dsh-commander": "https://github.com/xx529/dsh-commander/releases/download/v0.4.3/dsh-commander-0.4.3-release.tgz"`

校验 1｜版本与产物：

```text
dsh-commander 0.4.3  (no scripts.prepare)

MATCH  lib/host/index.js                             de6e0059…
MATCH  lib/client.js                                 94f5287d…
MATCH  lib/window.js                                 ba8a3822…
MATCH  native/dist/darwin-arm64/dsh-commander-shell  07ac6104…
```

校验 2｜安装后 live 只读检查：

- `GET http://127.0.0.1:50156/commander/health` → 200，`ok=true`、`panel=present`、`binding=bound`
- 观察到插件重新 apply 信号：`timeline.applyStartedAt` 由 `1797509939521` 变为 `1797514158722`，`nativeShellPid` 由 `1436` 变为 `26928`；`processStartedAt` 未变（DSH 主进程未重启）
- live `GET /commander/state` 的 running/queued/blocked 任务行已带新字段 `sessionLive` / `sessionRunning`（如 `task_mxrlccg4380436`、`task_mxrkchp3874aa3` 均返回 `sessionLive=true, sessionRunning=true`），证明新 Host 产物已加载
- `plugin_manager` 仍返回 `application=restart-required`（`unmanaged-plugin`）；按仓库规则**不自动重启 DSH**，由用户选择时机手动重启。本轮为 Host + Web Client 改动：建议用户手动重启 DSH 后，再对页面做一次硬刷新（`Cmd+R`）以确保新 `lib/client.js` 生效

## 8. SQLite 数据保留验证

- DB 路径与 inode 不变：`/Users/lzx/.dsh/storages/commander/commander.sqlite3`（inode `209384613`）
- 安装前 size `22,380,544` / 安装后 `22,544,384`
- 只读打开校验（`node:sqlite`）计数与安装前一致：tasks **550**、dispatches **755**、sessions **439**、workspaces **37**、board_edits **7**
- meta：`schema_version=1`、`json_migration_state=active`

## 9. 用户自测要点

1. **受阻卡不显示停止按钮**：看板「受阻」列中会话已停止的任务卡（默认 pause/block 后）不再显示暂停按钮；鼠标悬停/键盘聚焦操作区不出现 `pause` 图标。
2. **keepSession 受阻仍可补停**：`keepSession:true` 标记受阻且工作会话仍在执行时，卡片仍保留「暂停会话」按钮，点击可补停残留会话。
3. **其他状态一致性**：运行中卡回合已结束/会话已停不再显示暂停（改显示「补投回报」等既有操作）；正常运行中卡保留暂停；queued 会话存活时可暂停、明确已停隐藏；详情菜单与卡片一致。
4. **较久无新事件提示已移除**：运行中卡片活动块不再出现「较久无新事件」，只保留「会话已停止 / 事件流已断开」环境降级与工具状态 icon。
5. **既有交互回归**：卡片点击打开明细、筛选、依赖连线、快速验收/取消/归档、暂停同步下一轮 `[task-status]` 等不回归。

## 10. 遗留与回滚

- 需用户手动重启 DSH 后（或按当前 Host 已重载状态再硬刷新页面）确认 Client 新产物生效；本 Agent 未自动重启 DSH、未创建定时任务。
- `interact.mjs` 既有基线失败（当前轮会话行夹具缺 workspaceId）未改代码，非本批引入；仓库无独立 `lint` 脚本。
- `prototype/project-dimension/` 未跟踪、未提交、未打包。
- node:sqlite 仍属 Node experimental。
- 回滚：重新安装 v0.4.2 Release（`https://github.com/xx529/dsh-commander/releases/download/v0.4.2/dsh-commander-0.4.2-release.tgz`）或恢复本地备份 `/tmp/dsh-commander-before-release-043-20261217-212816/dsh-commander`；SQLite 数据无需回滚（两版共用同一 schema）。
