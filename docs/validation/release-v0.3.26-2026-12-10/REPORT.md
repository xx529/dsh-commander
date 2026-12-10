# dsh-commander v0.3.26 统一构建、安装与验收记录（2026-12-10 / 11）

> 任务：`task_mxhpydr0cd7c5d`（工作区 `dsh-commander`）。
> 范围：把工作树里两组已完成的看板视觉修复统一发版、安装到 Desktop profile，并逐项验证：
> ① 密度切换顶部**移除「混合」pill**（方案 B：有单卡覆盖时顶部仍按全局基准高亮）；
> ② 运行中卡片活动块**状态改由 icon 表达**（打勾 / 转圈 / 叉 + 耗时，不再有「完成/执行中/失败」文字），icon→工具名间距 6px 且与卡片身份行同源。
> 边界：只发 `dsh-commander`；未改与这两组无关的代码、未动任务数据、未清工作区其它未提交改动、未自动重启 DSH。

## 1. 发版前检查

### 1.1 两组改动都在，且不互相覆盖

发版前工作树同时含两组未提交改动，落在不同代码块（共用 `BoardPage.tsx` / `BoardActivity.tsx` / `styles.ts` / `locales.ts` 但无冲突）：

| 改动 | 关键落点 | 回归 |
|---|---|---|
| ① 密度方案 B（第 3 轮） | `BoardPage.tsx`（删除 `dshc-board-density-wrap` 包装层、`mixedDensity`/`overrideCount` prop、`data-mixed`、混合 pill JSX 与 `cardOverrideCount` 统计；顶部两个选项直接 `aria-pressed={density===...}`）；`styles.ts`（删 wrap/mixed/圆点/`[data-mixed]` 选择器，`margin-left:auto` 移回 `.dshc-board-density`）；`locales.ts`（zh/en 删 `board.density.mixed*`） | `board-styles.test.ts`、`locales.test.ts`、`harness/board-density.mjs`（42/42） |
| ② 活动块 icon 化（第 4 轮） | `BoardActivity.tsx`（折叠行删状态文字列、icon 加 `role=img`/`aria-label`；展开行删 `dshc-activity-row-status`，状态文字只保留环境级降级）；`styles.ts`（`.dshc-activity-status-icon` + 三态色 + 转圈动画；`.dshc-activity-line` gap 与 `.dshc-activity-row` column-gap 复用 `--dshc-board-identity-x-gap`） | `activity.test.ts`、`harness/board-activity-shot.mjs` |
| 文档 | 活动块契约第 4 轮修订、密度设计第 3 轮修订、两份验证报告、pill 移除报告 | — |

交叉核对：`git diff --check` 无空白错误；构建产物里旧符号为 0、新符号在位（见 §1.3）。

### 1.2 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0（host + client 两个 tsconfig） |
| `pnpm --filter dsh-commander test` | **996/996 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | exit 0（host tsc + client tsdown/wrap + window） |
| `pnpm --filter dsh-commander build:native` | exit 0（release 增量 0.75s，5 个既有 warning；无 native 改动） |
| `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（27 个脚本；PASS 汇总文案仍写着旧列表，`settings-v4.mjs` 实际已跑） |
| `board-density.mjs` 单独复跑 | **42/42** |
| `board-activity-shot.mjs` 单独复跑 | exit 0，`lineGap=6px`、`expandedRows=5`、`collapsedLine="bashnpm run build --watch·5.2s"`（无状态文字） |

### 1.3 构建产物符号核对

`packages/dsh-commander/lib/client.js`：

| 符号 | 出现次数 |
|---|---:|
| `dshc-board-density-mixed` | **0** |
| `board.density.mixed` | **0** |
| `dshc-activity-row-status` | **0** |
| `dshc-activity-status-icon` | 9 |
| `dshc-activity-spin` | 2 |

## 2. 发布

| 项 | 值 |
|---|---|
| 功能提交 | `6ff9f02`（29 文件，+338/−172） |
| 发布提交 | `75af878`（只改 `packages/dsh-commander/package.json` 的 `version`） |
| Tag | annotated `v0.3.26`，tag object `982375330723ca2c7421ef17fc8000498e483a60` → commit `75af87810a025d7ea3f14dcbd239c1b31faa9adc` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.26 |
| 资产 | `dsh-commander-0.3.26-release.tgz` / `dsh-commander-shell-darwin-arm64` / `.sha256`，均 `uploaded` |
| 推送 | `d8d7304..75af878 master -> master`、`v0.3.26 -> v0.3.26` |

### 2.1 产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 1,006,053 | `8325ec809c23b60c33ff8b2760a86246d5d2fe0d7f8a2319a4e5642ef4b1139f` |
| `lib/window.js` | 1,013,301 | `f80b16b8fc21c313505f8e6bb464355074ddb1f2c134d0b9bdc4a88a635febb6` |
| `lib/host/index.js` | 34,349 | `3548c1bd6e64b4e9757be3c887dc259b42497b8e9e729ecd52e46552c3e6f5b8` |
| `lib/host/query/tool-activity.js` | 15,253 | `791d9cdd0beee7a1f87afbf0e19986badc457744542cacf361d0a7485fd71e04` |
| native shell（darwin-arm64） | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| Release tgz | 2,923,322 | `6002d2fd3128e93eb85373dc0f6a660fbfbc164fc1cbe3594d691852e56da024` |

> `lib/host/*` 与 native shell 与 v0.3.25 同 SHA：本轮**纯 Client 改动**，Host 与原生壳未变。

### 2.2 塔包与 Release 资产核对

- `npm pack --ignore-scripts` → 解包删 `package.json` 的 `scripts.prepare` → 重新打包为 `dsh-commander-0.3.26-release.tgz`；
- **90 个文件**，`version=0.3.26`，`scripts.prepare` 不存在；包内路径只含 `lib / docs / locale / native / package.json / cordis.patch.yml / icon.svg`，无 `tests/artifacts`、无 `gate-*` 等未提交目录；
- 包内 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、`lib/host/query/tool-activity.js`、native shell 与仓库构建逐字节一致（5/5 OK）；
- 从 Release 回下载 tgz / shell，与本地构建 `cmp` 一致；`.sha256` 校验 `OK`；
- `git ls-remote --tags origin 'refs/tags/v0.3.26*'` → tag object `9823753…` / commit `75af878…`；`refs/heads/master` → `75af878…`。

## 3. Desktop 安装

| 项 | 值 |
|---|---|
| 旧包备份 | `/tmp/dsh-commander-before-release-0326-20261211-000239/dsh-commander`（0.3.25；client `0303213b…`、window `72067e62…`、native `07ac6104…`，另存 `sha256.txt`） |
| 安装 | `plugin_manager remove_bundle dsh-commander`（pnpm 1.1s）→ `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.26/dsh-commander-0.3.26-release.tgz`（pnpm 12.1s） |
| 结果 | `version=0.3.26`，`application=restart-required`，`restartReason=unmanaged-plugin` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `.../download/v0.3.26/dsh-commander-0.3.26-release.tgz` |
| 安装后核对 | 版本 `0.3.26`、`scripts.prepare` 不存在；`lib/client.js`、`lib/window.js`、`lib/host/index.js`、native shell 四个 SHA 与仓库构建逐项一致；`lib/client.js` 含 `dshc-activity-status-icon` 9 处、`dshc-board-density-mixed` 0 处 |

## 4. 安装后验证（真实 Web）

### 4.1 验证环境

- **真实 Web**：隔离 `DSH_HOME=/tmp/dshc-verify-0326/home`、profile `cver`，用**本次 Release 塔包**安装 `0.3.26`，`dsh --profile cver --port 0 --no-open` 启动（`http://127.0.0.1:49528/?token=…`，验证完已关闭）。
- 隔离 profile 无账号/工作区/任务，因此通过 CDP `Fetch.fulfillRequest` 把 `/commander/state` 换成一组看板快照（8 张卡：3 运行中含 description/兜底/会话已停止三种活动、1 排队、1 受阻、1 待验收、1 待派发、1 已验收），并用脚本禁用 SSE。**页面、宿主 shell、插件 bundle、样式都是真实的**，只有任务数据是注入的。
- 结果：**37 项断言 37/37 通过，console / exception 错误 0**；卡片高度、`aria-pressed`、icon `data-status`/`aria-label`、`getComputedStyle` 的 `column-gap`、耗时自增/冻结均取自真实 DOM 计算值。
- 原始结果：`screenshots/realweb-result.json`。复跑命令见 §7。

### 4.2 ① 顶部无「混合」pill，有覆盖时按全局基准高亮

`[真实 Web]`（1440×900，8 卡）：

| 检查 | 结果 |
|---|---|
| 默认全局详细 | `data-density=detailed`，8/8 卡 detailed |
| 顶部控件结构 | 无 `.dshc-board-density-wrap`、无 `.dshc-board-density-mixed`、`data-mixed` 为 `null` |
| 默认高亮 | 「详细」`aria-pressed=true`/`data-active=true`，「紧凑」均为 `false` |
| 单卡切两张（运行中 + 待验收） | 只有这 2 张 compact、其余 6 张 detailed；两卡高度 51px |
| **有覆盖时顶部** | 仍「详细」`aria-pressed=true`/`data-active=true`，「紧凑」`false` —— 方案 B；**依然没有任何 pill / 圆点 / 混合文案** |
| 覆盖表 | `dshc:board-density-overrides:v1 = {"task_run_desc":"compact","task_review":"compact"}`，只存差异 |
| 硬刷新后 | 仍 detailed（全局），同样 2 张 compact，覆盖表原样保留，顶部仍高亮「详细」且无 pill |
| 顶部「详细」重置 | 8/8 detailed，覆盖表变 `{}`，顶部仍无 pill |

> 强证据：有覆盖 / 无覆盖两次截取的顶部区域**逐字节相同**（`01-realweb-top-detailed.png` 与 `02-realweb-top-with-overrides-no-pill.png` 同为 `9af841fd…`），即单卡覆盖对顶部控件零视觉影响。

### 4.3 ② 活动块：状态只由 icon 表达、间距同源

`[真实 Web]`：

| 检查 | 结果 |
|---|---|
| 默认折叠 | `data-expanded=false`、展开容器 `height=0px`、活动块高 **26px**（一行） |
| 折叠行文案 | `bash · 监听构建并增量重新打包 · 23.9s`，**不含「执行中 / 完成 / 失败」** |
| 折叠行 icon | `data-status=running`、`role=img`、`aria-label=执行中` |
| description 点号 | 存在 |
| icon→工具名像素间距 | **6px**；`.dshc-activity-line` 的 `column-gap` = **6px**，`--dshc-board-identity-x-gap` = **6px** |
| 点击展开 | 5 行、高度 **120px** |
| 展开行文案 | 5 行全都不含「执行中 / 完成 / 失败」；每行 icon 都有 `role=img` + `aria-label`（执行中/完成） |
| 旧状态列 | DOM 无 `.dshc-activity-row-status`，CSS 也无该选择器 |
| 展开行 `column-gap` | 5 行均为 **6px**（同源变量）；icon 在 12px 栅格内，icon→名称像素距离 8px = 6px gap + 2px 栅格余量 |
| 耗时 | `edit 340ms` 固定；进行中行 1.3s 后 `24.9s → 25.9s` |
| Esc | 收起回一行 |
| 环境级状态 | 会话已停止卡：折叠行**保留「会话已停止」文字**，icon `data-status=error`、`aria-label=会话已停止`（工具失败名保留） |

### 4.4 ③ 回归：摘要优先 description

`[真实 Web]`：

| 检查 | 结果 |
|---|---|
| 带 description | `detail = "· 监听构建并增量重新打包"`，点号存在 |
| 不带 description | `detail = "npm run build"`（命令兜底），无点号 |
| 展开混排 | 第 1 行（description）有点号，其余路径行无点号 |
| 文本洁净 | 看板文本无 `undefined` / `{}` / `[object Object]` / `NaN` |

## 5. 截图

### 5.1 三张对照组图（before = v0.3.25 构建产物，after = v0.3.26 构建产物）

**① 顶部控件**（before：有「混合」pill、两个选项都不高亮；after：无 pill、按全局基准高亮「详细」）

![顶部控件取舍](../../design/task-card-density-overrides-2026-12-10/mixed-top-before-after.png)

**② 折叠行**（before：`· 执行中 · 5.2s`；after：转圈 icon + 工具名 + 摘要 + `5.3s`）

![折叠行前后](../board-activity-2026-12-10/collapsed-before-after.png)

**③ 展开列表**（before：每行「执行中/完成」；after：仅 icon + 耗时，名称/摘要列更宽）

![展开列表前后](../board-activity-2026-12-10/expanded-before-after.png)

### 5.2 真实 Web（本次安装的 v0.3.26，隔离实例 + 注入任务数据）

![有覆盖时顶部仍无 pill](./screenshots/02-realweb-top-with-overrides-no-pill.png)
![整板：两张 compact + 顶部仍高亮详细](./screenshots/03-realweb-board-with-overrides.png)
![折叠行：icon + 工具名 + 摘要 + 耗时](./screenshots/04-realweb-activity-collapsed.png)
![展开 5 条：仅 icon + 耗时](./screenshots/05-realweb-activity-expanded.png)

## 6. 已知观察（未改代码，交用户判断）

1. **窄卡身份行 5px vs 活动行 6px**：`.dshc-board-card-identity-row` 在 `@container card (max-width: 208px)` 下被覆盖成 `gap: 5px`（`styles.ts` 第 1031 行，v0.3.24 就有），而活动行读的是变量 `6px`。实测卡片宽 196px 时身份行 5px、折叠行 6px（差 1px）。**变量本身两边都是 6px**，符合本轮「复用同一 token」的约定；若要求任意宽度下像素一致，可把该容器查询从 `gap: 5px` 改为 `--dshc-board-identity-x-gap: 5px`，让所有消费方一起缩。本轮未改（属行为变更，避免超出交接范围）。
2. **展开行 icon→名称像素 8px**：栅格首列 12px、icon 10px、`column-gap: 6px`，故像素距离 8px。契约约定的是「`column-gap` 同源」，该约定满足；若要求与折叠行像素一致，可把首列改成 10px 或给 icon 加 `justify-self: center`。

## 7. 生效方式、硬刷新与回滚

### 7.1 生效方式

本轮是**纯 Client 改动**（`lib/client.js` 变、Host 与原生壳不变）。安装已完成；DSH 进程仍加载旧 bundle，**硬刷新页面即可生效**（Client 产物按请求从 profile 读，不需要重启）：

- DSH Web：在页面按 `Cmd+Shift+R`（macOS）/ `Ctrl+Shift+R`（Windows）。
- 若硬刷新后仍是旧样式，再重启一次 DSH（Host 侧无变化，重启只为兜底）。
- 按既定规则，Agent **不会**自动重启 DSH，重启时机由用户决定。

### 7.2 回滚到 v0.3.25

```bash
# 1) 直接回装备份（最快）
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.25/dsh-commander-0.3.25-release.tgz

# 2) 或从本机备份还原
cp -a /tmp/dsh-commander-before-release-0326-20261211-000239/dsh-commander \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander
```

回滚后同样**硬刷新**；回滚到 0.3.25 后顶部会重新出现「混合」pill、活动块重新出现状态文字。

### 7.3 复跑本轮真机验证

```bash
# 隔离安装（约 20s）
bash /tmp/setup-0326.sh          # 建 /tmp/dshc-verify-0326/home + profile cver + 装塔包
bash /tmp/boot-0326.sh &         # 读 03-boot.out 拿 URL
BASE=$(sed -n '1p' /tmp/dshc-verify-0326/url.txt)
TOKEN=$(sed -n '2p' /tmp/dshc-verify-0326/url.txt)
node /tmp/dshc-verify-0326/verify.mjs "$BASE/?token=$TOKEN"
```

## 8. 边界

- 只发 `dsh-commander`；未改与这两组无关的代码、未动任务数据、未清工作区其它未提交改动（`docs/architecture/dependency-*`、`docs/design/dependency-gate-*`、`docs/validation/gate-*`、`tests/artifacts/**` 仍按原样保留）。
- 真机验证用的是**隔离 DSH 实例 + 注入任务数据**（与 v0.3.25 同一方法），未碰用户的 live 会话与 `~/.dsh` 之外的 live 数据；用户 live 的最终像素确认在硬刷新后进行。
