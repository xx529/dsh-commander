# 任务板「需求 / 对话」行命中区收窄（2026-12-11）

> 任务：`task_mxidhfnef9f80a`。范围只限任务卡「需求」「对话」两行；标题行、状态列、操作按钮、卡片布局与其它字段交互不改。
> 结论：**PASS**。「需求 / 对话」两行命中区 = icon + 文本，行尾空白不命中、不出现整条 hover / 选中底色；点击筛选与键盘切换均回归通过。

---

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/styles.ts` | `.dshc-board-card-field` 由 `flex: 1` 拉满整行改为 `flex: 0 1 auto; width: max-content;`（与工作区胶囊同一套内容宽度），并去掉原先为铺满行而加的 `margin: 0 -3px; padding: 0 3px`；字段内文本改为 `flex: 1 1 auto` 参与 max-content 计算、超长时才收缩省略。`.dshc-board-card-identity-status` 加 `margin-left: auto`，把需求行「优先级」/ 会话行「轮次」仍钉在行右缘。 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 新增回归断言：字段必须是 `flex: 0 1 auto` + `width: max-content` + 0 margin/padding；文本 `flex: 1 1 auto`；状态列 `margin-left: auto`；hover 底色只属于字段、身份行本身无底色。旧代码上该测试失败。 |

未改 JSX：两行仍是原来的 `<button class="dshc-board-card-field">`（icon + 文本），点击处理、`aria-pressed`、筛选联动、行 tooltip 均未动。紧凑卡只渲染工作区胶囊，不受影响。

## 2. 前后对照

夹具：真实仓库 `lib/client.js` + 真实 React + 真实 CSS，卡片内容复现用户截图（工作区 `football-adversarial-optimization`、需求「机器人足球对抗实验与调优平台」、会话「lab 集成仿真可行性评估」）。Chrome 视口 2560×1000，卡片实宽 476.39px，截图为卡片 2x。

| 指标（卡片内该行） | 改动前 | 改动后 |
|---|---|---|
| 需求行按钮宽度 | 398.39px（行宽 450.39，仅剩 3px 给行尾） | **162px = icon 16 + 间距 6 + 文本 140** |
| 会话行按钮宽度 | 398.39px | **129.48px = icon 16 + 间距 6 + 文本 107.48** |
| 需求行行尾空白 | 3px，且 `elementFromPoint` 仍命中按钮 | **236.39px**，`elementFromPoint` 不命中按钮 |
| 会话行行尾空白 | 3px，命中按钮 | **268.91px**，不命中按钮 |
| hover 行尾空白 | 整行 hover 底色（截图 03） | **无命中、无底色**（截图 04） |
| hover 文本内容 | 底色覆盖整行（截图 01） | **底色只覆盖 icon + 文本**（截图 02） |
| 状态列（优先级 / 轮次）右缘 | 行右缘 | 行右缘不变（gap 0） |

前后截图对照：

- 改动前 hover 内容（整行底色）：[01-before-hover-content.png](screenshots/01-before-hover-content.png)
- 改动后 hover 内容（只有内容宽度）：[02-after-hover-content.png](screenshots/02-after-hover-content.png)
- 改动前 hover 行尾空白（整行底色）：[03-before-hover-tail.png](screenshots/03-before-hover-tail.png)
- 改动后 hover 行尾空白（无底色）：[04-after-hover-tail.png](screenshots/04-after-hover-tail.png)
- 改动后键盘焦点环：[05-after-focus-keyboard.png](screenshots/05-after-focus-keyboard.png)
- 改动后 900px 窄列（容器查询状态列 42px，字段 89px、文本省略、无横向溢出）：[06-after-narrow-900.png](screenshots/06-after-narrow-900.png)
- 改动前点需求（选中底色覆盖整行）：[07-before-filter-active.png](screenshots/07-before-filter-active.png)
- 改动后点需求（选中底色只覆盖 icon + 文本）：[08-after-filter-active.png](screenshots/08-after-filter-active.png)

## 3. 回归验证

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1035/1035 PASS，0 FAIL**（含新增 board-styles 断言） |
| `pnpm --filter dsh-commander build:client` | PASS |
| `run-harness.mjs` 全量 client harness | **PASS**（含 board-panel 的字段点击筛选、board-keyword-hide、board-density、board-dependency-gate 等 27 个脚本） |
| 浏览器命中区探针 `tools/dev/board-field-hit-probe.mjs` | **20/20 PASS** |

浏览器探针覆盖（真实 Chrome CDP，非 jsdom）：

- 需求 / 会话按钮宽度 = icon + 间距 + 文本，误差 0；
- 行尾空白 `elementFromPoint` 不命中按钮，hover 时字段 `:hover=false`、背景透明，行本身背景透明；
- 点需求内容：仍按需求筛选（4 张 → 2 张，`aria-pressed=true`），再点取消（回到 4 张）；
- 点会话行尾空白：不触发会话筛选（仍显示 4/4），落回卡片打开详情——与卡片其它空白一致，行本身不是可点目标；
- 键盘：从卡片 Tab → 工作区胶囊 → 需求字段 → 会话字段，焦点环 `solid 1px`；Enter 分别切换需求筛选（4→2）与会话筛选（4→1），再按 Enter 取消；
- 长文本：需求 / 会话在按钮上限内单行省略，右缘不压状态列；
- 900px 窄列：字段收缩到 89px、状态列 42px，行 `scrollWidth == clientWidth`，无横向溢出。

复跑：

```bash
pnpm --filter dsh-commander build:client
node tools/dev/board-field-hit-probe.mjs --label after
```

探针自带本地夹具（`tests/client/harness/board-field-hit-live.mjs` + `tests/artifacts/board-live/boot.js`），只写 `tests/artifacts/`，不连 Host、不碰 live。

## 4. 边界与生效方式

- 只改 Client CSS；Host、存储、路由、任务数据未动。
- 行尾空白不再触发字段筛选，点击会冒泡到卡片（打开任务详情）。这是与工作区胶囊行、卡片其它空白一致的既有行为，不是新增命中区。
- 选中态（`data-filter-active`）底色随按钮一起收窄；按钮仍保留原生 focus-visible 焦点环与 `aria-pressed`。
- 生效：已重建 `lib/client.js`。仓库 `link:`/dev 环境硬刷新即可；Desktop 当前是 Release 塔包安装，需要按发布流程重装（由用户决定时机），不做自动安装/重启。
