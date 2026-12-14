# 任务卡复制引用、`@` 任务引用与明细弹框关闭优先 · 实现与验证

- 日期：2026-12-15
- 范围：**仅 dsh-commander Client 半**（未改 Host / HTTP 路由 / 存储 / SSE / DSH 宿主 / 其它插件）
- 基础版本：仓库 HEAD `6c4449a`（v0.4.1 已发版安装）；`prototype/project-dimension/` 为既有未跟踪目录，未触碰
- 改动文件：`BoardPage.tsx`、`board.ts`、`index.tsx`、`locales.ts`、`styles.ts`、`task-mention.ts`（新增），以及对应测试/harness 文档

## 1. 行为

### 1.1 看板任务卡标题点击复制

- 卡片标题由展示文本改为同样式按钮，点击后复制 `任务标题 + 空格 + 任务 id`（如 `实现足球实验调优平台P0 task_mxnh68rd26e58e`）。
- 复制后底部 toast 短暂显示「已复制」（1.6 秒），失败显示「复制失败」。
- 标题点击 `stopPropagation`，不打开任务明细；卡片其他区域仍按现有交互打开明细。
- 复用现有 `copyMaterialText`（`navigator.clipboard.writeText` + textarea 回退）与共享 `taskReferenceText` 纯函数。

### 1.2 对话输入框 `@` 引用看板任务

- 复用 DSH 官方输入触发管线 `ctx.inputTriggers`（与已有 `@` 工作区来源同一集成方式，晚激活软依赖，不进入 bundle boot `inject` 图，无需改宿主）。
- 新增 `@` 来源 `commander-tasks`（order `-9`，位于工作区来源 `-10` 之后、原生文件/会话组之前）：
  - 仅当前会话为绑定的指挥官会话时有候选；普通会话返回空，不影响原生 `@` 菜单；
  - 候选为当前看板活跃任务（`boardVisibleTasks`，排除 `archived` / `cancelled` / 未知状态，即不含回收站）；
  - 行展示任务标题 + 任务 id；按 `@` 后输入对标题或 id 做大小写不敏感过滤；
  - 选中返回 `{ text: '任务标题 任务id ' }` 纯文本，由 DSH 管线替换 `@query` 区间并落到光标处；
  - 空看板/加载中显示说明行，不写成消息内容；
  - 新增中英文 key：`at.tasksSection`、`at.tasksLoading`、`at.tasksEmpty`、`at.tasksEmptyHint`、`board.card.titleCopyHint`。

### 1.3 明细弹框关闭优先

- `BoardPage` 增加 `drawerRequestRef` 请求序号：打开/刷新明细时递增并捕获，关闭或切任务时递增。
- 加载回调返回时序号不一致则丢弃结果，不再 `setDrawer`；关闭后未完成请求不会重新打开弹框。
- 再次主动点击卡片才发起新请求并打开；X / Esc / 遮罩 / 归档 / 取消均走同一 `closeDrawer` 失效逻辑。

## 2. 验证结果（2026-12-15）

| 项目 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| 全量单测/集成 | `pnpm --filter dsh-commander test` | **1170/1170 PASS**（新增 `task-mention.test.ts` 12 条） |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| 产物包裹校验 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，11 项检查全过 |
| 新 harness | `board-task-reference.mjs` | **11/11 PASS**（标题复制/反馈/不弹明细；加载中 Esc 关闭后不重弹；再次点击重开） |
| `@` 来源 harness | `workspace-mention.mjs` | **26/26 PASS**（bundle 注册工作区+任务两个 `@` 来源；任务仅活跃看板、过滤、选中插入） |
| Client harness 全量 | `run-harness.mjs` | 除 2 个既有基线失败外全部 PASS；新增/相关用例全绿（`board-density 43/43`、`board-drawer-input 14/14`、`board-panel 110/110` 等） |

既有基线失败（与本批无关，见 `docs/validation/board-read-sync-2026-12-14/REPORT.md`）：
- `interact.mjs` 269/270：夹具缺 workspaceId；
- `counts.mjs`：jsdom 无 `backdropFilter` 导致脚本自身 TypeError。

构建产物 SHA-256：

```text
3d3f2009a00c07a6fda2784c1ad56b85397595aa82d20f4da39a3604e002e12a  packages/dsh-commander/lib/client.js
8aece1fcd58d84c7ead68f90be2738970bd61d83d4dc94a8c8507af567c7e61a  packages/dsh-commander/lib/host/index.js
5075d68a0eacc82fa78631369deaae039a43ee1afd4cd7d48e3ec6dc3dfb6c57  packages/dsh-commander/lib/window.js
```

## 3. 自测步骤

### 自动化

```bash
cd /Users/lzx/Documents/GitHub/dsh-commander
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-task-reference.mjs
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/workspace-mention.mjs
```

### 手测（安装新构建后；Host 未改，只需让安装副本的 client 产物生效并硬刷新/按用户时机安装）

1. 看板任务卡：点击标题 → 粘贴应为 `任务标题 任务id`，页面短暂提示「已复制」，且不打开任务明细；点击卡片其他区域仍打开明细。
2. 指挥官会话输入框：输入 `@` → 出现「看板任务」组，列出当前看板任务标题；继续输入标题或 id 片段可过滤；回车/点击选中后输入框插入 `任务标题 任务id `，光标在末尾；回收站任务不出现；普通会话只保留原生 `@` 菜单。
3. 明细弹框：断网/限速或通过 DevTools 延迟 `GET /commander/tasks/:id`（或快速在加载中操作）打开明细 → 加载态按 Esc 关闭 → 等请求返回，弹框保持关闭；再次点击卡片才重新打开并展示详情。
4. 既有交互抽查：卡片点击打开明细、筛选、依赖连线、快速验收/取消/归档不回归。
