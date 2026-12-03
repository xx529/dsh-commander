# 看板界面优化验收（2026-12-03，task_mx79mro2ff2a89）

## 范围

只改 Client 半：看板卡片、顶部筛选条、工作区 chip、能力 badge 与对应样式/文案/测试。
不改 Host、任务状态机、六列计数语义、接口契约，也不动回收站等其它页面。

## 改动

1. **轮次去高亮**：卡片「第 n 轮」去掉品牌色底与 `data-current` 高亮，改为弱化的灰色普通文本（`BoardPage.tsx`、`styles.ts`）。抽屉里的轮次 chip 保持原有中性样式。
2. **顶部可叠加筛选**（`BoardPage.tsx` + `board.ts`）：
   - 优先级、工作区、时间三个维度，多条件 AND 组合；
   - 时间支持「创建/更新时间」字段，范围含今天、近 7 天、近 30 天与自定义起止日期（本地自然日、首尾包含）；
   - 「清空筛选」一键恢复；筛选后六列卡片、列计数、看板 tab 计数、空态文案与依赖连线同步；
   - 纯展示状态，不写任务、不改状态；筛选计算使用 `useMemo`，只在快照或筛选条件变化时重算。
3. **工作区彩色 chip**（`WorkspaceChip` + `board-colors.ts` + `styles.ts`）：
   - 12 色色板；按 `workspaceId` 排序后先用 FNV-1a 哈希取首选槽位，冲突顺延到下一个未用槽位；
   - 浅色/深色主题各一套可读的前后景与描边；长名称省略号截断，完整名称放 `title`；
   - 卡片、详情抽屉使用同一份 `assignWorkspaceTones` 结果。
4. **运行中能力 badge**：卡片能力展示抽成 `boardCapabilityBadge`，不再区分列；`running` 与 `review` 共用 `task.capability` 的 enabled/total，缺失或 `none` 时隐藏，降级仍显式可见。
5. **测试**：新增 22 个纯函数/样式断言，壳内 board harness 增加轮次、能力、chip、筛选叠加与清空等 14 项断言。
6. **第 2 轮：卡片元信息排版**（2026-12-03 用户反馈「工作区和优先级都是 chip 中间隔着文本第几轮」）：
   - 工作区 chip 与优先级 chip 收进 `.dshc-board-card-chip-group`，`nowrap` 相邻排列，统一 `18px` 高、`0 6px` 内边距、`10px` 字号和居中基线；
   - 轮次移出 chip 组，与「下游 N」一起放到行尾 `.dshc-board-card-meta-tail`，灰色小字，不再插在两个 chip 中间；
   - 窄列时 chip 组整体保留、workspace 名称省略号让位，轮次/下游整组换到下一行；
   - 详情抽屉同构：工作区 chip + 优先级选择器进 `.dshc-d-chip-group`，轮次改为组外的 `.dshc-d-round-note` 灰色小字；「当前工作区」标记移到组内末位。
7. **第 3 轮：工作区颜色区分修复**（2026-12-03 用户截图反馈 `dsh-commander` / `dsh-quick-action` / `Research` 三个 chip 同为绿色）：
   - 根因：三个 `workspaceId` 的 FNV-1a 哈希 `% 8` 都等于 `5`，8 色板直接取模导致同色；
   - 修复：扩到 12 色；`assignWorkspaceTones` 先按 id 稳定排序，再按哈希首选 + 冲突顺延，保证当前看板内不同工作区不共用一色；
   - 同一组工作区刷新/重开结果不变（顺序、重复 id、空 id 均不影响）；卡片与详情抽屉共用同一份 tone 映射。

## 验证

```bash
pnpm --filter dsh-commander typecheck          # 通过
pnpm --filter dsh-commander test               # 733 pass / 0 fail
pnpm --filter dsh-commander build              # Host + Client + Window 通过
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
# [harness] PASS（board-panel 39/39，其中筛选/chip/能力/轮次/元信息分组断言全部通过）
```

截图来自隔离的静态预览页（`lib/window.js` + 假 Host 数据，不触碰 live 数据）：

![看板默认态](board-default.png)

![优先级 × 工作区叠加筛选](board-filtered.png)

![窄列：chip 组不散，轮次整组换行](board-narrow.png)

![详情抽屉：工作区/优先级成组，轮次为组外小字](board-drawer.png)

第 3 轮工作区配色（dsh-commander / dsh-quick-action / Research 三色不同）：

![工作区配色浅色](workspace-colors-light.png)

![工作区配色深色](workspace-colors-dark.png)

![详情抽屉使用同一 tone](workspace-colors-drawer.png)

## 发布与安装

- 改动全部落在已有 Client 文件（未新增 Host 文件、未改 `inject`/`dsh.client`），因此**不需要重装后的 Host 重启**；但 live 安装包是快照，需重新构建并发布/替换 `lib/client.js` 与 `lib/window.js` 后硬刷新页面。
- 本次未改版本号、未发布 Release；如需上 live，按仓库发布流程升版本、构建 Release tarball 后由用户手动安装与刷新。
