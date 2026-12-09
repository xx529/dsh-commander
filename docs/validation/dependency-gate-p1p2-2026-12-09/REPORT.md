# 验收只属于人 + 交接说明解耦（P1+P2）

- 任务：`task_mxfmhyl1714520`
- 日期：2026-12-09
- 版本：**v0.3.19**
- 依据：`docs/architecture/dependency-gate-acceptance-review-v2-2026-12-09.md` P1–P2；`docs/design/dependency-gate-ui-2026-12-09.md` §12 C1/C2/C3/C13/C14（未跟踪设计稿，仅读取）
- 契约：`docs/architecture/accept-handoff-decoupling-contract-patch.md`（新增，取代 `accept-handoff-contract.md` §3/§4）

## 1. 结论

1. **指挥官不再有验收能力**：模型工具清单 10 → 9，`commander_task_accept` 删除；设置项 `commander.allowCommanderAccept` 从 schema / API / 设置页 / 客户端类型全部消失；`review→done` 只接受 `user_accept`。
2. **人用验收路由保留且行为不变**：`POST /commander/tasks/:id/accept`（可选 `note` ≤1000）仍写 `acceptNote`、`acceptedBy='user'`，重复验收幂等、不覆盖旧说明。
3. **交接说明不再只挂在 accept 上**：`DependencyNotifier.afterHandoff(taskId, 'accept'|'report')` 汇总全部上游的 `acceptNote`（优先）与 `reportSummary`（兜底）；可派发的后继走 `[task-unblocked]`，已开工的未终结后继走新的 `[task-handoff]` 补投（不派发、不改状态、不写 `dependencyNotifiedAt`）。
4. **`dependsOn` 门控语义与看板 UI 未改**；边级 `unlock` 档位、看板 chip/浮层留给下一张卡。

## 2. 提交与发布

| 项 | 值 |
|---|---|
| 功能提交 | `58182b6` `feat(accept): 移除指挥官验收工具并解耦交接说明（task_mxfmhyl1714520）` |
| 发布提交 | `c4d00cd` `chore: release v0.3.19` |
| 测试稳定性补充 | `880fd09` `test: native-attention 单测改有限轮询，消除全量并发下的偶发超时`（只改测试，不进 Release 包） |
| Tag | annotated `v0.3.19`，tag object `99ae9733…`，指向 `c4d00cd` |
| master | `880fd09`（已推送） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.19 |
| 资产 | `dsh-commander-0.3.19-release.tgz`、`dsh-commander-shell-darwin-arm64`、`.sha256`，均 `uploaded` |

## 3. 门禁（在 `880fd09` 上复跑）

| 命令 | 结果 | 日志 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 | `logs/typecheck.log` |
| `pnpm --filter dsh-commander test` | **927/927 PASS**（连续复跑两轮全绿，保留一轮日志） | `logs/test.log` |
| `pnpm --filter dsh-commander build` | exit 0（host + client + window） | — |
| client harness（22 脚本） | **751/751 checks PASS** | `logs/harness.log` |
| `node packages/dsh-commander/tests/e2e/m1-e2e.mjs` | **56/56 PASS**，0 FAIL | `logs/e2e-m1.log` |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **29/29 PASS**，0 FAIL | `logs/e2e-m23.log` |

关键回归用例：

- `unit/tools.test.ts`：注册 9 个工具，列表**不含** `commander_task_accept`。
- `integration/m1-tools-scope.test.ts`：9 个工具全部注册在带身份的 scoped 访问器上，`ctx.get` 裸实例零注册。
- `unit/state-machine.test.ts`：`review→done` 只允许 `user_accept`，`commander_tool`/`host_turn`/`host_dispatch` 均拒绝。
- `integration/m3-actions.test.ts` / `m23-e2e`：人 `POST /accept`、`acceptNote`、重复验收幂等仍通过。
- `unit/notifications.test.ts`：多上游交接材料汇总、`acceptNote` 优先、`reportSummary` 兜底、`[task-handoff]` 补投与去重、report 触发不误解锁 draft 后继。
- `integration/task-dependencies.test.ts`：下游已 `running` 时 accept 只投一条 `[task-handoff]`、不改状态、不写 `dependencyNotifiedAt`；重复 accept 不重复补投。
- `settings-v4.test.ts` + harness：设置页无验收开关、指挥官 tab 不提交 config patch。

## 4. 验收线索逐条

| # | 线索 | 证据 |
|---|---|---|
| 1 | 模型工具清单里没有 `commander_task_accept` | 工具清单单测/集成断言 9 项；构建产物 `grep -r commander_task_accept lib/ src/` 无命中 |
| 2 | `allowCommanderAccept` 设置项消失 | `schema.ts` / `validation.ts` / `configView` / 客户端类型 / `SettingsSection.tsx` / 两语字典均无该键；`GET /commander/config` 不再回显；`PUT` 传它按未知字段拒绝；产物 grep 无命中 |
| 3 | 人在看板验收仍正常 | `m23-e2e` POST accept → done；`m3-actions` 集成覆盖 `acceptNote`/`acceptedBy`/重复幂等；`handleTaskAccept` 仍在构建产物路由表 |
| 4 | `[task-unblocked]` 仍能触发且有测试覆盖 | `notifications.test.ts` 的 backfill/afterHandoff 用例；`task-dependencies` 集成「accept 首次成功投一条 + dependencyNotifiedAt + 重复不投」；m23 e2e |
| 5 | 下游已 running 时交接说明不再丢 | 单测：running 后继收 `[task-handoff]` 且含 acceptNote；集成：「accept with note reaches a dependent that already started」；补投去重只发新增材料 |

## 5. 产物 SHA-256 与安装核对

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 883,074 | `35e49881f5e411bbfc193a1fd07069f33d654de3616ebfa52eaacb1358b0af78` |
| `lib/window.js` | 929,539 | `34a1b4af5e6632d5ad7e346d8513dde634f7ea9d0bf7177b7dffc2ec12f420a4` |
| `lib/host/index.js` | 33,503 | `713da26e5b8f7bc0c7765e60d878a8359e51ce2009da43b1c9b7cf2608011fff` |
| native shell | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`（与 v0.3.18 相同；原生壳源码本轮未改） |
| Release tgz | 2,863,960 | `5354385d9cc1be741b779f55476a7b5be3f03a02393e761de77b5d71645e5747` |

- Release 下载回的 tgz 与本地构建 SHA 一致（`5354385d…`）。
- Desktop profile 已安装 **0.3.19**，安装来源为上面的 Release URL；安装后 `lib/client.js` / `lib/window.js` / `lib/host/index.js` / native shell 四项 SHA 与仓库构建逐项一致。
- 安装返回 `restart-required`（`unmanaged-plugin`）。

## 6. 生效方式

- 本轮含 **Host 改动** + Client 设置页改动：**需要重启 DSH**（安装是快照式的，只硬刷新页面不够）。
- 按约定**未自动重启**；由用户选择时机手动重启。
- 重启后建议走查：设置 → 指挥官（不应再有「验收权限」卡片）；模型工具清单无 `commander_task_accept`；看板人对 review 任务验收仍正常；依赖链上游验收后下游收到 `[task-unblocked]`（已开工下游收到 `[task-handoff]`）。

## 7. 边界与遗留

- 未做（下一张卡）：`TaskRecord.unlock`、`report` 档门控、看板依赖 chip/浮层、人专用改档位路由、`[task-upstream-reopened]`、按档过滤的 `[task-dependency-blocked]`。
- `commander_task_report` 成功后的 `afterHandoff(taskId, 'report')` 接线留给下一张卡；本卡已实现该 trigger 与 `reportSummary` 兜底，并单测覆盖 `afterHandoff(...,'report')`。
- live 物理点击走查（设置页、看板验收）需重启后由用户或后续验收执行；隔离 e2e/harness 已覆盖 Host 语义与 DOM 装配。
