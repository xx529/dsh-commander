# dsh-commander v0.5.45 — 任务卡详细 / 紧凑统一

## 优化（按已确认的 round2 设计稿实现）

- 紧凑 = 同一张详细卡收起正文：**顶行（workspace chip + 状态徽标）+ 标题（15/600/20，2 行 clamp）+ 指标胶囊行（时间 / 步数 / 本轮 tokens / 上下文 / 优先级 / 待验收结论徽章）**；需求、会话 / 未绑定会话、待验收轮次与结论词面板、依赖条、Timeline、受阻原因、运行活动、footer、hover 任务操作条、继续派发 composer 不再渲染。
- 删除旧紧凑专属样式（12.5/16 标题、9.5px chip、7px 内边距、5px 列间距）与 `dshc-board-card-compact-workspace` / `BoardActivityCompact` 宽度分支；紧凑与详细共享 12px 内边距 / 6px gap / 10px 圆角 / 22px chip / 容器查询（≤208 标题 14/19）。旧紧凑 51px → **101–121px @1440**（详细 198–325；37–61% 均值 51%），1024 紧凑 **118–144**（详细 215–351）。
- **密度按钮统一锚点**：从详细页脚 hover 操作条 / 紧凑右上浮钮 → 统一放到标题行右端（`.dshc-board-card-head` 内 absolute `top:-3px; right:0`，26×26，圆角 6；外框 **right 13 / top 38 @1440**）。同一个 DOM 节点，详细⇄紧凑逐卡 bbox 完全一致（Δ=0）；1024 顶行换行时 top 38→64，两密度逐卡相同；`aria-expanded` 随密度翻转，焦点保留；hover / focus 显现，`@media (hover:none)` 常显。
- **状态徽标对齐修复**：撤销顶行按钮槽位（`padding-right` 归零）；未读 / 待报 / 待确认 / 排队中徽标右缘恢复无按钮基线 **13px**（v1 曾 37px），与密度按钮右缘共享同一条 13px 对齐线。
- 设计已接受的槽位代价：标题区 −30px（1440 226→196、1024 143→113），1440 仅 t-review-2 多折一行 245→265；1024 下部分 2 行标题多截断几个字。
- 未改 Host / 数据模型；保留 v0.5.44 的计时胶囊占位固定宽逻辑与既有轮次标签 / token 合计 / 上下文 / 优先级 / 悬停浮层 / 待验收轮次与验收结论。

## 验证

- typecheck PASS；全量单测/集成/client **1442/1442 PASS**；build / verify-bundle PASS。
- 全量 client harness **45 脚本 / 42 份汇总 / 2376 checks / 0 FAIL**；新增 `board-density-unified.mjs`（Chrome 几何）**30/30**；`board-density.mjs` 45/45。
- before/after 生产构建截图与几何（1440/1024、明暗、164/208/252 窄卡、无溢出/裁剪/重叠）：`docs/validation/task-card-density-unification-2026-12-30/`。

## 部署

- 仅 Client 改动：安装 v0.5.45 后**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（不自动重启）。
- 资产：`dsh-commander-0.5.45-release.tgz`、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
