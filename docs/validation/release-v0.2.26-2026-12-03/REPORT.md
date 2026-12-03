# dsh-commander v0.2.26 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx70enxi86cf3f`（浮球卫星环绕第 3 轮：接入 F 并安装到当前 Desktop）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：不改任务状态/计数逻辑；不替用户重启 Desktop；安装后由用户手动重启生效。

## 1. 纳入改动

- 分支：`release/0.2.26`（从 `release/0.2.25` / `b1ac7a1` 切出）。
- 功能提交：`74e1afd`（`feat: 浮球接入 F 执行态，按 running 任务数显示异轨卫星（task_mx70enxi86cf3f）`）。
- 版本提交：`d14ba7e`（`chore: release v0.2.26`，仅 `packages/dsh-commander/package.json`）。
- Tag：`v0.2.26`（annotated；tag object `484c3ce6f20b0e4a9a397263d15997dddc6d52d8`，指向 `d14ba7e64a050947671d62401670dceab3efca7e`）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.26

内容：

- 浮球执行态 F：卫星数 = `running`（上限 5），每颗一条独立轨道；420ms 淡入淡出、球后遮挡、与推理画圈共存、unread 只降透明度。
- 默认开启：`ui.orbActivity='f'`；设置页可切 `off`；`ui.orbIncludeQueued` 默认 `false`。
- 保留「去掉浮球待验收数字」：`review` 状态/看板/胶囊计数不变，球上不再显示数字。
- 新增 SSE `commander.config`：设置保存后球窗口即时重拉配置（不再等重启/刷新）。
- 新增 `window-ball` client harness（6/6）。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **718/718 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release；shell 未变） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，`sizeBytes=543910` |
| client harness | PASS（含新增 `window-ball.mjs` **6/6**） |
| 真机 bundle 无头渲染 | PASS：3 running → 3 颗卫星、Canvas 存在、review=1 无球角标（见 §6 截图） |

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `95564cdb1a4005d834003cd4fee23b1053cd0329856b5d686549c4b123b39050` |
| `lib/window.js` | `c48d057c13212211fc01ab96f94f88fb3623e1b759612dcd2831e707f7e56292` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.26-release.tgz` |
| SHA-256 | `bc40c091e827984b811a7159d38b8e1f9347350811f6002b70d9c892bfc44a45` |
| 大小/文件数 | 2.7MB / 83 files |
| tarball `package.json` | `version=0.2.26`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball 一致（`bc40c091…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.26/dsh-commander-0.2.26-release.tgz` |
| 结果 | version **0.2.26**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.26/dsh-commander-0.2.26-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.26-20261203-130538/dsh-commander`（0.2.25；client `45b7e6c4…`、window `fd052f24…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.26、无 `prepare`；三产物 SHA 与仓库/tarball 一致 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 真机 bundle 无头渲染证据

- 截图：[runtime-ball-3-tasks.png](./runtime-ball-3-tasks.png)
- 方法：用安装同一份 `lib/window.js` 在无头 Chrome 里加载 `role=ball`，mock 快照
  `counts={running:3, queued:2, review:1}`、`ui.orbActivity='f'`，76×76 窗口、DPR 2。
- 结果：Canvas 存在（152×152 backing）、3 颗卫星、`review=1` 时球上无 `.dshcn-badge`。
- 局限：这是构建产物的 mock 渲染，不是 live Desktop 截图；live 需等用户重启后确认。

## 7. 生效方式：需手动重启 Desktop

- 本次包含 **Host 改动**（配置默认值、`commander.config` SSE、PUT 校验），安装是快照式的：**必须手动重启 Desktop**。
- 重启后原生壳球窗口会重新加载新的 `lib/window.js`；DSH 页面内的设置页/页内球建议再硬刷新一次。
- 安装器已返回 `restart-required`；本 agent **未重启**，由用户选择时机。

## 8. 开关方式

DSH 设置 → 指挥官 → 外观（`settings.group.appearance`）：

- **任务执行动效**：`F · 任务数即卫星数`（默认）/ `关闭`。
- **排队任务计数**：默认关闭；开启后 `queued` 也占一颗卫星，总数仍封顶 5。
- 保存后经新增 SSE `commander.config` 推到球窗口，无需重启即可生效。

配置项：

```json
{ "ui": { "orbActivity": "f", "orbIncludeQueued": false } }
```

## 9. 重启后真机验证

1. 有 3 个 `running` 任务时，浮球上应看到 **3 颗暖金卫星、3 条不同倾角的椭圆轨道**；因 3D 遮挡，任一时刻通常看到 **2–3 颗**。
2. 任务减少到 2 个：对应轨道上的卫星约 420ms 淡出；增到 4/5 个：新轨道淡入，已有卫星不换轨。
3. 球右上角不再出现待验收数字；看板「待验收」列与悬停胶囊计数仍正常。
4. 设置里切「关闭」：球上活动轨道应消失（`commander.config` 推送即时生效）；切回 F 恢复。
5. 开启「queued 任务也计入」：有排队任务时卫星数增加，最多 5。
6. 推理进行中：青色推理环与暖金执行轨道可同时出现，二者不应混淆。
7. 通用健康检查：
   ```bash
   curl -s "http://127.0.0.1:<PORT>/commander/health" | python3 -m json.tool
   ```

## 10. 边界

- 未重启 Desktop；重启后验收由用户执行。
- 不改任务状态/计数逻辑；卫星数只读 `view.counts.running`，缺省用 `boardColumnCounts` 兜底。
- 旧包备份保留在 `/tmp/dsh-commander-before-0.2.26-20261203-130538/dsh-commander`，如需回退可恢复该目录后手动重启。
