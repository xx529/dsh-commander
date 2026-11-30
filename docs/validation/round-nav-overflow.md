# 任务详情「轮次导航」多轮挤压修复（2026-11-30）

> 触发：用户截图反馈——任务详情抽屉在第 9 轮时，「第 1 轮 … 第 9 轮」每个 tab 被压成「第 1 / 轮 / ds…」三行，最后一个 tab 还被顶出面板右边。
> 性质：纯 Client 展示层改动（CSS + 导航 DOM），无 Host/状态机/路由/数据变化。
> 版本：包版本 **0.2.6**，tag `v0.2.6`。

## 结论

- 不是数据问题：`buildTaskRounds()` 正常产出 9 个轮次，截图里的 `ds…` 是本轮目标（工作区 · 新建会话）被省略号截断。
- 根因是**布局分配方式**：`.dshc-d-rounds` 是一行 flex，`.dshc-d-round-tab { flex: 1; min-width: 0 }` 让所有轮次平分宽度。抽屉内容宽 484px，9 轮要减去 8×8px 间距 → 每个 tab 只有 **47px**；`第 9 轮` 的最小内容宽度 25px 放不下 → 中文逐字折行（3 行），副标题只剩 `ds…`；轮数继续增加时（20 轮 → 每个 **22px**）更会撑出容器：最后一个 tab 的右边缘超出导航 108px、被面板裁掉。**加 `nowrap` 只会让内容溢出，不解决问题**——平分宽度本身在轮数多时就没有可读空间。
- 修复：把「卡片并列」换成**编号轨道**——`轮次` 标签 + 一行只带编号的胶囊（`flex: none; white-space: nowrap`）+ 右侧 `共 N 轮`。轮数再多也只是轨道内部横向滚动，不再压缩内容；当前轮胶囊额外标「当前」并用品牌色描边。轨道默认滚到最右（当前轮一侧），`data-overflow` 驱动两侧渐隐，提示左侧还有更早的轮次。
- 信息取舍：胶囊不再重复「目标工作区 · 新建会话」副标题（那本来是每个轮次 section 头的内容，且 47px 下只能显示 `ds…`）。目标仍在**轮次 section 头**完整显示，并写进胶囊的 `title` / `aria-label`（`第 N 轮 · <工作区> · <模式>`），键盘与悬停都能读到。
- 回归护栏：
  - `tests/client/board-styles.test.ts` 新增 `round navigator never squeezes round chips`：锁住胶囊 `flex: none` + `nowrap`、轨道 `overflow-x: auto` 且可收缩、`data-overflow='both'` 有渐隐、旧副标题类不再存在。该用例在修复前的 CSS 上失败（`flex: 1`），修复后通过。
  - `tests/client/harness/interact.mjs` 新增九轮任务 fixture 与 5 条断言（每轮一枚胶囊、编号正确、只有当前轮带「当前」与 `aria-current`、`title` 带工作区、显示总轮数），走的是构建产物 `lib/client.js` 的真实渲染。

## 证据

### 1. 真实布局量测（Chromium，`file://` + 完整 `STYLES`，抽屉内容宽 484px）

量测方式：`getBoundingClientRect()` 取 tab/胶囊与 `第 N 轮` 标签的宽高；轨道溢出取 `scrollWidth - clientWidth`。修复前后的页面只差 `styles.ts` 里轮次导航那几条规则和导航 DOM。

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 9 轮（抽屉 520px） | tab **47×82px**；`第 N 轮` 标签 **25×32px（3 行）**；副标题宽 25px（只剩 `ds…`） | 胶囊 **27×26px**（当前轮 53×26）；轨道 331px，无溢出；导航高 **30px** |
| 20 轮（抽屉 520px） | tab **22×82px**；标签 12×48px（逐字竖排）；整行溢出，最后一个 tab 超出导航 **108px** | 轨道视口 408px / 内容 765px，初始 `scrollLeft=357`（贴最右），当前轮完整可见，`data-overflow='start'` |
| 9 轮（窗口 360px，原生壳窄窗） | — | 轨道视口 254px / 内容 331px，滚到最右，当前轮完整可见 |

截图（`notes/`）：

- 修复前（9 轮）：`notes/round-nav-before.png`
- 修复后（9 轮）：`notes/round-nav-after-9.png`
- 修复后（20 轮，贴当前轮）：`notes/round-nav-after-20.png`
- 修复后（9 轮 / 360px 窄窗）：`notes/round-nav-after-9-narrow.png`

### 2. 单测、构建与 harness

```
pnpm --filter dsh-commander typecheck   # PASS
pnpm --filter dsh-commander test        # 525/525 pass（含新增 1 条样式护栏）
pnpm --filter dsh-commander build       # PASS
node packages/dsh-commander/tests/client/harness/run-harness.mjs
# smoke 52/52、interact 203/203（含九轮导航 5 条）、bubble 6/6、quick 8/8 → PASS
```

### 3. 改动的文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx` | 轮次导航改为「标签 + 编号轨道 + 总数」；新增轨道 ref 与 `railOverflow` 状态（默认滚到当前轮、`scroll`/`ResizeObserver` 同步渐隐） |
| `packages/dsh-commander/src/client/styles.ts` | `.dshc-d-rounds(-label/-track/-total)`、`.dshc-d-round-tab` 重写；删除 `.dshc-d-round-tab-line/-sub` |
| `packages/dsh-commander/src/client/locales.ts` | 新增 `board.drawer.roundsTotal`（`共 {count} 轮` / `{count} rounds`），zh/en 同改 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 新增样式护栏 |
| `packages/dsh-commander/tests/client/harness/interact.mjs` | 九轮 fixture + 5 条渲染断言 |

## 边界

- jsdom 没有真实布局，所以「挤压/溢出」这类问题只能靠 Chromium 量测；本次量测页用的是**构建同源的 `STYLES` 字符串 + 与组件一致的导航 DOM**，不是 live 页面。live 上的真机走查仍需要用户在重装后完成。
- 默认贴最右意味着 20+ 轮时初始看不到第 1 轮；左侧渐隐 + `共 N 轮` 提供「左边还有」的提示，横向滚动/Trackpad 可回到最早轮次。
- 部署：**Client-only**，重装插件后硬刷新页面生效（live 是快照式安装，只刷新不重装仍是旧 client）。
