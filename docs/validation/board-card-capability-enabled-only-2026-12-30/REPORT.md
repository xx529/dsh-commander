# 能力胶囊改为能力面板同源星标 + 只显示已启用数（v0.5.47 · 2026-12-30）

- 任务：第 2 轮，按用户反馈调整能力胶囊的图标与数字口径（同一任务 `task_my9g668of9630d`）。
- 基线：`master` `e296329`（v0.5.46 发布 + 安装核对之后），desktop profile 已安装 v0.5.46。
- 范围：仅 Client 展示（`BoardPage.tsx` / `board.ts`）+ 测试 / harness / 契约 / 验证文档；**未改 Host、存储、`TaskView`、`capabilitySummary`、`capabilities` 语义、`disabledCount`、状态机、派发、能力策略**。
- 并行未提交文件：`docs/prototypes/`、`docs/research/2026-12-21-im-to-commander-session.md`、`prototype/*` 原样未动。

## 0. 结论

1. **图标**：`BoardMetricIcon kind="capability"`（`src/client/BoardPage.tsx:450-458`）改为与 `dsh-capability-settings` 侧边栏「能力面板」入口 `CapabilityPanelNavIcon` 同源的四角星：`viewBox="0 0 24 24"`、`fill="none"`、path `M12 2.2 14.1 9.9 21.8 12 14.1 14.1 12 21.8 9.9 14.1 2.2 12 9.9 9.9Z`、`fill="currentColor"`。源实现位于 `dsh-capability-settings/src/client/panel-entry.tsx:56-66`（能力面板插件 v1.22.3 的实际包 `lib/client.js` 同路径）。旧网格 `<rect>` 图标已移除。
2. **数字**：`boardCapabilityCountText(badge)`（`src/client/board.ts:673-676`）只返回 `String(badge.enabled)`：`4/190` → `4`、`13/190` → `13`、`23/184` → `23`；正文、aria 与 tooltip 均不再出现总数、斜杠或 `disabledCount`。`capabilityNeeds` 仍不计入。
3. **边界**：`no_capability_selected` → `0`（tooltip/aria 仍标明「未选中能力」）；`degraded && total === 0` → `—`（回退且无可用已启用数量，避免误报 0）；`degraded` 且 enabled>0 → 显示 enabled；缺失 / `null` / `status==='none'` / 非未选中非降级的 0/0 → 隐藏。`data-metric="capability"` 与位置（agents 后、priority 前）保留；footer 旧能力 span 仍不渲染。
4. **验证**：typecheck PASS；全量单测/集成/client **1444/1444 PASS**；build / build:native / verify-bundle PASS；全量 client harness **45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL**（`board-density-unified.mjs` 30/30、`board-duration-width.mjs` 408/408）；旧 v0.5.46 client 跑本轮新断言 33/36（失败 3 项即旧分数/旧图标断言）。
5. **发布**：版本 **0.5.47**；已按既有流程提交、打 tag、创建 GitHub Release 并安装到 desktop profile；安装返回 `restart-required`，**未自动重启**，请手动完全退出并重开 DSH 生效。

## 1. 改动文件:行

### 1.1 生产代码

- `packages/dsh-commander/src/client/BoardPage.tsx:450-458`：`BoardMetricIcon` 的 capability 分支替换为能力面板同源四角星 path（viewBox 24、currentColor）；原四枚 `<rect>` 网格移除；注释注明来源 `panel-entry.tsx` / `CapabilityPanelNavIcon`。
- `packages/dsh-commander/src/client/BoardPage.tsx:625-647`：capability 胶囊的 tooltip/aria 只复用 `task.capabilityHint`（正常）/ `task.capabilityNoSelectionHint`（未选中）+ `task.capabilitySkipped`（不可关闭项）；移除 `disabled = total - enabled` 与 `task.capabilityCount` 的「未启用」明细；文字仍由 `boardCapabilityCountText` 生成；`data-metric="capability"`、顺序、icon wrapper 不变。
- `packages/dsh-commander/src/client/board.ts:673-676`：helper 改为 `badge.degraded && badge.total === 0 ? '—' : String(badge.enabled)`；注释同步为「只显示已启用（已选择）数量」。`boardCapabilityBadge` 的数据形状/隐藏规则保持，`total` 仅在边界判断中使用。
- 契约：`docs/architecture/board-card-capability-metric-patch.md` 更新为 v0.5.46 → v0.5.47 口径；`docs/architecture/board-card-runtime-contract-patch.md` §5.3 的 v0.5.46 修订补 v0.5.47 说明。
- 未改 i18n 字典；未改 Host、`capabilitySummary`、`disabledCount` 字段或任何状态机/派发/能力策略代码。

### 1.2 测试 / harness

- `packages/dsh-commander/tests/client/board.test.ts:1654-1684`：示例 `13` / `23`、各状态 `4`、不含 `/`、noSelection `0`、degraded 0 → `—`、degraded 2 → `2`、无数据/仅 capabilityNeeds 隐藏。
- `packages/dsh-commander/tests/client/card-layout.test.ts:283-300`：capability 分支不再调用 `task.capabilityCount`、无 `total - enabled`；`:302-311` 新增「v0.5.47 capability icon reuses the capability panel sparkle path; grid icon removed」——断言 viewBox 24、四角星 path、currentColor、无 `<rect>`。
- `packages/dsh-commander/tests/client/harness/board-unified-card.mjs:254-268,284`：running `13`、review `23`、其它有数据状态 `2`，title 不含 `/` 或 `177`，同源 path 存在且无 `<rect>`；无数据 `t-proposed` 隐藏。
- `packages/dsh-commander/tests/client/harness/board-panel.mjs:253-258`：窗口 bundle 下 running 3、review 1、degraded enabled>0 → 2、degraded 0/0 → `—`、无数据隐藏、footer 旧 span 不存在。
- `packages/dsh-commander/tests/client/harness/board-round-time.mjs:212-226`：能力数断言从 `3/5` 改为 `3`（4 处）。
- 其它 harness 不改：`board-density-unified.mjs`、`board-duration-width.mjs`、`board-session-members.mjs` 本轮复跑均 PASS。

## 2. 用户反馈与展示示例

| 场景 | 输入（capabilities / capability summary） | v0.5.46 | **v0.5.47** |
|---|---|---|---|---|
| 用户示例 | enabled 4、total 190 | 网格 + `4/190` | **能力面板星标 + `4`** |
| running 卡 A | enabled 13、disabledCount 177（total 190） | 网格 + `13/190` | **星标 + `13`**，title `能力 13 · 派发时由能力面板自动启用的能力数量` |
| review 卡 B | enabled 23、disabledCount 161（total 184） | 网格 + `23/184` | **星标 + `23`**，同款 title |
| done / 其它有数据 | enabled 2、total 5 | 网格 + `2/5` | **星标 + `2`** |
| 未选中能力 | applied enabled 0、disabledCount 8、reason no_capability_selected | `未选中能力 0/8` | **星标 + `0`**，title `未选中能力 0 · 判定返回 0 项，已关闭可应用能力` |
| 降级 0/0 | fallback enabled 0、disabledCount 0、degraded | `—` | **`—`**（回退且无可用已启用数，避免误报 0） |
| 降级 enabled>0 | fallback enabled 2、disabledCount 1、degraded | `2/3` | **星标 + `2`** |
| 无能力数据 / none | 缺失 / null / status none / 非未选中非降级 0-0 | 隐藏 | **隐藏（不渲染）** |

- 采集/比较口径：`task.capability.enabledCount = capabilities.enabled.length`（Host `capabilitySummary` 已做，未改）；`capabilityNeeds` 仍不参与。当前 tooltip/aria 正常路径为 `能力 {enabled} · 派发时由能力面板自动启用的能力数量`，里外都不再出现总数/斜杠/disabledCount。

## 3. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测/集成/client | **1444/1444 PASS** | `evidence/test.log` |
| `pnpm --filter dsh-commander build`（host + client + window） | PASS | `evidence/build.log` |
| `pnpm --filter dsh-commander build:native` | PASS | `evidence/build-native.log` |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS；client 1,332,078 B | `evidence/verify-bundle.json` |
| 全量 client harness | **45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL** | `evidence/harness.log` |
| `board-density-unified.mjs`（Chrome 真实几何） | **30/30**；无横向溢出 / 子元素越界 / 胶囊重叠 | `evidence/density-unified-result.json` |
| `board-duration-width.mjs`（Chrome，20 时长 × 24 场景） | **408/408** | `evidence/harness.log` |
| 旧 v0.5.46 client 对照新 harness | **33/36**；失败 3 项均为旧 `13/190`、`2/5`、旧网格图标断言 | `evidence/before-old-client-harness.log` |
| 截图（同夹具 1440 dark） | `shots/before-detailed-1440-dark.png` → `shots/after-detailed-1440-dark.png`：running 星标 +13、review 星标 +23 | `shots/` |

- 构建产物 SHA256（`evidence/built-sha256.txt`）：client `6f3c059f4c6f81a392d424b0bd2eb2a1505ee0e9846f2b674d22f9bd232eb607`；window `bd0c853f16c6ca514810dc0f12d946676baf4eb79b0a5684714d6424004b323c`；host `84d996251228a037abcb22169309df79e279afa5e622a4b1c32a968f0271b0ed`（未改）；native `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）。
- 几何高度与 v0.5.46 相同（running 1440 详细 301 / 紧凑 144，1024 详细 373 / 紧凑 166），未新增换行；只缩短了数字文本（例如 2/190→2），图标仍 10px、位置不变。

## 4. 发布 / 安装 / 生效

- **实现 / 发布提交**：`9454583caaa9f61e6ed4aa77e95fd336806b42b6`（`9454583`，`fix(board): 能力胶囊改用能力面板星标并只显示已启用数 — v0.5.47`），已 push `origin/master`；本报告与发布后证据另走 `docs(validation)` 提交。
- **tag**：annotated `v0.5.47`（tag object `68b19878a66d189a6e2de733aaa5c37cc185b16f` → `9454583…`），已确认 push；未 force push。
- **GitHub Release**：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.47>（`isDraft=false`、`isPrerelease=false`），三资产：
  - `dsh-commander-0.5.47-release.tgz` — `b0dd36a50bdb57824590536fc4a6be5e6cfe7810fcadbc0772ca82dcad67a728`（3,345,855 B；解包确认 `version=0.5.47` 且无 `scripts.prepare`，三产物哈希与仓库构建一致）；
  - `dsh-commander-shell-darwin-arm64` — `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（native 未改）；
  - `dsh-commander-shell-darwin-arm64.sha256` — `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（内容指向 `dsh-commander-shell-darwin-arm64`；首次上传时误带入临时绝对路径，已用 `--clobber` 修正并重新下载核对）。
  - 下载远端资产复算 SHA 与上表一致（`evidence/assets-sha256.txt`、`evidence/download-sha256.txt`、`evidence/gh-release-view.json`）。
- **desktop profile 安装**：旧版 `0.5.46` 备份到 `/tmp/dsh-commander-before-release-0.5.47/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（changed=true、warnings=[]、application=restart-required、restartReason=unmanaged-plugin）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.47/dsh-commander-0.5.47-release.tgz`（enabled=true、changed=true、version=0.5.47、warnings=[]、**application=restart-required、restartReason=unmanaged-plugin**）；**未自动重启**。
- **安装后核对**（`evidence/install-verify.txt`）：desktop `dsh-commander@0.5.47`、无 `scripts.prepare`、profile dependency 指向 v0.5.47 release tarball；安装目录与仓库构建逐项 SHA 一致：`lib/client.js 6f3c059f…b607` / `lib/window.js bd0c853f…323c` / `lib/host/index.js 84d99625…1b0ed`（Host 未改）/ native `ad975b38…7e05`。
- **生效方式**：仅 Client 改动；安装已返回 **restart-required**。请用户**手动完全退出并重新打开 DSH** 生效（可先试硬刷新 ⌘R；若仍加载旧 Client 再手动退出重开）。本流程不自动重启 DSH。

## 5. 未验证 / 风险

- 安装后未自动重启 DSH，未做手动完全退出重开后的 live 逐项点验；证据来自生产 bundle 的 jsdom harness、Chrome 几何与全量单测（依仓库约定不自动重启）。
- Chrome 几何沿用 1440/1024 与强制宽 164/208/252；未在真实 Desktop 重启后逐项点验图标视觉/字体细节。
- 只改 Client 展示，回滚仅需回滚本轮 Client 文件；Host/数据/派发行为无变化。
