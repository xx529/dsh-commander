# 右侧栏「任务」面板顶部空白修复（2026-12-10）

## 现象

右侧栏打开「任务看板」页签时，页签栏下方多出一条 48px 的纯背景空带，把「看板 / 回收站」头和筛选栏整体下推。主窗口看板无此问题。

现场截图（用户提供）：`/Users/lzx/.dsh/attachments/v1/objects/eb/eb6d1e65df84c0b20ea6de89a2559a552e039798b43d4f8f8da0267c78571307`

## 根因

`.dshc-board` 根容器带一条顶部让位：

```css
/* packages/dsh-commander/src/client/styles.ts:443-445 */
padding-top: var(--dsh-frame-top-clearance, 0px);
```

DSH 帧根元素**恒定**发布 `--dsh-frame-top-clearance`（macOS 48px，Windows 为标题栏高度），用途是让**主面板入口页**避开窗口顶部条（DSH 自带文档 *Window-chrome seat*，见 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`；原文：“The frame also always publishes `--dsh-frame-top-clearance` (48px) on the root element … entry pages in the main panel … pad their top by it.”）。

右侧栏页签的内容区本来就在页签标题栏（`任务看板 ×`）下方，但同样继承这个根级变量，于是白拿 48px 顶部内边距：

- 修复前实测：页签栏底 → 看板头 48px，页签栏底 → 筛选栏 101px（48 + 看板头 53）。
- 截图里约 80–90px 的空白带 = 48px 空带 + 53px 看板头（红框范围内）。

排除项：不是 sticky 表头预留、不是折叠统计条、不是 `better-sidebar` 容器 padding、不是固定高度占位 div；空白高度精确等于 CSS 变量值，且只在右侧栏出现（主面板/原生窗口没有该标记，但主面板本来就需要这 48px）。

## 改动

只改既有 client 文件，不碰组件结构、任务数据与其它样式：

| 位置 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/styles.ts:471` | 新增 `[data-commander-board-sidebar] .dshc-board { padding-top: 0; }`（属性选择器 + 类名，比基础规则更具体，稳定覆盖） |
| `packages/dsh-commander/src/client/styles.ts:444` | 给原 `padding-top` 加注释，说明它只属于主面板入口页 |
| `packages/dsh-commander/tests/client/board-styles.test.ts:598` | 新增用例：主面板必须保留 48px、侧栏覆盖必须为 0 且规则位于基础规则之后 |
| `packages/dsh-commander/tests/client/harness/board-card.mjs:156` | 新增 harness 检查：构建产物含侧栏覆盖规则 |

标记来源是 `BoardCardEntry.tsx:51` 既有的 `data-commander-board-sidebar="true"`，未新增 DOM。主面板看板（`index.tsx` 的 `main` slot）与原生窗口看板（`WindowApp` 的 `.dshcn-board-wrap`）都没有该标记，48px 让位保持不变；筛选栏 DOM、下拉、列头粘性均未触碰。

## 验证

- `pnpm --filter dsh-commander typecheck` ✅
- `pnpm --filter dsh-commander test` ✅ 964/964
- `pnpm --filter dsh-commander build:client` ✅（`lib/client.js` 已含覆盖规则）
- `node packages/dsh-commander/tests/client/harness/run-harness.mjs` ✅ 全量 PASS；`board-card.mjs` 14/14

### 几何测量

Playwright/Chromium，视口 1103×844，右侧栏内容宽 1063px，根元素 `--dsh-frame-top-clearance: 48px`，同一 DOM/CSS 只切换旧声明：

| 指标 | 修复前 | 修复后 |
|---|---|---|
| `.dshc-board` 计算 `padding-top` | 48px | **0px** |
| 页签栏底 → 看板头 | 48px | **0px** |
| 页签栏底 → 筛选栏 | 101px | **53px** |
| 看板头 → 筛选栏 | 53px | 53px（不变） |
| 主面板（无侧栏标记）`padding-top` | 48px | 48px（不变） |

### 截图

- `comparison.png`：同一右侧栏宽度下的前后对比（左修复前、右修复后）
- `before-dark.png` / `after-dark.png`：原始整屏截图（1103×844）

![修复前后对比](./comparison.png)

### 夹具说明（截图不是 live 安装包）

截图由真实 `lib/client.js` 的渲染结果生成：

1. 重新生成 `tests/artifacts/board-requirement/rest.html`（内嵌真实 `STYLES` 与看板 DOM）；
2. 把 `.dshc-board` 包进与 `BoardCardEntry` 等价的 `[data-commander-board-sidebar="true"]`、高 100% 的容器，外加 44px 页签条与 40px 左轨，模拟右侧栏；
3. 根元素设 `--dsh-frame-top-clearance: 48px`；
4. 「修复前」仅追加 `<style>.dshc-board { padding-top: var(--dsh-frame-top-clearance, 0px) !important }</style>` 恢复旧声明，其余 DOM/CSS 完全相同。

数值断言（`padding-top` / 顶部间距）来自 Chromium 计算样式，不依赖截图目测。

## 生效方式

本次只有 client 源码与测试改动，无 Host 改动、无新增 `lib/` 文件。需重新构建/安装插件包后由用户硬刷新（若安装器返回 `restart-required`，按提示由用户自行手动重启；按 AGENTS.md，Agent 不自动重启、不写 live）。

未执行：live 安装、重启、任何任务数据写入。
