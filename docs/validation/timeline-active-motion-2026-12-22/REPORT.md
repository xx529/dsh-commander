# Timeline 进度条：进行中配色与动效（2026-12-22）

- 任务：`task_mxyvc8gpd5f129`
- 范围：仅 dsh-commander 仓的 Client 样式与样式测试；无 Host / 契约 / DOM 结构改动。
- 改动文件：
  - `packages/dsh-commander/src/client/styles.ts`
  - `packages/dsh-commander/tests/client/work-timeline-styles.test.ts`

## 1. 问题与处理

原进度条 `done` 段为 `--dsw-alias-state-success-primary`（绿色），`active` 段为
`--dsw-alias-state-business-primary`（青色），两者色相接近且静止时无法区分「已完成 / 正在进行」。

- 进行中语义色改为 `--dsw-alias-brand-primary`（主题品牌蓝；暗色实测 `rgb(79, 139, 255)`，
  亮色为更深的蓝），与绿色明显区分；同一 Timeline 内的进行中图标、图例、状态点随之统一为蓝色。
- 已完成仍用 `--dsw-alias-state-success-primary`（绿色），含义不变。
- 进行中段加 `inset 1px 0 0 var(--dshc-wtl-track)` 分隔线，让两段交界更清晰。
- 进行中段 `::after` 叠加低对比度斜向流光，`1.6s ease-in-out infinite` 循环，只改变该段内部高光，
  不改宽度、布局或百分比；`pointer-events: none`。
- `prefers-reduced-motion: reduce` 下关闭流光动画并隐藏高光层，只保留静态蓝色进行中段。

## 2. 验证

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | 1214/1214 PASS |
| `pnpm --filter dsh-commander build:client` | PASS（`lib/client.js` 1,102,559 bytes，SHA256 `892efbd575c9dac8e8b339fb4efec866f4130b73e80cfd730f06d499144b699f`） |
| `board-work-timeline.mjs`（真实 `lib/client.js` + jsdom） | 33/33 PASS |
| `board-work-timeline-responsive.mjs`（无头 Chrome CDP，暗/亮 82 项） | 82/82 PASS |
| Chrome CDP 动效实测 | PASS |

Chrome CDP 实测（`responsive.html`，暗色主题）：

- `done` = `rgb(34, 197, 94)`，`active` = `rgb(79, 139, 255)`，两色不同。
- `::after` 的 `animation-name` = `dshc-wtl-active-flow`，`animation-duration` = `1.6s`；
  间隔 300ms 两次读取 `transform` 分别为 `translateX(10.89px)` → `translateX(18.58px)`，确认在运动。
- 通过 `Emulation.setEmulatedMedia` 设置 `prefers-reduced-motion: reduce` 后：
  `::after` 的 `animation-name` = `none`、`opacity` = `0`，`active` / `done` 颜色保持不变。

新增样式断言（`work-timeline-styles.test.ts`）覆盖：active 不再使用 business-primary、改用
brand-primary；done 仍为 success-primary；1px 分隔线；流光关键帧与 1.6s 无限循环；
reduced-motion 关闭 active 流光。这些断言在改前的 CSS 上会失败。

证据截图：`evidence/responsive-wide-dark.png`、`evidence/responsive-wide-light.png`。

## 3. 生效方式

- 改动只涉及已有 Client 源文件与打包产物 `lib/client.js`，未改 Host、`inject` 或新增 `lib/` 文件。
- 仓库已重新构建 `lib/client.js`；live 的插件包是安装时的快照，因此需要重新安装包含本 commit
  的构建包后，硬刷新页面才能看到新样式。
- 不需要为本次样式改动单独重启 DSH；若安装流程返回 `restart-required`，由用户自行决定时机重启。
