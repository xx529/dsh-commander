# 依赖边级放行档位（done/report）与看板浮层改档 — 验证报告（2026-12-09）

任务：`task_mxfmi42v0c50bf`。实现两档依赖边门控 + 卡片第 4 行依赖条 + chip 浮层改档，
并并入 F1（交接文案事实）与 F4（补投去重持久化）。只改标题/依赖解析与实时更新相关逻辑，
不动九状态定义、泳道、关键词筛选与列隐藏；dependency-gate-* 设计文档仍按用户要求不提交。

## 1. 数据与门控

- 下游任务行新增 `unlock?: Record<depId, 'done'|'report'>`（键必须是 dependsOn 子集；缺省=done，
  旧数据零迁移）；`reportOutcome: delivered|partial|blocked|no_progress`（本轮 report 结果）。
- 门控 `edgeSatisfied`：上游 done / done→archived / cancelled / archived 均满足；report 档额外要求
  `review + reportPending 已清 + reportOutcome=delivered`（旧数据无 outcome 时以「review + reportSummary」兼容）。
  partial / blocked / no_progress / 待报 都不开闸。
- `gatingWaitingFor` 与物理 `waitingFor` 分开：派发守卫、ready、错误文案用门控版；画图仍用物理关系。
- 人改档位失败/冲突返回 409；审计写 timeline `gate`（actor=user、before/after、上游已取消时注明）。

## 2. 通知（P3/P4 增量）

| 场景 | 行为 |
|---|---|
| 人验收 | done 与 report 档下游都放行（done 满足两档），`[task-unblocked]` 文案注明验收 |
| report delivered | 仅 report 档下游放行，文案注明「报告档」；done 档继续等验收 |
| report partial | 不开闸；已开工下游仍可收 `[task-handoff]`（信息补投） |
| report blocked | 不开闸，给未终结下游投 `[task-dependency-blocked]`（含受阻原因） |
| 上游取消/归档 | 该边视为已满足，投 `[task-unblocked]` 并注明「上游已取消」 |
| 上游返工（续派） | 已开工下游收 `[task-upstream-reopened]`，清下游 `dependencyNotifiedAt` |
| 人改档位 | 清本任务 `dependencyNotifiedAt`；放宽后已满足则立即入队投递 |
| F1 | 报告兜底文案：上游 done →「人验收未留说明，沿用报告结论」；review →「报告先到，尚未验收」 |
| F4 | `handoffSeen` 落库（每任务 ≤50 键）+ timeline 审计；Host 重启不重复补投 |

## 3. 看板

- 卡片第 4 行（仅入边）：状态点 + 上游短名 + 档位词；1440 两枚、1100/570 一枚 + `+N`；
  全放行压成绿色「依赖已放行 · N」；`+N`/汇总 chip 打开完整抽屉；阻塞下游用标题徽标「阻塞 N」。
- chip 浮层：固定定位（列内 clamp、上下翻转）、当前档位/默认/人设、两档分段、放宽二次确认
  （含可解锁下游数）、收紧立即生效 + 5 秒撤销、↺ 恢复默认、打开完整依赖抽屉、Esc/←→/↵；
  640 以下/粗指针改底部面板（遮罩 + aria-modal + 焦点困住）。浮层不撑高卡片。
- 连线覆盖层：report 档虚线 + 空心箭头；done 实线。
- 抽屉依赖区：逐行显示档位/默认/状态/↺，点行打开同一浮层；阻塞下游列出。
- 中英字典齐全（locales.test 通过）。

## 4. 验证

| 检查 | 结果 |
|---|---|
| typecheck | exit 0 |
| `pnpm --filter dsh-commander test` | **941/941 PASS** |
| `run-harness.mjs`（23 脚本） | **PASS**，含 `board-dependency-gate 31/31`、`board-drawer-input 14/14` |
| `handoff-e2e.mjs`（隔离真实 Host + 真工具） | **48/48 PASS**，含 GATE 场景（人改档位 200/审计、dependencyEdges=report-ready、report 档 [task-unblocked]、收紧即生效、reset、非法边 400）与 F1 文案 |
| `m23-e2e.mjs` | **29/29 PASS** |
| 三档浏览器截图 | `shots/01-1440-strip.png` … `07-570-sheet.png`；`browser-observations.json` |
| 1440 | 2 chip +`+1`、阻塞 1、汇总 chip、浮层/确认文案、`+N` |
| 1100 | 1 chip（验收）+`+2`、浮层不越列 |
| 570 | 1 chip（✓）、底部面板 + 遮罩 aria-modal |

### 复跑

```bash
pnpm --filter dsh-commander build:client
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-dependency-gate.mjs packages/dsh-commander/lib/client.js
# 截图：用 esbuild 打包 board-live-boot.ts → tests/artifacts/board-live/boot.js，
# node tests/client/harness/board-gate-live.mjs --port 9416，浏览器打开 1440/1100/570。
```

## 5. 已知边界

- 570 面板、触屏不弹锚定浮层；抽屉是唯一入口，符合设计。
- 连线标签（验收后/报告后文字）未加，只有线型区分；hover 链仍可读。
- 非 primary 的 work 会话标题仍只在快照刷新（本卡标题来自任务行，实时）。

## 6. 发布与 Desktop 安装（v0.3.20）

| 项 | 值 |
|---|---|
| 版本 | **0.3.20** |
| 功能提交 | `e1b40e5` `feat(deps): 依赖边级放行档位（done/report）与看板 chip 浮层改档` |
| 发布提交 | `27976aa` `chore: release v0.3.20`（master 已推送） |
| Tag | annotated `v0.3.20`，tag object `b3096b69…`，指向 `27976aa…` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.20 |
| 资产 | tgz 2,888,375 B `72057bb1…`（下载后 cmp 一致）/ shell 5,799,664 B `07ac6104…` / sha256 99 B 均 `uploaded` |
| 塔包 | 88 files，`version=0.3.20`，`scripts.prepare` 已移除；四个产物与仓库构建逐项一致 |
| 仓内 SHA | client `b34fe0e0…`、window `6294f09a…`、host `d642ed5c…`、native `07ac6104…` |
| 安装 | 备份 `/tmp/dsh-commander-before-release-0320-20261209-233307`（0.3.19）→ remove → install v0.3.20（10.3s，`restart-required`） |
| 安装后核对 | 版本 `0.3.20`，`scripts.prepare` 不存在；四个产物 SHA 与仓库构建一致；profile 依赖指向 v0.3.20 Release URL |

## 7. 生效方式：**需要重启 DSH**

- 本轮 Host（`lib/host` 路由/门控/通知）、Client（`lib/client.js`）与窗口页（`lib/window.js`）都改了；
  安装返回 `restart-required`。当前运行中的 Host 启动于安装前 → **重启后**才加载新的 Host/窗口 bundle。
- 重启方式：菜单栏 DeepSeek Harness → 退出后重开；不自动重启、不 kill 进程。
- 重启后按 §4 的 1440/1100/570 路径与真实卡片复核：chip 弹浮层、放宽确认/收紧撤销、↺、
  抽屉逐边改档、report 档放行与上游取消/返工通知。

## 8. 残留与边界

- `docs/design/dependency-gate-ui-2026-12-09.md`、`docs/design/dependency-gate-ui-2026-12-09/`、
  `docs/architecture/dependency-gate-acceptance-review-2026-12-09.md`、
  `...-acceptance-review-v2-2026-12-09.md` 仍按用户要求**未提交、未推送**。
- `tests/artifacts/**` 为脚本生成物，未提交。
- 未 force push、未改历史、未动九状态/泳道/关键词筛选/列隐藏。
- 连线只做了两档线型（实线/虚线 + 空心箭头），未加 hover 链上的「验收后/报告后」文字标签。
