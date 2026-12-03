# dsh-commander v0.2.23 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx6xk0x23bf6d5`（首屏标题冷读限额修复打成 0.2.23 并安装到当前 Desktop profile）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只纳入 `54d510e`；基线为已发布 `v0.2.22`（`fb2d69a`）；**不重启用户 Desktop**；不改本修复以外逻辑。

## 1. 纳入改动与提交

开工时工作区干净（`git status --porcelain` 为空），`release/0.2.22` 的 HEAD 为 `54d510e`；`v0.2.22..HEAD` 的代码差异只有：

| 文件 | 内容 |
|---|---|
| `packages/dsh-commander/src/host/api/state.ts` | 首快照冷读上限 24、主会话优先、其余 60s 后分批补读 |
| `packages/dsh-commander/src/host/session/session-content.ts` | `cacheOnly/coldLimit/onColdSkipped`、`titleSkipped` 指标 |
| `packages/dsh-commander/tests/unit/session-content.test.ts` | 两条新增单测 |

发布提交：

| 项 | 值 |
|---|---|
| 修复提交 | `54d510e`（`fix: 快照标题有界冷读，消除重启首屏 30s 标题阻塞`） |
| 发布提交 | `23d442e`（`chore: release v0.2.23`，父提交 `54d510e`，仅 `package.json` 版本号） |
| 分支 | `release/0.2.23`（`23d442e`）→ `origin/release/0.2.23` |
| Tag | `v0.2.23`（annotated，tag object `3efa6d14…`，指向 `23d442e`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.23 |

- 未带入其他工作区/未提交 WIP；`lib/` 产物不入库，`v0.2.22..HEAD` 中其余提交是上一轮 0.2.22 的文档补录（无代码）。
- 保留既有取舍：首屏后 60s 内部分工作会话标题可能短暂显示「未命名会话」，由后台补读/180s 预热补齐。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **694/694 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，0.60s，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs lib/client.js dsh-commander` | `ok: true`（wrapper/React external/apply/inject 全过） |

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，三者逐项一致：

| 产物 | SHA-256 | 对比 0.2.22 |
|---|---|---|
| `lib/client.js` | `78e172cf25ee0568e46bac92a93b1600a1f4e24390222651069d4840865836f9` | 不变 |
| `lib/window.js` | `98768dc9310ec442b3930b89af8777bc69c72582bc97eb957a5c48ed61a1ee13` | 不变 |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88` | 不变 |

Host 半产物变化：

| 产物 | SHA-256 |
|---|---|
| `lib/host/api/state.js` | `6ea1de50c00f28e1fe9ac75b447aed77cd4b9e9d755a18e88761d14691cc6717` |
| `lib/host/session/session-content.js` | `6448e86c960c91a5b621a4dc0933bd966d506542cf60fbbaa2d9efd2e276210a` |

## 4. 发布结果

| 项 | 值 |
|---|---|
| 版本 | `0.2.23` |
| Release tarball | `dsh-commander-0.2.23-release.tgz`，SHA256 `c7ec84da1c96bc5370f9d7d3527f389e1ed24730e5fbca785aa8d313b8eb2a9a`（2810384 bytes，81 files） |
| tarball 内 `package.json` | `version=0.2.23`，`scripts.prepare` 已移除，无 `client.cjs` |
| 原生壳资产 | `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| GitHub 下载回验 | 下载件 SHA 与本地构建 tarball 一致（`c7ec84da…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.23/dsh-commander-0.2.23-release.tgz` |
| 结果 | version **0.2.23**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| 安装副本 | `package.json` version=0.2.23、无 `prepare`；三产物 SHA 与仓库构建一致 |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.23/dsh-commander-0.2.23-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.23-20261203-1025/dsh-commander`（0.2.22；client `78e172cf…`、window `98768dc9…`、shell `35d1ef9f…`） |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式：需手动重启 Desktop

- 修复落在 **Host 半**（`buildSnapshot` / `readSessionTitlesCached`）。Host 不在页面里，**刷新页面不会重建 Host 侧模块**。
- 安装器返回 `restart-required`（`unmanaged-plugin`），按发布规则由用户选择时机**手动重启 Desktop**；本 agent 不替用户重启。
- 安装后 DSH 也做了一次进程内 apply（`applyStartedAt` 10:26:25.936，`processStartedAt` 仍 10:15:16），`/commander/state` 已出现 `titleSkipped`，说明新模块被热重载；但这是**热重载样本**，且首个 state 请求 23.9s、随后 5–6.7s（冷缓存/新旧 apply 交叠），不能作为干净重启后的首屏验收。首屏 2–5s 以手动重启后的 boot 为准。

## 7. 复测命令与预期（用户手动重启后约 30s）

端口以浏览器地址为准（重启后可能变化）：

```bash
curl -s "http://127.0.0.1:<PORT>/commander/state" \
  | python3 -c "import json,sys;d=json.load(sys.stdin);print(json.dumps(d['metrics']['sessionCache'],indent=2))"

curl -s "http://127.0.0.1:<PORT>/commander/health"
```

预期：

- `metrics.sessionCache.titleReads`：首个快照 **24**（不再出现 1774 这类启动期突发）；若已过多个快照会按 **≤24/快照** 累积（本轮热重载 14 批 = 336），属正常。
- `metrics.sessionCache.titleSkipped`：**300+**（被延后的工作会话标题；每快照都会累计）。
- 首屏 session 列表/对话记录约 **2–5s** 出现（Host 不再被 30–45s 冷读占住）。
- `metrics.sessionCache.prewarm.lastAt - scheduledAt` 仍 ≈ **180s**（预热策略未变）。
- 若仍慢：读 `GET /commander/health` 的 `clientTiming`（`connected` 应 <10s、无 30s longtask；再看 `slowResources` 是否指向第三方插件/外部资源）。

## 8. 边界

- 未重启 Desktop；首屏实测需用户手动重启后执行。
- 没有改预热 180s 策略、直读实现、attach 卡片、状态机或其他业务逻辑。
- 冷读上限的代价：首屏后 60s 内部分工作会话标题可能显示「未命名会话」，随后由后台补读（8 个/批、200ms）与 180s 预热补齐；主会话标题仍优先。
