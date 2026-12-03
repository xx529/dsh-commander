# dsh-commander v0.2.28 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx70enxi86cf3f`（卫星环绕第 5 轮：景深缩放连续化）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只改动效表现；不改任务状态/计数、轨道随机与设置逻辑；不替用户重启 Desktop。

## 1. 纳入改动

- 分支：`release/0.2.28`（从 `release/0.2.27` / `fbddf52` 切出）。
- 功能提交：`7b794b0`（`fix: 浮球卫星景深缩放连续化，消除正背切换跳变（task_mx70enxi86cf3f）`）。
- 版本提交：`8ea35e9`（`chore: release v0.2.28`）。
- Tag：`v0.2.28`（annotated；tag object `c6a8a72634f69b0c2b4a3ddbe958b7be19d5891c`，指向 `8ea35e94d224a1757f38d0e6c2b59907ededc740`）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.28

修复内容：

1. 删除 `behind` 布尔量在正/背分界的 `×0.8` 尺寸与 `×0.52` 透明度跳变。
2. 新增 `orbitDepthAppearance(z, r, distance)`：`depth` 随 z 线性连续，`shadow` 用 smoothstep 对「背面程度」与「球内程度」连续加权。
3. 卫星尺寸只保留轻微近大远小：`0.98 + 0.04 × depth`，暗影再乘 `1 - 0.02 × shadow`；远近主要由透明度/暗影表达（`0.65 + 0.35 × depth`，再乘 `1 - 0.48 × shadow`）。
4. 拖尾的透明度/线宽也随 `shadow` 连续衰减；球缘不再有布尔遮挡边界。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **720/720 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release；shell 未变） |
| `verify-bundle.mjs` | PASS |
| client harness | PASS（`window-ball` **7/7**） |
| 单星景深帧序列 | 40 帧 × 0.3s；尺寸/透明度连续，无正背跳变 |
| 3 任务 mock | 3 颗卫星可数、球后暗影可辨、无推理白环、无待验收角标 |

> 全量测试期间 `session-prewarm` 时序用例偶发失败一次；单跑 2 次与全量复跑均通过，与本改动无关。

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `95564cdb1a4005d834003cd4fee23b1053cd0329856b5d686549c4b123b39050` |
| `lib/window.js` | `d5260b2d3020f5ffdb22624e94f1bf7ead3992ae6dd52507d1f73e0af3b24755` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.28-release.tgz` |
| SHA-256 | `e44c89080869bff95f2bef27074f8513e4182f841858b223e41128bd3b3c7a5d` |
| 大小/文件数 | 2.7MB / 83 files |
| tarball `package.json` | `version=0.2.28`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball 一致（`e44c8908…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.28/dsh-commander-0.2.28-release.tgz` |
| 结果 | version **0.2.28**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.28/dsh-commander-0.2.28-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.28-20261203-152128/dsh-commander`（0.2.27；client `95564cdb…`、window `c1848cc1…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.28、无 `prepare`；三产物 SHA 与仓库/tarball 一致 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 景深验证素材

- 单星正面→背面→正面短 GIF：[depth-single-satellite.gif](./depth-single-satellite.gif)
- 8 帧序列：[depth-frames.png](./depth-frames.png)
- 3 任务 mock：[runtime-ball-3-tasks.png](./runtime-ball-3-tasks.png)

方法：安装同一份 `lib/window.js` 在无头 Chrome 加载 `role=ball`，1 个 running 任务、固定种子、76×76 窗、DPR 2；每 0.3s 截一帧，共 40 帧；用 ffmpeg 合成 8fps GIF。3 任务截图使用同一 bundle、`counts.running=3`。

结论：正/背切换时卫星不再出现 ×0.8 尺寸跳变；尺寸变化只剩透视/轻微深度（约 ±6%），暗影/透明度连续过渡。

## 7. 生效方式：需手动重启 Desktop

- 安装器返回 `restart-required`；本轮 **client-only**（`lib/window.js` 变化，Host/native 未改）。
- 需要手动重启 Desktop，让原生壳加载新的窗口 bundle；DSH 页面内的设置页/页内球建议再硬刷新一次。
- 未自动重启；如果重启前浮球暂时不可见，是卸载/安装快照造成的，重启后恢复为 0.2.28。

## 8. 重启后真机验证

1. 单颗卫星从正面绕到背面：尺寸应基本保持，逐渐变暗/变透；回到正面再连续恢复，不应再「一下缩小/一下变大」。
2. 3 个 `running` 任务：仍可数到 3 颗（球后为暗影），3 条随机轨道；同一任务不换轨。
3. 推理时无白色环绕；「正在思考」与 unread 绿色完成态仍正常。
4. 设置 → 指挥官 → 外观：切 `F / 关闭`、queued 计数开关仍即时生效。
5. 通用健康检查：
   ```bash
   curl -s "http://127.0.0.1:<PORT>/commander/health" | python3 -m json.tool
   ```

## 9. 边界

- 未重启 Desktop；重启后验收由用户执行。
- 只改动效表现；未改任务状态/计数、轨道随机与设置逻辑。
- 回退：把备份目录恢复到安装路径后手动重启。
