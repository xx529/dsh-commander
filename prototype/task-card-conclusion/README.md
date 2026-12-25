# 待验收卡 · 角标 + 底部关键词 · 第 2 轮关键词重设计 + 第 3 轮按批注修订

> 2026-12-24 · taskId `task_my1lwn15249860` · **只做原型与评估**：不改生产代码、不发布、不安装、不改 DSH 配置、不碰验收/审批逻辑。
> 本轮批注原文：「角标+底部关键词，这个方案，但是关键词的样式不好看，关键词最多给5个，应该要直接列出来，不能收起，这里重新设计一下」。
> **第 4 轮（v0.5.1）**：待报卡已有「待报」徽标，不再显示「待整理」角标（用户：待整理和待报重复了，保留待报即可）；其它角标与关键词逻辑不变。
> **第 5 轮（v0.5.2）**：去除关键词 chip 的 hover/focus tooltip（tone 含义说明与「点击查看完整结论」提示）；点击定位/高亮、键盘可达与角标 verdict tooltip 保留。
> **第 6 轮（v0.5.3）**：去除角标 verdict 的 hover/focus tooltip（所有 verdict 均无提示框）；原型 `#tip`/`.tip`/`data-tip` 与旧解释文案全部删除；角标视觉/语义、点击开详情、键盘可达、关键词点击高亮不变。
> **已落地**：本设计已按第 3 轮批注在 dsh-commander **v0.5.0** 正式实现（Host 存储/投影 + Client 卡片 & 详情）；契约见 `docs/architecture/conclusion-tags-contract-patch.md`，验收见 `docs/validation/conclusion-tags-2026-12-25/REPORT.md`。以下原型/截图保留为设计依据。
> **第 12 轮（v0.5.11）**：待验收卡结论关键词区加外围框（仅看板卡的 `.rc-kw--board`，不是详情/空记录）：`padding: 4px 7px; border-radius: 7px; border: 1px solid color-mix(text 10%, line); background: color-mix(text 3%, card-bg);`，与运行中工具框同规格。chip 的 tone ICON/文字色/间距/≤5 直列全部不变；外框占宽使 196 的 5 词由 3→4 行、164 起部分卡多一行（高度见 3.2），仍无裁切/横向滚动。旧记录/待报的空 `.rc-kw--empty` 无框；TaskModal/drawer 不加框。`verify.mjs` **73/73**；22 张截图 + 3 张对比图重拍。
> **第 11 轮（v0.5.10）**：icon 与文字之间再空 2px（实测 2→4px）：padding-left +2 / padding-right −2、icon margin-left −2 / margin-right +2 再平衡 → chip 总宽、文本可用宽度、四档高度/换行/≤5 直列/分割线全不变；`positive` 文字也染对应绿色（`color-mix(tone 34%, --text)`，与 risk 同级），neutral 仍中性、warn 24%/risk 34% 不变。`verify.mjs` **73/73**；22 张截图 + 3 张对比图重拍（含亮色）。
> **第 10 轮（v0.5.9）**：每个结论关键词 chip 前的 5px 圆点 → 按 tone 语义的 ICON：`positive=check` / `neutral=info` / `warn=alert` / `risk=cross`（内联 SVG 10px，`currentColor` 随 `--tone`；负左 margin 抵消宽度 → 文本起点与换行/高度与圆点版完全一致，无圆点残留）。`verify.mjs` **73/73**；22 张截图 + 3 张对照图全部重拍。
> **第 3 轮按用户补充批注修订（2026-12-25）**：关键词块移到发丝分割线**上方**——顺序 = 标题/身份区 → **结论关键词** → 发丝分割线（`.dshc-board-card-foot` 的 border-top / 原型 `.tc-foot` 的 border-top） → 时间脚标/操作区。角标、≤5 全直列、tone 圆点、样式与交互不变；投影响应。</br>生产实现同步：`.dshc-concl-kw` 在 `.dshc-board-card-foot` 之前；第 12 轮起看板卡关键词块有独立圆角外框（四边 1px），footer 的发丝 `border-top` 仍在其下方；详情/空记录不加框。详见 `packages/dsh-commander` 改动与 `docs/validation/conclusion-tags-*/REPORT.md`。

![C 方案 · 四档卡宽对照（暗色）](shots/compare-dark.png)

![5 个关键词样卡 · 四档卡宽对照](shots/compare-five-dark.png)

## 0. 本轮改了什么

1. **收敛到用户选定的 C 方案**：原型不再提供 A/B 切换；页面只演示「角标验收徽章 + 底部关键词」。上一轮 A/B 的界面与 `+N` 浮层相关代码已从原型移除。
2. **关键词视觉重做**：从上一版的「彩色文字 + 彩色描边 + 彩色浅底」改成
   **中性浅底标签（发丝内描边）+ 左侧 tone 语义 ICON + 文字**：第 11 轮起 positive（34%）与 risk（34%）、warn（24%）轻染文字，neutral 仍中性；第 10 轮起为 tone ICON（此前为 5px 色调圆点）。
   角标结论徽章（填色 + 图标）保持为第一层语义；关键词退为第二层，不再整片染彩。
3. **最多 5 个，全部直接列出，不收起**：删掉 `+N`、`收起`、展开浮层、整行 overflow 截断与「展开更多」逻辑。
   关键词是卡片底部的一个 flex-wrap 标签流；**所有 ≤5 个关键词都渲染在 DOM 里**，按宽度自然换行，不隐藏、不折叠、不省略。
4. **长词处理**：单个关键词过长时，在 chip 内部折行（`white-space: normal; overflow-wrap: anywhere; max-width: 100%`），**不截断、不丢字**；ICON 跟随首行。
5. **252 / 220 / 196 / 164 四档卡宽 + 390 窄屏 + 深/浅主题** 全部重拍；数据补了 5 个关键词的真实样例（v0.4.18、football-lab），并把边界样例改成「6 个输入 → 只渲染前 5 个」与「超长词」。
6. **Host 复核**：结论关键词上限 **4 → 5**，只影响 `schema` 校验上限、report 入参说明与归一化截断长度；`conclusionTags` 仍是可选字段 → **无 DDL、无迁移、向后兼容**。
   因 C 方案不需要「一句话结论」，**`conclusionHeadline` 不再作为最小改动的必需项**（建议 v1 不做）。
7. **第 3 轮补充**：按用户批注把关键词块移到发丝分割线**上方**（`.tc-foot` 保留 border-top，`.rc-kw` 不再画上边线）；重新实测四档卡宽高度、重拍全部截图；verify 新增 DOM 顺序/边框断言（55/55）。
8. 回归：`node verify.mjs` **73/73 通过**（`verification.json`；第 10 轮 ICON 断言 + 第 11 轮间距/positive 绿字/亮色断言）。

---

## 1. 怎么打开

```bash
# 直接打开：无依赖、无网络请求、file:// 即可（顶栏是原型工具，不属于产品 UI）
open "/Users/lzx/Documents/GitHub/dsh-commander/prototype/task-card-conclusion/index.html"

# 或本地静态服务（可选）
python3 -m http.server 8791 --directory "/Users/lzx/Documents/GitHub/dsh-commander/prototype/task-card-conclusion"
# http://127.0.0.1:8791/index.html
```

顶栏控制：**主题** 暗/亮 · **卡宽** 252/220/196/164（对应真实看板 5 列：默认约 252，最小列 180 → 卡约 164）· **视口** 桌面 / 窄屏 390（只留待验收一列）· **数据**（见 §5.2）· **边界样例**（5 张合成）。没有方案切换器了：C 是唯一方案。

| URL 参数 | 取值 | 作用 |
|---|---|---|
| `theme` | `dark` `light` | 明暗（token 同看板） |
| `width` | `252` `220` `196` `164` | 卡片宽度 |
| `viewport` | `desktop` `narrow` | 桌面 5 列 / 390 窄屏单列 |
| `mode` | `structured` `detail` `snapshot` | 目标态（Host 下发标签）/ 现状·拉详情 / 现状·仅快照 |
| `boundary` | `1` | 追加 5 张合成边界样例 |

文件：`index.html` `styles.css` `app.js` `data.js` `gen_data.py` · `shots/`（22 张图 + 3 张对照 + layout.json；C-tooltip.png 已随第 6 轮移除）· `verify.mjs` → `verification.json` · `capture.mjs` · `compose_compare.py`。

---

## 2. 截图索引

| 截图 | 看什么 |
|---|---|
| `shots/compare-dark.png` / `compare-light.png` | **四档卡宽总览**（252/220/196/164，暗/亮）——本轮主图 |
| `shots/compare-five-dark.png` | **5 个关键词样卡**（v0.4.18）在四档卡宽下：全部直列、3→5 行 |
| `shots/C-dark.png` / `C-light.png` | 252 宽完整界面（暗/亮） |
| `shots/C-w220.png` / `C-w196.png` / `C-w164.png` | 四档卡宽单张 |
| `shots/C-five-w252.png` / `C-five-w220.png` / `C-five-w196.png` / `C-five-w164.png` | 滚到 5 词样卡的近景 |
| `shots/C-light-w220.png` / `C-light-w196.png` / `C-light-w164.png` | 亮色窄卡 |
| `shots/C-mobile.png` / `C-light-mobile.png` | 390 窄屏（只留待验收；可点高度 24px） |
| `shots/C-drawer-tag.png` / `C-light-drawer.png` | 点关键词 → 详情结论区定位并高亮该词 |
| `shots/C-boundary-top.png` / `C-boundary-bottom.png` / `C-boundary-w164.png` | 边界：待报 / 缺证据 / 部分交付 / 旧记录 / 6→5 上限与长词折行 |
| `shots/detail-mode.png` / `detail-mode-w164.png` / `snapshot-mode.png` | 现状两种数据模式（拉详情首句 / 仅快照计数） |

---

## 3. 关键词视觉重做（本轮核心）

### 3.1 旧样式的问题 → 新规则

| 上一版（被批「不好看」） | 本轮 |
|---|---|
| 彩色文字 + 彩色描边 + 彩色浅底；4 个标签 4 组彩块，信息层级被打散 | **中性浅底 + 发丝内描边 + 左侧 tone 语义 ICON**；第 11 轮起 positive 绿/risk 红/warn 琥珀轻染文字，neutral 中性，整卡不再变成彩虹 |
| `+N` 虚线按钮、点开浮层、点开收起 / 展开；关键词被藏起来 | **≤5 个全部直列**，自然换行；**没有 `+N`、没有浮层、没有收起**（页面中不存在 `.rc-more` / “+数字” / “收起”） |
| 圆点紧贴文字、10px 偏小、行高 16 挤 | 标签 10.5px / 500 字重 / 15px 行高，`2px 7px 2px 6px` 内边距（约 20px 高），圆角 5px；行距 4px、列距 5px；hover 提亮；focus-visible 2px accent |
| 关键词轨没有明确“区块”边界 | 身份区之后 → **关键词块（第 12 轮起有圆角外框）** → **发丝分隔线**（`.tc-foot` 的 border-top）→ 时间/能力脚标；关键词在卡片主体内、**在分割线上方**（第 3 轮）；第 12 轮外框是四边 1px，footer 分割线仍独立保留 |
| 48 字口径混用（角标/标题/元信息都用近似大小） | 明确层级：标题 13.5/650 → 关键词 10.5/500 → 元信息 10/400 → 脚标 9.5/400 → 角标 9/600 |

**新的标签组件规格**

```
.rc-kw                 flex; flex-wrap: wrap; gap: 4px 5px; 基础规则无边框/背景
                       （在身份区之后、.tc-foot 之前；.tc-foot 的 border-top 是下方发丝分割线）
.rc-kw--board          第 12 轮：看板待验收卡关键词外围框 —— padding 4px 7px；radius 7px；
                       border 1px solid color-mix(text 10%, line)；
                       background color-mix(text 3%, card-bg)；空记录/详情不套 .rc-kw--board
.rc-kw-chip            默认中性底 rgba(text 4.8% 暗 / 4.2% 亮) · 内描边 8.5% · 圆角 5px
                       font 10.5px / 500 / 15px · padding 2px 5px 2px 8px（第 11 轮；原 2px 7px 2px 6px）· align-items:flex-start
                       white-space: normal; overflow-wrap: anywhere; max-width: 100%（长词 chip 内折行）
.rc-kw-icon            tone ICON（内联 SVG，10px；viewBox 0 0 12 12，stroke=currentColor）
                       positive check · neutral info · warn alert · risk cross
                       margin: 2.5px 4px 0 -4px（第 11 轮：icon→text gap 2→4px；与 padding 再平衡，chip 总宽/文本可用宽与旧版相同、文本起点 +2px）
                       颜色 = --tone；positive #57d9a3/→ 亮 #0a7f5d；neutral #9fb0c7/→ #5c6c83；
                       warn #f2c15c/→ #a15c08；risk #ff7e7e/→ #c53737
                       窄卡 9px/8.5px；旧 `.rc-kw-dot` 已删除
.rc-kw-text            默认 --text-2；positive 轻染 34%（第 11 轮）、risk 34%、warn 24%；neutral 仍中性
```

- 不再给整片 chip 上彩色底/彩色描边：色相只留给 **① 角标 verdict 的填色徽章**（第一层）、**② tone ICON**、**③ 风险/待确认词的轻染文字**。
- ICON + 文字，不靠颜色单独传意（文字本身就是结论；第 5 轮起不再有悬停说明）。
- 暗/亮两套 token 都在 `styles.css` 顶部；容器查询再按卡宽收字号、内边距与 ICON 尺寸（10 → 9 → 8.5px）。

### 3.2 版式与高度预算（实测）

> 1440×960、无头 Chrome via CDP、暗色、`mode=structured`；高度取卡片 `getBoundingClientRect().height`，行数按 chip 的实际 `top` 去重。

| 卡（关键词数） | 252 宽 | 220 宽 | 196 宽 | 164 宽 |
|---|---|---|---|---|
| us-east 核实（4 词） | **197.3px** · 2 行 | 211px · 3 行 | 211px · 3 行 | 233px · 4 行 |
| v0.4.18 发布安装（5 词） | **220.3px** · 3 行 | 211px · 3 行 | 233px · 4 行 | 255px · 5 行 |
| Qwen Demo（3 词） | 197.3px · 2 行 | 211px · 3 行 | 211px · 3 行 | 211px · 3 行 |
| 边界·长词 5 词（`synthetic-long`） | 266px · 5 行 | — | — | 311px · 5 行（其中 4 个 chip 内部折 2 行） |

- 关键词块高度（`rc-kw--board` 外框后）：252 宽 4 词 = **52px**；5 词 ≈ 74px；164 宽含长词 5 词 = **172px**（卡 311px）。外框四边 1px，下方 `.tc-foot` 仍保留 1px `border-top` 发丝分割线（`getComputedStyle` 断言：foot 1px / board kw 1px；基础 `.rc-kw` 仍无 border/background）。
- **对比上一轮 C**（同一张 us-east 卡、当时关键词折叠 +N）：161.3px → 187.3px（全直列）→ **197.3px（第 12 轮 + 外框）**。上一轮 C 是「最省高度」；本轮按「全部直列 + 外框」的要求更高。
  **这就是取舍**：不收起 = 不丢信息/不用点，代价是卡更高（252 典型 197–220px，960 高的列约能看到 3–4 张卡）。
- 缓解办法（不再回收起）：① 关键词控制在 5 个内、每个 12–16 字以内（Host 截断）；② 宽度收窄时降字号/内距（已做：10.5 → 10 → 9.5px；ICON 10 → 9 → 8.5px；负左 margin 抵消宽度）；③ 卡宽 164 是手动收窄后的极限状态，5 词/长词会到 255–311px —— 如不希望这么高，优先保持列宽 ≥196px。第 12 轮外框占宽令 196 的 5 词（v0.4.18）与 164 的若干卡多 1 行；全部仍无溢出/裁切。

### 3.3 数量 / 换行 / 长词规则

- **数量**：最多 5 个。原型渲染 `tags.slice(0, 5)`；超过的丢弃（数据里 `synthetic-long` 故意放 6 个，页面只渲染前 5 个，第 6 个不出现；verify 已断言）。
- **默认换行**：flex-wrap，一行放不下就换下一行，**绝不溢出、绝不出现横向滚动、绝不隐藏**。252 宽时 4 词通常 2 行、5 词 3 行；164 宽基本一列 4–5 行。
- **单个词过长**：让 chip 占满一行，在主容器内换行（不省略号）；如 `desktop 安装返回 restart-required` 在 164 宽会占两行（chip 高 32px，ICON 在首行）。
- **不设 max-lines / clamp**：因为不能收起，所以不会把任何标签裁掉。
- **不换字**：顺序 = 报告工具给的顺序（由指挥官按重要性排序）；不重排、不去重（Host 归一化时去重）。

### 3.4 交互：保留 / 删除

| 交互 | 本轮 |
|---|---|
| hover / focus 关键词 | ❌ **第 5 轮删除**：不再有 tooltip（无 tone 含义说明 / 点击提示）；仍是原生 `<button>` + `aria-label` |
| hover / focus 角标 verdict | ❌ **第 6 轮删除**：不再有任何 tooltip（无 `.dshc-concl-tip` / `data-tip` / 旧解释文案）；视觉、语义、`aria-label`（仅「验收结论：{label}」）、点击开详情、键盘可达不变 |
| click 关键词 | ✅ 保留：打开详情抽屉，滚到「结论」区，**高亮被点的词**（`data-highlight`），有 1.1s 脉冲 |
| click 角标 / 整卡 | ✅ 保留：打开详情（与现有看板 `openDrawer` 同语义） |
| `Esc` / 点遮罩 | ✅ 关闭详情 |
| 键盘 Tab / Enter | ✅ 关键词是 `<button>`，聚焦有 outline；卡片本身可聚焦；卡片聚焦时 Enter/Space 打开详情 |
| **`+N`、hover 全量浮层、点击展开/收起** | ❌ **删除**（关键词不再有关联的隐藏内容） |
| 标题复制 / 字段筛选 / 密度 / 验收按钮 | 仍只是 toast「原型不执行」——不碰验收逻辑 |

### 3.5 窄屏 390 与 164 极限

- **390 窄屏**（`viewport=narrow`，只留待验收列）：看板 390、卡 350、内容 ~326；首卡 4 词分 **2 行**（3+1），5 词样卡 **2 行**（3+2）；关键词点击高度 **24px**（`min-height` 24 + 居中）；无 hover 依赖：第 5 轮已去掉关键词 tooltip、第 6 轮去掉角标 verdict tooltip；文字本来就在卡上，点击直接进详情。
- **164 宽**（真实看板最小列 180 → 卡 163.2）：字号/内距/ICON 降档；4 词 4 行、5 词 5 行；长词内部折行（32px 高）；x 方向没有任何溢出（verify 断言 allIn + `scrollWidth <= clientWidth`）。
- 头发丝、边框、标签底色在 164 下保持同样结构，只缩字号，不换版式（无“窄宽隐藏关键词”的降级）。

---

## 4. 数据口径

`data.js` 的标题、需求、工作区、轮次、时间、`acceptanceCount`、`evidenceInsufficientCount`、`reportOutcome`、`reportSummary`、`acceptance[]`、`reportMaterials` 数量均来自只读副本 `~/.dsh/storages/commander/commander.sqlite3`（先 `cp` 到 `/tmp/commander-readonly-copy.sqlite3` 再读，不打开 live 库）。标签与 headline 是**原型示意**（由真实 `reportSummary` 原文人工提炼），库里还没有 `conclusionTags` 字段。

| # | 任务 | 工作区 · 需求 | 轮 | 验收/证据 | 关键词（示意，≥本轮看到的数量） |
|---|---|---|---:|---|---|
| 1 | 核实us-east-1站点是否有qwen实时模型 | Research · 实时语音对话选型 | 1 | 5 / 5 | `美东未上架`(风险) `仅北京/新加坡`(中性) `美东仅非实时`(中性) `网关可达≠模型可用`(待确认) — 4 |
| 2 | 发布指挥官设置页摘要修复并安装 | dsh-commander · 指挥官设置页工作区同步 | 1 | 5 / 5 | `v0.4.18 已发布`(正向) `已装 desktop`(正向) `待手动重启`(待确认) `三份资产已核对`(正向) `1231 测试通过`(正向) — **5** |
| 3 | 构建Qwen Omni实时语音Web Demo | Research · Qwen Omni 实时语音 Demo | 3 | 5 / 5 | `空转写气泡已修`(正向) `34/34 测试通过`(正向) `真实服务未验证`(待确认) — 3 |
| 4 | 查看并评估football-lab新增issue | football-lab · football-lab issue 评估 | 3 | 3 / 3 | `7 处文档补齐`(正向) `31 测试通过`(正向) `已推送 main`(正向) `labd 已重启`(中性) `防漂移断言扩展`(正向) — **5** |
| 5 | 拉取companion-life-ui仓库到Ubuntu工作区 | Ubuntu-agent-workspace · companion-life-ui 仓库拉取 | 2 | 3 / 3 | `485 字摘要已写入`(正向) `依据已核对`(正向) `未改仓库`(中性) — 3 |
| 6 | 排查Ubuntu-agent-workspace访问GitHub的TLS错误 | Ubuntu-agent-workspace · GitHub 访问故障 | 1 | 4 / 4 | `根因：DNS 劫持`(风险) `透明代理 EOF`(风险) `临时：DoH 绕行`(待确认) `本机侧正常`(中性) — 4 |
| 7 | 调研辅助AI做科学实验的方法类skill | Research · 科学实验 AI Skill 调研 | 1 | 5 / 5 | `无全流程通用 skill`(待确认) `模块化供给已有`(中性) `建议自建四关卡`(中性) `仅调研未安装`(中性) — 4 |

**本轮数据改动**：v0.4.18 新增 `三份资产已核对`（来自摘要「三份资产回下载核对一致」）、football-lab 新增 `防漂移断言扩展`（来自摘要「扩展 test_mcp_skill_docs 断言防漂移」）→ 得到 5 词真实样卡；`synthetic-long` 改为 6 个输入（渲染只取前 5）+ 2 个超长词。`task_my1ha3c78d00cf`（companion-life-ui 整合千问）仍为真实 running、无报告，只在边界里合成「待报」态。

**边界样例（合成，带 `合成` 徽标）**

| id | 演示 | 期望 |
|---|---|---|
| `synthetic-pending` | 待报：auto-review 后报告未整理 | **只保留已有「待报」徽标**（第 4 轮：不再显示「待整理」角标）；关键词块只有「报告整理中，暂无结论可展示」；无关键词 |
| `synthetic-gap` | 1 条验收项缺证据 | 角标「缺 1 项」红色；4 个关键词仍在（有结论 ≠ 证据齐） |
| `synthetic-partial` | outcome=partial、证据齐 | 角标「部分交付」；5 个关键词；detail/snapshot 模式退化为「证据 5/5」（当前接口拿不到 reportOutcome） |
| `synthetic-legacy` | 旧记录无 reportSummary/无标签 | 角标「4/4」+「暂无结论标签（旧记录或未产出）」 |
| `synthetic-long` | 6 个输入（含 2 个超长词） | 只渲染前 5 个、全部直列；252 宽 5 行（卡 266px）；164 宽 5 行且 4 个 chip 内部 2 行（卡 311px） |

---

## 5. Host 改动复核

### 5.1 结论不变 + 上限 4 → 5 的影响

上一轮结论保持：**纯前端做出「结论标签」只能拿到证据计数（或拉详情看原文首句），正式支持仍需 Host 改动**。本轮 C 方案对 Host 的影响只有一处常量级差异：

| 项 | 上一轮 | 本轮（C + ≤5 直列） |
|---|---|---|
| `conclusionTags` 上限 | ≤4 | **≤5** |
| `ReportSummary.conclusionTags?: ConclusionTag[]` | 同 | 同（可选，无 DDL，`extra_json` 已承载） |
| `commander_task_report` 入参 `conclusionTags` | 可选 | 可选（说明改 ≤5） |
| `isReportSummary` 校验 | 0–4 | **0–5**（每条 text 1–16 / tone enum） |
| 归一化截断 | `slice(0,4)` | **`slice(0,5)`** |
| 客户端类型 | `ConclusionTag[]` | 形状不变；渲染不再做 overflow/收起，`slice(0,5)` 仅作防御 |
| `conclusionHeadline` | 可选字段，为 B 方案 | **C 方案不用**：建议 v1 不做；如以后要「一句话结论」再加（纯可选、不影响现有） |
| 快照 / SSE 字段 | `conclusionTags?` + `reportOutcome?` | 同；SSE 仍复用整行 `task.updated`（`buildTaskView`），无新事件 |
| 详情 / 历史轮次 | `reportSummary`、`acceptanceHistory[].reportSummary` 自动透传 | 同；历史轮次的 `reportSummary` 也自动带上新字段 |
| 清空 / 归档 | 随 `reportSummary` 生命周期（`applyDispatch` 已有） | 同，无新增代码 |
| DB DDL / 迁移 | 无 | **无** |

> 一句话确认：**除 `≤4 → ≤5` 的校验/截断上限外，Host 改动评估没有变化；仍是可选字段、向后兼容、无 DDL、无迁移。**

### 5.2 现状能显示什么（为本轮结论提供依据，未变）

| 模式 | 前端拿到什么 | 卡片能显示 | 局限 |
|---|---|---|---|
| **snapshot**（现状） | `acceptanceCount` / `evidenceInsufficientCount` / `reportPending` | 只有「证据 5/5 / N 项缺证据 / 待整理结论 / 无验收项」 | 零 Host 改动；无任何结论文字；无 outcome → 做不出「部分交付」 |
| **detail**（现状 + 每卡详情） | 再加 `reportSummary` / `acceptance` / `materials` / `timeline` | verdict + `reportSummary` 首句原文 | N 卡 N 次 GET；详情载荷不轻（sessions/dispatches/timeline）；不随 SSE 实时；首句 8～200 字不可控；无短标签/色调；`reportOutcome` 仍拿不到（`synthetic-partial` 在 detail 模式退化成「证据 5/5」，verify 断言） |
| **structured**（目标态） | `TaskView.conclusionTags[]` / `reportOutcome?` | 角标 verdict + 0–5 个关键词全直列（本地渲染，无额外请求） | 需 Host 改动（见 5.3） |

### 5.3 推荐的最小 Host 改动（按 C 修订）

仍只做加法、不碰状态机/门控/验收：

1. **`src/host/schema.ts`**：新增 `ConclusionTone` / `ConclusionTag { text; tone }`；`ReportSummary` 加 `conclusionTags?: ConclusionTag[]`；`isReportSummary` 允许 0–5 条且每条 `text` 1–16 字、`tone` 四选一。`ReportSummary` 已挂在 `TaskRecord` 与 `AcceptanceRound` 上 → 归档/清空自动跟随（`dispatch/service.ts:412-468` 不用改）。**无 DDL**：`mappers.ts` 的 `TASK_CORE` 之外字段进 `extra_json`。
2. **`src/host/tools/index.ts`**：
   - `commander_task_report.parameters` 新增可选 `conclusionTags: Array<{text, tone?}>`（**≤5**、≤16 字；描述：从本次报告窗口提炼结论短词，不新增事实，不复述验收计数）。
   - execute 归一化：trim/折空白/去空/去重/`slice(0,5)`/首 16 字（截断）/非法 tone → neutral；**永不因标签不合格拒绝整份 report**。
   - `reportFields()` 构造 `reportSummary` 时带上 `conclusionTags`（`summary` 非空已强制 → 一定写）；同状态更新与状态迁移两条路径共用。
   - `summaryView` 透传 `conclusionTags`；`commander_task_get` 输出 schema 的两处 `reportSummary`（当前 + `acceptanceHistory[]`）加对应可选定义（`tool-output-schema.test.ts` 会校验）。
3. **`src/host/api/state.ts`**：`TaskView` 加 `conclusionTags?: ConclusionTag[]`、`reportOutcome?: ReportOutcome`；`buildTaskView()` 条件拷贝 `task.reportSummary?.conclusionTags` 与 `task.reportOutcome`。快照 `GET /commander/state` 与 SSE `task.updated`（`host/index.ts:207-243`）共用 → 一次改动两处生效；`tasks.changed` 不动。
4. **`src/host/api/routes/handlers.ts`**：详情 `reportSummary`（`:207`）与 `acceptanceHistory` 的 `...round` 展开已自动带字段；如要在详情显示「部分交付」再加 `reportOutcome`（当前没返回）。
5. **提示词**：`src/host/session/prompt.ts:17`（4a）、`src/host/tasks/session-stopped-notice.ts:119`、report description 里各补一句「用 conclusionTags 给 ≤5 个结论短词」。
6. **客户端**：`types.ts` 加字段；`BoardPage.tsx` 只在 `column.id==='review'` 的卡上渲染角标（title 右上角）与 `.rc-kw` flex-wrap 关键词块（`.slice(0,5)` 防御）；`TaskModal.tsx` 详情用同一组标签（可高亮选中词）；`locales.ts` zh/en 加固定文案（正向/中性/待确认/风险、待整理结论、N 项缺证据、部分交付、暂无结论标签…）；`styles.ts` 加 `.rc-verdict--c` / `.rc-kw*` 与容器查询。**不再需要** `+N`/浮层/展开代码 → 客户端比上一轮更简单。
7. **契约与测试**：`docs/architecture/task-state-machine-final.md:217` 的 `commander_task_get` 输出字段、report 字段说明处补 `conclusionTags`（或加一份 contract patch）；单测 `report-tool.test.ts` / `schema.test.ts` / `tool-output-schema.test.ts` / `task-query.test.ts`；集成 `m2-board.test.ts`（快照/详情/SSE 有新字段，下一轮归档、当前清空）；客户端 `board.test.ts` + harness（角标 + 5 个关键词全列、无 +N）。

**兼容**：新旧 Host/Client 四向安全（新字段全部可选）；旧记录 → 无 `conclusionTags` → 只显示角标 verdict + 灰字「暂无结论标签」；新 Host + 旧 Client 忽略额外字段；新 Client + 旧 Host 字段 undefined → 同上降级；同一轮重新 report 覆盖；下一轮 dispatch 时 `reportSummary` 归档到 `acceptanceHistory` 并清空当前（标签随摘要走，自动）；回滚只需回退包。**无需配置开关**，用「字段是否存在」做特性检测。

**风险（本轮不变）**：模型写的标签可能夸大 → tool 说明禁止新增事实、verdict 仍由系统按 evidence 计数派生、缺证据时角标同时变红、点开详情能看到摘要原文与验收项；tone 误标 → 颜色仅辅助、文字为主；标签过长/5 个导致卡高 → Host 截断 5×16，客户端自然换行（本原型实测）；`reportOutcome` 是新暴露字段 → add-only、旧数据缺省。

### 5.4 备选方案（不变，简表）

| 方案 | Host 改动 | 结论文字 | 结构化/色调 | 建议 |
|---|---|---|---|---|
| **① report 产出 `conclusionTags` → 快照/SSE** | ~4 个 Host 文件 | ✅ 短标签 | ✅ | **推荐** |
| ② 快照附带 `reportSummary` 截断 | 更小（投影多带一字段） | 原文长句 | ❌ | 过渡；仍要前端猜首句 |
| ③ 纯前端逐卡 GET 详情 | 0 | 首句原文 | ❌ | 只适合原型/极小看板 |
| ④ Host 二次模型抽取 | 大且脆 | 自动 | 半 | 不推荐 |
| ⑤ 把结论写进 title/requirement | 0 | ✅ | ❌ | 不推荐（污染语义） |

---

## 6. 仍需你拍板

1. **关键词新样式是否通过**（中性底 + tone ICON（第 10 轮起）+ 轻染；暗/亮都看了后）；若仍不满意，请指一个方向（更实/更轻/无底色/更大字号…），下一轮只调 chip 视觉。
2. **tone 是否落库**：`{text, tone}` 4 档（本轮视觉）；或先只存 `text[]`（无彩点/统一中性，仅角标 verdict 上色；视觉会少一层信息）。
3. **长度上限**：5 个已定；每个 16 字是否可接受（164 + 长词的最坏卡高 311px）还是收紧到 12 字？（超限 Host 截断，不拒绝报告）
4. **是否接受新的高度预算**（不回收起）：252 宽 4–5 词 = 197–220px；164 宽 5 词 = 255px（长词 311px）；如不接受，只能放宽「不能收起」或在更窄列禁用关键词（不推荐）。
5. **`conclusionHeadline` 是否留到以后**：C 不需要；建议 v1 只加 `conclusionTags`。
6. **是否只在 `review` 状态下发** `conclusionTags / reportOutcome`（省快照体积）还是所有状态都带（详情历史也能用）？
7. **是否先上零 Host 的 1.0**：只加「证据 5/5 / N 项缺证据 / 待整理结论」角标（客户端已有 `acceptanceCount` 等字段），先拿反馈再做 Host 的 1.1？

---

## 7. 验证记录

`node verify.mjs` → **73/73 通过**（`verification.json` 有每次 DOM 读数）。覆盖：

- 7 张真实卡、28 个关键词全部渲染（`4+5+3+5+3+4+4`）、没有任何 `.rc-more` / `.rc-pop` / “+N” 文本 / “收起” / 隐藏关键词；
- 首卡 4 词 2 行、第二卡 5 词 3 行；四档卡宽下 5 词均完整显示（2–5 行）、不溢出容器、无 ellipsis 裁切、无横向滚动；
- 长词在 164 宽 chip 内部折成 2 行、全部可见（`wrapped=4`、`allIn=true`）；`synthetic-long` 6 个输入只渲染前 5；
- 边界：待报（**不再显示角标**，只保留「待报」徽标 + 说明）、缺证据（「缺 1 项」+ 4 词）、partial（「部分交付」+ 5 词）、旧记录（「4/4」+ 暂无结论标签）；
- 交互：hover/focus 关键词与角标 verdict 均不出现 tooltip（第 6 轮：无 `#tip` / `[role=tooltip]` 元素、无 `data-tip`、无旧解释文案）；点关键词 → 详情 + 高亮 + 定位提示；**键盘 focus 后 Enter / Space 原生触发详情并高亮（Chrome CDP 实测）**；点角标 → 详情不高亮关键词；Esc；整卡点击；遮罩；详情里 5 个标签与卡片一致；
- 亮色主题（token 与暗色不同）；窄屏 390（单列、卡 350、28 个词全在、点击高 24px、无横向滚动）；
- 现状两种模式：detail 只有首句摘录（无 `rc-kw`）、snapshot 只有证据计数徽章；detail 下 partial 退化为「证据 5/5」；
- 无页面异常 / console error。

**重跑**：

```bash
cd "/Users/lzx/Documents/GitHub/dsh-commander/prototype/task-card-conclusion"
node verify.mjs     # 写 verification.json（headless Chrome :9583）
node capture.mjs    # 重拍 22 张 + shots/layout.json（:9581）
python3 compose_compare.py  # 生成 compare-dark / compare-light / compare-five-dark
```

**未做 / 未验证**：本原型目录不改生产；生产由 `packages/dsh-commander` v0.5.9 单独实现（`ConclusionToneIcon.tsx`）、未提交、未发版/装包/重启、未改 `~/.dsh` 配置；没有在真实 DSH 看板里挂载这个静态原型（token/样式取自 `styles.ts` / `board-colors.ts` 现有值）；没有跑 WCAG 对比度审计（只做明暗两套 token + 场地/文案冗余）；没跑 Safari/Firefox（Chrome all）；**标签/关键词是原型示意，不是库内字段**。

---

## 8. 来源索引（只读，行号以当前 master 087bc4e 附近为准）

- 看板卡渲染 / 徽标：`src/client/BoardPage.tsx:1462-1470`、`:1471-1720`
- 详情验收与摘要：`src/client/TaskModal.tsx:1420-1456`、`:1908-1912`
- 客户端类型：`src/client/types.ts:365-433`、`:634-641`、`:771-797`
- 客户端 `task.updated` 整行覆盖：`src/client/state.ts:276+`
- 快照 TaskView 构建：`src/host/api/state.ts:53-111`、`:247-319`（`:292-293` 计数）
- SSE 广播：`src/host/index.ts:207-243`、`:246-278`
- report 工具：`src/host/tools/index.ts:1536-1569`（入参）、`:1713-1720`（reportFields）、`:1721-1786`
- get 输出 / summaryView：`src/host/tools/index.ts:224-228`、`:671-692`、`:784-827`
- 记录 schema：`src/host/schema.ts:305-309`、`:321-387`、`:669-673`、`:745-790`
- SQLite extra_json 映射：`src/host/store/sqlite/mappers.ts:24-29`、`:41-79`
- 详情接口：`src/host/api/routes/handlers.ts:186-212`（没有 reportOutcome）
- 轮次清空/归档：`src/host/dispatch/service.ts:412-468`
- 提示词：`src/host/session/prompt.ts:17`、`src/host/tasks/session-stopped-notice.ts:119`
- 看板列色：`src/client/board-colors.ts`；卡片样式基线：`src/client/styles.ts:404-425`、`:782-1005`
