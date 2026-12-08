# 任务卡 A2 实机回归（0.3.7 视觉 + 0.3.8 会话三态）· 2026-12-08

> 任务：`task_mxe0out77e7493`（第 2 轮，attach「任务卡实机回归验证」）
> 结论：**通过**。宿主已重启并加载 0.3.8；7 项均有证据；无阻塞问题。
> 边界：未改代码、未发版、未动 Host/状态机；实机只用光标悬停与只读点击（详情/筛选下拉），未点任何改变状态的按钮（验收/取消/归档）。

## 1. 加载判定：实机跑的是 0.3.8

| 证据 | 实测 |
|---|---|
| 宿主进程启动 | pid 89862 `11:11:10`、node 宿主 89891 `11:11:11`、native shell 89971 `11:11:16` |
| 0.3.8 安装时间 | `11:05:05`（package.json / lib/client.js / lib/window.js mtime 全同） |
| 先后关系 | **启动 11:11:10 晚于安装 11:05:05 6 分钟** → 新构建已加载 |
| profile 版本 | `dsh-commander 0.3.8`，依赖指针 `releases/download/v0.3.8/...release.tgz` |
| 产物一致 | 仓库 `lib/client.js` 与 profile `lib/client.js` SHA-256 同为 `fa887255…c39927` |
| 行为佐证 | 实机会话行出现 pending「标题加载中」，约 3 分钟后同一卡自动变成真标题 → 只有 0.3.8 的 ready/pending/missing + 60s 补读会这样表现；0.3.7 的胶囊/顺序/tick 也同时可见 |

Web GUI 端口 50640（上一轮是 50495），与用户重启一致。

## 2. 实机看板现状（决定哪些态能实机触发）

本回合内看板从 4 张变 3 张（「改：.207 免 sudo 用 docker」在 11:2x 被归档），当前 **3 张**（运行中 2 + 待验收 1，回收站 293）：

| 卡 | 需求 | 会话 |
|---|---|---|
| 验：任务卡 A2 重启后实机回归 | 任务板卡片信息展示 | session-99e432b9… |
| 补：.207 GPU 容器运行时与 soccer-match 镜像 | 机器人足球项目环境就绪 | session-026c4122… |
| 查：足球三项目架构关系与职责边界 | 机器人足球项目架构关系 | session-69684c6d… |

**四个需求、四个会话两两不同** → 同需求 / 同会话 / 叠加 / 暗淡在真实数据上无法触发（不是实现问题）。这四项改用**生产 `lib/client.js` + 真实 Chromium** 渲染取证（见 §4），夹具数据与 v0.3.7/v0.3.8 报告同源。

## 3. 实机证据（7 项逐条）

| # | 项 | 证据 | 结论 |
|---|---|---|---|
| 1 | 卡片四行：标题 → 工作区胶囊（icon 与文字同色）→ 需求 → 会话；右侧状态对齐 | `live-board-wide-rest.png`、`live-rest-full.png` | 通过。实测：标题 13.5px / 600 / 行高 18px / 两行截断；胶囊高 16px、999 圆角、border+底色，icon 与文字同色（如 dsh-commander 胶囊 icon=text=`rgb(243,172,130)`）；优先级「高/普通」与「第 N 轮」右端距卡右缘恒 13px |
| 2 | 会话行三态 | 实机：`live-session-pending-zoom.png`（pending「标题加载中」）→ 3 分钟后 a11y 读回「远程足球环境补缺清单」（ready）；渲染：`prod-three-states-zoom.png` | 通过。#9d3a（missing，末四位）/「标题加载中」（pending，不再回退短 ID）/ 完整标题（ready）三态分明；未出现「标题存在却显示短 ID」 |
| 3 | 高亮：同需求=行首 2px 琥珀 tick（无暖色底）；同会话=卡顶 2px 紫线；叠加并存不混、无第二圈框；暗淡/静止干净 | 实机静止：`live-rest-full.png`（无 tick/无线/无暗淡）；叠加：`prod-overlap-zoom.png` | 通过（叠加态为 Chromium 渲染，实机数据无从触发）。实测 tick `2×12px rgb(240,180,76)`、left `-7px`；顶线 `2px rgb(196,181,253)` 左右各内缩 10px；叠加卡 `outline-style: none`、`box-shadow: none` → 无第二圈框；暗淡只压内容 `opacity .27`、卡面不透明 |
| 4 | 依赖只走连线：右缘无 rail 条、无依赖小格；静止不画线 | 实机 `live-rest-full.png` + 渲染 DOM 计数 | 通过。`railNodes = 0`（140/120 卡两种规模都 0），实机卡右缘干净 |
| 5 | 长文本截断 + tooltip 看全 | `live-tooltip-requirement.png`、`live-tooltip-workspace.png`、`live-tooltip-session.png` | 通过。实机原生 tooltip 实测：`需求：任务板卡片信息展示`、`工作区：dsh-commander · 看板内 1 张卡`、`会话：任务卡实机回归验证 · session-99e432b9-4e1f-4fb5-95b8-c7965a213395`（完整 ID） |
| 6 | 侧栏模糊（quick-action 0.6.4） | `live-detail-overlay.png`、`live-sidebar-blur-zoom.png` | 通过。任务详情遮罩 blur(3px) 下，「工作区」行的筛选/铃铛/搜索/滑杆/加号与背景一起虚化：图标区梯度能量 13.6 → 5.1（-63%），同区文字 20.8 → 6.8（-67%），衰减幅度一致 → 不再浮在遮罩之上 |
| 7 | 浮层回归 + 底部悬停按钮 | `live-filter-menu.png`、`live-context-menu.png`、`live-hover-anchor.png` | 通过。优先级下拉 portal 菜单锐利浮在上层；卡片右键出 Chromium 原生 Copy 菜单、正常可用；悬停卡片底部动作行（打开会话 / 暂停 / 取消 / 验收 / 归档）按列出现，位置不撑高卡片。**未点验收/取消/归档**（会改状态） |

## 4. 与 v0.3.8 jsdom 截图比对

- 三态：`prod-session-title-states-1440.png` 与 `docs/validation/board-card-session-title-2026-12-08/shots/board-session-title-states.png` 同视口同数据，卡片区逐像素平均差 **0.15/通道**（差异只在时间戳）→ **一致**。
- 叠加/窄列/120 卡：`prod-focus-overlap-1440.png`、`prod-focus-overlap-1100.png`、`prod-stress-focus-1440.png`、`prod-stress-focus-1100.png` 与 v0.3.7 报告版式一致（工作区胶囊、四行、tick+顶线），无实机版式偏差。
- 量到的版式真值（真实 Chromium 读 computed style）：

| 项 | 1440 | 1100 |
|---|---|---|
| 卡宽 × 卡高 | 252.4 × 121 | 184.4 × 116（1 行标题）/ 123（2 行标题） |
| 标题 | 13.5px / 600 / 18px / clamp 2 | 同 |
| 胶囊 | 16px 高 / 999 圆角 / 1px tone 边框 | 同 |
| 120 卡态 | 5 列 × 24，高亮 req 12 / session 6 / overlap 6 / dim 108 | 同（1100 下不撑破、不折叠） |

实机窗口里看板是停靠面板（约 570px 宽，卡片约 160px），比 1100 窄列更窄，四行仍完整、截断与 tooltip 都正常。

## 5. 问题分级

**阻塞验收：无。**

**可后续修（都不影响本轮验收）：**

1. 实机数据没有同需求/同会话成组样本（4 张卡全互异），所以高亮三态只能靠生产产物在真实 Chromium 里取证。若要看真机高亮，需要造同需求/同会话的各 2–3 张卡（会写 live 看板，本轮未做，等你决定）。
2. 120 卡夹具里大量「标题加载中」是夹具没有给会话标题，不是产品退化；但提示一个真实边界：冷读未命中时多卡会同时显示「标题加载中」，依赖后台补读恢复。
3. 卡片右键只有 Chromium 原生 Copy 菜单，commander 没有自定义右键菜单——与实现一致，记录备查。
4. 底部动作按钮的「可用性」只做到「可见/位置正确/不撑高」，验收/取消/归档会改任务状态，本轮未点。

## 6. 证据文件

`shots/` 下：`live-rest-full.png`、`live-board-wide-rest.png`、`live-hover-anchor.png`、`live-detail-overlay.png`、`live-sidebar-blur-zoom.png`、`live-filter-menu.png`、`live-context-menu.png`、`live-tooltip-requirement.png`、`live-tooltip-workspace.png`、`live-tooltip-session.png`、`live-session-pending-zoom.png`、`prod-three-states-zoom.png`、`prod-overlap-zoom.png`、`prod-rest-1440/1100.png`、`prod-focus-requirement-1440.png`、`prod-focus-session-1440.png`、`prod-focus-overlap-1440/1100.png`、`prod-session-title-states-1440.png`、`prod-stress-rest-1440.png`、`prod-stress-focus-1440/1100.png`。

复跑方式（只读、不连 Host、不写 live）：

```bash
cd packages/dsh-commander
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules \
  node tests/client/harness/board-a2-shot.mjs lib/client.js /tmp/a2-html
node tools/dev/board-a2-prod-shot.mjs --html /tmp/a2-html/focus-overlap.html \
  --out <png> --width 1440 --height 900
```
