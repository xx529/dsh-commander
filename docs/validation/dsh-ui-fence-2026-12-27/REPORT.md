# dsh-commander 聊天框适配 dsh-ui 围栏（v0.5.21 · 2026-12-27 · 第 3 轮）

> 范围：仅 `packages/dsh-commander` 的 **Client 侧渲染** + 测试/工具/文档；未改 DSH 宿主核心，未改 Host 逻辑、状态机、权限、路由契约、DDL。
> 版本：`0.5.20 → 0.5.21`。
> 证据目录：`docs/validation/dsh-ui-fence-2026-12-27/evidence/`。

## 0. 一句话结论

指挥官的两个聊天渲染面都不经过 DSH ChatView 的 `conversation.chat.markdown.fence` HOC 槽位（dsh-genui 挂在那个槽位上），所以 ```` ```dsh-ui ```` 围栏只被当成普通代码块/纯文本吐出。本轮在 commander 内做了零依赖的 dsh-ui 最小渲染器，并接入两个渲染面：原生壳窗口真实截图已显示 callout + table + list 组件，非法 JSON 降级为「原文代码块 + 可读提示」；普通 Markdown / js 代码块 / math 围栏回归通过。

## 1. 现象根因（实读确认）

| 渲染面 | 链路 | 为什么 dsh-ui 变纯文本 |
|---|---|---|
| **DSH 页内浮层**（`shell.overlay` 的指挥官聊天面板） | `Overlay.tsx` `MessageRow` → `src/client/markdown.ts` 直接 re-export primitives 的 `MarkdownText` → `<MarkdownText text labels />` | `MarkdownText` 的 `MarkdownFenceSeat` 只在 `MarkdownDelegateProvider.renderCode` 存在时把围栏交给自定义渲染器，否则走 `FenceCodeBlock`。Overlay 没传 `renderCode`，也没有 ChatView 的 `conversation.chat.markdown.fence` HOC 槽位（该槽位只在 ChatView 流内生效），所以 `dsh-ui` 围栏按普通代码块（语言标签 `dsh-ui` + JSON 原文）渲染。 |
| **原生壳聊天窗口**（`dsh-commander-shell` 的「对话」面板） | `WindowApp.tsx` → `WindowMarkdown`（零依赖自研 Markdown，壳内没有 DSH module loader / primitives） | `window-markdown.tsx` 的 `FENCE` 分支只收集语言与正文，一律输出 `<pre class="dshcn-md-pre" data-lang="...">`。它根本不认识 `dsh-ui`，整段 JSON 原文直接可见。 |
| **会话预览 fallback**（同属页内） | `SessionPreview.tsx` fallback 的 assistant 消息也用 `MarkdownText` | 同页内浮层。 |

结论：**不是 Host 过滤/截断**，也不是能力面板导致；Host 把 assistant 文本原样送到 Client，问题出在 Client 的两个 Markdown 渲染入口没有 dsh-ui 围栏渲染器。

补充（DSH 0.3.0-rc.5，从 `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar` 实读）：`dsh-client-ui-primitives` 的 `client.js` 导出 `MarkdownDelegateProvider` / `FenceCodeBlock` / `FenceMathBlock` / `MarkdownText`；`MarkdownFenceSeat` 的源码逻辑是 `const { renderCode } = useMarkdownDelegate(); if (renderCode !== undefined) return renderCode({ lang, code, streaming, meta }); if (!streaming && lang === 'math') return FenceMathBlock; return FenceCodeBlock`。这确认了可用的挂载点与需要保留的 math 默认行为。

## 2. 选型：复用 dsh-genui 还是自实现

**选型：自实现最小渲染器（方案 b），但复用宿主 primitives 的 `MarkdownDelegateProvider.renderCode` 作为页内浮层的挂载点。** 不新增任何运行时/构建依赖。

不直接复用 `@changfenhuang/dsh-genui@0.22.0`（本机 desktop profile 已装）的原因：

1. `./client` 是 **Cordis 客户端插件入口**：它注册 `conversation.chat.markdown.fence` HOC 槽位（仅 ChatView 流）并用 MutationObserver 扫 DSH 会话 DOM。原生壳 WKWebView 既没有 DSH module loader，也没有 Cordis；页内浮层也不在 ChatView 流内。
2. `./embed`（`GenuiBlock` 等）是给外部打包器用的入口，但会引入 `@changfenhuang/dsh-genui@0.22.0`（来源 npm registry；本机 profile 也是 0.22.0）。其 `lib/client.js` 约 **1.39 MB**，还带 echarts / mermaid / three 等动态资源与 `setGenuiAssetBase` 资产基址；commander 两半是**零运行时依赖**（Client 只用 Web 壳 seed 模块），Release tarball 也只带 `lib/` 等，若复用需要把 genui 与资产一起打包并维护资产路由——体积和风险都不划算。
3. 任务要求的最小展示组件集用零依赖 React 即可覆盖（本轮已覆盖 10 种必需组件 + 常用容器），解析/校验/降级行为完全可控。

因此：**没有新增依赖，没有假设宿主提供 genui**；只依赖 DSH 0.3.0-rc.5 已导出的 primitives API（旧宿主缺 `MarkdownDelegateProvider`/`FenceCodeBlock` 时 `CommanderMarkdown` 自动退回普通 `MarkdownText`，不抛错）。

## 3. 改动清单

### 新增
- `packages/dsh-commander/src/client/dsh-ui-spec.ts` — dsh-ui 围栏 JSON 解析/校验（纯函数，可被 node:test 直接导入）。上限：正文 64KB、300 节点、12 层嵌套、表格 200 行、图表 120 点。
- `packages/dsh-commander/src/client/dsh-ui.tsx` — 组件渲染器 + 每条围栏独立的 `ErrorBoundary` + 降级提示。
- `packages/dsh-commander/src/client/dsh-ui-styles.ts` — 共享样式（只使用 `--dsw-alias-*` 主题 token，明暗主题跟随）。
- `packages/dsh-commander/src/client/commander-markdown.tsx` — `CommanderMarkdown`：用 `MarkdownDelegateProvider.renderCode` 接 dsh-ui；非 dsh-ui 保持 `FenceCodeBlock`；math 保持 `FenceMathBlock`；旧宿主无 provider 时退回普通 `MarkdownText`。
- `packages/dsh-commander/tests/client/dsh-ui-spec.test.ts` — 10 条解析/校验单测。
- `packages/dsh-commander/tests/client/harness/dsh-ui.mjs` — 真实 `lib/window.js` + jsdom 的窗口聊天 harness（28 条断言）。
- `packages/dsh-commander/tests/client/harness/dsh-ui-overlay.mjs` — 真实 `lib/client.js` + 忠实复刻 `MarkdownFenceSeat` 契约的 primitives 替身（11 条断言）。
- `tools/dev/dsh-ui-shot.mjs` — 真实 `createWindowPage()` + 真实 `lib/window.js` + 无头 Chrome 截图（420px 宽）。
- `tools/dev/dsh-ui-native-shot.mjs` — 真实 `dsh-commander-shell` 窗口截图（`screencapture -l <windowID>`，只截本测试进程窗口）。

### 修改
- `src/client/window-markdown.tsx` — 识别 `dsh-ui`（大小写不敏感）围栏 → `DshUiFence`；未闭合围栏显式传 `closed=false`；其它语言保持原 `<pre>`。
- `src/client/WindowApp.tsx` — 三处 `WindowMarkdown` 传 `locale`（对话面板 + 会话只读窗口），降级提示跟随中英文。
- `src/client/Overlay.tsx` — assistant 消息气泡 + 注入的系统汇报卡改用 `CommanderMarkdown`。
- `src/client/SessionPreview.tsx` — 会话预览 fallback 的 assistant 消息改用 `CommanderMarkdown`。
- `src/client/primitives.d.ts` — 声明 `MarkdownDelegateProvider` / `MarkdownFenceInfo` / `FenceCodeBlock` / `FenceMathBlock`。
- `src/client/locales.ts` — 新增 7 条 `genui.degraded.*` 文案（zh/en 同步）。
- `src/client/styles.ts`、`src/client/window-styles.ts` — 注入 `DSH_UI_STYLES`。
- `tests/client/locales.test.ts` — `KEY_PREFIXES` 增加 `genui.`，漏键会挂。
- `tests/client/harness/run-harness.mjs` — 纳入两个新 harness。
- `packages/dsh-commander/package.json` — 0.5.20 → **0.5.21**（仅 version）。
- `CHANGELOG.md` — 0.5.21 条目。

## 4. 组件支持与降级

| 支持类型 | 说明 |
|---|---|
| `callout` | tone info/success/warning/error，title + content |
| `table` | columns / rows / types（num/delta/badge 的轻量处理） |
| `keyvalue` | pairs 两列定义表 |
| `steps` | current 高亮（done/current/todo） |
| `list` | string 与 `{title,desc}`；嵌套节点递归 |
| `card` | title/eyebrow/tone + items |
| `stat` | label/value/delta/spark（微趋势线） |
| `badge` | label + tone |
| `progress` | bar/ring、label、valueLabel、target |
| `chart` | bars（含 horizontal）、line（含多 series）、donut |
| 额外 | `text` / `row` / `col` / `grid` / `divider` / `hero` |

降级（**一律原文代码块 + 可读提示**，不白屏、不抛错）：

| 情况 | 行为 |
|---|---|
| 非法 JSON | 原文 `<pre>` + `dsh-ui JSON 解析失败：{detail}；已按原文显示` |
| 未知组件 type | 原文 + `不支持的 dsh-ui 组件类型：{type}；已按原文显示`（含嵌套节点） |
| 围栏未闭合 | 原文 + `dsh-ui 围栏未闭合，已按原文显示` |
| 超长（>64KB） | 原文 + `dsh-ui 内容过长（上限 65536 字符）…` |
| 嵌套过深 / 节点过多 / 字段缺失 | 原文 + 对应可读提示 |
| 渲染期异常 | 每条围栏独立 ErrorBoundary → 原文 + `dsh-ui 组件渲染出错，已回退为原文` |

一条坏围栏不影响同一消息的其它 Markdown 内容；普通代码块、表格、链接、图片、math 围栏保持原样。

## 5. 验证（全部为最终构建产物）

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量测试（unit + integration + client） | **1309/1309 PASS**（上版 1299 + 新增 10） | `evidence/test.log` |
| build（host + client + window） | PASS | `evidence/build.log` |
| build:native | PASS（native 源码未改，产物 SHA 不变） | `evidence/build-native.log` |
| verify-bundle | `ok=true, failed=[]`（client.js 1,276,778 B） | `evidence/verify-bundle.json` |
| 全量 client/window harness | 37 个脚本全 PASS（含 `dsh-ui.mjs` **28/28**、`dsh-ui-overlay.mjs` **11/11**） | `evidence/harness.log` |
| 真实原生壳窗口截图 | callout + table + list；非法 JSON 降级 | `evidence/dsh-ui-native-components.png`、`evidence/dsh-ui-native-degraded.png` |
| Chrome 420px 面板页截图（真实 window bundle） | 全部组件 / 更多组件 / 降级 / Markdown 回归 | `evidence/dsh-ui-{components,more,degraded,regression}.png` + `dsh-ui-shot-report.json` |

产物 SHA（`evidence/built-sha256.txt`）：

- `lib/client.js` — `735d1d510e55de3eb0230aee857b6e794632aaa3af358bf8e3a6eb4e0761e185`（1,276,778 B）
- `lib/window.js` — `04e42d972b8eb001fe5066c31e2679a26f33f3875b8acb1cbecf7fbcea0d0aaf`（1,165,908 B）
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B，与 v0.5.20 相同）

### 截图说明

- `dsh-ui-native-components.png` / `dsh-ui-native-degraded.png`：**真实 `dsh-commander-shell` 原生窗口**（假 Host 数据面 + 真实 `createWindowPage()` + 真实 `lib/window.js`），通过 `screencapture -x -o -l <windowID>` 只截该测试进程的窗口；`dsh-ui-native-degraded.png` 显示非法 JSON 的原文 + 提示。
- Chrome 截图同样不是手绘 mock：使用 Host 的 `createWindowPage()` 生成的页面 + 真实 `lib/window.js`，在 420px 宽视口下由无头 Chrome 渲染后截取。`dsh-ui-more.png` 覆盖 keyvalue/steps/card/stat/badge/progress/chart（bars/line/donut）。
- `dsh-ui-regression.png` 显示普通标题、加粗、行内代码、链接、GFM 表格、data-URL 图片、`js` 代码块。

### 新增测试为什么能在旧实现上失败

- `dsh-ui-spec.test.ts`：旧实现没有 `dsh-ui-spec.ts` 模块，且渲染层不认识 dsh-ui 围栏。
- `dsh-ui.mjs`：旧 `WindowMarkdown` 对 dsh-ui 围栏只输出 `<pre data-lang="dsh-ui">`，`.dshui-block` 数量为 0，所有组件断言失败。
- `dsh-ui-overlay.mjs`：旧 `Overlay` 的 `MarkdownText` 不带 `renderCode`，dsh-ui 围栏只会渲染成 `FenceCodeBlock` 原文，`.dshui-block` 断言失败。

## 6. 回归

- 普通 Markdown：`dsh-ui.mjs` 断言标题、GFM 表格、链接、图片、`js` 代码块仍按原样渲染；`dsh-ui-overlay.mjs` 断言普通 prose 与 `js` 围栏走 `FenceCodeBlock`。
- `math` 围栏：`dsh-ui-overlay.mjs` 断言仍走 `FenceMathBlock`（没有被 renderCode 拦截掉宿主默认行为）。
- 全量 37 个既有 harness 脚本 + 1309 条单测/集成测试通过，未改动的渲染路径无回归。
- `dsh-ui` 以外的围栏语言不进入组件渲染（`js` 断言）。

## 7. 发布与安装

- **版本**：`0.5.20 → 0.5.21`；发布前 `git fetch origin` 对齐 `origin/master` = `9132d44`（v0.5.20），无并行改动。
- **实现提交**：`580df9a46d5b155847a4c55e7fc55d24157d3559`；**annotated tag** `v0.5.21`（tag object `ff865e02ad71bc54605de724a402a12b843303b2` → `580df9a…`，`git cat-file -t` = `tag`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.21>（`gh release view v0.5.21` 读回 `evidence/gh-release-view.json`）。
- **Release 资产**（下载回读 SHA 与本地一致，`evidence/assets-sha256.txt` / `assets-download-sha256.txt`）：
  - `dsh-commander-0.5.21-release.tgz` — SHA256 `3d4b5e3aadf881f8b4faebd7faab58b3a35c7451b0141b84710c5c129a37abb9`（3,298,464 B）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **tarball 校验**：解包后 `package.json` version=0.5.21、**无 `scripts.prepare`**、`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`；tarball 内 `lib/client.js` `735d1d51…` / `lib/window.js` `04e42d97…` / native shell `ad975b38…` 与仓库构建（`built-sha256.txt`）逐项一致。
- **安装 desktop profile**：先备份旧包（0.5.20）到 `/tmp/dsh-commander-before-release-v0.5.21/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`applied`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.21/dsh-commander-0.5.21-release.tgz` → **version 0.5.21，application `restart-required`，warnings []**（`nextStep` 提示重启 DSH；未自动重启）。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.21`、`prepare` 缺失、profile 依赖指向 v0.5.21 release tarball；安装后的 `lib/client.js` / `lib/window.js` / native shell SHA 与仓库构建及 Release 逐项一致。`lib/host/index.js` 仅随包更新（Host 源码未改）。

## 8. 生效方式（实读确认）

- **DSH 页内浮层（页面上指挥官面板）**：只改 Client bundle（`lib/client.js` 与内联样式）。安装 v0.5.21 后 **⌘R 硬刷新**即可加载新 `client.js`，不需要重启 DSH；不需要动 Host 或 `inject`。
- **原生壳窗口（`dsh-commander-shell` 的对话面板）**：Host 在 `apply` 时 `createWindowPage()`（`src/host/index.ts:723`），其 `bundle ??= readBundle()` 会缓存 `lib/window.js`（`src/host/native/window-page.ts`）；正在运行的 Host 与已加载的壳窗口不会自动重读。因此原生壳聊天框需用户 **⌘Q 完全退出并重开 DSH**，让 Host 重新加载 v0.5.21 的 `lib/window.js` 与壳窗口页面后才生效。
- **未自动重启**：本轮未调用 osascript、未杀 DSH 进程、未创建定时/重启任务；安装返回 `restart-required` 时只提示用户。

## 9. 能力面板 / 能力注入

本轮现象与能力面板无关：根因是 Client 两个 Markdown 渲染入口不经过 ChatView 的 fence 槽位（已实读确认）。本轮未改能力注入/能力面板，隔离验证中未遇到 `capabilities` 的 `apply_failed` / `write-failed` 影响。其他卡片的能力降级问题仍由对应任务排查，本报告不下结论。

## 10. 关键词（≤16 字）

- 围栏渲染已接通（positive）
- 零依赖最小实现（positive）
- 坏围栏原文降级（neutral）
- 原生壳需重开生效（warn）
