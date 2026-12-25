## v0.5.14 — 待验收卡 UI 第 3 轮微调

基于 v0.5.13（`93f7aff`）统一发布，仅 Client 展示层；v0.5.12 foreign-sessions 与 v0.5.13 全列统一结构/全部交互保留。

### 改动

- **工作区 chip 放大 + icon 留边**：详细卡顶行 chip 高 22→**26px**（≤208 24px），左内边距 0→**8px**（≤208 8px、≤185 7px），右 10px，icon slot 18px / svg 14px（窄 16/13、16/12），字号 11.5px（≤208 11、≤185 10.5）。仍保留工作区颜色底 + 文件夹 ICON + 文本。
- **顶行角标统一规格**：verdict、未读、待确认、继续派发、待报、排队中、owner 统一 24px 高（≤208 22px）、6px 圆角、padding 0 8px（窄 7/6）、10.5px/650（窄 10/9.5）、gap 4px（窄 3）、1px currentColor 34% 描边 + 13% 同色浅底、11px icon（窄 10/9.5）。各 tone 颜色语义不变。
- **不再出现孤立角标**：顶行整组可换行；chip 先按自然宽度显示，不再被角标挤到截断；放不下时整个角标组一起换到下一行右对齐。1–3 个角标四档宽度单行；4 个在 ≤185 用 2×2 网格；5 个用 3+2 网格（`data-flag-count`）。实测 252/220/196/164 下 `dsh-commander`/`Research` 文本均不截断、`iconLeftGap`≥7px。
- **去掉「结论关键词 / N 个」微标题与计数**：chips 直接位于关键词外围框内（保留 8px/1px/3% well，padding 7 9 8 → 6 8，≤185 6 7）；tone ICON / 文字轻染 / 4px gap / ≤5 直列 / 无 tooltip / 旧记录无空框不变。
- **需求/会话属性行改回 ICON**：不再显示「需求」「会话」文字；使用既有 `BoardIdentityIcon`（requirement 书签 / session 会话气泡）于 16px icon slot（≤185 svg 12px），`role="img"` + `aria-label` 保留可访问名称。五列统一；文本、priority、round 状态不变。
- **保留**：轮次切换/点轮次定位（不改布局）/继续派发 composer/历史提示/关键词点击定位/发丝线/footer 时间区间+时长+能力/旧记录降级/操作栏 hover-focus 规格；v0.5.12 foreign-sessions 原样保留。无 Host / DDL / 路由 / 状态机 / 审批改动。

### 验证

- typecheck PASS；全量单测 **1283/1283**；build / build:native / verify-bundle PASS。
- client harness 全 PASS：`board-unified-card` **19/19**（9 卡，含 3 角标与 4 角标 review）；`board-conclusion-tags` 84/84；`foreign-sessions` 35/35；`board-round-switch` 50/50；其余全部通过。
- 真实 Chrome（暗/亮 × 252/220/196/164，9 卡 × 8 组）**72/72** geometry checks：无横向溢出/裁切、chip 文本不截断、icon 左内边距≥6px、无孤立角标、3 角标单行、4 角标 2×2 或单行、统一角标壳；同 fixture before(v0.5.13) 38/72 失败（含 10 个 orphan 情况）。
- 证据与 before/after 对照图：`docs/validation/board-card-unified-2026-12-26/REPORT.md`、`evidence/compare-shots/compare-{dark,light}-{252,220,196,164}.png`。

### 安装 / 生效

- 仅 Client（`lib/client.js`）→ 先硬刷新 **⌘R**；若仍未生效，**⌘Q** 完全退出并重开 DSH。安装返回 `restart-required` 属预期，未自动重启。
