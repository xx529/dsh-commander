# 指挥官外壳浮窗 `unauthorized` 修复 · 2026-12-21

- 任务：`task_mxw2r3wfe7da42`
- 基线：`fc02cef`（dsh-commander `0.4.6`）
- 修复版本：`0.4.7`（仅 Host 半代码变更；Client 与原生壳二进制产物未变）
- 运行环境：DSH Desktop `0.3.0-rc.3`（`cordis_inspect` `Runtime.getVersion` 与已安装包 `package.json` 均确认）

## 1. 结论

根因在 **dsh-commander 自己的 `/commander` 前缀路由注册没有适配 DSH 0.3.0-rc3 新增的 WebServer 路由级鉴权**，不是 commander 的壳窗 token 生成/校验错误，也不是 DSH 鉴权错误。

DSH 0.3.0-rc3 的 WebServer 对未声明 `auth` 的命名路由默认按 `required` 处理，并在调用路由 handler **之前**返回 `401`、响应体 `unauthorized`。dsh-commander 0.4.6 的 `registerCommanderApi` 只传了 `{ kind: 'prefix', path: '/commander', handler }`，没有声明 `auth`，所以壳窗页面 `GET /commander/window?token=…`、后续 `/commander/state` SSE 与所有 `/commander/*` API 都在进入 commander handler 前被拒。升级前 DSH 0.2.2-rc.3 的 WebServer 没有路由级 auth 层，直接调用 handler，因此旧版可访问。

## 2. 复现与证据链

### 2.1 live 复现（修复前）

- 已安装 `dsh-commander`：`0.4.6`。
- 使用 live 壳进程环境中的**有效** 32 hex 窗口 token 请求 `GET /commander/window?token=<redacted>` → `HTTP 401`，响应体 `unauthorized`。
- 同一实例无凭据请求 `GET /commander/health`、`GET /commander/state` 也均为 `HTTP 401` / `unauthorized`。
- 命令输出与脱敏记录：`docs/validation/commander-window-unauthorized-2026-12-21/evidence/live-before.txt`。
- live 壳球窗截图（窗口内只露出 `una…`）：`docs/validation/commander-window-unauthorized-2026-12-21/evidence/live-shell-ball-before.png`。

### 2.2 DSH 0.3.0-rc3 源码证据

已安装源码：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-host-webserver/src/index.ts`。

- `WebRoute.auth?: WebAuthenticationRule` 的注释为 `Defaults to required. Anonymous handlers may receive no Peer.`（第 123–124 行）。
- `authPolicy()`：`return typeof auth === 'function' ? auth(request) : auth ?? 'required'`（第 780–782 行）。
- HTTP 处理在 `responder.handler(req, res, admission.peer)` 之前先 `authorize(...)`；拒绝时 `res.end(admission.status === 401 ? 'unauthorized' : ...)`（第 635–643 行）。

因此 `unauthorized` 是 DSH WebServer 鉴权层的纯文本 401 响应，不是 commander 返回的业务错误，也不是客户端组件自己拼出的文案。

### 2.3 升级前 0.2.2-rc.3 对照

从 npm 下载并解包 `@deepseek-ai/dsh-host-webserver@0.2.2-rc.3` 核对：

- `register(route)` 只保存路由，没有 `auth` 字段（`src/index.ts:445`）。
- 请求分发直接 `await responder.handler(req, res)`（`src/index.ts:541`），没有 `authorize` 或 401 分支。

这解释了为什么 0.4.6 在旧宿主上能工作、升级到 rc3 后才出现 `unauthorized`。

### 2.4 dsh-commander 0.4.6 的缺口

`packages/dsh-commander/src/host/api/server.ts` 的旧 `registerCommanderApi` 只注册 `kind/path/handler`，没有向 WebServer 提供 rc3 所需的 `auth` 策略；`windowPage` 自己校验 query token 的代码因此根本没有机会执行。

## 3. 修复内容

### 3.1 路由 auth 选择器

`packages/dsh-commander/src/host/api/server.ts` 新增 `commanderWindowRouteAuth(windowToken)`，并在 `registerCommanderApi` 注册时传入 `auth`：

- 有效的 `X-Commander-Window-Token: <windowToken>` 请求头 → `anonymous`；
- 有效的 `Cookie: commander_window=<windowToken>` → `anonymous`（同名 cookie 重复视为歧义，不放行）；
- 仅对路径 `/commander/window` 且 query `token=<windowToken>` → `anonymous`（页面首次导航使用；其他路径不接受 query token）；
- 其余全部返回 `required`，继续走 DSH 自己的 ConnectionAuthentication（主界面/Web UI 的 DSH cookie/peer 鉴权不变）。

token 比较复用既有 `safeTokenEqual`（等长 `timingSafeEqual`）。`src/host/index.ts` 把同一个 `windowPage.token` 传给 `registerCommanderApi`，与 supervisor 注入壳窗的 token 保持一致。

安全性：`anonymous` 只跳过 commander 前缀路由的 `required` peer 要求，仍先经过 DSH Connection 的 Host/Origin 信任检查；无效/缺失 token 不会被放行。已实测带有效壳 cookie 但跨站 `Origin: http://evil.example` 返回 `403 forbidden`。

兼容性：`auth` 是 DSH 0.3.x 的 WebServer 路由字段；DSH 0.2.x 的 register 会忽略多余字段，旧宿主行为不变。该改动只涉及 Host 半，不需要改 DSH 安装、其他插件或壳二进制。

### 3.2 改动文件

- `packages/dsh-commander/src/host/api/server.ts`：新增 `commanderWindowRouteAuth` 与 cookie/header/query 凭据判定，注册 `/commander` 时传 `auth`。
- `packages/dsh-commander/src/host/index.ts`：注册路由时传入 `{ windowToken: windowPage.token }`。
- `packages/dsh-commander/src/host/dsh-types.ts`：补齐 DSH 0.3.x `WebAuthRequest` / `WebAuthPolicy` / `WebAuthenticationRule` 与 `register.auth?` 本地类型。
- `packages/dsh-commander/tests/fakes/fakes.ts`：`FakeWebServer` 记录 `auth`。
- `packages/dsh-commander/tests/unit/commander-route-auth.test.ts`（新增）：2 条回归测试；模拟 rc3“未声明 auth 默认 required、无 DSH peer 即 401”的门禁，旧实现会因 `registration.auth === undefined` 失败。
- `docs/architecture/implementation-plan.md` §8.1 / §13.3、`docs/architecture/native-shell-contract.md` §5：同步路由鉴权契约。
- `packages/dsh-commander/package.json`、`CHANGELOG.md`：版本 `0.4.6 → 0.4.7` 与修复条目。
- 本报告及 `docs/validation/commander-window-unauthorized-2026-12-21/evidence/`：复现、测试、隔离实机与产物证据。

## 4. 验证

### 4.1 单元/集成/构建（v0.4.7）

证据：`docs/validation/commander-window-unauthorized-2026-12-21/evidence/final-checks.txt`。

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 全量单测/集成/客户端单测 | `pnpm --filter dsh-commander test` | **1191/1191 pass，0 fail**（基线 1189 + 新增 2） |
| 构建 | `pnpm --filter dsh-commander build` | exit 0（host / client / window） |
| 原生壳构建 | `pnpm --filter dsh-commander build:native` | exit 0 |
| Client wrapper 校验 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`sizeBytes=1060261` |

新增回归测试覆盖：有效窗口 query / cookie / header 放行；错 token、错 cookie、重复 cookie、非窗口路径 query、无凭据、仅 DSH cookie 均不误放行；注册的 `/commander` 路由确实带 auth 函数且能通过 rc3 默认 required 门禁的模拟。

### 4.2 隔离 DSH 0.3.0-rc.3 实机验证（v0.4.7 release tarball）

- 临时根目录：`/tmp/dshc-unauth-verify-v047`；临时 Node `v24.21.0`；`@deepseek-ai/dsh@0.3.0-rc.3`；全新 `DSH_HOME` / `HOME` / `DSH_AGENTS_HOME`；安装 `/tmp/dshc-release-v047/dsh-commander-0.4.7-release.tgz`。
- **未使用当前 desktop profile、未改当前 DSH 安装、未写 `~/.dsh`**。
- 安装 profile 内 `lib/host/index.js`、`lib/host/api/server.js`、`lib/window.js`、`lib/client.js`、native shell 的 SHA-256 与仓库构建逐项一致：`evidence/installed-shas.txt`。

#### 4.2.1 HTTP / SSE 鉴权链路（10/10 PASS）

证据：`evidence/route-auth-run.txt`、`evidence/route-auth-result.json`。

| 用例 | 结果 |
|---|---|
| `/commander/window?token=<有效壳 token>`（无 DSH cookie） | `200 text/html`，`Set-Cookie: commander_window=…; Path=/commander; HttpOnly; SameSite=Strict`，HTML 含窗口 boot 数据且无 `unauthorized` |
| `/commander/window?token=wrong` | `401 unauthorized` |
| `/commander/health` 无凭据 | `401 unauthorized` |
| `/commander/health` + 错误 commander cookie | `401` |
| 仅 `commander_window` cookie 访问 `/commander/health` | `200`，`ok:true`，`nativeShell:running`，pid 对应隔离壳进程 |
| 仅 `commander_window` cookie 访问 `/commander/state` | `200`，`ok:true`，`rev:4` |
| 仅 `X-Commander-Window-Token` 访问 `/commander/health` | `200` |
| 有效壳 cookie + 跨站 `Origin` | `403 forbidden`（DSH Connection 信任检查仍生效） |
| 仅 `commander_window` cookie 订阅 `/commander/state` SSE | `200 text/event-stream`，首帧 `event: snapshot`，`rev:4`，`tasks` 为数组 |
| 仅 DSH 主界面 owner cookie 访问 health/state | 均 `200`（`required` 路径未回归） |

#### 4.2.2 原生壳窗口目视验证

- **直接路径（真实 Host，无代理）**：隔离 Host 的 supervisor 拉起真实 `dsh-commander-shell`，壳进程的 `DSH_COMMANDER_WINDOW_URL` 指向隔离端口；窗口页加载后 `bubble-state.json` 为 `ready:true`、`window-errors.log` 无记录，实际 Tauri 球窗截图正常显示银蓝球体：`evidence/isolated-shell-ball-after.png`（76×76 原生窗口截图，不再是 `unauthorized`）。
- **面板窗口**：为让原生壳自动展开面板并留存截图，用一次性 `/tmp` loopback 代理把每个请求转发到上述真实隔离 Host，并附带真实 `commander_window` 窗口 cookie；代理只额外注入 `set_mode('panel')` 的自动展开脚本，不改生产代码、不绕过 Host 鉴权（所有请求仍经过 rc3 WebServer + Connection 信任检查）。真实 `dsh-commander-shell` 面板窗口 884×929 截图正常显示「指挥官 / 设置 / 看板 / 消息输入 / 实时同步 / 空闲」，无 `unauthorized`：`evidence/native-shell-panel-after.png`，日志 `evidence/native-shell-panel-run.txt`。
- 早期一次隔离壳误继承 live 的 `DSH_WEB_URL` 导致球窗指向 live 端口；已清除该环境变量并以隔离端口重新启动后重验。最终证据均来自干净的 v0.4.7 隔离实例。

### 4.3 产物 SHA-256（v0.4.7）

`evidence/artifacts.sha256` 记录：

- `dsh-commander-0.4.7-release.tgz`：`67c5ceec0b785044e42148c98932cf213e876c36ffb86178cdc8406cc9dd8c90`
- `lib/window.js`：`9cf931e2379aff06fde9d3e50bdee4acc3ad2b96762dbcb157e3e338d2b4c22d`
- `lib/client.js`：`a947d4b62704e10b5c637506e0fe18cec0ec39d20d3af30ead362d07b139a0d5`
- native shell：`07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0`
- Host `lib/host/api/server.js`：`d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e`（见 `evidence/installed-shas.txt`）

Client / window / native 三个产物 SHA 与 0.4.6 发版一致，符合“只改 Host”范围；Host 的 `server.js` 为新构建。

## 5. live 边界与用户验收

按仓库 AGENTS.md 的重启/安装边界，本次**没有**把 0.4.7 安装进当前 desktop profile，也没有重启或杀掉 live DSH；live 仍是 0.4.6，修复前证据仍有效。因此当前 live 浮窗要等用户手动安装并重启后才会恢复，不能以隔离验证替代 live 重启验收。

用户验收步骤：

1. 安装 v0.4.7 的 GitHub Release 预构建 tarball（`dsh-commander-0.4.7-release.tgz`），按 `plugin_manager remove_bundle dsh-commander` → `install_bundle` 流程执行；不要用 git spec。
2. **手动重启 DSH**（Host 代码变化必须重装 + 重启，仅刷新页面不够）。
3. 重启后查看桌面外壳浮球与展开面板：应显示正常指挥官 UI，不再出现 `unauthorized`；主界面 `/commander` 设置/看板也应继续可用。

验收要点：安装后 `package.json` 版本为 `0.4.7`；live 壳窗页面 `GET /commander/window?token=…` 返回 200；无 token/错 token 仍为 401；主界面功能无回归。重启后如需，我可以再做一次只读 live 检查并补充实机截图。
