# dsh-commander v0.3.2 发布与 Desktop 安装记录（2026-12-07）

> 任务：发版 0.3.2，只含已验收的「关系轨」改动，并安装到 Desktop profile。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`（主工作区在途施工，未触碰）。
> 发布源：从 `086fd10`（v0.3.1 发布后 HEAD）创建的临时 git worktree `/tmp/dshc-release-0.3.2`。
> 边界：除 `packages/dsh-commander/package.json` 版本号外未改功能代码；未 stash / reset / checkout；未重启 DSH。

## 0. 发布前结论：关系轨尚未提交，需求字段在途

| 项 | 结论 |
|---|---|
| 关系轨（task_mxd0xaazac4409） | 已验收，但**只存在于主工作区未提交改动**，HEAD `086fd10` 不含关系轨 |
| HEAD 内容 | `086fd10` = v0.3.1（外框虚线 + 整组高亮），**不含**关系轨，也**不含**需求字段 |
| 需求字段（task_mxd1lpko108a4b） | 同一工作区在途；17:15:58 起写入 `board.ts` / `BoardPage.tsx`，17:16:53 起写入 `styles.ts`，随后扩到 host schema / routes / store / locales 等 |
| 隔离方式 | 17:13 先快照关系轨所需 8 个文件 + 验收记录到 `/tmp/relrail-snapshot`；再从 HEAD 建临时 worktree 应用快照，主工作区全程只读 |

快照与主工作区当前在途版本的差异（只读 `diff`）证实：快照不含任何 requirement 相关标识；在途新增的 `REQUIREMENT_RELATION` / `boardRequirementKey` / `--dshc-requirement-accent` / `dshc-board-card-req` 等均未进入发布源。

## 1. 提交、分支、tag 与 Release

| 项 | 值 |
|---|---|
| 基线 | `086fd10`（`docs: 记录 v0.3.1 发布与 Desktop 安装`） |
| 功能提交 | `0bad52e`（`feat(board): 关系轨改为仅高亮时显示的右缘分段轨（方案 A）`） |
| 发布提交 | `1eb41bde3d3de36e37116dc879b4f4b1d431648a`（`chore: release v0.3.2`） |
| 分支 | `release/0.3.2` → `origin/release/0.3.2` |
| Tag | annotated `v0.3.2`，tag object `87238a200059a81cf815a620b36509ec1d808de1`，指向 `1eb41bd` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.2 |

未推 master / 未改 master：主工作区有需求字段在途改动，直接在主工作区提交或切换会让在途工作与发布代码混在一起。发布提交因此落在独立的 `release/0.3.2` 分支；tag 固定指向该提交。

`git ls-remote` 核对：`refs/heads/release/0.3.2` 与 `refs/tags/v0.3.2^{}` 均为 `1eb41bd`。

## 2. 门禁（临时 worktree 内）

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（exit 0，无输出） |
| `pnpm --filter dsh-commander test` | **847/847 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，1m00s，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs lib/client.js dsh-commander` | `ok: true`，`sizeBytes: 839842` |
| client harness（17 个脚本） | **PASS**；`interact.mjs` 252/252（含「静止无轨、组内分段、组外无亮轨、blur/移出恢复」断言） |

构建产物 SHA-256（发布源）：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `6e86d56d07cb209f5c5c7dd2b9678953dd1596e9984a86f05dd5a792972e78c0` |
| `lib/window.js` | `f2aaaded882f2bdf87a80db6a72b726cd583dcebc9e46bab89192a6b00e38967` |
| `lib/host/index.js` | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 v0.3.1 相同） |
| `native/.../dsh-commander-shell` | `ad0f0da598860c6e0577d10b2845f1567246b857ed5ea5a59614ebf6f8cf9b3f` |

`window.js` 变化来自 `window.tsx` 复用 `STYLES`（关系轨 CSS），不是原生壳代码变化；原生壳源码本轮未改，重新构建仅因构建路径不同导致二进制字节不同。

## 3. 发布资产

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.2-release.tgz` | 2,938,551 | `9c1d5f54ff45bff30e631a872b929ef8dd9a257a68ff34cb3f23851f5535ce8e` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `ad0f0da598860c6e0577d10b2845f1567246b857ed5ea5a59614ebf6f8cf9b3f` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容即上一行；文件 SHA-256 `e4c4ecbf9cbb342117f57db1066beb1ec8b1e14c841107fa0e87ec3f6199fd3c` |

Release 资产状态 `uploaded`；用 Release URL 重新下载后，tgz 与 native shell 的 SHA-256 与本地构建件逐字节一致。

## 4. 塔包内容核验（有轨、无需求字段）

塔包 86 files；`package.json`：`version=0.3.2`，`scripts.prepare` 已移除；`lib/host/index.js` SHA 与 v0.3.1 相同（Host/工具/存储/路由/SSE 零改动）。

```bash
# 解包后执行
for pat in dshc-rel-rail dshc-rel-seg dshc-rel-primary data-rel-count boardRelationRail; do
  printf '%-22s client:%s window:%s\n' "$pat" \
    "$(grep -o -- "$pat" lib/client.js | wc -l)" \
    "$(grep -o -- "$pat" lib/window.js | wc -l)"
done
```

```
dshc-rel-rail          client:6 window:6
dshc-rel-seg           client:4 window:4
dshc-rel-primary       client:4 window:4
data-rel-count         client:2 window:2
boardRelationRail      client:2 window:0
```

```bash
# 需求字段新增痕迹（应全部为 0）
for pat in boardRequirementKey REQUIREMENT_MAX_CHARS REQUIREMENT_RELATION \
           dshc-requirement-accent dshc-board-card-req dshc-dm-req \
           board.card.requirement board.modal.requirement; do
  printf '%-26s client:%s window:%s host:%s locale:%s\n' "$pat" \
    "$(grep -o -- "$pat" lib/client.js | wc -l)" \
    "$(grep -o -- "$pat" lib/window.js | wc -l)" \
    "$(grep -rlo -- "$pat" lib/host | wc -l)" \
    "$(grep -rlo -- "$pat" locale | wc -l)"
done
```

```
boardRequirementKey         client:0 window:0 host:0 locale:0
REQUIREMENT_MAX_CHARS       client:0 window:0 host:0 locale:0
REQUIREMENT_RELATION        client:0 window:0 host:0 locale:0
dshc-requirement-accent     client:0 window:0 host:0 locale:0
dshc-board-card-req         client:0 window:0 host:0 locale:0
dshc-dm-req                 client:0 window:0 host:0 locale:0
board.card.requirement      client:0 window:0 host:0 locale:0
board.modal.requirement     client:0 window:0 host:0 locale:0
```

`lib/host/tools/index.js` 的 `commander_task_create.parameters` 仍为 `title / goal / workspaceId / priority / commandId / dependsOn / capabilityNeeds`，无 `requirement`。塔包内 `requirement` 字样仅命中既有英文文案 "next-round requirement" 与既有中文「能力需求 / 用户需求」注释，均来自 `086fd10`，不是本次新增字段。

## 5. Desktop profile 安装

备份：`/tmp/dsh-commander-before-v0.3.2-20261207-172206/`（0.3.1 包 + profile `package.json` + `pnpm-lock.yaml`）。

| 项 | 安装前（0.3.1） | 安装后（0.3.2） |
|---|---|---|
| profile 依赖 spec | v0.3.1 release tgz | **`https://github.com/xx529/dsh-commander/releases/download/v0.3.2/dsh-commander-0.3.2-release.tgz`** |
| `node_modules/dsh-commander` version | 0.3.1 | **0.3.2**（无 `prepare`） |
| `lib/client.js` SHA-256 | `19677490…4a592` | **`6e86d56d…e78c0`** |
| `lib/window.js` SHA-256 | `4b619034…70036` | **`f2aaaded…38967`** |
| `lib/host/index.js` SHA-256 | `c6108825…37185` | `c6108825…37185`（未变） |
| native shell SHA-256 | `1c5c6e67…52f4c2` | **`ad0f0da5…f9b3f`** |

一致性：

- profile lock 的 `integrity` 为 `sha512-AMAAvIpfQ48jQ9AL1M/ovWdmLtmEuWpei6Qh0mLQSVXfJXHcYY59kmlbV/BnE2A3uIqxnGfKvUWVibPOABIxSQ==`，与本机 release tarball 的 SHA-512 一致；
- `diff -qr` 对比 Release tarball 解包目录与安装目录，无差异；
- 安装目录四个产物 SHA-256 与 Release 资产 / 塔包内文件逐项一致；
- 安装件 `lib/client.js` 中 `boardRequirementKey` / `REQUIREMENT_MAX_CHARS` / `dshc-requirement-accent` / `dshc-board-card-req` 均为 0。

安装器结果：`version=0.3.2`、`enabled=true`、`application=restart-required`（`restartReason=unmanaged-plugin`）。

## 6. 健康检查

| 端点 | 结果 |
|---|---|
| `GET /commander/health` | **200**，`ok=true`，`panel=present`，`binding=bound`，`nativeShell=running`（pid 96356） |
| `GET /commander/state` | **200**，`counts={running:2, review:1, done:1, cancelled:44, archived:216}` 与安装前一致 |

进程时间线：`processStartedAt=2026-12-07 15:46:09`（**DSH 进程未重启**），`applyStartedAt=2026-12-07 17:22:34`（安装时插件在进程内重新 apply）。原生壳 supervisor 在 17:22:34 以新安装路径重新拉起壳进程（pid 96356），因此原生侧已加载 0.3.2 包。

## 7. 生效方式（未擅自重启 DSH）

- **主页面**：`Cmd+Shift+R` 硬刷新，浏览器重新加载新的 `lib/client.js`（`6e86d56d…`）；关系轨从刷新后的页面开始生效。
- **原生浮窗**：关闭后重新打开即可（supervisor 已在安装时拉起新壳进程，重开可确保窗口页加载新 `window.js`）。
- 安装器返回 `restart-required`；Host 代码本轮零改动（`lib/host/index.js` SHA 与 v0.3.1 相同），因此不需要为 Host 重启。是否重启 DSH 由用户决定，本轮未重启。
- Host / 路由 / 存储 / SSE 无改动，刷新不会影响任务数据。

## 8. 在途任务隔离核对

| 项 | 结果 |
|---|---|
| 主工作区 `git status` | 需求字段改动（含 client/host/schema/routes/store/locales 等）仍在，未被 reset/checkout/stash |
| 主工作区 HEAD | `086fd10` 未变 |
| task_mxd1lpko108a4b | 状态仍 `running`，文件 mtime 保持其自身写入时间（17:15:58 / 17:16:53 等） |
| task_mxd0xaazac4409 | `done` |
| 发布源 | 仅在 `/tmp/dshc-release-0.3.2` 临时 worktree 中构建与提交；主工作区未执行任何写操作 |

## 9. 回退

1. 重装 v0.3.1 release tarball：
   `https://github.com/xx529/dsh-commander/releases/download/v0.3.1/dsh-commander-0.3.1-release.tgz`
2. 或用备份 `/tmp/dsh-commander-before-v0.3.2-20261207-172206/` 覆盖 `node_modules/dsh-commander`、`package.json`、`pnpm-lock.yaml` 后重启。
