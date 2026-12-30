# 第 8 轮 · 修复 P3：优先级浮窗「档位」折行 + 补测未覆盖状态

- 日期：2026-12-31
- 任务：`task_my9wtpfu111dbf`
- 依据：定稿设计 `docs/design/task-card-metric-tooltips-2026-12-30.md` §3.7（档位单行 `P0 紧急 > P1 高 > P2 普通 > P3 低`）、§2.1（紧凑浮窗 288px）；实机验收报告 `docs/validation/task-card-metric-tooltips-live-2026-12-31/REPORT.md`（问题 1 / P3）。

## 1. P3 问题与根因

- **现象**（live 0.5.56，`evidence/before-live-priority-wrap.png`）：288px 紧凑优先级浮窗里，「档位」行折成两行 —— 第一行 `P0 紧急 > P1 高 > P2 普通 > P3`，第二行只有孤字 `低`（16、35 同样复现）。
- **根因**：`.dshc-metric-tip-row` 是固定 `grid-template-columns: 78px minmax(0,1fr); column-gap: 10px`。288px 浮窗 content 宽 = 288 − 24（padding）− 2（border）= 262px；值列只剩 262 − 78 − 10 = **174px**。
  - Chrome 实测（修复前，fixture `zh-priority`）：中文档位全文在 11.5px 下需要 **182px**（第一行 167 + 第二行 12）→ 折行；
  - 英文 `P0 Urgent > P1 High > P2 Normal > P3 Low` 需要 **237px** → 同样折行。
- 不是数据/文案问题：内容模型里档位始终是完整字符串（单测已断言）。

## 2. 修复

只改 **priority 浮窗** 的行布局（其它 6 类 chip 的紧凑浮窗布局不变）：

```css
/* src/client/styles.ts */
.dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-row {
  display: flex; flex-wrap: wrap; align-items: baseline;
  column-gap: 10px; row-gap: 2px;
}
.dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-label { flex: none; }
.dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-value { flex: 1 1 auto; }
```

- 保持 288px 宽度、11.5px/17px 行、12px 圆角、padding/颜色 token 全部不变；**不使用 `nowrap` 溢出、不使用 `text-overflow: ellipsis`/裁剪**。
- 中文：label 自然宽 23px + gap 10 + value 182px = 215px ≤ 262px → 「档位」与全文同一行，`含义` 行值也对齐到同一列（两字标签 23px）。
- 英文：`Scale` 30 + 10 + 237 = 277px > 262px → value 整段换到下一行，占满 262px（≥237）仍为**单行**，不折行成孤字、不溢出。
- 修复后 Chrome 实测（`zh-priority`）：value 宽 229、文本行宽 182、**lines = 1**、rowH = 17、scrollWidth = clientWidth = 229、`textOverflow: clip`、`overflow: visible`。
  `en-priority`：lines = 1、lineWidth 237、value 宽 262、rowH = 36（label 一行 + value 一行）、valueTop > labelTop。

## 3. 改动文件

- `packages/dsh-commander/src/client/styles.ts` — priority 行的 flex-wrap 规则。
- `packages/dsh-commander/tests/client/harness/board-metric-tooltip.mjs` —
  - Chrome 测量新增 `priorityScale`（Range client rects 行数 / scrollWidth / rowH / 是否省略）与 `text` / `teammateBadges`；
  - 新增 2 条断言：中文档位全文单行（288px、不折行/不截断/不溢出、rowH ≤ 17、label/value 同行）、英文档位全文单行（整段换行到下一行，仍 288px、无省略/溢出）；
  - 新增 3 个补测 fixture + 3 条 jsdom 断言 + 3 条 Chrome 断言（见 §4）。
- `packages/dsh-commander/tests/client/metric-tooltip.test.ts` — 新增 1 条单测：priority 行 flex-wrap 规则存在、288px 未单独加宽、priority value 无 `text-overflow: ellipsis` / `overflow: hidden`、中英文档位全文内容不变。
- 本轮文档 + 证据（本目录、第 7 轮部分记录更新、live 报告与 52 张截图入库）。

## 4. 补测（测试会话列出的未覆盖项）

| 未覆盖项 | 本轮结果 | 证据 / 方式 |
|---|---|---|
| Token 子小计 + 逐名称 + `≥`/`—` 缺失态 | **已用 harness 补测通过**（非实机；实机当时无带子 agent 的 running 卡） | 新 fixture `t-tokens-partial`：hero `≥54.2M tokens`、子小计 `≥16.0M`、3 个名称（3.0M / 3.9M / —）、note `缺 2 个子会话用量`；jsdom + Chrome 断言 |
| Token 分项 > 10 行滚动 | **已用 harness 补测通过**（Chrome 实测 220px） | 新 fixture `t-tokens-many`（12 个子会话，86.8M）：12 行按目录顺序、hero 86.8M；Chrome `clientHeight=220 < scrollHeight=276`、overflow-y auto、scrollable |
| 智能体 working=true / idle=false + 任务三态 + 混合 teammate 标签 | **已用 harness 补测通过**（实机 7 个成员全「状态未知」） | 新 fixture `t-agents-mixed`：1 工作中 + 1 空闲 + 1 状态未知；`1 进行中 · 1 待处理 · 0 已完成`；仅 teammate 行有 `teammate` 标签（1 个）；`无任务板任务` + `委托：…`；+N 由既有 Qwen fixture（scout 2 条 in_progress）覆盖 |
| 能力 MCP / Plugin / 未知类型图标 + 项目 / 未知来源 | **已由既有 harness 覆盖通过**（实机只有 SKILL） | `zh-capability-unknown`（t-mixed）：MCP/SKILL/Plugin/unknown 图标（role=img + aria/title）、全局/项目/外部/未知胶囊、排序；`en-capability-unknown` 同 |
| scroll/resize 重定位、横向夹取、触屏抑制 | **harness 通过**（实机 live 报告：滚动/resize/夹取未覆盖，触屏未覆盖） | 既有 jsdom 断言：scroll(capture)/resize 重定位、出视口关闭、右缘夹取 12px、箭头夹 ±18、touchstart 后 1s 不模拟 hover |
| ARIA DOM 属性（`aria-describedby` 仅打开时、无 `aria-live`、role=tooltip） | **harness 通过**；实机只能读到 AX 语义 | 既有断言；本轮无改动 |
| 350 / 80 / 120 / 0ms 时延 | **harness 精确通过**（jsdom 计时）；实机为定性（CUA 轮询粒度不足） | 既有断言：hover 240ms 未开 / 350ms 开、离开 50ms 保持 / 120ms 关、热切换 35ms 仍旧 / 80ms 新、focus 0ms 立即 |
| 英文其它类（duration/steps/context/tokens） | harness 覆盖；实机 live 只验证 Capabilities/Agents 代表项 | 既有英文 fixture（en-tokens/en-context 等） |

说明：本轮 CUA 可用（`getCapabilities()` 返回 `sessionLocked:false`），但 live 进程仍运行 0.5.56，**P3 修复要重装 + 重启后才在 live 可见**（按约束不自行重启）；实机补测需带子 agent 的 running 卡，当前看板没有且不得改状态/派生，因此上述子项以 harness 补测为准，不冒充实机通过。

## 5. 门禁与验证

| 门禁 | 结果 |
|---|---|
| typecheck（host+client） | PASS |
| 全量单测 / 集成 / client | **1523/1523 PASS**（新增 1 条 priority 样式单测） |
| build（host/client/window） | PASS（host 未改；client 1,454,120 B） |
| verify-bundle | `ok: true`（sizeBytes 1,454,120） |
| `board-metric-tooltip.mjs` harness | **105/105 checks**（原 97 + 2 条 priority 单行 + 3 条补测 jsdom + 3 条补测 Chrome），23 张截图 |
| 全量 client harness（Node 24.21.0，49 脚本） | PASS（见 `evidence/harness-full.log`） |

构建产物 SHA（0.5.57）：
- `lib/client.js` `6a7cbd7a02a85b22479d58492bd25907102975b10c1ab02aacee7f1b9adb8784`
- `lib/window.js` `525141c97e1f4029c633e06e7f951f8d7c8301a55d5041e5453e110bad870cb4`
- `lib/host/index.js` `b4d09555fcfaf0c2a3cd48f9ededb6fe020e917bd8a4e8b46e3b1a07eb0febc0`（未变）
- native shell `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未变）

## 6. 发布与安装

- 版本：**v0.5.57**（patch；仅 Client 样式 + 测试/文档）。
- 提交/标签/Release/安装核对见 `docs/validation/release-v0.5.57-2026-12-31/REPORT.md`。
- 安装返回 `restart-required`；**未自行重启**。需用户手动完全退出并重开 DSH 后，P3 修复才在 live 生效。
- **重启后待复验步骤**：在已激活的 DSH 窗口悬停任意 P2 优先级 chip → 浮窗宽仍 288px → 「档位」行显示 `P0 紧急 > P1 高 > P2 普通 > P3 低` 单行（不再出现孤字「低」）；切英文再悬停 → `Scale` 下一行完整单行 `P0 Urgent > P1 High > P2 Normal > P3 Low`。

## 7. 未覆盖 / 待确认

- P3 修复的 **live 实机复验待重启后**（本轮仅 harness/无头 Chrome 渲染 + 安装核对）。
- Token 子分项/≥/—/>10 行滚动、智能体 working/idle 与任务三态/混合 teammate、能力 MCP/Plugin/未知图标等仍是 **harness 覆盖**（真实 bundle + 真实组件 + Chrome 布局），不是 live 实机；live 实机报告已列明原因（无带子 agent 的 running 卡、当前 enabledItems 仅 SKILL）。
- 实机 `scroll/resize 重定位`、`横向夹取`、`触屏抑制` 仍只有 harness 覆盖；`aria-describedby` DOM 属性实机只能通过 AX 语义间接确认。
- 设计建议项「能力列表底部渐隐提示」仍未实现（非本轮范围）。

## 8. 结论关键词

`P3 档位折行已修` · `priority 行 flex-wrap` · `288px 不变` · `档位全文单行` · `补测：Token 缺失态/12 行滚动/混合 teammate`
