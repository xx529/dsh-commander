# dsh-commander v0.2.33 发布与 Desktop 安装记录

> 日期：2026-12-04
> 版本：`0.2.33`（上一版 `0.2.32`）
> 主题：工作区固定权限模式（C 方案，`WorkspaceRecord.permissionPreset`）
> 约束：未自动重启 DSH；安装返回 `restart-required`，由用户手动重启生效。

---

## 1. 先说明：为什么上一轮重启后看不到控件

上一轮只完成了 C 方案的**代码与测试**，没有发布，也没有安装。随后 `v0.2.32`（A v3 任务卡排版）发布时，为避免混入未验收改动，C 方案的 host 改动被刻意排除在提交/构建/安装包之外。因此用户重启后看到的是 0.2.32 的 UI，**没有「权限模式」控件是预期结果**。本版把 C 方案完整发布并安装。

---

## 2. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.2.33` |
| 功能提交 | `8805f3b feat(workspace): 工作区固定权限模式（C 方案，permissionPreset）` |
| Release 提交 | `391cb6f chore: release v0.2.33` |
| Tag | `v0.2.33` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.33 |
| 基线 | `release/0.2.32`（`8c6975a`），未混入 A v3 的重复提交 |
| 分支 | `release/0.2.33`，并已快进 `master` 到 `391cb6f` |

Release 资产：

- `dsh-commander-0.2.33-release.tgz`
- `dsh-commander-shell-darwin-arm64`
- `dsh-commander-shell-darwin-arm64.sha256`

Tarball SHA256：

```text
4b9f6f967d2a1691a3b4e8f31838118109e6886870d62a97fdf6dea7a5f986dc  dsh-commander-0.2.33-release.tgz
```

构建产物 SHA256（干净 worktree，与 tarball 内文件逐项一致）：

```text
605ce06240c140401a0dcf9be035a8c7015081d9af2d169b42c39550bebb3ef0  lib/client.js
87954b5d5734e283cd0b33529eb27c3f1a34f9e17f32395d7a8cfce33d78bc05  lib/window.js
c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185  lib/host/index.js
b46de866dcd797824699a15f164430332bf5d63effe11b6f927a9e952dec0a1b  native/dist/darwin-arm64/dsh-commander-shell
```

---

## 3. 干净 worktree 门禁结果

工作区：`/Users/lzx/Documents/GitHub/dsh-commander/.agents/worktrees/release-0.2.33`
基线：`release/0.2.32`；依赖：`pnpm install --frozen-lockfile`。

| 门禁 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | PASS |
| test | `pnpm --filter dsh-commander test` | **778 / 778 PASS** |
| build | `pnpm --filter dsh-commander build` | PASS |
| build:native | `pnpm --filter dsh-commander build:native` | PASS（cargo release） |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，0 failed |
| client harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**（15 脚本） |
| interact 专项 | `node .../harness/interact.mjs` | **245 / 245**，含权限控件 4 条断言 |
| M1 e2e | `node packages/dsh-commander/tests/e2e/m1-e2e.mjs` | **56 / 56 PASS** |
| M1R attach e2e | `node packages/dsh-commander/tests/e2e/m1r-e2e.mjs` | **34 / 34 PASS** |

UI 可见性由 harness 断言（不是静态分析）：

- `settings workspace exposes the permission mode select`
- `settings permission control sits inside the workspaces card`
- `settings permission select defaults to unset (host default)`
- `settings permission select offers all three DSH presets`（值为 `,read-only,workspace-write,danger-full-access`）

---

## 4. 安装前后对照（Desktop profile）

Profile：`/Users/lzx/.dsh/profiles/desktop`

| 项 | 安装前 | 安装后 |
|---|---|---|
| 包版本 | `0.2.32` | `0.2.33` |
| profile `package.json` 依赖 spec | `.../v0.2.32/dsh-commander-0.2.32-release.tgz` | `.../v0.2.33/dsh-commander-0.2.33-release.tgz` |
| `pnpm-lock.yaml` spec/version | v0.2.32 | v0.2.33 |
| lock integrity | v0.2.32 的 sha512 | `sha512-jufqYu47FaABy3Fs...`（与本次 tarball 一致） |
| `node_modules/dsh-commander/package.json` | `0.2.32` | `0.2.33`；`scripts.prepare` 已移除 |
| `lib/client.js` | `c893b01b...` | `605ce062...`（= 构建产物） |
| `lib/window.js` | `9652e300...` | `87954b5d...`（= 构建产物） |
| native shell | `f368fbdb...` | `b46de866...`（= 构建产物） |
| 插件状态 | enabled | enabled，`application: restart-required` |

安装方式（按仓库发布规则）：

1. 备份旧包：`/tmp/dsh-commander-before-release-0.2.33/dsh-commander`（0.2.32，7.7M）。
2. `plugin_manager remove_bundle dsh-commander`。
3. `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.33/dsh-commander-0.2.33-release.tgz`。
4. 返回 `restart-required`，**未自动重启**。

---

## 5. 重启后的验证路径

重启 DSH 后：

1. 打开 commander 设置页 →「工作区」卡片。
2. 每个工作区行的字段顺序：允许派发 → 摘要 → 能力策略 → **权限模式（仅 new 派发）**。
   - 控件是**下拉框（`<select>`）**，不是按钮；位置在「能力策略」下方。
   - 默认显示「不设置（跟随宿主默认）」。
3. 选「只读」→「保存工作区」；重新打开设置页确认仍显示「只读」。
4. 派发一个 `mode=new` 任务到该工作区；打开新工作会话，宿主权限选择器应显示「仅可查看」。
5. 对已有会话 `attach`；该会话权限应保持原样。
6. 把该工作区改回「不设置」并保存；再派发 new，新会话应使用宿主默认，commander 不再调用 `set`。

说明：设置页展示的是**工作区配置值 / 派发默认值**，不是会话当前真实策略；人手在宿主里改权限不会回写 commander。

---

## 6. 回退方法

优先使用正式 Release 回退：

```bash
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle \
  https://github.com/xx529/dsh-commander/releases/download/v0.2.32/dsh-commander-0.2.32-release.tgz
```

然后由用户手动重启 DSH。旧包备份在：

```text
/tmp/dsh-commander-before-release-0.2.33/dsh-commander
```

备份仅用于应急核对；正式回退仍应走 `v0.2.32` Release 资产，保证 profile `package.json` / `pnpm-lock.yaml` 与 `node_modules` 一致。

---

## 7. 边界

- 本轮未自动重启；重启前 live 进程仍运行旧 0.2.32 代码，设置页不会出现新控件，这是预期。
- 未改其它插件、未改 DSH 宿主。
- C 方案只影响之后 `mode=new` 的工作会话；已有会话与 `attach` 不受影响。
- 未在重启后的 live UI 做人工点击走查；UI 可见性已由干净 worktree 的 client harness 断言覆盖，重启后按 §5 走查即可。
