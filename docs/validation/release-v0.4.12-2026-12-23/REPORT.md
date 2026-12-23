# v0.4.12 发版与 desktop profile 安装记录 · 2026-12-23

- 任务：`task_mxzkcw952d19d5`（用户确认：提交推送 + 打 tag 发版 + 安装）
- 状态：**发版/推送/GitHub Release/desktop profile 安装完成**；按用户要求未自动重启 DSH。
- 关联修复报告：`docs/validation/shell-attention-above-fullscreen-2026-12-23/REPORT.md`。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 修复提交 | `8155fe56dc8b33d12134e20f561fb5b83b1c7033` `fix: 修复外壳待处理提示在 DSH 前台不显示（NSPanel 全屏置顶）` |
| 发版提交 | `8c5823f1da9f74998cdb1732864035ccb91756d8` `chore: release v0.4.12` |
| tag | `v0.4.12`（annotated 对象 `0ee31f4951f232c81231946184e686e6420782cc`，指向发版提交） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.12 |
| 远端 master | 发版时 `b73a721..8c5823f` 已推送；修复提交 `8155fe5` 已先推送（`b73a721..8155fe5`） |
| Release 状态 | `isDraft=false`、`isPrerelease=false` |

## 2. 版本与构建

- 版本：`0.4.11` → **`0.4.12`**（patch；仅原生壳二进制变化，Host/Client 代码与 v0.4.11 一致）。
- 发版提交上检查：
  - `pnpm --filter dsh-commander typecheck`：exit 0
  - `pnpm --filter dsh-commander test`：**1221/1221 pass，0 fail**
  - `pnpm --filter dsh-commander build`：通过
  - `cargo test --manifest-path packages/dsh-commander/native/tauri/Cargo.toml`：**5/5 pass**（含 `floating_overlay_stays_above_fullscreen_spaces`）
  - `pnpm --filter dsh-commander build:native`：通过
  - `verify-bundle`：`ok:true`，`sizeBytes=1102559`
- 发版提交上重新运行层级/真实 bundle 探针：新壳球窗+气泡窗 `layer=25, on-screen`；DSH 前台时审批气泡卡 `336×216, layer=25` PASS。

产物 SHA-256（`evidence/artifacts.sha256`）：

```text
4130ea21f4894d4e53b632c0ceb24734e8c9337bb64370ca2fbaafe129837ade  dsh-commander-0.4.12-release.tgz
3d1a4aecdb088cc55b4cd67b1d4be9c8170946dfdfbf03b18f9b3047445105d5  native/dist/darwin-arm64/dsh-commander-shell
523a1288532b312502832ced3db21f5e8234bbae8818390fe10fc70513ad2ec7  lib/window.js
892efbd575c9dac8e8b339fb4efec866f4130b73e80cfd730f06d499144b699f  lib/client.js
5827e93ad70345b39ef57f1fd5b1784d8207fd06b7bfeeb7470310981f01050f  lib/host/index.js
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js
```

- release tarball 构建流程：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；`package.json` 版本 `0.4.12`、无 `prepare`，tarball 中 native shell 与构建产物 SHA 一致（`3d1a4aec…`）。
- `dsh-commander-0.4.12-release.tgz` 大小 3,013,622 字节；`dsh-commander-shell-darwin-arm64` 5,799,744 字节；`…sha256` 99 字节。

## 3. GitHub Release 资产

| 资产 | 大小 | SHA-256 |
|---|---:|---|
| `dsh-commander-0.4.12-release.tgz` | 3,013,622 | `4130ea21f4894d4e53b632c0ceb24734e8c9337bb64370ca2fbaafe129837ade` |
| `dsh-commander-shell-darwin-arm64` | 5,799,744 | `3d1a4aecdb088cc55b4cd67b1d4be9c8170946dfdfbf03b18f9b3047445105d5` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | — |

- `gh release download` 回下载 tarball 的 SHA 与本地一致；下载的 shell `.sha256` 内容与 shell 资产一致。
- Release 三项资产均非 draft / 非 prerelease。

## 4. desktop profile 安装（不重启 DSH）

证据：`evidence/install-verify.txt`。

- 安装前：desktop profile `dsh-commander 0.4.11`，specifier 为 v0.4.11 tarball；原生壳 SHA `07ac6104…`。
- 用户已确认安装；执行 `plugin_manager remove_bundle dsh-commander` → `applied`，再 `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.12/dsh-commander-0.4.12-release.tgz` → `application: restart-required`（`restartReason: unmanaged-plugin`）、`version: 0.4.12`。
- 安装后：
  - `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version=0.4.12`，无 `prepare`；
  - `/Users/lzx/.dsh/profiles/desktop/package.json` 与 `pnpm-lock.yaml`：dsh-commander specifier/version 均指向 v0.4.12 release tarball；
  - 安装副本 `native/dist/darwin-arm64/dsh-commander-shell` SHA **`3d1a4aec…`**，与 Release 资产及工作区新构建一致（旧 0.4.11 是 `07ac6104…`）；
  - Host/Client 文件 SHA 与工作区 v0.4.12 构建一致（`host/index.js 5827e93a…`、`api/server.js d3802ec5…`、`window.js 523a1288…`、`client.js 892efbd5…`；`package.json` 因移除 prepare 与仓库源 manifest 不同属预期）。

### 4.1 不重启 DSH 时的 HMR 观察（未中断当前会话）

- DSH Host 进程仍为 pid `23848`（09:04:42 启动未变），当前会话未中断；**未执行任何 DSH 重启/退出操作**。
- 安装后原生壳 supervisor 拉起新进程 pid **`98976`**（11:58:26 启动）；带 live 壳 cookie 的 `/commander/health` 返回 `nativeShell:running nativeShellPid:98976 binding:bound panel:present`，`/commander/window?token=…` 返回 200。
- 新 live 壳在 DSH 全屏/前台（`AXFullScreen=true`，frontmost=DeepSeek Harness）下 `CGWindowList` 显示：球窗（76×76）**layer=25 on-screen**、气泡窗（336×124）**layer=25 on-screen**（本轮抓取时正好显示“正在思考”状态）；说明新二进制已经随 HMR 启动，层级修复已在 live 生效。
- live 截图：`evidence/live-shell-ball-after-install.png`、`evidence/live-shell-bubble-after-install.png`。

## 5. 重启要求与验收

- `plugin_manager` 明确返回 **`restart-required`**（`restartReason: unmanaged-plugin`）。虽然 HMR 已拉起新原生壳并让球/气泡层=25，仍请用户**手动重启 DSH** 完成一次干净的整进程加载验收；本轮没有自动重启或打断当前会话。
- 重启后验收：
  1. 在 DSH 全屏应用界面中触发一次审批 / 提问 / 派发确认等待处理项；
  2. 右下角外壳球窗应出现橙色数字角标，且待处理提示气泡卡应显示在 DSH 全屏界面上方，不再需要切到其他应用；
  3. 切到非 DSH 应用时同样应显示；无待处理项时不应误弹；面板快捷输入仍可正常聚焦输入。
- 若重启后仍不显示，请提供当前 GUI URL 与截图，并保留 `~/.dsh/commander/native/startup.json`、`window-errors.log` 及 `ps` 的壳进程信息，继续按实际窗口/请求排查。
