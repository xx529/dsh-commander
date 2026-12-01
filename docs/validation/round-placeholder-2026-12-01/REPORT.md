# 外壳看板轮次文案：「第 {round} 轮」占位符修复（第 1 轮）

> 任务：修复外壳任务看板/详情面板/轮次时间线把 i18n 模板当字面量渲染 · 日期：2026-12-01
> 代码提交：`6569df1`（fix） + 本目录 docs 提交 · 不推远端、不做 P1
> 用户原话：「外壳的任务看板一直有个问题，这些第几轮都变成了 第 {round} 轮」

## 1. 现象与根因

三处渲染成「第 {round} 轮」：

| 位置 | 旧实现 |
|---|---|
| 看板卡片轮次角标 | `BoardPage` 卡片 `t('board.round.badge', { round: task.round ?? 1 })` |
| 详情面板标题区 chip | 同上（`dshc-d-round-chip`） |
| 轮次时间线 tab（悬浮文本「第 N 轮 · 工作区 · 已有会话」） | `t('board.round.badge', …) · roundTargetLabel(...)` |

**根因（壳内）**：原生壳窗口 `BubbleApp`/`WindowApp` 自建的 `t` 只有 `(key: string) => string`，**忽略第二个 `vars` 参数**：

```ts
// 修复前
const t = useMemo(() => {
  const dictionary = (DICTIONARIES[bridge.locale] ?? DICTIONARIES.zh ?? {}) as Record<string, string>
  return (key: string): string => dictionary[key] ?? fallbackTranslate(key)
}, [bridge.locale])
```

`BoardPage` 把带 `{round}` 的模板原样拿到，于是占位符直接进 DOM。Web 页侧走 DSH `locale.bind()`，其 `translate()` 在有 params 时用 `{name}` 替换——所以 DSH 页内正常，**只有外壳坏**，与用户截图一致。

**第二层问题**：轮次缺失时用 `round ?? 1` 兜底，没有降级文案；`fallbackTranslate` 同样不支持 vars。

已核对 DSH 实现（`app.asar` 内 `@deepseek-ai/dsh-client-locale/lib/client.js`）：

```js
translate(ns, key, params) {
  const template = this.lookup(...) ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => name in params ? String(params[name]) : match)
}
```

→ 语法与本地字典一致；无 params 时原样返回模板，因此「包一层自插值」是幂等且可控的。

## 2. 修复

| 文件 | 改动 |
|---|---|
| `src/client/locales.ts` | 新增 `interpolate` / `wrapTranslate` / `createTranslate` / `roundNumber` / `formatRound`；`fallbackTranslate` 支持 `vars` |
| `src/client/BubbleApp.tsx` | 壳内 `t` 改为 `createTranslate(bridge.locale)`（本地字典 + zh 回退 + 自插值） |
| `src/client/WindowApp.tsx` | 同上（壳 panel 窗口） |
| `src/client/index.tsx` | DSH 页 `bindTranslate` 再包 `wrapTranslate`，无论 locale 服务是否插值都不漏占位符 |
| `src/client/BoardPage.tsx` | 卡片角标、轮次时间线标题、详情 chip、轮次 tab 标签、验收跳转、继续派发全部改走 `formatRound`/`roundNumber` |
| `src/client/ArchivePane.tsx` | 回收站卡片轮次改走 `formatRound` |
| `src/client/DispatchCard.tsx` | 「继续派发 · 第 N 轮」改走 `roundNumber` |

降级口径：`roundNumber()` 对 `undefined` / `null` / `0` / 负数 / `NaN` / 非数字返回 `—`，即「第 — 轮」，不再做隐式默认 1；「继续派发」在任务无轮次时用同一降级，不假设下一轮。

## 3. 验证（2026-12-01 15:1x）

```text
pnpm --filter dsh-commander typecheck        PASS
pnpm --filter dsh-commander test             563/563 PASS（含新增 7 条）
pnpm --filter dsh-commander build            PASS（host + client + window）
pnpm --filter dsh-commander build:native     PASS（release，Rust 无改动 → 0.63s 增量）
harness board-panel.mjs                      20/20 PASS（新增 8 条轮次断言）
全量 client harness                          PASS（smoke/interact/bubble/quick/counts/board-panel/attention/approval-reject/peek-actions/expired-click）
```

新增/更新断言：

- `tests/client/round-format.test.ts`（7 条）：`createTranslate` 插值 `{round}`、`formatRound` 真实数字与未知降级、`roundNumber` 边界、`wrapTranslate` 覆盖「忽略 vars 的旧壳内 t」、`fallbackTranslate` 插值、`interpolate` 缺变量保留、静态断言看板组件不再直接调 `board.round.badge` / `round ?? 1` 展示兜底。
- `tests/client/harness/board-panel.mjs`（新增 8 条渲染级断言，证据 `harness-board-panel.log`）：
  - 卡片「第 3 轮」「第 2 轮」；无轮次数据「第 — 轮」；
  - 详情面板 chip「第 3 轮」；
  - 轮次时间线 aria-label：`第 1 轮 · HtDot | 第 2 轮 · HtDot · 已有会话 | 第 3 轮 · HtDot · 已有会话`；
  - 看板与详情 DOM **均不含** `{round}` 字面量。

产物核对：`lib/window.js` 中 `board.round.badge` 只有 3 处——zh 字典、en 字典、`formatRound` 函数体（`Zn(e,t){return e('board.round.badge',{round:Xn(t)})}`）；BoardPage 所有调用点都收敛到该函数。证据 `artifact-sha256.txt`。

## 4. 安装（desktop profile）

- 备份：`/tmp/dsh-commander-before-20261201-150808`（安装副本 + profile `package.json` + `pnpm-lock.yaml`）
  - 注意：备份时仓库已构建，安装副本的 `lib/client.js` 通过 hardlink 已变为新内容（sha `92fc45…`）；旧版 `lib/window.js` 为 `6dd32a…`（第 3 轮）。因此**回滚不要只靠备份副本**，优先用 git revert + 重建（见 §6）。
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`，原因 `unmanaged-plugin`，版本 `0.2.6`；`restartReason` 明确要求重启 DSH。
- 安装副本与仓库产物逐字节一致：

| 产物 | SHA256 |
|---|---|
| `lib/client.js` | `92fc4539d1f82af180d78baf83017ca525f37b9e8c5ebd553d6b8dede57486d7` |
| `lib/window.js` | `028015d1543915cb89d4147514dd040bcea6cca6c66ea955423fc46f47b1e95d` |
| 原生壳 arm64（release） | `57aa70e8dd0bb5b6703e3426c766a45343e5ab208ba64d4475d74c0d9e23b13a` |

- 安装前 live：`/commander/health` OK，`nativeShell:"running"`，主进程 PID `81920`、端口 `65438`（去重基线）；安装期间壳子进程 PID 由 `82021` 变为 `86211`，主进程未变。

## 5. 重启（launchd 延迟作业）

- 作业：`com.dsh.commander.roundlabel.restart.20261201`（副本见本目录）
- 脚本：`/tmp/dshcn-round-restart/restart-and-smoke.sh`（launchd 直接读仓库脚本会被 TCC 拒绝，故放 `/tmp`；运行结束后回填本目录）
- 延迟：加载后 `sleep 120s`，等最终消息/安装/提交落盘后再重启。
- 去重：执行时若端口 `65438` 的监听 PID 不是 `81920`，判定其它会话的作业已重启，只做健康验证，不重复退出/重开；反过来，后执行的其它作业也会看到 PID 已变而跳过。
- 动作：`osascript quit` → 必要时 TERM/KILL → `open -a "DeepSeek Harness"` → 轮询 `65430–65480` 的 `/commander/health` 直到 `nativeShell:"running"` → 记录新端口/PID、安装副本 SHA、壳字符串、SSE 连接数、截屏。
- 重启后证据（脚本回填本目录）：`restart-smoke.log`、`health-after-restart.json`、`after-restart.png`（若屏幕捕获被允许）。

> 重启后新 origin 以地址栏为准；本报告不写死端口。

## 6. 回滚

```bash
# 方式 A（推荐）：回退代码后重建、重装、重启
git revert 6569df1
pnpm --filter dsh-commander build && pnpm --filter dsh-commander build:native
# plugin_manager: remove_bundle dsh-commander → install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander
# 再重启 DSH（launchd 延迟作业或手动）

# 方式 B：恢复安装前副本（client.js 已是新内容，仅 window/host/package.json 为旧）
#   plugin_manager remove_bundle dsh-commander
#   install_bundle file:/tmp/dsh-commander-before-20261201-150808/dsh-commander
#   （旧包缺新 client 时会回到「第 {round} 轮」；只用于快速止血）
```

存储域数据保留在 `~/.dsh/storages`（域 `commander`），重装可读回。

## 7. 用户复测

1. 悬停浮球 → 点数字打开壳内看板：卡片角标显示真实「第 N 轮」，不再有 `{round}`。
2. 点卡片打开右侧详情面板：标题区 chip 显示「第 N 轮」（有数据时）。
3. 详情底部轮次时间线：每个 tab 的悬浮文本为「第 N 轮 · 工作区 · 已有会话 / 新建会话」。
4. 造一条没有轮次的历史任务（或旧数据）：应显示「第 — 轮」，不是占位符。
5. 继续派发/返工区、回收站卡片同样显示真实轮次。
6. 确认 DSH 页内看板仍正常（本修复对 Web 侧是幂等包装）。

## 8. 已知限制

- `roundNumber` 把 `0`/负数/非数字一律视为未知（「第 — 轮」）；若将来出现合法的 0 轮语义需同步改函数与测试。
- 弹窗文案 `board.drawer.continueRound` 的下一轮在任务无轮次时显示「第 — 轮」，属于有意降级，不推测为第 1 轮。
- 本轮不改 Host、不改原生壳 Rust，因此重启只加载新 client 产物；若只重启不重装，新产物不会进入安装副本（已重装）。
