# 第 2 轮 live 复核与修复：v0.4.7 安装未生效，授权补装后 HMR 已恢复 · 2026-12-21

- 任务：`task_mxw2r3wfe7da42`（用户手动安装 v0.4.7 并重启后反馈 live 仍显示 `unauthorized`）
- 当前 DSH GUI / Web origin：`http://127.0.0.1:50933`
- DSH 运行时版本：`0.3.0-rc.3`（`cordis_inspect` `Runtime.getVersion`）
- 本报告为第 2 轮 live 复核，不覆盖第 1 轮报告 `docs/validation/commander-window-unauthorized-2026-12-21/REPORT.md`。

## 1. 结论

**本轮开始时 live 并没有安装/加载 v0.4.7，实际仍是 dsh-commander 0.4.6。** profile 的依赖 specifier、pnpm lock、desktop `node_modules` 与 `plugin_manager list_bundles` 全部是 v0.4.6；安装的 `lib/host/api/server.js` 没有第 1 轮加入的 `commanderWindowRouteAuth`。因此 401 不是“v0.4.7 已安装但仍被别的层拦截”，而是上一轮修复产物未落到 live，0.4.6 仍按原样被 DSH rc3 WebServer 默认 `required` 路由鉴权拦下。

第 1 轮根因与 v0.4.7 修复代码没有被推翻；本轮**无需再改代码或发新版本**。在用户授权（“你帮我安装，我自己启动”）后，本轮已通过 `plugin_manager` 把 v0.4.7 真正安装进 desktop profile；插件 Host 在同进程中经 HMR 重新加载，新的壳进程已启动，live 路由与 SSE 已恢复（9/9 通过），live 原生球窗已正常显示。用户仍可手动重启做全新加载验收并展开原生面板。

## 2. live 状态证据

证据文件：`docs/validation/commander-window-unauthorized-round2-2026-12-21/evidence/live-audit.txt`（token 已脱敏）。

| 检查 | 实际值 | 判定 |
|---|---|---|
| `cordis_inspect` `Runtime.getVersion` | `0.3.0-rc.3` | DSH 已重启到 rc3 |
| `plugin_manager list_bundles` 的 `dsh-commander` | `version: 0.4.6`，`source: https://github.com/xx529/dsh-commander/releases/download/v0.4.6/dsh-commander-0.4.6.tgz` | 不是 0.4.7 |
| `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dependencies.dsh-commander` | `https://github.com/xx529/dsh-commander/releases/download/v0.4.6/dsh-commander-0.4.6.tgz` | 仍指向 v0.4.6 |
| `/Users/lzx/.dsh/profiles/desktop/pnpm-lock.yaml` | `specifier` 与 `version` 都是 v0.4.6 tarball | 仍指向 v0.4.6 |
| `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` | `version: 0.4.6`，`engines.dsh: >=0.2.0-rc.2 <0.4.0`，文件 mtime 停在 2026-12-20 23:47 | 安装目录没有更新 |
| 安装副本 `lib/host/api/server.js` | `commanderWindowRouteAuth` 命中 0；`export function registerCommanderApi(webServer, api)` 仍是旧签名；SHA `d039471d…` 与 v0.4.7 工作区 `d3802ec5…` 不同 | 没有 0.4.7 auth 修复 |
| 安装副本 `lib/host/index.js` | SHA `01158c65…` 与 v0.4.7 工作区 `38a76efc…` 不同 | Host 仍是旧构建 |
| `lib/window.js` / `lib/client.js` / native shell | SHA 与工作区一致（这三个产物 v0.4.6/v0.4.7 本来就未变） | 仅这三个匹配不能证明 Host 已升级 |
| 插件管理器近期日志 | 2026-12-21 00:30 之后没有任何提到 `dsh-commander` 或 `0.4.7` 的安装日志；最新 03:07 的两次操作是 `dsh-context 0.97.0` 更新 | 没有发现 v0.4.7 安装落盘记录 |

安装时间线：`package.json`/`pnpm-lock.yaml` 的 mtime 虽然后来被别的插件更新推到 03:07，但 `node_modules/dsh-commander` 目录与 `package.json` 仍是 2026-12-20 23:48/23:47（v0.4.6 安装时的时间），profile 中的 dsh-commander specifier 也仍是 v0.4.6 URL。

## 3. 当前壳窗请求与 401 来源

- live 壳进程 pid `1864`，父 pid `1745`（本级 DSH Host）。
- `DSH_COMMANDER_WINDOW_URL=http://127.0.0.1:50933/commander/window?token=<redacted>`，token 长度 32；origin 就是当前 DSH WebServer 的 `DSH_WEB_URL`，不是壳另起的第二个服务。
- 用这个**有效** live 壳 token 直接请求：
  - `GET /commander/window?token=<有效 token>` → `HTTP 401 Unauthorized`，响应体 `unauthorized`
  - `GET /commander/health` → `HTTP 401 Unauthorized`，响应体 `unauthorized`
  - `GET /commander/state` → `HTTP 401 Unauthorized`，响应体 `unauthorized`
- 401 来自 DSH 0.3.0-rc3 的 `dsh-host-webserver`：未声明 `auth` 的命名路由默认 `required`，在调用 commander handler 之前返回 `401` + `unauthorized`（第 1 轮源码证据：`src/index.ts:123-124, 635-643, 780-793`）。当前安装的 0.4.6 `registerCommanderApi` 没有传 `auth`，所以仍被该层拦截。
- live 壳窗口截图：`evidence/live-shell-bubble-unauthorized-before.png`（336×124 区域，可见两处 `unauthorized` 字样）；`evidence/live-shell-ball-window-before.png`（球窗透明/未成功渲染）。这与用户截图一致。

## 4. 本轮处理

- 代码：**无新增代码改动**。v0.4.7 已包含正确修复，且第 1 轮已通过隔离 rc3 验证；问题是 desktop profile 安装未更新。
- 在用户明确授权后，本轮执行了 `plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.7/dsh-commander-0.4.7-release.tgz`。`plugin_manager` 返回 `application: restart-required`（`restartReason: unmanaged-plugin`），没有自动重启 DSH；用户表示自己启动。
- 本轮没有修改 DSH 安装、其它插件或 v0.4.7 代码；新增本复核报告及 live 证据目录。

## 5. 授权安装与 live 生效证据

证据文件：`evidence/install-v0.4.7.txt`。

### 5.1 安装落盘

- `remove_bundle`：返回 `changed:true`、`application:applied`，pnpm 输出 `- dsh-commander 0.4.6`。
- `install_bundle`：返回 `stage:enable`、`enabled:true`、`changed:true`、`application:restart-required`、`version:0.4.7`，pnpm 输出 `+ dsh-commander 0.4.7`。
- 安装后 `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`：`version=0.4.7`，无 `scripts.prepare`。
- `/Users/lzx/.dsh/profiles/desktop/package.json` 与 `pnpm-lock.yaml`：dsh-commander specifier / version 均为 `https://github.com/xx529/dsh-commander/releases/download/v0.4.7/dsh-commander-0.4.7-release.tgz`。
- 安装后的 `lib/host/api/server.js` 含 `commanderWindowRouteAuth` 与 `auth: commanderWindowRouteAuth(options.windowToken)`；`lib/host/api/server.js` SHA `d3802ec5…`、`lib/host/index.js` SHA `38a76efc…` 均与工作区 v0.4.7 构建一致。

### 5.2 无需进程重启的同进程 HMR 生效

安装后 DSH 的 Host 进程 pid 仍为 `1745`，但：

- `GET /commander/health`（带 live 壳 cookie）返回 `200`，`nativeShellPid=11627`；`timeline.processStartedAt=1797816102770`（09:21:42），`applyStartedAt=1797816815700`（09:33:35），说明插件 Host 在安装后被同进程重新应用（HMR）。
- 原壳 pid `1864` 已被新的壳进程 `11627` 取代；新壳的 `DSH_COMMANDER_WINDOW_URL` 仍为 `http://127.0.0.1:50933/commander/window?token=<redacted>`，token 长度 32。
- 安装落盘后、重启前，`/commander/window?token=<有效 live token>` 从修复前的 401 变为 **200 text/html**，响应带 `Set-Cookie: commander_window=…; Path=/commander; HttpOnly; SameSite=Strict`；HTML 含窗口 boot 数据且无 `unauthorized`。
- 带该 live `commander_window` cookie：`/commander/health` 200、`/commander/state` 200（`rev:215`，`binding:bound`）、`/commander/state` SSE 200 且首帧 `event: snapshot`。带 `X-Commander-Window-Token` 头也 200。
- 负向：错误窗口 query / 错误 cookie / 无凭据均 401；有效壳 cookie + 跨站 `Origin: http://evil.example` 仍 403 `forbidden`。
- 完整 live 脚本结果：`evidence/live-route-auth-after-install.txt`（**9/9 PASS**），JSON：`evidence/live-route-auth-after-install.json`（该轮 SSE rev 为 215）。

### 5.3 live 窗口/界面证据

- live 原生壳球窗（新壳 pid 11627，窗口 id 817，76×76）截图：`evidence/live-shell-ball-after.png`，显示正常银蓝球体，不再是透明或 `unauthorized`。
- live 原生壳气泡窗（新壳 pid 11627，窗口 id 819，336×124）在 09:39 左右正常显示深色气泡文案「查看外壳浮窗任务第 2 轮最新状态」：`evidence/live-shell-bubble-after.png`；原生气泡窗已能渲染正常内容，不再是 `unauthorized`。
- live Host 提供的新壳 token 面板 URL 在独立 Chrome context 中加载（`?panel=1&role=panel`，884×929，dark）：标题/绑定状态/设置/看板/输入框/实时同步均正常，无 `unauthorized`。该截图在证据副本中对会话正文做了打码，仅保留界面框架与状态：`evidence/live-panel-host-page-redacted.png`。`IPC off` 是浏览器 context 没有 Tauri bridge 的预期状态，不是错误。
- 此时新壳进程已创建隐藏的原生面板窗口（CGWindowList 显示 pid 11627 的 `Commander` 884×929 窗口、隐藏状态），但用户尚未手动重启/点击展开；**原生“展开面板”窗口截图仍待用户点击浮球或重启后点开确认**。

## 6. 用户仍需完成的一步（原生展开面板验收）

当前 live 已经因 HMR 生效，浮球已恢复；用户此前表示“我自己启动”。请手动重启 DSH 以做一次全新加载验收（可选但推荐），然后点击桌面浮球展开面板。预期：

1. 外壳浮球正常显示银蓝球体（当前已确认）。
2. 展开面板显示正常指挥官界面，无 `unauthorized`。
3. 当前 live 已为 v0.4.7；重启后仍应保持（profile spec / lock / node_modules 都已指向 v0.4.7 release）。

重启并展开面板后，如果显示正常即可验收；若仍有异常，请把 current GUI URL 和截图发来，我继续按真实壳请求 URL/401 层排查。
