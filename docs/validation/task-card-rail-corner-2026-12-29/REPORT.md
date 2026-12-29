# 任务卡工作区色轨圆角贴合卡片边缘（v0.5.33 · 2026-12-29）

> 范围：仅 `packages/dsh-commander` Client 样式 `src/client/styles.ts` 与对应 Client 单测。
> 基线：`origin/master` `9cbbb09`（v0.5.32；并发任务 `da698f5` + `9cbbb09` 已合入）。本轮在 clean worktree `fix/card-rail-corner` 中完成，没有纳入任何未提交的并发改动。
> 证据：`evidence/`（数字与原始 JSON）、`shots/`（前后对照图）；用户截图只读复制为 `shots/user-report.png`，原图未改。

## 0. 结论

1. **根因**：`packages/dsh-commander/src/client/styles.ts:891-900` 的 `.dshc-board-card::before` 原先是一个 **3px 宽的盒子**，却指定 `border-radius: 10px 0 0 10px`。CSS 在圆角横向半径之和超过盒宽时会把半径等比钳小（10px → 3px），轨道的外弧因此不是卡片的 10px 外弧；卡角处就露出自己的 3px 小圆角端头。`getComputedStyle` 仍报 10px（钳制发生在绘制使用值阶段），所以只看计算样式会被误导。
2. **修复**：仍只用原来的单个 `::before`（绝对定位、不参与盒模型）；把轨道盒铺满整张卡（`inset: -1px 0 -1px -1px`）并 `border-radius: inherit`，使外弧与卡片边框外弧是同一条 10px 圆弧；再用 `mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px)`（同时带 `-webkit-` 前缀）只露出左缘 3px。**没有**给卡片本身加 `overflow` / `clip-path` / `mask`，菜单、弹层、悬浮操作不会被裁。
3. **量化**（真实生产构建 `lib/client.js` 内嵌 CSS + Chrome 159，24 场景 × 7 卡 = 168 卡例）：修复前 **168/168** 卡有外突（4712 个 ≥50% 覆盖率外突像素，最大外突 **3.04px**）；修复后 **0/168** 卡、**0** 个外突像素；中段轨道宽度仍 **3.0px**，直边无缺行，上下角弧均可见色轨；卡片矩形/圆角/背景/文案/子节点顺序逐项一致，前后屏差只在左缘色轨带内（轨带外仅 5 个 ΔRGB≤1 像素，见 §3.4）。
4. **测试与发布**：typecheck PASS；全量 **1362/1362**；build / verify-bundle PASS；全量 client harness **40 脚本 / 37 份汇总 1430/1430 checks / 0 FAIL**；版本 **0.5.33** 已发布到 [GitHub Release](https://github.com/xx529/dsh-commander/releases/tag/v0.5.33) 并安装 desktop profile（未自动重启 DSH，见 §5）。

## 1. 根因（文件:行）

`packages/dsh-commander/src/client/styles.ts:891-900`（修复前）关键行：

```css
.dshc-board-card::before {
  content: ''; position: absolute; inset: -1px auto -1px -1px; width: 3px;
  border-radius: 10px 0 0 10px; background: var(--dshc-ws-rail);
  pointer-events: none;
}
```

- 卡片本体：`styles.ts:804` `border-radius: 10px`、`:805` `border: 1px solid ...`，卡片 `overflow: visible`。
- 色轨盒只有 3px 宽、全高（`height: 305px` / 卡高）：左上圆角横向半径 10px + 右上 0 = 10px > 盒宽 3px，CSS 规范要求把全部圆角按比例缩小到 `10 × 3/10 = 3px`；实际绘制出的就是 3px 半径的端头（`evidence/root-cause-computed-style.json` 里修复前 `before.width = 3px`、`before.borderRadius = 10px 0px 0px 10px`、`clipPath = none`）。
- 结果：色轨在卡片左上/左下角比卡片 10px 外弧更靠外（实测最大外突 3.04px，见 §3.2），正对应用户红框里的“突出的一块”。
- 卡片本身圆角/边框/尺寸、颜色分配（`board-colors.ts` 的 `--dshc-ws-rail` 12 色）都没问题；`data-status` 不参与轨道着色。

## 2. 修复（最小范围）

**唯一生产改动**：`packages/dsh-commander/src/client/styles.ts:891-901`

```css
.dshc-board-card::before {
  content: ''; position: absolute; inset: -1px 0 -1px -1px;
  border-radius: inherit; background: var(--dshc-ws-rail);
  -webkit-mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px);
  mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px);
  pointer-events: none;
}
```

- 轨道盒从 3px 宽改为铺满卡片内容+左边框（left/top/bottom 都越过 1px 卡框压在卡外缘，右缘不出卡）；`border-radius: inherit` 直接复用卡片的 10px（卡片以后若改圆角，轨道自动跟随）。
- mask 只露出左侧 3px：横向仍是原设计的左缘 3px，颜色仍是 `var(--dshc-ws-rail)`，几何外弧与卡片边框外弧重合。
- 没有新增元素、没有改盒模型、没有改卡片/列的 `overflow`、`clip-path` 或 `mask`；没有动 header 中性底、工作区 chip、布局/尺寸/圆角/文案/状态色。
- 选 `mask-image` 而不是 `clip-path`：实测 `clip-path: inset(0 calc(100% - 3px) 0 0)` 在卡片 x 坐标为分数像素时会丢掉最多 0.41px 轨道宽度（中段积分宽度 2.59–3.0px）；mask 在同样位置仍是 3.0px，且没有更差的外沿抗锯齿。`-webkit-mask-image` 前缀用于兼容旧 WebKit/Chromium。
- `data-motion-target='true'::before { display: none }`（`styles.ts:903`）保持不变；未知工作区 `--dshc-ws-rail: transparent` 仍是全透明。

**测试改动**：

- `packages/dsh-commander/tests/client/board-workspace-tone.test.ts:98-121`：锁住 `inset: -1px 0 -1px -1px`、`border-radius: inherit`、两条 mask 3px 断言；明确断言不再有 `width: 3px` / `border-radius: 10px`（旧实现会失败）；断言卡片本体没有 `overflow: hidden/clip`、`clip-path`、`mask`。
- `packages/dsh-commander/tests/client/board-styles.test.ts:550-568`：同步更新左缘 3px 色轨断言到新几何（铺满 + 继承圆角 + mask 3px），保留“不改卡片边框/盒模型、不改焦点环”等断言。

## 3. 验证

### 3.1 方法

- **真实生产构建**：`packages/dsh-commander/lib/client.js`（`build:client` 生成，`verify-bundle` PASS）内嵌的 `<style>` 才是卡片 CSS 的唯一来源；夹具只额外提供宿主主题 token（`WINDOW_STYLES`，与其它看板验证相同）与页面基础规则。夹具固定时间戳，7 张卡覆盖 `draft / proposed / queued / running / blocked / review / done`，4 个工作区色：`companion-life-ui` 紫（tone 3）、`dsh-commander` 橙（7）、`voice-gateway` 青（6）、`agent-workspace` 靛（10）；其中 t-review 是截图同款卡「上传companion-life-ui到robot并启动」（待验收、第 2 轮、25% P1 5/5、5 个结论 chip）。
- **Chrome 159.0.8154.113** 无头；`capture-matrix.mjs` 跑 24 场景：`dark/light × detailed/compact ×（自然 1440、自然 1024、强制窄卡 252/220/196/164）`；每场景存 `with.png` 与只隐藏 `.dshc-board-card::before` 的 `without.png`，两张图之差 = 色轨贡献。
- 量化（`analyze.py`）：用轨道色投影得到每像素 alpha 覆盖率（0–1）；用圆角矩形 SDF 算像素中心到卡片外轮廓的有符号距离；**外突像素定义为：在轮廓外 >0.01px 且 alpha ≥ 0.5**。另单列全部亚像素 AA 残留（`max_outward_px_any` / `max_alpha_outside`）。
- `capture-states.mjs` 跑 24 组交互/选择态（2 主题 × 自然 1440/强制 220 × 6 状态）；hover 用真实鼠标移动，focus 通过 `Emulation.setFocusEmulationEnabled` + `focus()` 得到真实 `:focus-visible`，pending-dispatch / filter-match / anchor / card-dim 是手动写入产品真实使用的 `data-*` 属性（先清定时器避免重渲染冲掉，属模拟状态，见 §6）。

### 3.2 矩阵量化（`evidence/matrix-summary.json` / `matrix-cards.json`）

| 指标 | 修复前（v0.5.32 client `da282707…`） | 修复后（v0.5.33 client `ed72fe4d…`） |
|---|---:|---:|
| 场景 / 卡例 | 24 / 168 | 24 / 168 |
| 有外突（≥50% 覆盖）的卡 | **168 / 168** | **0 / 168** |
| 外突像素总数（≥50% alpha） | **4712** | **0** |
| 最大外突距离（≥50% alpha） | **3.0413px** | **0.0px** |
| 中段轨道积分宽度最小值 | 3.0px | **3.0px** |
| 直边段缺行卡数（<2.5px/行） | 0 | 0 |
| 上/下圆角区无色轨的卡数 | 0 / 0 | 0 / 0 |
| 全部亚像素 AA 残留：像素 / 最远 / 最大 alpha | 5048 / 3.714px / 1.0 | 680 / 0.4916px / 0.3181 |

- 尺寸维度：主题 `dark/light`；密度 `detailed/compact`；视口 `1440/1024`；强制窄卡 `164/196/220/252`（实测卡宽与目标差 ≤0.6px）；状态 `draft/proposed/queued/running/blocked/review/done`；色调 `3/6/7/10` 全部覆盖。
- **前后一致**：`before_after.geometry_and_content_identical = true` —— 每场景 7 卡的 rect / radius / borderColor / background / overflow / clipPath / maskImage / 文本 / 子节点顺序 / client & scroll 尺寸逐项相等。
- **前后屏差**：24 场景 `with.png` 共 7061 个像素变化，其中 7056 个在卡片的左缘色轨带（x∈[x0-2, x0+6]）内；轨带外严格 5 个像素，最大 ΔRGB=1；按“可见差异”阈值 Δ>16 计为 **0**。（同一构建重复截图的图标抗锯齿本身也有 0–12 的像素漂移，见 §3.4。）

### 3.3 交互 / 选择态（`evidence/states-summary.json`）

| 指标 | 修复前 | 修复后 |
|---|---:|---:|
| 状态场景 / 卡例（6 状态 × 2 主题 × 2 宽度 × 7 卡） | 24 / 168 | 24 / 168 |
| 有外突（≥50% alpha）的卡 | 168 / 168 | **0 / 168** |
| 外突像素总数 / 最大外突 | 4728 / 3.0413px | **0 / 0.0px** |
| 中段轨道宽度最小值 | 2.983px | 2.983px（与修复前同） |
| 直边段缺行卡数 | 0 | 0 |

- 6 状态：`hover`、`focus`、`pending-dispatch`、`filter-match`（需求+会话命中高亮）、`anchor`、`card-dim` 全部应用成功（脚本逐项断言 `applied=true`）。
- 卡片本体**未加裁剪**：全部 168 个修复后状态卡 `overflow=visible`、`clipPath=none`、`maskImage=none`。
- 操作区不受影响：hover/focus 时 `.dshc-board-card-actions` 均为 `opacity=1`、`pointerEvents=auto`、6 个图标；before/after 的目标卡 actions 几何与透明度逐项相等（`all_target_actions_equal_before_after=true`）。
- 状态几何/内容与修复前逐项一致；状态屏差同样只在色轨带（阈值 Δ>16 之外 0）。

### 3.4 截图渲染噪声说明

修复后与修复前的 `with.png` 对比中，轨带外偶发 5 个像素（ΔRGB=1，位置在卡片内的 timeline 图标抗锯齿）——同一份后置构建重复截图（`capture-after` vs `capture-after2`）也会在相同位置出现 1–12 的 ΔRGB 漂移，修复前重复截图同样可见。`analyze.py` 因此同时记录严格像素数（5，最大 Δ=1）与“可见差异阈值 Δ>16 为 0”的结论；不把抗锯齿随机性误报成样式改动。

### 3.5 生产宽度与放大对照图

- `shots/corners-natural1440-dark.png`、`corners-natural1440-light.png`：4 个工作区色（紫、橙、青、靛）× 左上/左下角 × 修复前/后，每格为角部 48×48 CSS px、deviceScaleFactor=2、未平滑放大 2.08×。
- `shots/corners-natural1024-dark.png` / `-light.png`：生产 1024 宽；
- `shots/corners-forced220-dark.png` / `-light.png`：220 窄卡；
- `shots/review-card-natural1440-dark.png` / `-light.png`：截图同款紫卡整卡修复前/后；
- `shots/user-report.png`：用户原截图只读副本。

### 3.6 测试数字与命令

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS（exit 0） | `evidence/typecheck.log` |
| 全量单测 | **1362 / 1362 PASS**，0 fail | `evidence/test.log` |
| build（host + client + window） | PASS | `evidence/build.log` |
| verify-bundle | `ok=true`, `failed=[]`，client 1,310,590 B | `evidence/verify-bundle.json` |
| 全量 client harness | **40 脚本 PASS**；37 份汇总 **1430/1430 checks**，0 FAIL | `evidence/harness.log` |

产物 SHA（`evidence/built-sha256.txt`）：

- `lib/client.js` — `ed72fe4d002580f8a2d4304e2a4b2dc90c990dc37e64b8c58c7dc5db5ec4b776`（1,310,590 B）
- `lib/window.js` — `0cb4b0cd7e4943bbc17624ce42a26711f21b680486460b4240d25e15850d3363`
- `native/dist/darwin-arm64/dsh-commander-shell` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）

修复前 `lib/client.js` = `da28270768f5ec4eb88ffdebc3d64633e09d6ba0849867536319f8421cc15fd0`（与 v0.5.31 / v0.5.32 相同；本轮 before 夹具即用此哈希）。新增/更新断言在旧 CSS 上会失败：`width: 3px` / `border-radius: 10px` / 缺 mask 均被新断言拒绝。

## 4. 为什么不会在其它状态 / 主题 / 宽度回归

- **状态**：`data-status` 从不改卡片 `border-radius`（仍 10px）或 `overflow`；色轨只由 `data-workspace-tone` 注入的 `--dshc-ws-rail` 着色。7 个状态 × 6 个交互/选择态都实测 0 外突。
- **主题/工作区色**：主题只改颜色变量；12 个 tone 共用同一规则（本轮 4 色 + 暗/亮实测）；未知工作区 `transparent` 仍透明。`mask-image` 只作用在 `::before` 自身，不触及文字/图标。
- **宽度**：轨道盒 `inset: -1px 0 -1px -1px` 随卡宽伸缩，圆角继承恒定 10px；164–252 强制窄卡 + 自然 1024/1440（实测卡宽 ~169–252px）像素断言全部 0 外突，且中段仍 3.0px。`@container` 变体只缩字号/间距，不改圆角。
- **hover/focus/锚点**：变换/阴影加在卡片本体，`::before` 随之整体变换；实测 hover/focus/anchor 的 `getBoundingClientRect` 与 0 外突一致；焦点 outline 与操作区不受 mask 影响。
- **弹层/菜单/操作**：未给卡片加 `overflow` / `clip-path` / `mask`（有单测与状态几何断言）；`::before` 的 mask 仅裁自身，`pointer-events: none`。hover/focus 操作区 6 个图标可点、可见。
- **动效**：`data-motion-target` 仍 `display:none` 色轨；飞行/落位只用卡片现有 transform/box-shadow，`border-radius: inherit` 跟随同一卡片。

## 5. 发布与安装

- **版本**：`0.5.32 → 0.5.33`；实现提交 `384a556d1db614d54054516b82e61f1194ca89a2`（`fix(board): 工作区色轨圆角贴合卡片边缘 — v0.5.33`）；annotated tag `v0.5.33`（tag object `fc51c9be7e53fb4fc39353360cad02b186288b64` → commit `384a556…`）；已 push `master` 与 tag（`evidence/refs.txt`）。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.33>（非 draft / 非 prerelease，`evidence/gh-release-view.json`）。
- **Release 资产**（`evidence/assets-sha256.txt` 与 `evidence/download-sha256.txt` 一致）：
  - `dsh-commander-0.5.33-release.tgz` — SHA256 `ffd9666751f69d5da233267aa1f49c01f54dc7f170b536b5c1e90c909f046bf3`（3,218,629 B；118 files）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B，native 未改、与 v0.5.31/v0.5.32 同哈希）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **tarball 核对**（`evidence/package-check.txt`）：解包后 `version = 0.5.33`、`scripts.prepare` 已移除；`lib/client.js` `ed72fe4d…` / `lib/window.js` `0cb4b0cd…` / native shell `ad975b38…` 与仓库构建逐项一致。
- **安装 desktop profile**：先把旧包（0.5.32）备份到 `/tmp/dsh-commander-before-release-0.5.33/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（`application=restart-required`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.33/dsh-commander-0.5.33-release.tgz` → **version 0.5.33、application `restart-required`**（`restartReason=unmanaged-plugin`、warnings `[]`）。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.33`、`prepare? False`；profile dependency 指向 v0.5.33 release tarball；已安装 `lib/client.js` / `lib/window.js` / native shell SHA 与仓库构建逐项一致；已安装 Host 三个 bridge 文件也与仓库构建一致（含 v0.5.32 的并发修复）。
- **生效方式**：本轮只改 Client 样式（`lib/client.js` / `lib/window.js` 更新，Host/native 未改）。安装已生效为磁盘新包，但当前 DSH 进程仍是旧 bundle（`restart-required`）：请用户**手动硬刷新（⌘R）**；若仍加载旧 Client，再**手动完全退出并重开 DSH**。未自动重启、未创建定时/重启任务。

## 6. 未验证项与风险

- 未在重启后的 live desktop 页面逐项目检（规则：不自动重启 DSH）；当前已安装新版本，需用户手动硬刷新或重开 DSH 生效。
- 未重编 native（本轮未改 native 源码；沿用与 v0.5.31/v0.5.32 相同、SHA256 一致的预构建二进制 `ad975b38…`）。
- 交互态中的 `pending-dispatch` / `filter-match` / `anchor` / `card-dim` 由手动写入产品真实 `data-*` 属性模拟（hover/focus 为真实鼠标/键盘焦点）；已清定时器避免重渲染，但未遍历真实筛选面板的每一种点击组合。
- 只在 Chrome 159（macOS）与真实 Chromium 内核验证；`mask-image` 依赖现代浏览器（已带 `-webkit-` 前缀）；未在 Safari/Firefox 实测。
- 亚像素抗锯齿残留：修复后仍最多 0.49px 向外、覆盖最多 0.318 的 AA 过渡像素（属圆角边缘正常抗锯齿；按 ≥50% 覆盖率口径外突像素为 0）；未测高 DPI 屏幕（截图用 dsf=1/2）。
- 未跑 Host e2e（本轮未改 Host/native）；未在真实生产 DSH 页面触发 hover/Focus 的完整端到端走查。
- 1px 级舍入/浮点：外突定义为轮廓外 >0.01px；以像素中心/覆盖率口径而非矢量数学断言，属于接受的方法学近似。
