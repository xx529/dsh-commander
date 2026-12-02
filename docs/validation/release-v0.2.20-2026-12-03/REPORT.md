# dsh-commander v0.2.20 发布与安装核对（2026-12-03）

> 任务：`task_mx6cosp4bd7c74`（把四项改动构建并安装到当前 Desktop profile，供用户测试验收）。
> 边界：不发布 npm、不改其他工作区、不覆盖非本批改动；**不替用户重启 Desktop**。
> 本批来源：`task_mx6bledm4c08f2`（派发 sessionTitle）、`task_mx6bsk0p3f6021`（确认卡主标题）、`task_mx6blecwcc734b`（启动预热）、`task_mx6blee6528f77`（看板快捷验收）。

## 1. 发布结果

| 项 | 值 |
|---|---|
| 版本 | `0.2.20` |
| 发布分支 | `release/0.2.20`（从 `release/0.2.19` 的 `a285fb0` 切出） |
| 提交 | `0d4bde4` 确认卡主标题；`ed724f8` 看板快捷验收；`f834ad3` 预热直读；`692b291`+`85fb057` 派发 sessionTitle（经 `a285fb0` 合并）；`86a937d` chore: release v0.2.20 |
| Tag | `v0.2.20`（annotated，tag object `03fa582d334f3ab373cf86c62152556f70f8772a`，指向 `86a937d`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.20 |
| Release tarball | `dsh-commander-0.2.20-release.tgz`，SHA256 `bf554dab788d6f91a9b9b24f7b76afb1ea70277ad40239508ef1e3a636a5a514`（2807679 bytes） |
| 原生壳资产 | `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 安装方式 | `plugin_manager remove_bundle` + `install_bundle` GitHub Release tarball |
| 安装结果 | version **0.2.20**，enabled=true，**`application: restart-required`**（`restartReason: unmanaged-plugin`） |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a` |

## 2. 四项改动与本批文件清单

| 项 | 文件 | 提交 |
|---|---|---|
| 1. 派发新会话带 `sessionTitle`（10–15 字建议、≤40 码点；new 生效，attach 不改） | `src/host/tools/index.ts`、`src/host/dispatch/{service,spawn,decisions}.ts`、`src/host/schema.ts`；测试 `tests/unit/tools.test.ts`、`tests/integration/dispatch.test.ts`、`tests/e2e/m1-e2e.mjs`、`tests/e2e/probes/m1-e2e-probe.mjs`；契约 `docs/architecture/implementation-plan.md`、`docs/architecture/m1-contract-patch.md` | `692b291`（`feature/dispatch-session-title`）+ `85fb057` 文档，合并 `a285fb0` |
| 2. 派发确认卡主标题改为任务标题、去掉重复「新会话」 | `src/client/BubbleAttention.tsx`、`src/client/attention.ts`；测试 `tests/client/attention.test.ts`、`tests/client/harness/attention.mjs` | `0d4bde4` |
| 3. 启动预热阻塞修复（持久化直读单会话 + `prewarmDelayMs` 5s→30s） | `src/host/session/session-content.ts`、`src/host/session/prewarm.ts`、`src/host/config.ts`、`src/host/dsh-types.ts`；测试 `tests/unit/session-content.test.ts`、`tests/integration/session-prewarm.test.ts`；证据 `docs/validation/prewarm-startup-2026-12-03/`、`tools/dev/bench-prewarm-startup.mjs` | `f834ad3` |
| 4. 看板待验收卡快捷验收 + 详情免二次确认 | `src/client/BoardPage.tsx`、`src/client/board.ts`、`src/client/locales.ts`、`src/client/styles.ts`；测试 `tests/client/board.test.ts`、`tests/client/harness/interact.mjs` | `ed724f8` |

- 工作区在开工时只有上述四项相关改动；`git status` 无其他无关 WIP。
- **项 1 开工时不在 `release/0.2.19` 工作区**：改动已提交在独立分支 `feature/dispatch-session-title`（`692b291`+`85fb057`，基于 `release/0.2.19`）。为让四项都进入本次构建，按内容原样合并（`a285fb0`），只解决 `docs/HANDOVER.md` 末尾两节编号冲突（§18 派发标题、§19 预热），未改动任何代码 hunk。
- 未整树提交、未打包无关改动；`lib/` 产物不入库。

## 3. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **691/691 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，增量 1.23s，5 个既有 warning） |
| client harness 全量 | **PASS**：smoke 53、interact 224、bubble 6、quick 10、counts 33、board-panel 20、attention 63、approval-reject 5、peek-actions 12、expired-click 4、transcript-scroll 6、message-images 15、dispatch-timeout PASS、open-session-main 10 |
| `m1-e2e.mjs` | **56/56 PASS**（新增 sessionTitle 断言通过） |
| `m1r-e2e.mjs` | **33/33 PASS**（单独复跑；详见 §5 抖动记录） |
| `m23-e2e.mjs` | **26/26 PASS** |
| `m4-e2e.mjs` | **10/10 PASS** |

## 4. 三产物 SHA 与安装副本

| 产物 | SHA-256（仓库构建 = Release 资产 = 安装副本） |
|---|---|
| `lib/client.js` | `93b91275d70aebc5d39b825643d572ba305bd38a1ce21cb2737d4f59a91e5101` |
| `lib/window.js` | `e1253b473e772dce81327dc95b533d3e4fc6d26b89d7534395447453d0461472` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（Rust 未改，与 v0.2.19 一致） |

- 安装前备份：`/tmp/dsh-commander-before-0.2.20-20261203-0120/dsh-commander`（0.2.19，三 SHA `04ba7c… / 17ef8c… / 35d1ef…`）。
- Release tarball 内 `package.json`：`version=0.2.20`、`scripts.prepare` **已移除**；GitHub Release 下载回验 SHA 与本地/上传一致。
- 安装路径：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`；安装副本三 SHA 逐项与仓库构建一致，`scripts` 无 `prepare`。

## 5. 抖动记录（如实）

- 首次并行跑 `m1r-e2e` 与 `m4-e2e` 时，`m1r` 的「同会话第二个任务 attach 允许」1 项因 CPU 争用超时失败（`status=undefined`，30s waitFor 未等到 queued/running）。`m4` 结束后**单独复跑 `m1r` 33/33 PASS**，失败不可复现；与本次改动无关（该断言路径未触及）。
- 其余 e2e 与 harness 无抖动，均一次通过。

## 6. 生效方式

- 安装返回 `restart-required`（`unmanaged-plugin`）。**四项改动都要用户手动重启 Desktop 后生效**（Host 与 Client 两半都换了 bundle；安装是快照式，仅刷新页面不够）。
- 重启由用户自行决定时机；本流程不重启、不安排重启窗口。

## 7. 重启后逐项验证方法

1. **派发 sessionTitle**：在指挥官会话让模型 `commander_task_dispatch` 新建会话（`mode:'new'`）并带 `sessionTitle`（10–15 字）→ 确认卡确认后，工作会话标题应等于该标题（看板/会话列表可见），任务详情 `dispatches[]` 有 `sessionTitle`；对已有会话 `mode:'attach'` 派发后原标题不变；超 40 码点应返回 `rejected('invalid_session_title')` 且不建确认卡。
2. **确认卡主标题**：触发派发确认卡 → 卡头主标题是任务标题；目标行 new 模式只出现一次「新会话」（`工作区 · 新会话`）；attach 模式显示 `工作区 · 附加会话 · 真实标题`；候选列表无「新会话 · 新会话」。
3. **启动预热**：重启后约 30s，读 `GET http://127.0.0.1:<当前端口>/commander/state` 的 `metrics.sessionCache.prewarm`：`lastAt ≈ ready + 30s`、`durationMs ≈ 10–15s`（旧 live 232s）、`loaded = target`；首屏内容不再被预热拖慢。
4. **看板快捷验收**：待验收列卡片 hover →「验收」按钮，点击直接 POST `/commander/tasks/:id/accept`，卡片移到已验收，不弹详情抽屉；其他列无此按钮。打开任务详情 →「验收通过」：无未终结后继任务直接落库；有后继仍弹确认并填交接说明。

## 8. 已知未验证项

- **未重启**：四项新代码在 live 尚未生效；上述 live 走查需用户重启后完成。
- **live 预热真实耗时**：离线对照为 47.5s→13.3s（direct 基准为上界），live 原 232s 属冷/争抢条件，重启后需按 §7.3 复核实际 `durationMs`。
- **attach 不改标题**：由集成测试与 `m1-e2e` 覆盖，live 未手测。
- 看板/确认卡的 live 视觉与交互需重启后人工走查（隔离 e2e 与 harness 已覆盖行为）。
- `m1r` 并行 CPU 争用抖动见 §5，单跑已 PASS。

## 9. 产物位置

- Release tarball、下载回验与资产：`/tmp/dshc-release-0220/`（不写入仓库）。
- 旧包备份：`/tmp/dsh-commander-before-0.2.20-20261203-0120/dsh-commander`。
