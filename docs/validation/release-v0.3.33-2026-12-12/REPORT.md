# v0.3.33 发版与 Desktop 安装校验 · 2026-12-12

- 任务：`task_mxjaalzi231f4a`（发版注入标题桥卡死修复）
- 内容：`0910f1c` fix(client): 注入标题桥不再被页面级 mutation 打爆（过滤 / takeRecords / 去重 / 熔断）
- 版本：`0.3.32` → **`0.3.33`**（patch）
- 范围：核对工作区 → 质量门禁 → 打 tag / GitHub Release → tarball 资产校验 → 安装到 Desktop profile → 安装校验
- 结论：**发布与安装完成，两条安装校验通过；安装返回 `restart-required`，未自动重启 DSH，等用户手动重启/硬刷新后实测**

## 1. 版本与 bump 理由

`patch`：`0.3.32` → **`0.3.33`**。

- 修复 0.3.32 同步注入标题桥在页面级 mutation 负载 / 共写者场景下打满主线程的回归。
- 只改 Client 注入标题桥（`src/client/injection-titles.ts`、`injection-title-seat.tsx`）与测试/文档；
  工具 schema、HTTP 路由、存储表、状态机、契约字段均未动，无数据迁移。
- 向后兼容的缺陷修复 → 语义化版本走 `patch`。

## 2. 工作区核对（发版前）

- `HEAD = 0910f1c`；`git diff 0910f1c -- packages/dsh-commander/src packages/dsh-commander/tests/client` 为空，
  0910f1c 已包含本轮全部 client 源码/测试改动，无漏提交的 client 文件。
- 未跟踪项只有 `packages/dsh-commander/tests/artifacts/`（脚本生成物，按仓库口径不入库）。
- 发版提交：`aaa9b6e` chore: release v0.3.33（只改 `packages/dsh-commander/package.json` 的 `version`）。

## 3. 提交与 tag

| 项 | 值 |
|---|---|
| 修复提交 | `0910f1c` |
| 发版提交 | `aaa9b6e` |
| tag | `v0.3.33`（annotated，对象 `2ee81062a3810615d42c385c12a91ced097e1019`，指向 `aaa9b6e`） |
| master | `aaa9b6e`（已推送） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.33 （非 draft / 非 prerelease） |

## 4. 质量门禁（发版提交 `aaa9b6e` 上实跑）

| # | 项 | 结果 |
|---|---|---|
| 1 | `pnpm --filter dsh-commander typecheck` | PASS（host + client 两份 tsc 无输出） |
| 2 | `pnpm --filter dsh-commander test` | **1098/1098 PASS**，0 fail（约 13.3s） |
| 3 | `pnpm --filter dsh-commander build` | PASS（`build:host` + `build:client` + `build:window`） |
| 4 | `pnpm --filter dsh-commander build:native` | PASS（Rust release，0.73s，源码未改动） |
| 5 | Client harness `injection-titles.mjs` | **16/16 PASS** |

harness 关键断言：保留 React 文本节点、标题映射不变不重写属性、不重扫全页、60 批无关聊天
mutation 0 次标题写入、聊天重渲染后恢复标题、晚出现卡片不排 rAF、座位卸载后停止。

## 5. 构建产物 SHA（安装校验基准）

```text
c7feb4bacb0da417d80142287acb5b841fca2d7cde468eb13b680002ca8fd607  lib/host/index.js
3cc80e633b59c607e0595851bc8a2227711a89b5fdd5b3b5d2feda681f4038be  lib/client.js
d08b19119d6ca193046a72190b9091104563598c013c980e26c097df84968c12  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- 与 0.3.32 相比只有 `lib/client.js` 变化（`afd099a3…` → `3cc80e63…`）；
  `host/index.js`、`window.js` 与原生壳未改。
- `lib/client.js` 内本轮标识：`takeRecords` ×2、`affectsInjectedCards` ×2、`熔断` 相关注释 ×3。

## 6. Release 资产（上传后回查的 digest）

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.33-release.tgz` | 3,056,967 | `41ed822ad3c2d0357848f3a9bf154fb26d7fb2dab7a7ba058444e78402ec8648` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

tarball 构建：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包，避免安装端重跑构建。

- 本地 tarball：`/tmp/dsh-commander-0.3.33-release.tgz`
- 内容清单：**95 个文件**；含 `lib/client.js`、`lib/window.js`、`lib/host/**`、
  `native/dist/darwin-arm64/dsh-commander-shell`、`cordis.patch.yml`、`locale/*.json`、`docs/*`。
- 解包复核：`package.json` 版本 `0.3.33`、`scripts.prepare` 已移除；四份产物 SHA 与仓库构建逐项一致。

## 7. 安装与两条校验

- 备份：`/tmp/dsh-commander-before-release-0333-20261212-0157/dsh-commander`（含 `sha256.txt`，0.3.32）
- 安装：`plugin_manager remove_bundle dsh-commander` →
  `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.33/dsh-commander-0.3.33-release.tgz`
  → `+ dsh-commander 0.3.33`，`application=restart-required`（`restartReason=unmanaged-plugin`，14.3s）
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`dsh-commander: https://github.com/xx529/dsh-commander/releases/download/v0.3.33/dsh-commander-0.3.33-release.tgz`；
  `dsh.profile.bundles` 仍是原有列表，未新增/改动其它插件条目。

校验 1｜安装位 `package.json` 版本：

```text
dsh-commander 0.3.33
```

校验 2｜与仓库构建 hash 逐项比对（4/4 MATCH）+ 本轮标识：

```text
MATCH  lib/host/index.js                         c7feb4ba…
MATCH  lib/client.js                             3cc80e63…
MATCH  lib/window.js                             d08b1911…
MATCH  native/dist/darwin-arm64/dsh-commander-shell  07ac6104…

takeRecords              ← 安装位 lib/client.js（×2）
affectsInjectedCards     ← 安装位 lib/client.js（×2）
熔断                      ← 安装位 lib/client.js（×3）
```

## 8. 重启后测试清单（交用户执行）

> 安装是快照式的，Client 改动需重启 DSH（或按 Desktop 实际行为硬刷新）才生效。
> 本 Agent 未重启、未排定重启、未创建任何定时任务。

1. **硬刷新或重启** Desktop 后，打开含注入卡片的指挥官会话（长会话）。
2. **页面不卡**：出现「任务回报 / 工作会话停止 / 任务暂停」等注入卡后，页面滚动、输入、
   点击均正常，无整页冻结、无主线程打满。
3. **首帧即最终标题**：注入卡第一帧就显示 `任务回报 · 第 N 轮 · <任务名>` 一类最终标题，
   不再先闪「收到执行请求」。
4. **长会话滚动正常**：在消息很多的长会话里上下滚动、展开/收起，帧率正常，无卡顿累积。
5. **其它来源标题不动**：非指挥官来源（普通用户消息、其它插件注入）的标题保持原样，
   不被改写、不出现 `commander-*` 标记或截断异常。
6. 若仍卡：先强制刷新；仍复现则按 §9 回滚 0.3.32 / 0.3.31，并反馈现场。

## 9. 回滚

优先用已验证的上一版 Release tarball（快照式，回滚后同样需要重启）：

```bash
# 回滚到 0.3.32
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.32/dsh-commander-0.3.32-release.tgz

# 回滚到 0.3.31（0.3.31 的桥是 useEffect + rAF，不会在 mutation microtask 里互写）
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.31/dsh-commander-0.3.31-release.tgz
```

> 若插件管理器拒绝降级，先 `plugin_manager remove_bundle dsh-commander`，再执行上面的
> `install_bundle`。

本地兜底备份（Release 不可达时）：`/tmp/dsh-commander-before-release-0333-20261212-0157/dsh-commander`
（0.3.32，含 `sha256.txt`）。

```bash
cp -a /tmp/dsh-commander-before-release-0333-20261212-0157/dsh-commander \
  ~/.dsh/profiles/desktop/node_modules/dsh-commander
shasum -a 256 ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js
# 期望 afd099a3908cd7438f0ee43c7ee4601ec4f2ca1fd13cff4a9ae9a277f881200d（0.3.32）
```

> 只复制目录时 profile `package.json` 依赖仍指向 0.3.33，下次插件管理操作会拉回 0.3.33；
> 彻底回退建议走上面的 `install_bundle`。

代码侧回退：`git checkout v0.3.32` 后重新构建，按发版流程发新 patch（不要复用 0.3.33）。

## 10. 边界与未做

- 未改宿主代码；未改任务板状态与审批；未自动重启 DSH。
- 本轮只含 0910f1c 一个修复；未带入其它改动。
