# report 成功后「待报」不实时消失：根因、修复与浏览器验证（2026-12-09）

任务：`task_mxfmkdct7eb95c`。现象：看板停在「待验收」的待报卡，commander 调完 `commander_task_report`
后「待报」不消失，必须刷新或点别处。边界：不改九状态语义与验收权限；未碰依赖档位改造。

## 1. 结论

- **不是 Host 没广播**：report 成功（delivered/partial/blocked）后 Host 一直会推整行 `task.updated` +
  `tasks.changed`（`src/host/tools/index.ts` 同状态/迁移分支 → `deps.onTaskChanged` →
  `src/host/index.ts` 的 `broadcastTaskChange`）。
- **根因在客户端状态归并**：`src/client/state.ts` 的 `task.updated` 用浅合并
  `{ ...existing, ...incoming }`。report 后 Host 行里**不再有 `reportPending` 字段**（而不是变成 false），
  浅合并不会删除旧字段，客户端就一直认为任务「待报」；只有整包快照（刷新/重连/重新打开）才覆盖。
  同类字段（`requirement` 被清空等）也会残留。
- **修复（只在 Client）**：按现有契约，SSE 里 `task` 对象就是整行快照（轻量行用 `{ taskId, status }`），
  客户端收到 `task` 时**覆盖**旧行，Host 已清掉的字段随快照消失；唯一例外是同一主会话且 Host 省略标题时
  保留标题缓存。旧 Host / 轻量行仍按合并处理。
- 报告后徽标消失、卡片变普通待验收、列计数同步，全部走既有 SSE 通道，**没有新增轮询**；
  本轮**只改 Client，硬刷新即可生效，不需要重启宿主**。

## 2. 复现与代码位置

### 2.1 代码路径

| 环节 | 位置 | 行为 |
|---|---|---|
| Host 广播 | `src/host/index.ts` `broadcastTaskChange` | 任一任务写入后推整行 `task.updated`（`buildTaskView`）+ `tasks.changed` 计数 |
| report 写入 | `src/host/tools/index.ts` 报告同状态分支 / `transitionTask`（blocked 分支） | 清 `reportPending` 后调用 `onTaskChanged`，广播整行 |
| 客户端归并（缺陷） | `src/client/state.ts` `case 'task.updated'` | 旧代码浅合并；缺 `reportPending` 的整行不会删字段 |
| 看板渲染 | `src/client/BoardPage.tsx` | `isReportPendingTask(task)` → `data-report-pending` + 「待报」徽标 |

### 2.2 自动化复现（先红后绿）

`tests/client/state.test.ts` 新增：

```
test('task.updated full row drops fields the Host cleared (reportPending / requirement)')
```

修复前断言失败：Host 行已无 `reportPending`，但 `applyEvent` 后客户端仍保留 `{ since: 5 }`；
修复后通过。另两条覆盖「同一会话保留标题缓存」与「轻量行（taskId/status）仍合并」。

### 2.3 手工复现（live 步骤）

1. 开着看板，派发一张卡跑完一轮 → 卡片自动进「待验收」并出现「待报」；
2. commander 调 `commander_task_report`（delivered/partial/blocked 任一）；
3. 修复前：卡片仍显示「待报」，直到刷新/重连/重新打开面板（整包快照）才消失；
4. 修复后：≤1s 内徽标消失，卡片变普通待验收，列计数保持/同步。

## 3. 修复

| 文件 | 改动 |
|---|---|
| `src/client/state.ts` | `task` 对象即整行快照：覆盖旧行（Host 清掉的 `reportPending`、`requirement` 等立即消失）；同一 `primarySessionId` 且 Host 未带标题时保留已知标题缓存，避免闪「未命名」；`{ taskId, status }` 轻量行保持合并 |
| `tests/client/state.test.ts` | 复现 + 覆盖/标题缓存/轻量行兼容三条断言；把两处旧「部分 task 对象」夹具改成真实整行形状 |
| `tests/integration/shared-session.test.ts` | 断言 report 后 SSE 整行无 `reportPending`、`acceptanceCount=1`，且同时推 `tasks.changed` |
| `tests/client/harness/board-report-live.mjs` + `board-live-boot.ts` | 浏览器实时验证用页面/服务器（真实 `lib/client.js` + 真实 React + 真实 `applyEvent` + 真实 EventSource） |

不加协议字段、不改 Host：SSE 里 `task` 对象本来就是整行（现有契约），客户端按此覆盖即可。

## 4. 同类缺口排查（同一根因 / 各自独立）

| 流程 | 修复前表现 | 原因 |
|---|---|---|
| turn/end 自动进待验收 | **正常**，不刷新即出现「待报」 | 入参**新增** `status/reportPending` 字段，浅合并不丢；浏览器验证阶段 1 复现 |
| report 成功 | **不消失**（本卡） | 入参**删除** `reportPending`，浅合并保留旧值 |
| 人验收 accept（review→done，含待报卡） | 列切换正常（status 变化）；旧 `reportPending` 会残留在客户端 | 同一根因；修复后覆盖，`archived→review` 恢复也不会误显示「待报」 |
| 取消 / 归档 | 列切换/移除正常；残留字段不可见 | 同一根因（归档由客户端按 status 过滤移除行） |
| 需求/标题等字段清空（board PATCH / `commander_task_update`） | 卡片可能继续显示旧值直到刷新 | 同一根因（Host 省略字段），本轮一并修复 |
| 轮转提醒 / 别的非任务事件 | 一直正常 | 独立路径：`rotation.updated` 等事件每次整体替换对象，不经过任务行合并 |

结论：除 turn/end 外，所有「字段被清掉」的流程都受同一客户端归并缺陷影响；修复在归并层统一解决。

## 5. 多标签页 / 多客户端

- SSE 是广播：Host 每次写入都向所有连接推同一整行 + 计数，**每个标签页/原生窗口各自**应用后 ≤1s 更新；
- 断线重连会收到整包 `snapshot`，与整行覆盖结果一致；
- 没有新增轮询，也不依赖跨标签页 localStorage 事件。

## 6. 真实浏览器验证（同一页面，不刷新）

验证页：真实 `lib/client.js` + 真实 React + 真实客户端状态机（`applySnapshot`/`applyEvent`）+ 真实
`EventSource` 连本地 SSE（`tests/client/harness/board-report-live.mjs`）。**SSE 帧按当前 0.3.12 Host 的
形状发送（不带任何额外字段）**，因此下面的结果同时证明：**安装 0.3.13 后只硬刷新（旧 Host 仍在跑）即可生效**。
页面自身计数 `window.__loads` 全程 = **1**（三次观察在同一页面内完成，没有刷新）。

| 阶段 | 触发 | 卡片状态 | `data-report-pending` | 徽标 | 列计数 |
|---|---|---|---|---|---|
| 初始 | 快照 | running | false | — | 运行中 1 / 待验收 0 |
| 自动进待验收 | SSE `task.updated` + `tasks.changed` | review | **true** | **待报 + 未读** | 运行中 0 / 待验收 1 |
| report 成功 | SSE `task.updated` + `tasks.changed` | review | **false** | 未读 | 运行中 0 / 待验收 1 |

截图（同一次页面加载）：

1. 运行中：[01-running.png](shots/01-running.png)
2. 自动进待验收、带「待报」：[02-pending.png](shots/02-pending.png)
3. report 后「待报」消失（未刷新）：[03-cleared.png](shots/03-cleared.png)

原始观察：`browser-observations.json`。

复跑方法：用 esbuild 把 `tests/client/harness/board-live-boot.ts` 打成
`tests/artifacts/board-live/boot.js`，再 `node tests/client/harness/board-report-live.mjs --port 9413`，
浏览器打开页面；`GET /phase?n=1` 推「自动待验收」帧、`GET /phase?n=2` 推「report」帧。

## 7. 门禁（本轮）

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **919/919 PASS** |
| `pnpm --filter dsh-commander build` / `build:native` | exit 0 |
| `verify-bundle` | `ok:true`，881,855 B |
| interact / board-panel / board-card / board-motion / board-hover | **257/257、83/83、13/13、28、7/7**（`flicker:0`） |
| `tests/e2e/m23-e2e.mjs`（隔离真实 Host） | **29/29 PASS** |

## 8. 发布与 Desktop 安装（v0.3.15）

| 项 | 值 |
|---|---|
| 版本 | **0.3.15** |
| 功能提交 | `aa5d6f8` `fix(client): report 成功后「待报」徽标即时消失（整行覆盖而非浅合并）` |
| 发布提交 | `e930bca` `chore: release v0.3.15`（master 已推送） |
| Tag | annotated `v0.3.15`，tag object `e5aeb58c…`，指向 `e930bca…`，远端已核对 |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.15 |
| 资产 | tgz 2,863,218 B `355622a4…`（下载后 cmp 一致）/ shell 5,799,664 B `1c5c6e67…` / sha256 均 `uploaded` |
| 塔包 | 88 files，`version=0.3.15`，`scripts.prepare` 已移除；包内产物与仓库构建逐项一致 |
| Host 产物 | 与已装 0.3.14 **逐字节相同**（`diff -rq lib/host` 无差异）→ 本轮纯 Client 修复 |

安装：

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0315-20261209-124454/dsh-commander`（旧 0.3.14） |
| 安装方式 | `plugin_manager remove_bundle` → `install_bundle .../v0.3.15/dsh-commander-0.3.15-release.tgz` |
| 结果 | `version=0.3.15`，`application=restart-required`（plugin-manager 保守口径），`restartReason=unmanaged-plugin` |
| 安装后核对 | 版本 `0.3.15`，`scripts.prepare` 不存在；`lib/client.js` SHA `1c8b54a0…`；`lib/host` 与 0.3.14 一致 |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.15 Release URL |

## 9. 生效方式：**硬刷新即可**（本轮无 Host 改动）

实测（未重启宿主，宿主 PID 34075 全程存活）：

- live graph `dsh-commander` rev `282a15a7f978 → d9254aae350b`；
- `GET /plugins/??dsh-commander/client.js&rev=d9254aae350b` 返回 881,925 B，
  **以已装 `lib/client.js`（`1c8b54a0…`）为前缀 + 70 B sourceMappingURL**（逐字节前缀相等）；即新 Client 已可被页面取到；
- 安装返回的 `restart-required` 是 plugin-manager 对「插件列表外条目」的保守口径；Host 字节未变，无需重启。

用户操作：**Cmd+Shift+R 硬刷新**一次即可。验收线索：

1. 开着看板，让一张卡跑完一轮 → 「待验收」列自动出现该卡 + 「待报」（不需要刷新，已由浏览器验证）；
2. 让 commander 对这张待报卡完成 `commander_task_report`（delivered/partial/blocked 任一）→ 不刷新，**≤1s** 内「待报」消失、卡片变普通待验收、列计数同步；
3. 多标签页同样各自 ≤1s 更新（SSE 广播），断线重连以整包快照对齐。
