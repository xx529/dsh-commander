# dsh-commander v0.2.27 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx70enxi86cf3f`（浮球动效调整第 4 轮：移除推理白环、加大卫星、随机异轨）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：不改任务状态/计数逻辑；不替用户重启 Desktop；本轮 client-only（native shell 未改）。

## 1. 纳入改动

- 分支：`release/0.2.27`（从 `release/0.2.26` / `0f60382` 切出）。
- 功能提交：`ea1199e`（`feat: 浮球移除推理白环、加大卫星并按任务随机异轨（task_mx70enxi86cf3f）`）。
- 版本提交：`465c8fa`（`chore: release v0.2.27`）。
- Tag：`v0.2.27`（annotated；tag object `cd091b3687d1bb0272058b28f9b45a6313663ad0`，指向 `465c8fa35d5aa17eb7bf07e8646ca21f0d78c3a1`）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.27

内容：

1. **移除推理白色环绕**：删除 `.dshcn-orbit` / `.dshcn-satellite` DOM 与 CSS，连同 busy 的球缘光一并移除；「正在思考」文案、unread 绿色核心/声呐不动。
2. **卫星加大**：卫星半径 `1.9–2.25 → 3.05–3.5`（约 +55%），轨道半径收到 `28.6–30.8`，透视 `0.0021`，76px 窗内不裁切。
3. **轨道随机**：按 `taskId` 生成轨道；半径/椭圆度/倾角/周期/方向/初相在约束内随机；新卫星避开在场与最近 16 条历史轨道；同一任务生命周期内不换轨；任务数增减 420ms 淡入淡出。
4. **球后卫星改为暗影**：不再硬遮挡消失，透过玻璃球可见，保证 N 个任务能看到 N 颗卫星。
5. 配置不变：`ui.orbActivity='f'` 默认开，设置页可关；`ui.orbIncludeQueued` 默认 false；`commander.config` SSE 仍即时生效。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **719/719 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release；shell 未变） |
| `verify-bundle.mjs` | `ok: true`，`sizeBytes=543910` |
| client harness | PASS（`window-ball` **7/7**） |
| 真机 bundle mock 截图 | PASS：3 running → 3 颗卫星、无 `.dshcn-orbit`、review 无角标 |

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `95564cdb1a4005d834003cd4fee23b1053cd0329856b5d686549c4b123b39050` |
| `lib/window.js` | `c1848cc16ce219fdba0d5ad952bca4023b954ff5d62db684ae958cb6ffd6758e` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.27-release.tgz` |
| SHA-256 | `06251bc95985189abb3b14182086282c7b2b8cc661fc16f980711e6e29001169` |
| 大小/文件数 | 2.7MB / 83 files |
| tarball `package.json` | `version=0.2.27`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball 一致（`06251bc9…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.27/dsh-commander-0.2.27-release.tgz` |
| 结果 | version **0.2.27**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.27/dsh-commander-0.2.27-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.27-20261203-145939/dsh-commander`（0.2.26；client `95564cdb…`、window `c48d057c…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.27、无 `prepare`；三产物 SHA 与仓库/tarball 一致 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 真机 bundle mock 渲染证据

- 3 任务截图：[runtime-ball-3-tasks.png](./runtime-ball-3-tasks.png)（另一帧：[runtime-ball-3-tasks-2.png](./runtime-ball-3-tasks-2.png)）
- 方法：用安装同一份 `lib/window.js` 在无头 Chrome 里加载 `role=ball`，mock 快照
  `counts={running:3, queued:2, review:1}`、`ui.orbActivity='f'`，76×76 窗口、DPR 2。
- 结果：3 颗暖金卫星（球后的 1 颗为暗影）、3 条不同轨道、无 `.dshcn-orbit`、无 review 角标、Canvas 152×152 backing。
- 局限：构建产物 mock 渲染，不是 live Desktop；live 需等用户重启后确认。

## 7. 生效方式：需手动重启 Desktop

- 安装是快照式的，安装器返回 `restart-required`；本轮 Host 代码未改，但 `lib/window.js` 已被替换，**必须手动重启 Desktop** 让原生壳加载新窗口 bundle。
- 重启后原生球窗口自动加载新 bundle；DSH 页面内的设置页/页内球建议再硬刷新一次。
- 本 agent **未重启**，由用户选择时机。

## 8. 重启后真机验证

1. 有 3 个 `running` 任务时，浮球上应有 **3 颗明显更大的暖金卫星**，各自一条不同倾角的轨道；球后的那颗是较暗的透玻璃暗影。
2. 每次有新任务出现/新一批任务执行时，轨道组合应不同；同一任务运行期间轨道保持稳定。
3. 推理中不再出现白色环绕；「正在思考」文案与 unread 绿色脉冲/声呐仍正常。
4. 任务数 3→2 时，对应卫星约 420ms 淡出；2→3/4 时新卫星淡入，已有卫星不换轨。
5. 设置 → 指挥官 → 外观：任务执行动效可切 `F / 关闭`，queued 计数可切换；保存后即时生效。
6. 球右上角仍无待验收数字；看板「待验收」列/悬停胶囊计数正常。
7. 通用健康检查：
   ```bash
   curl -s "http://127.0.0.1:<PORT>/commander/health" | python3 -m json.tool
   ```

## 9. 边界

- 未重启 Desktop；重启后验收由用户执行。
- 不改任务状态/计数逻辑；卫星数只读 `view.counts.running`（缺省 `boardColumnCounts` 兜底），queued 默认不计。
- 本轮未改 native shell，window 76px 不变；卫星尺寸/轨道半径已按 76px 约束收敛。
- 回退：把备份目录恢复到安装路径后手动重启。
