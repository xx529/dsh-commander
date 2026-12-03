# dsh-commander v0.2.31 发布记录（2026-12-04）

> 任务：发布本批四项已验收改动（推送远程 + tag + GitHub Release + 构建可安装产物）；**不含安装**。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 版本：**0.2.31**（patch）。

## 1. 本批改动

| 任务 | 内容 |
|---|---|
| `task_mx7ofc26c26194` | 任务详情补 goal 展示；timeline 记录修改事件，新增 `actor/changes/deps/reason` 结构化审计字段，归档不再压缩历史 |
| `task_mx7oaia5a14b31` | 看板卡片改为悬停图标操作；新增运行时长/步数；去掉上下游依赖计数 |
| `task_mx7nnhdba8fe4f` | 去掉「待运行」独立列，`queued` 并入「运行中」并标「排队中」；看板/气泡/宿主列定义同步五列 |
| `task_mx7okw8la814b4` | `commander_*` 工具参数描述中英统一为英文 |

纳入的既有验收材料：`docs/architecture/board-card-runtime-contract-patch.md`、
`docs/architecture/task-audit-timeline-contract-patch.md`、
`docs/validation/board-card-2026-12-03/`、`docs/validation/board-five-columns-2026-12-03/`。

未纳入：`docs/validation/install-2026-12-04/`（上一张安装卡的 Desktop profile 安装报告，与本发布无关，保持未跟踪）。

## 2. 版本选择

选 **patch（0.2.30 → 0.2.31）**：

- 四项均为向后兼容的增量：timeline 新字段是可选的加法式字段；goal 为已有任务字段的展示；工具 schema/行为未变；状态枚举与存储结构未动。
- 五列只改展示合并（`queued` 仍保留为状态），查询与看板映射显式把 `queued` 计入 `running`。
- 仓库 0.2.x 发布线一直按 patch 递增；本轮没有破坏性契约变更，不宜用 minor 放大版本语义。

## 3. 提交与分支

| 项 | 值 |
|---|---|
| 功能提交 | `c3fa2c70b19e5a9533c6e9e40c76ada8be294904`（73 files，+2565/−345） |
| 合并提交 | `4948a22`（把 `origin/master` 独有的 v0.2.15 文档提交 `605e010` 合并进来，无代码改动） |
| 版本提交 | `f0128584f258613b65ea4e84c02bec73f7304c4c`（`chore: release v0.2.31`，仅 `package.json`） |
| 分支 | `release/0.2.31`（从 `release/0.2.30` / `f13c2db` 切出） |
| Tag | annotated `v0.2.31`（tag object `9548f0faea6a52cc6d8a5de2d28c3d29cfc95fd3`，指向 `f012858`） |
| 默认分支 | `master` 由 `605e010` 快进到 `f012858`（先合并其唯一文档提交，未 force push） |

## 4. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **756/756 PASS**（首跑 `session-prewarm` 时序用例 1 次挂起，单跑与全量复跑均 PASS，判断为既有 flaky） |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release） |
| `verify-bundle.mjs` | PASS（581,546 bytes） |

## 5. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = GitHub 下载件，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/host/index.js` | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185` |
| `lib/client.js` | `8f805238201df9aea5a7b49d7e03fd110ae2ceec7ce542bac56a004a3f572038` |
| `lib/window.js` | `29ab97366045d372996c2f68e4cb4669caa9cf5662ce2d76eeb79caf339c0063` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |

## 6. 发布包

| 项 | 值 |
|---|---|
| 本地产物 | `/tmp/dsh-commander-pack-0.2.31/dsh-commander-0.2.31-release.tgz` |
| SHA-256 | `58cc305743c41bf66f9080e52d59937035f5b72775588456ed65b46ab3f76800` |
| 大小/文件数 | 2,840,863 bytes / 85 files |
| tarball `package.json` | `version=0.2.31`，`scripts.prepare` 已移除 |
| 壳资产 | `dsh-commander-shell-darwin-arm64`（5,799,664 bytes）+ `.sha256` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.31 |
| 下载回验 | 下载件 tarball SHA 与本地一致；壳 SHA 与 `.sha256` 一致 |

打包备注：`npm pack` 因 `~/.npm` 写入报错，使用临时 `npm_config_cache=/tmp/dsh-npm-cache` 完成；未改全局 npm 配置。

## 7. 远程校验

```text
refs/heads/master            f0128584f258613b65ea4e84c02bec73f7304c4c
refs/heads/release/0.2.31    f0128584f258613b65ea4e84c02bec73f7304c4c
refs/tags/v0.2.31            9548f0faea6a52cc6d8a5de2d28c3d29cfc95fd3
refs/tags/v0.2.31^{}         f0128584f258613b65ea4e84c02bec73f7304c4c
```

Release 资产（`gh release view v0.2.31`）：

```text
dsh-commander-0.2.31-release.tgz          2840863
dsh-commander-shell-darwin-arm64          5799664
dsh-commander-shell-darwin-arm64.sha256        99
```

## 8. 边界

- 未安装到 Desktop profile，未重启 DSH，未写 `~/.dsh`。
- 未改无关代码；未 force push；未改全局 npm 配置。
- 安装与重启由后续安装卡/用户执行。
