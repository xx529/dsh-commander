# dsh-commander v0.2.24 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx6y5a5vd38370`（把「启动预热默认关 + 首次使用构建」打成 0.2.24 并安装到当前 Desktop profile）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只纳入 `3af1499` + 版本提交；**不重启用户 Desktop**；不改本改动以外逻辑。

## 1. 纳入改动与提交

开工时工作区干净（`git status --porcelain` 为空），`release/0.2.23` HEAD 为 `3af1499`。纳入范围仅：

| 提交 | 内容 |
|---|---|
| `3af1499` | 默认停用启动预热；`schedule()`→disabled；启动快照标题 cacheOnly；`?surface=board` 才允许单快照 ≤24 冷读；`BoardPage` 挂载 `refresh('board')`；手动 `POST /commander/cache/prewarm` 保留 |
| `1f1595f` | `chore: release v0.2.24`（仅 `packages/dsh-commander/package.json` 版本号） |

- 分支：`release/0.2.24`（`1f1595f`）→ `origin/release/0.2.24`
- Tag：`v0.2.24`（annotated，tag object `16b89e37…`，指向 `1f1595f`）
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.24
- 未带入其他 WIP；`lib/` 产物不入库。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **694/694 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，0.74s，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs lib/client.js dsh-commander` | `ok: true`（536,866B；wrapper/React external/apply/inject 全过） |

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `3b613dbd140b78162a8b92387b1545b99fe947b77e1ef1f423f912c455fc31b6` |
| `lib/window.js` | `945cb81f8b4d85f787f2c32ad228cb83a200660efec70cf86c755d4d4681b2a5` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

Host 关键产物：

| 产物 | SHA-256 |
|---|---|
| `lib/host/api/state.js` | `3f153e2554890c2d118809fc99b87f77ed6c1eed6544048dd5434f35a6d61398` |
| `lib/host/api/server.js` | `0e92b0489336adbdc4e3dbd253e618e2711e63c97b418e74418c605f6ae2d58a` |
| `lib/host/session/prewarm.js` | `7cf362934fce217dad7a557936746705bbaf6d978b3397acd82c640806009cfc` |
| `lib/host/config.js` | `437b6c826ee5446326bfcf38bd0c002f594cc8396567b6b2d0344dc20c6c535b` |

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.24-release.tgz` |
| SHA-256 | `9d245f7d3ee97dfa45852ddb4e48de4545bfebc6507c98cad9746e74e2c6b258` |
| 大小/文件数 | ~2.6MB / 103 files（含新增 docs；`npm pack --ignore-scripts` 后移除 `scripts.prepare`） |
| tarball `package.json` | `version=0.2.24`，`prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball 一致（`9d245f7d…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.24/dsh-commander-0.2.24-release.tgz` |
| 结果 | version **0.2.24**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.24/dsh-commander-0.2.24-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.24-20261203-104110/dsh-commander`（0.2.23；client `78e172cf…`、window `98768dc9…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.24、无 `prepare`；三产物 SHA 与仓库一致 |
| 进程内 apply | 安装后同一 Host 进程重新 apply（`applyStartedAt` 10:45:40.510，`processStartedAt` 仍 10:34:15.378）；live 已出现 `prewarm.status=disabled`、`scheduledAt=0/lastAt=0`，且热重载后一次 `/commander/state` 的 `titleReads=0/titleSkipped=0`。这是**热重载样本**，不是干净重启；但它已证明启动快照不再冷读标题 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式：需手动重启 Desktop

- 改动落在 **Host 半**（`prewarm.schedule`、`buildSnapshot`、`/commander/state` 路由）。Host 不在页面里，**刷新页面不会重建 Host 侧模块**。
- 安装器返回 `restart-required`（`unmanaged-plugin`），按发布规则由用户选择时机**手动重启 Desktop**；本 agent 不替用户重启。
- 热重载样本只证明代码已加载；首屏验收以手动重启后的干净 boot 为准。

## 7. 复测命令与预期（用户手动重启后）

端口以浏览器地址为准：

```bash
curl -s "http://127.0.0.1:<PORT>/commander/state" \
  | python3 -c "import json,sys;d=json.load(sys.stdin);print(json.dumps(d['metrics']['sessionCache'],indent=2))"

curl -s "http://127.0.0.1:<PORT>/commander/health" | python3 -m json.tool
```

预期：

- `prewarm.status` = **disabled**，`scheduledAt=0`、`lastAt=0`、`runs=0`（不再自动扫描/预热）。
- 启动窗口 `titleReads=0`、`titleSkipped=0`（启动/SSE 快照只读缓存）。
- 首屏 session 列表/对话记录不再被 Host 标题冷读占住。
- 打开看板（首次使用，`?surface=board`）后：`titleReads` 增加约 **≤24**，`titleSkipped` 随后台补读增加；标题逐步补齐。
- `health.clientTiming.connectionTransitions` 的 `connected` 应 <10s；无 30s longtask。
- 手动预热仍可用（不受开关影响）：

```bash
curl -s -X POST "http://127.0.0.1:<PORT>/commander/cache/prewarm"
# 预期 status=running，metrics idle→success
```

## 8. 边界

- 未重启 Desktop；首屏实测需用户手动重启后执行。
- 未改任务/派发/验收/attach 卡片；未改预热直读/标题限额实现（仅默认关与首次使用触发）。
- 备份保留在 `/tmp/dsh-commander-before-0.2.24-20261203-104110/dsh-commander`，如需回退可恢复该目录后手动重启。
