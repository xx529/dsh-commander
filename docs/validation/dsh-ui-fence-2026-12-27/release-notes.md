## v0.5.21 — 指挥官聊天框渲染 `dsh-ui` 围栏

基于 v0.5.20 发布。仅 `packages/dsh-commander` Client 侧渲染改动，未改 DSH 宿主核心 / Host 逻辑 / 状态机 / 路由。

### 根因

指挥官的两个聊天渲染面都不经过 DSH ChatView 的 `conversation.chat.markdown.fence` HOC 槽位（dsh-genui 挂在那里）：

- DSH 页内浮层：`Overlay.tsx` 直接用 primitives 的 `MarkdownText`，没传 `renderCode` → `MarkdownFenceSeat` 走 `FenceCodeBlock`，`dsh-ui` 围栏成普通代码块；
- 原生壳窗口：`WindowMarkdown` 的 FENCE 分支把所有语言都吐成 `<pre data-lang>`，整段 JSON 原文可见。

### 改动

- 新增零依赖 dsh-ui 解析/校验/渲染器（`dsh-ui-spec.ts` / `dsh-ui.tsx` / `dsh-ui-styles.ts`）：`callout / table / keyvalue / steps / list / card / stat / badge / progress / chart`，另含 `text / row / col / grid / divider / hero`。
- 页内浮层与会话预览：新增 `CommanderMarkdown`，通过 primitives 的 `MarkdownDelegateProvider.renderCode` 接 dsh-ui；非 dsh-ui 保持 `FenceCodeBlock`，math 保持 `FenceMathBlock`；旧宿主缺 provider 时退回普通 `MarkdownText`。
- 原生壳窗口：`WindowMarkdown` 识别 `dsh-ui` 围栏 → 组件；三处调用传 `locale`。
- 健壮性：非法 JSON / 未知 type / 未闭合 / 超长（>64KB）/ 嵌套过深 / 节点过多 / 字段缺失 / 渲染异常 → 原文代码块 + 可读提示；每条围栏独立 ErrorBoundary，一条坏围栏不影响整条消息。
- **未新增任何依赖**：没有引入 `@changfenhuang/dsh-genui@0.22.0`（其 `./client` 依赖 ChatView HOC 槽位/DOM observer；`./embed` 会引入 ~1.39MB bundle 与 echarts/mermaid/three 资产，违背两半零运行时依赖）。

### 验证

- typecheck PASS；全量 **1309/1309**（新增 10 条解析校验单测）；build / build:native PASS；verify-bundle `ok=true`。
- 全量 client/window harness 37 脚本 PASS，新增 `dsh-ui.mjs` **28/28**、`dsh-ui-overlay.mjs` **11/11**。
- 真实原生壳窗口截图（callout+table+list、非法 JSON 降级）+ Chrome 420px 面板页截图（全组件 / 回归）；见 `docs/validation/dsh-ui-fence-2026-12-27/`。

### 生效方式

- **DSH 页内浮层**：仅 Client bundle 改动，安装 v0.5.21 后 **⌘R 硬刷新**即可（无需重启）。
- **原生壳窗口**：Host 在启动时 `createWindowPage()` 缓存 `lib/window.js`，需用户 **⌘Q 完全退出并重开 DSH** 才加载新窗口 bundle。
- 未自动重启；安装返回 `restart-required` 时只提示用户选择时机。
