# 预览生成脚本（原始工作副本，供复核 / 复跑）

这些是 2026-12-30 出图时用的脚本原样副本（当时在 `/tmp/dshc-comment-design/` 下运行）。
它们**只读**仓库的 `lib/client.js` 与 `src/client/styles.ts` / `window-styles.ts` / `locales.ts`，只写 `/tmp` 与 `preview/`；不改生产源码、样式、i18n、测试，不碰 `~/.dsh`。

## 文件

| 文件 | 作用 |
|---|---|
| `render-board.mjs` | 用 jsdom + 真实 `lib/client.js` 渲染真实 `BoardPage` / 归档页；最小 store 替身（含 `getTaskDetail` / `loadArchive` mock） |
| `tray.mjs` | 设计提案：`threadsOf` 分组、`.dshc-ct-*` DOM 注入、文案（zh/en）；导出 `TRAY_CSS`（同 `tray.css`） |
| `tray.css` | 提案样式（与真实 `STYLES` 同页加载，全部用现有 token；无生产改动） |
| `fixture.mjs` | 示意数据 + 2 条真实目标评论（2026-12-30 只读快照） |
| `archive-real.json` | 真实归档任务「排查本机 Tailscale 状态与问题」的 4 条真实评论（只读查询结果原样） |
| `build-states.mjs` | 生成 14 个状态页（真实组件 DOM + 提案 tray）→ `out/*.html` + `out/manifest.json` |
| `build-sheets.mjs` | 把真实卡碎片嵌进说明页（标题 / 图注 / 备注）→ `out/sheets/*.html` |
| `capture.mjs` / `capture-sheets.mjs` | 无头 Chrome（2× DPR、暗色）截图；写 `out/geometry.json` |
| `cdp.mjs` | 极简 CDP 助手（从既有设计脚本复制并去掉 `--hide-scrollbars`） |

## 复跑（如需）

脚本里的路径是当时的绝对路径：`REPO=/Users/lzx/Documents/GitHub/dsh-commander`、`MODULES=/tmp/dshc-harness-modules/node_modules`（jsdom + react@19 + react-dom@19）、输出 `/tmp/dshc-comment-design/out`。
把本目录拷到 `/tmp/dshc-comment-design/`，确保依赖存在后：

```bash
node build-states.mjs            # 14 个状态 page
node capture.mjs --dsf 2         # 真实组件页面 2x 截图 + geometry.json
node build-sheets.mjs            # 9 张说明页
node capture-sheets.mjs          # 说明页 2x 截图
```

生成的 01 / 11 整页图在 `out/raw/*-board.png`，说明页在 `out/shots/*.png`（与 `assets/.../` 中同名文件对应关系见设计文档 §1）。
`geometry.json` 里是真实 layout 量测（卡宽 / 各段矩形 / scrollHeight 等），仅作证据，不是运行时依赖。

## 说明

- 图里的中文/英文评论：**目标卡前 2 条与归档任务 4 条为真实评论**；其余（追加的 2 条示意评论、20 条 many、新回复、长评论、发送文本、英文 4 条、未通知 1 条）是**示意数据**，非真实记录。
- 01 / 11 整页图右下角固定「设计预览 · 非生产界面 · 示例数据」不是产品 UI；02–10 的页眉/图注标明数据性质。
- 卡片外的 header / 指标 / 身份行 / hover 操作 / 归档页面板均为真实组件；评论区历史区是提案 DOM（当前产品还没有这段 UI）。
