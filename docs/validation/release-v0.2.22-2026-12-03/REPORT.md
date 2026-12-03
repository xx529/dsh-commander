# dsh-commander v0.2.22 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx6wxiqs4c1642`（客户端首屏计时探针打成 0.2.22 并安装到当前 Desktop profile）。
> 边界：只纳入 `e5bea08`；基线为已发布 `v0.2.21`（`f4f8bd1`）；**不重启用户 Desktop**；不改探针以外逻辑。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。开工时工作区干净，`v0.2.21..HEAD` 仅 `e5bea08`。

## 1. 纳入改动与提交

| 项 | 值 |
|---|---|
| 探针提交 | `e5bea08`（`diag: 客户端首屏计时探针…`，`task_mx6v8om044456c`） |
| 代码文件 | `src/client/boot-timing.ts`（新增）、`src/client/index.tsx`、`src/host/api/server.ts`、`src/host/api/routes/handlers.ts`、`src/host/index.ts` |
| 测试/文档 | `tests/integration/host.test.ts`；`docs/HANDOVER.md`、`docs/validation/restart-30s-0.2.21-2026-12-03/**` |
| 发布提交 | `fb2d69a`（`chore: release v0.2.22`，父提交 `e5bea08`，仅 `package.json` 版本号） |
| 分支 | `release/0.2.22`（`fb2d69a`）→ `origin/release/0.2.22` |
| Tag | `v0.2.22`（annotated，tag object `2e6604c4…`，指向 `fb2d69a`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.22 |

- 未带入其他工作区/未提交 WIP；`lib/` 产物不入库。
- 探针只记录、只回显：15s/60s `POST /commander/client-timing`（32KB 上限、失败静默）；Host 内存保存最近一次，`GET /commander/health.clientTiming` 回显。未改 attach 卡片、预热、直读或状态机。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **692/692 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，0.68s，5 个既有 warning） |
| client harness 全量 | **PASS**（见 §2.1） |

### 2.1 client harness

命令：

```bash
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
```

结果：**[harness] PASS**，14 个脚本合计 **463 项断言全过**：

- smoke 53/53、interact 224/224、bubble 6/6、quick 10/10、counts 33/33、board-panel 20/20、attention 64/64；
- approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout 1、open-session-main 10/10。

> 探针在 15s/60s 各挂一个定时器，jsdom harness 进程可能因此多存活到 60s；这是诊断探针的预期行为，不影响浏览器产品渲染。

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，三者逐项一致：

| 产物 | SHA-256 | 对比 0.2.21 |
|---|---|---|
| `lib/client.js` | `78e172cf25ee0568e46bac92a93b1600a1f4e24390222651069d4840865836f9` | 变（新增探针；0.2.21 `93b91275…`） |
| `lib/window.js` | `98768dc9310ec442b3930b89af8777bc69c72582bc97eb957a5c48ed61a1ee13` | 不变 |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88` | 不变 |

补充：Host 半产物 `lib/host/index.js` SHA `eaa9b366a28b1f337f726709dfcaefe7f977b2f2e4452979ad0f44b5cda54f72`、`lib/host/api/server.js` SHA `e3427412ed79152163914b0a65a4748c1734bd8f397c1b72bd5fbfdfea37ffcc`。

## 4. 发布结果

| 项 | 值 |
|---|---|
| 版本 | `0.2.22` |
| Release tarball | `dsh-commander-0.2.22-release.tgz`，SHA256 `411550baea79c7ffd24f58aac172f47e3180f08d7853bdbc3cccba0b2aaa7611`（2809525 bytes） |
| tarball 内 `package.json` | `version=0.2.22`，`scripts.prepare` 已移除 |
| 原生壳资产 | `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| GitHub 下载回验 | 下载件 SHA 与本地构建 tarball 一致（`411550ba…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.22/dsh-commander-0.2.22-release.tgz` |
| 结果 | version **0.2.22**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| 安装副本 | `package.json` version=0.2.22、无 `prepare`；三产物 SHA 与仓库构建一致 |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.22/dsh-commander-0.2.22-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.22-20261203-1010/dsh-commander`（0.2.21；client `93b91275…`、window `98768dc9…`、shell `35d1ef9f…`） |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 未重启的 live 旁证：Host 已重新 apply，只差页面 Cmd+R

安装后同一 Host 进程内插件已重新 apply，`processStartedAt` 未变：

```json
{
  "processStartedAt": 1796262457295,
  "applyStartedAt":   1796263770358,
  "readyAt":          1796263770713,
  "firstRequestAt":   1796263771496,
  "firstSseAt":       1796263771545
}
```

- 本地时间：process 09:47:37.295 → 新 apply 10:09:30.358 → ready 10:09:30.713（apply 355ms）。
- `panel: "present"`、`binding: "bound"`；原生壳进程在重新 apply 时重启（pid 83756 → 92930），DSH 主进程未重启。
- 探针路由已在 live 生效：
  - 超 32KB `POST /commander/client-timing` → **413** `client timing payload too large`（证明新 Host 路由在线，且未写脏数据）。
  - 小型 `POST` → **200** `{"ok":true}`；`GET /commander/health.clientTiming.receivedAt = 1796263793173`（10:09:53.173），payload 原样回显。
- 安装后的 `lib/client.js` 含 `client-timing` 探针代码。

### 6.1 安装后真实快照已到：client 插件被热重载，但这不是整页 boot 样本

安装完成后，DSH 还在**现有页面**里热重载了 client 插件（`timeOrigin` 仍是 `1796262457087` = 09:47:37.087，没有整页重载）：

- client 探针 `applyStart = 1314424ms`（10:09:31.511），`applyEnd = 1314470`（apply 46ms）；
- 15s 快照随后发出（已被覆盖），60s 快照 `receivedAt = 1796263831503`（10:10:31.503）已落进 `health.clientTiming`，**不再是 install-echo-check**。

本次真实 60s payload 摘要：

| 字段 | 值 | 说明 |
|---|---|---|
| `phase` | `60s` | |
| `navigation` | responseEnd 41 / DCL 73 / load 73 / duration 73 ms | 这是 09:47:37 那次**原始页面加载**的 navigation，不是本次热重载 |
| `connectionAtApply` | `connected` | 热重载时页面早已连接 |
| `connectionTransitions` | `[{at:1314425,state:"connected"}]` | 只记录到 connected，**没有 connecting→connected 的基线** |
| `longTasks`（前 20 条） | 总 4948ms，最大 994ms | 含 `buffered:true` 带出的页面历史长任务；994ms 在 10:09:09.9、645ms 在 10:10:29.7 |
| `slowResources` | `dsh-context.dev/r/powercontext` 1602ms（img）、`cdn.simpleicons.org/deepseek` 1496ms（other） | 均为外部图标/图片，未指向 `/api` |

**判读**：这证明探针端到端可用、client 插件热重载成功；但因为页面没有重载，`connection` 在 apply 前就是 `connected`，**不能回答「首屏 connection baseline 是否慢」**。必须 **Cmd+R 整页刷新**让探针从页面 boot 开始观察 `connecting→connected`，再等 60s 读 60s 快照。

### 6.2 为什么本轮只需 Cmd+R

- Host 半已随 `remove_bundle` → `install_bundle` 在运行中重新 apply，新路由/health 字段已可访问（上文 413/200/回显为证）。
- Client 半也已被 DSH 热重载拿到新探针；但 `connection` 基线需要**整页重载**才能从 `connecting` 开始记录，所以诊断动作仍是 Cmd+R，而不是重启 DSH。
- 本次改动未触碰 `dsh.client`、`inject` 等 boot 字段，也没有新增 Host 侧 `lib/` 文件需要进程重新 import 的路径。
- 若之后修改了 client manifest/boot 字段或安装结果要求重启，再按 `docs/HANDOVER.md` 的规则由用户手动重启。

## 7. 判读表（Cmd+R 后等 60s 读 `health.clientTiming`）

先读整包：

```bash
curl -s "http://127.0.0.1:49396/commander/health" | python3 -m json.tool
```

（端口以浏览器地址为准；重启/重载后可能变化。）

| 字段 | 含义 | 判读 |
|---|---|---|
| `clientTiming.receivedAt` | Host 收到最近一次快照的墙钟时间 | 应接近「刷新后 15s/60s」；为 0 或字段缺失 = 还没收到 |
| `clientTiming.payload.phase` | `15s` / `60s` | 先看 60s；15s 用于看连接是否在 15s 内已 connected |
| `payload.applyStart` / `applyEnd` | commander client apply 开始/结束（`performance.now()`，ms） | `applyEnd-applyStart` 是 commander 自身 boot 成本；几百 ms 内属正常 |
| `payload.navigation.responseEnd/domContentLoaded/load/duration` | 页面导航时间 | `responseEnd` 是 HTML 到达；`duration` 含 load 事件，用于排除页面本身慢 |
| `payload.connectionAtApply` | apply 时 `connection` 状态 | `connected` = 页面启动时连接已就绪；`connecting` = 仍在建连 |
| `payload.connectionTransitions` | connection 状态迁移 `{at,state}` | **看 `state:"connected"` 的 `at`**：≈45s → 主 UI baseline 慢；<1s 且页面仍卡 → 转看 longTasks/慢资源 |
| `payload.longTasks` | 主线程长任务（已按 duration 降序，最多 20 条） | **总时长 = Σduration；最大单任务 = max(duration)；条数 = length**。60s 内总时长 >2–3s 或单条 >1s → 主线程被占 |
| `payload.slowResources` | 60s 内 ≥300ms 的资源（降序，最多 20 条） | `name` 指向 `/api...` → DSH baseline/投影；指向某插件 `client.js`/`/plugins/...` → 该插件 boot；`type` 是 initiatorType |

快速汇总：

```bash
curl -s "http://127.0.0.1:49396/commander/health" | python3 - <<'PY'
import json,sys
p=json.load(sys.stdin).get("clientTiming",{}).get("payload",{})
print("phase",p.get("phase"),"apply",p.get("applyEnd",0)-p.get("applyStart",0),"ms")
tr=p.get("connectionTransitions",[])
print("connection",[(t["at"],t["state"]) for t in tr])
lt=p.get("longTasks",[])
print("longTasks",len(lt),"总",sum(x["duration"] for x in lt),"ms 最大",max([x["duration"] for x in lt] or [0]),"ms")
for r in p.get("slowResources",[])[:10]:
    print("slow",r["duration"],"ms",r["start"],"ms",r["type"],r["name"][:120])
PY
```

典型组合：

| 观测 | 结论 |
|---|---|
| `connected.at ≈ 30000–50000`，slowResources 里有 `/api` baseline/投影请求 | 主 UI connection baseline 慢（最可能） |
| `connected.at < 1000`，但 `longTasks` 总时长数秒或单条 >1s | 主线程被插件/渲染长任务占住 |
| `slowResources` 指向某插件 bundle 或 `/plugins/...` | 该插件 boot 慢（结合 0.2.21 报告里的 `dsh-better-sidebar`/`dsh-remote`/`dsh-im` 候选） |
| `connected` 始终缺失且只有 `connecting` | 连接未建立；结合 Network 里 `/api` 流/WS 错误排查 |
| `longTasks` 为空（Safari） | 浏览器不支持 longtask；改用 Chrome 复测 |

## 8. 若 `clientTiming` 缺失的排查顺序

1. **先确认 Host 半边在线**：

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X POST \
     "http://127.0.0.1:49396/commander/client-timing" \
     -H 'content-type: application/json' -d '{}'
   ```

   - `200` → Host 已加载 0.2.22，问题在 Client 未上报/页面未刷新。
   - `404` → Host 还是旧版：确认 `~/.dsh/profiles/desktop/package.json` 依赖是 `v0.2.22` 的 release tarball，并重新安装；仍 404 时按 HANDOVER 规则由用户手动重启（本轮已确认 Host 在线，正常不会走到这里）。
   - `413` → 路由在线，但上报体超 32KB；正常探针最多 20 条长任务 + 20 条慢资源，不会触发。

2. **确认页面加载的是新 client**：DevTools → Network 搜 `client.js`，或 Sources 全局搜 `client-timing`；Console 应有 `[dsh-commander] client apply begin`。用 **Cmd+Shift+R** 强制绕过缓存再等 60s。

3. **确认 15s 快照是否发出**：DevTools → Network 过滤 `client-timing`，应看到 15s、60s 两次 POST；失败会在 Console 有网络错误（探针本身静默，不弹窗）。

4. **确认浏览器能力**：`connection` 是软依赖，取不到时 `connectionAtApply/connectionTransitions` 缺省，但 payload 仍会 POST；`longtask` 在 Safari 不可用，`longTasks` 为空不是故障。

5. **health 有 `clientTiming` 但看起来不是首屏样本**：若 `connectionAtApply=="connected"` 且 `timeOrigin` 是旧页面加载时间（本次为 09:47:37），说明是插件热重载样本；Cmd+R 整页刷新后重读。若 payload 仍是 `install-echo-check`，说明页面还没加载新 client 或还没到 15s；等 15s 后重读。

6. **health 完全没有 `clientTiming` 键**：Host 端 `receivedAt` 仍为 0，等价于没收到任何成功 POST；按 1→2→3 顺序查。若 1 返回 200 且 Network 也无 POST，检查页面是否被浏览器拦截了同源 POST（CSP/扩展），或当前标签页是否是 DSH Web 而非原生壳窗口。

## 9. 产物位置

- Release tarball：`/tmp/dshc-release-0222/dsh-commander-0.2.22-release.tgz`
- 下载回验：`/tmp/dshc-release-0222/download/dsh-commander-0.2.22-release.tgz`
- 原生壳资产：`/tmp/dshc-release-0222/assets/`
- 旧包备份：`/tmp/dsh-commander-before-0.2.22-20261203-1010/dsh-commander`
