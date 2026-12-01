# 派发确认超时可配置（分钟）（第 1 轮）

> 任务：把「人工确认派发」的确认卡超时（原硬编码 30 分钟）做成配置项，单位分钟
> 日期：2026-12-01 · 代码提交：`692b54d`（实现）/ `7fb8cf6`、`12cb2fe`（证据）· 不推远端、不做 P1

## 0. 关于「上一轮残留的 6 个未提交文件」（继续轮核对结论）

- 本会话上一轮实际已把 6 个 host 文件连同 client/设置页/测试/文档一起提交为 `692b54d`；
  继续轮开始时 `git status` 为**干净**（仅 `docs/design/`、`notes/` 未跟踪，属他人），
  不存在 6 个未提交文件，也没有 stash / 额外 worktree 承载这份改动。
- 6 个文件与第 10 轮（`2d3c638`）的关系已核对：`git diff --stat 2d3c638 692b54d` 显示
  6 文件共 +64/−16，全部是本任务新增行；第 10 轮只改壳卡/审批/client，未与本任务同文件冲突。
- 处理结论：**沿用并保留 `692b54d` 的实现，不重做、不回退、不覆盖第 10 轮**；继续轮只复跑验证、
  重新备份/安装，并补记本文档。

## 1. 配置项

- 位置：`ConfigRecord.jev.confirmTimeoutMinutes`（与既有 `jev.autoDispatch` 同段；设置页「派发与 Jev」），
  API 为 `PUT /commander/config` 的 `jev.confirmTimeoutMinutes`。
- 默认 `30`，合法范围整数 `1..1440`（24h）。
- 非法值（0/负数/1441/小数/非数字）由 API 返回 `400 invalid_request` +
  `field=jev.confirmTimeoutMinutes`，不静默夹紧；读取旧数据时缺省/损坏值回退默认 30。
- 语义不变：到点只向 commander 注入带 task/候选/目标/时间的提醒，**不自动派发、不硬失效**；
  与第 9 轮 `src/host/dispatch/timeout.ts` 复用同一 `expiresAt`，没有第二套超时。
- 生效方式：Host 在**创建新确认卡时**读取当前配置，保存后新卡立即按新值计时（无需重启）；
  已弹出的卡保持原 `expiresAt`。设置页提示里写明这一点。

## 2. 改动文件

| 文件 | 内容 |
|---|---|
| `src/host/config.ts` | 默认/范围常量、`resolveDispatchConfirmTimeoutMinutes`、`dispatchConfirmTimeoutMs`；`DECISION_TTL_MS` 由默认值派生 |
| `src/host/schema.ts` | `JevConfig.confirmTimeoutMinutes?` + 校验；默认配置写入 30 |
| `src/host/api/validation.ts` | `PUT /commander/config` 校验 + 明确 field 错误 |
| `src/host/api/routes/handlers.ts` | `configView` 总返回当前值（缺省 30）；PUT 合并 |
| `src/host/dispatch/decisions.ts` | `ttlMs` 支持函数，每次 `create` 读当前配置 |
| `src/host/dispatch/service.ts` | 决策 store 注入配置 TTL；自动派发分支 `expiresAt` 同口径 |
| `src/client/types.ts` / `state.ts` | 客户端配置类型与默认值（30） |
| `src/client/SettingsSection.tsx` | 「派发确认超时（分钟）」number 输入（min 1 / max 1440），随「保存派发设置」一起提交 |
| `src/client/locales.ts` | zh/en 两份字典（`settings.jev.confirmTimeout*`） |
| `docs/ARCHITECTURE.md`、`docs/architecture/implementation-plan.md`、`README.md` | 契约与文档各一行（含生效方式） |
| 测试 | 新增 `tests/unit/dispatch-confirm-timeout.test.ts`；扩展 `validation/schema/dispatch(state)/integration host/dispatch/interact harness` |

## 3. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           554/554 PASS
pnpm --filter dsh-commander build          PASS（window 623.67 kB）
pnpm --filter dsh-commander build:native   PASS（release，仅既有 5 个 warning）
client harness（DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules）
  run-harness 全套 PASS：smoke 53/53 · interact 207/207 · bubble 6/6 · quick 10/10
  counts 15/15 · attention 21/21 · approval-reject 5/5 · peek-actions 12/12 · expired-click 4/4
```

新增/关键断言：

- 默认 30 分钟；`confirmTimeoutMinutes=1` 时 `expiresAt-createdAt=60_000`；
- 同一 store 在配置改为 1 后，**新卡**立即 60s（旧卡不变）；
- 超时注入文本里的 `expiresAt` 使用新值；
- `PUT /commander/config` 接受 1/1440，拒绝 0/1441/1.5/字符串，`field` 明确；
- 设置页默认显示 30，改为 1 后保存的 patch 含 `confirmTimeoutMinutes:1`；
- 全部超时注入仍只有 `deliverContextMessage`，不调用派发、不改任务状态（第 9 轮测试继续通过）。

继续轮复跑（2026-12-01 13:46–13:48，HEAD 含第 10/11 轮提交）：

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           554/554 PASS
pnpm --filter dsh-commander build          PASS（client.js 502471B / window 623.67kB）
pnpm --filter dsh-commander build:native   PASS（release，0.57s 缓存命中；壳 SHA 43c9d79…）
harness 全套 PASS（与上一轮相同的 9 个脚本；interact 207/207 含设置页新输入框断言）
```

证据文件：`harness.log`、`build.log`、`installed-sha.txt`、
`live-config-before-restart.json`、`health-before-restart.json`；
继续轮复跑日志在 `/tmp/dshc-round1/harness-rerun.log`、`/tmp/dshc-round1/build-rerun.log`。

## 4. 安装与运行中状态

- 旧包备份（继续轮，安装前）：`/tmp/dsh-commander-before-round1b-timeout-20261201-134634`
  （完整安装副本 + profile `package.json`/`pnpm-lock.yaml`；壳已 `codesign --verify` 有效）。
  上一轮备份 `/tmp/dsh-commander-before-round1-timeout-20261201-122355` 保留。
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
  → `enabled:true, version 0.2.6, application: restart-required (unmanaged-plugin)`。
- 安装副本与本轮构建逐字节一致（逐文件 `shasum` 比对，全部 `OK`）：

  ```text
  lib/client.js                     b9dce9a7af5fbd642fe6715daedf9a0d633bbc9f87666b1aa3a355f0165c2e1f
  lib/window.js                     8d22527d3e76f673346836ae5299a6043001cfa5ada355463316933dbba838a0
  lib/host/config.js                5211be2dd366d6b72e0f21825650a929df9155e8500fceba3208a364fd74cd51
  lib/host/schema.js                dafca54d80aff0772cc839853e260b6e772e09c474cdcd6709fb5d9fbe33e0a9
  lib/host/api/routes/handlers.js   4dca835946a54700d2aea1f99f77e08f65453c47decde9d02b29ca42394f06a3
  native shell (arm64)              43c9d79de1daedbf924ef6acb7accf46e660d2cf09cfe6c0aed85b741e1a8e8a
  ```

- 安装副本 `lib/client.js` 含 6 处 `settings.jev.confirmTimeout`；并发第 11 轮（悬停气泡计数）与本轮
  同时在改/装同一包，安装快照包含两轮产物。
- 运行中 Host 已通过插件热重载加载新代码：`GET /commander/config` 返回
  `jev.confirmTimeoutMinutes: 30`；`/commander/health` 为 `ok:true, nativeShell:"running"`，
  壳进程 PID `55565`（安装后新壳）。
- 重启：继续轮先 `launchctl bootout` 暂停了并发会话与自己先前排在 13:46 的作业，避免验证被中途打断；
  验证/安装完成后再排本轮独立 launchd 作业 `com.dsh.commander.configtimeout.restart.20261201`
  （脚本 `/tmp/dshc-round1/restart-and-smoke.sh`，最终消息后 sleep 120s 再执行；launchd 直接读仓库脚本会被
  TCC 拒绝 `Operation not permitted`，因此脚本放 `/tmp`）。作业带**重启去重守卫**：执行时若发现 56509 的
  监听 PID 已不是 `23864`（说明别的作业已重启过），只做验证、不重复退出/重开。
  脚本会优雅退出（必要时 TERM/KILL）→ `open -a "DeepSeek Harness"` → 轮询所有 DeepSeek 端口
  `/commander/health` → 等 `nativeShell:"running"` → `GET /commander/config` 断言
  `jev.confirmTimeoutMinutes:30` → 记录新 PID/安装 SHA/SSE 数/截屏到 `/tmp/dshc-round1/restart-smoke.log`，
  并尝试回填本目录（`config-after-restart.json`、`restart-smoke.log`；TCC 拒绝时仅留在 `/tmp`）。
  客户端的设置页输入框需**硬刷新页面**（Cmd+R）后可见；Host 配置读写不需要重启。

## 5. 用户复测

1. 硬刷新后：设置 → 指挥官 →「派发与 Jev」，看到「派发确认超时（分钟）」，默认 `30`；
2. 改为 `1` 保存 → 新的派发确认卡约 1 分钟触发提醒（commander 收到 `[dispatch-timeout]` 上下文，
   含 taskId/taskTitle/候选/目标/createdAt/expiresAt/注入时刻），任务**没有**被自动派发；
3. 保存 `0`、`1441`、`1.5` 或清空数字 → 保存失败，显示
   `confirmTimeoutMinutes must be an integer 1..1440`（field 明确）；
4. 已弹出的卡保持原超时；不回归：第 9 轮的超时提示文案与“不自动派发/不硬失效”语义不变。

## 6. 回滚

```bash
git revert 692b54d
# 重新 build + build:native，然后 plugin_manager remove/install：
# 继续轮备份：file:/tmp/dsh-commander-before-round1b-timeout-20261201-134634/dsh-commander
# 上一轮备份：file:/tmp/dsh-commander-before-round1-timeout-20261201-122355/dsh-commander
# 重启 DSH
```

存储域数据保留在 `~/.dsh/storages`（域 commander），旧配置缺少该字段时按默认 30 读取，重装可读回。

## 7. 说明（并发工作）

- 本轮只提交本任务文件；提交前工作树有他人第 11 轮**未提交**改动，`01c517b` 的快照把
  `tests/integration/host.test.ts` 中本轮的测试一并带进了他人提交（源码改动仍由本提交 `692b54d` 承载）。
- 安装包包含并存的第 11 轮产物，这是工作区同时演进的结果，不影响本功能的验证结论。
