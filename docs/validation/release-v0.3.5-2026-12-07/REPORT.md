# dsh-commander v0.3.5 发布与 Desktop 安装记录（2026-12-07）

> 任务：把两项已完成的客户端功能（指挥官会话 `@` 工作区选择、任务卡隐藏能力降级只显示数量）发版 0.3.5，推送 master/tag、产出 GitHub Release 资产，并安装到 Desktop profile。
> 边界：只改版本号，不改功能代码；不提交 `prototype/**` 与无关产物；未重启 DSH；未改动其他插件与 profile 其他依赖。

## 1. 提交与发布

| 项 | 值 |
|---|---|
| 基线 | `ebeb238`（v0.3.4） |
| 功能提交 | `de011e1` `feat(client): 指挥官 @ 工作区选择 + 任务卡仅显示能力数量`（19 files） |
| 发布提交 | `359748d` `chore: release v0.3.5` |
| master | `359748d`（已推送，`git ls-remote` 一致） |
| Tag | annotated `v0.3.5`，tag object `16278274bc11f56882e54205421ca59fd827f2cd`，指向 `359748d` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.5 |

功能提交只包含两项功能相关源码/测试/验证文档：

- `@` 提及：`src/client/workspace-mention.ts`、`index.tsx`、`types.ts`、`locales.ts`（`at.*`）、`workspace-mention.test.ts`、`harness/workspace-mention.mjs`、`docs/validation/workspace-mention-at.md`
- 卡片：`BoardPage.tsx`、`board.ts`、`board.test.ts`、`card-layout.test.ts`、`harness/board-panel.mjs`、`docs/validation/board-card-capability-2026-12-07/**`
- 测试基建：`harness/README.md`、`run-harness.mjs`、`peek-actions.mjs`（同轮等待条件收紧，仅测试）

未提交：`prototype/**`（仍在工作树中未暂存）、`packages/dsh-commander/tests/artifacts/`（生成证据）、`lib/`、原生构建产物。

## 2. 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **869/869 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（`lib/client.js` 852,889 B；`lib/window.js` 909,625 B） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs lib/client.js dsh-commander` | `ok:true`，9 项检查全过 |
| `workspace-mention.mjs` | **18/18 checks passed** |
| `board-panel.mjs` | **56/56 checks passed** |
| 全量 client harness（19 脚本） | 635 PASS / 2 FAIL；`workspace-mention` 与 `board-panel` 均全过 |

全量 harness 的两处失败是**测试侧既有偶发竞态**，不是本次改动：

- `transcript-scroll.mjs`：首条断言「loading state before transcript data」在 fetch effect 之前同步返回，随后 `resolveTranscript` 仍为 undefined → `TypeError`。在 v0.3.4 基线构建（`/tmp/dshc-baseline`，同一 harness 依赖）上同样复现：首跑 6/6，随后 2 次复跑均 TypeError。
- `message-images.mjs`：13/15（`transcript local markdown image resolved` / `transcript bad image placeholder`）。v0.3.4 基线构建同样 13/15，失败断言完全一致。

两处都发生在未改动的 native transcript 窗口脚本上，与 `workspace-mention` / 看板卡片代码路径无关；本轮未修改这些脚本。

## 3. 构建产物 SHA-256（发布源）

| 产物 | 大小 | SHA-256 |
|---|---|---|
| `lib/client.js` | 852,889 | `ab85ab0d91c114996b8984fa47f9e2eee08cd0dc1562d31c85dc11fe27af8240` |
| `lib/window.js` | 909,625 | `e62a2b806a4fbb638dce4b88ba416dc00f26b92b2c22c46f60ad4fac0155c366` |
| `lib/host/index.js` | — | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 v0.3.4 相同，Host 零改动） |
| `native/dist/darwin-arm64/dsh-commander-shell` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`（与 v0.3.4 Release 资产逐字节一致，native 源码未变） |

## 4. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.5-release.tgz` | 2,944,837 | `adb42140192bf093f1117394a4aa00b7d660915d92e8ef282cfde04703ce98bc` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容即上一行；文件 SHA-256 `e762b659a6969181a9d399240cb50c3688596177ee527c1056c6d4e69ce260d5` |

三个资产 `state=uploaded`；从 Release URL 重新下载后 tgz / native shell 的 SHA-256 与本地构建件一致，`shasum -a 256 -c` 通过。

## 5. 塔包校验

解包目录 `/tmp/dshc-unpack-035/package`：**87 files**，`version=0.3.5`，`scripts.prepare` 已移除；不含 `prototype`、`tests` 或 `artifacts`。塔包内四个产物 SHA 与第 3 节发布源逐项一致。

### 5.1 指挥官 `@` 工作区（塔包 `lib/client.js`）

```text
const WORKSPACE_MENTION_SOURCE = "commander-workspace";
const WORKSPACE_MENTION_TRIGGER = "@";
const WORKSPACE_MENTION_ORDER = -10;
```

- `inputTriggers` 出现 9 处：`ctx.get?.("inputTriggers", false)` / `ctx.inputTriggers` / `readInputTriggers(scope)`，是 `ctx.inject(['inputTriggers'], …)` 的晚解析路径，未进入 bundle `inject`。
- 中文字典含「指挥官工作区」（1 处）与 `at.loading` / `at.empty` / `at.emptyHint`；`at.section` 3 处。
- 选中回调返回 `{ text: `${candidate.value} ` }` 纯文本。

### 5.2 任务卡只显示能力数量（塔包 `lib/client.js`）

卡片能力区实际渲染代码：

```js
const capability = boardCapabilityBadge(task);
if (capability === null) return null;
const count = capability.degraded && capability.total === 0 ? "—" : `${capability.enabled}/${capability.total}`;
const label = capability.noSelection ? t("task.capabilityNoSelection") : t("task.capability");
return jsx("span", { className: "dshc-board-card-cap", "data-field": "capability", ... children: `${label} (${count})` });
```

- 卡片分支没有 `capability.degraded` 渲染，也没有 `data-degraded` 属性。
- 整个 client bundle 中 `data-degraded` 仅 **1 处**，是任务明细样式 `.dshc-d-capability[data-degraded='true']`，不在卡片路径。
- `task.capability` 共 21 处；`task.capabilityDegraded` 文案 key 仍保留，但只被 `DispatchCard`（指挥官会话任务摘要行）使用，卡片不引用。
- 降级数据仍在 `TaskView.capability` / Host `capabilityPlanView` 投影里，仅缩小了卡片展示投影。

## 6. Desktop profile 安装

备份：`/tmp/dsh-commander-before-release-20261207-2326/`（0.3.4 包 + profile `package.json` + `pnpm-lock.yaml`）。

| 项 | 安装前（0.3.4） | 安装后（0.3.5） |
|---|---|---|
| profile 依赖 spec | `…/download/v0.3.4/dsh-commander-0.3.4-release.tgz` | **`https://github.com/xx529/dsh-commander/releases/download/v0.3.5/dsh-commander-0.3.5-release.tgz`** |
| `node_modules/dsh-commander` version | 0.3.4 | **0.3.5**（无 `prepare`） |
| `lib/client.js` SHA-256 | `8e31f43d…468c849` | **`ab85ab0d…af8240`** |
| `lib/window.js` SHA-256 | `a20e26f2…11c998` | **`e62a2b80…55c366`** |
| `lib/host/index.js` SHA-256 | `c6108825…e37185` | `c6108825…e37185`（未变） |
| native shell SHA-256 | `1c5c6e67…52f4c2` | `1c5c6e67…52f4c2`（未变） |

安装目录四个产物 SHA-256 与仓库构建、Release 资产逐项一致。安装命令：

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.3.5/dsh-commander-0.3.5-release.tgz
```

安装器结果：`version=0.3.5`、`enabled=true`、`application=restart-required`（`restartReason=unmanaged-plugin`）。**未重启 DSH。**

profile 其他依赖核对：安装前后 `dependencies` 集合完全一致，唯一变化是 `dsh-commander` 的 spec 从 v0.3.4 换成 v0.3.5。

## 7. 运行时状态

| 项 | 值 |
|---|---|
| `GET /commander/health` | **200**，`ok=true`，`panel=present`，`binding=bound`，`nativeShell=running`，`nativeShellPid=84575` |
| `GET /commander/state` | **200**，`ok=true`，`rev=10`，`counts={draft:1, proposed:0, queued:0, running:3, blocked:0, review:4, done:1, cancelled:47, archived:229}` |
| DSH 进程 | `processStartedAt=2026-12-07 23:01:22`，未重启 |
| 插件重新 apply | `applyStartedAt=2026-12-07 23:27:09`（安装触发） |
| 原生壳 | supervisor 于 23:27:10 以新安装路径重启壳进程（pid 84575） |

`/commander/health` 的 `clientTiming` 来自当前页面；浏览器主页面尚未硬刷新，安装前页面加载的是旧 `client.js`（`8e31f43d…`）。新 bundle（`ab85ab0d…`）已落盘在安装目录。

## 8. 硬刷新后的验证步骤（由用户执行）

1. 主页面 `Cmd+Shift+R` 硬刷新（DSH 进程无需重启；Host 本轮零改动）。
2. 指挥官 `@`：打开已绑定的指挥官会话，在输入框词首/空白后输入 `@`。
   - 期望：菜单出现「指挥官工作区」组，列出已启用工作区（名称 + 路径）；原生「对话」组仍在其下。
   - 按 `Enter` 选中：输入框保留原有文本并追加 `@工作区名 `，光标在尾部空格后；重名工作区为 `@名称(id8) `。
   - 打开普通（非指挥官绑定）会话输入 `@`：不出现「指挥官工作区」组，原生菜单行为不变。
3. 看板卡片：打开任务看板，找有降级能力数据的卡（或任一 running/review 卡）。
   - 期望：能力区只显示 `能力 (enabled/total)`，无「能力降级 / rank_failed / errorCode / attempts」文字。
   - 降级且数量为 0 时显示 `能力 (—)`，底行不空白、不跳动。
4. 可选核对：DevTools Console 无 `[dsh-commander] workspace @ shortcut installation failed`；在网络面板确认加载的 `client.js` 为 `ab85ab0d…`。
5. 原生浮窗如仍开旧窗口，关闭后重开即可加载新 `window.js`。

## 9. 回退

1. 重装 v0.3.4 release tarball：
   `https://github.com/xx529/dsh-commander/releases/download/v0.3.4/dsh-commander-0.3.4-release.tgz`
2. 或停 DSH 后用 `/tmp/dsh-commander-before-release-20261207-2326/` 覆盖 `node_modules/dsh-commander`、profile `package.json`、`pnpm-lock.yaml`，再启动。
