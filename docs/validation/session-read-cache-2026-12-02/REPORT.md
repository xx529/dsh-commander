# attach/确认会话读取优化（v0.2.14）

> 任务：`task_mx5wd3ks2f6b7e` · 日期：2026-12-02 · 基线：`master` `98e2a0c`（仓库 0.2.12）
> 已安装 0.2.13 来自 `block-stops-session`（`a41d1de`），尚未合入 master。本轮代码基于 master；发布/安装的合并顺序见 §7。
> 未改 UI/看板、Jev 语义、确认协议、block 状态机；未碰 `~/.dsh` 配置。

## 1. 改动与逐项对应

| 要求 | 实现 | 文件 |
|---|---|---|
| 合并读取：一次遍历同时产出 title + questions | `readSessionContent` 调一次 `sessionQuery.readSession`，用 `titleOfEvents` + `extractUserQuestions` 同时产出；标题/提问不再分别读 | `src/host/session/session-content.ts` |
| 快照复用：确认复用首次 context snapshot | `PendingDecision.contextSnapshot`（workspaceIds + sessions: title/lastActive/archived/questions）；确认路径优先复用，attach 只做 headers-only 校验 | `src/host/dispatch/decisions.ts`、`src/host/dispatch/service.ts` |
| 解析缓存：revision + 有界 LRU | `sessionPersistence.stat(id).revision` 做 key；512 entries / 16 MB；读前 stat、读后校验；live 会话跳过缓存 | `src/host/session/session-content.ts`、`src/host/dsh-types.ts`、`src/host/config.ts` |
| 读取范围收敛：top-N + 预算/超时 | 显式 attach 目标工作区 top-N（默认 **40**）合并读取；其余只读标题；批量读取 4 并发 + 8 s 预算 | `src/host/dispatch/candidates.ts`、`src/host/config.ts` |
| 稳定性重读：stat 前后校验、记录二次读 | `readSessionContent`/`readSessionTitlesCached` 读前/读后各 stat；revision 变化记 `unstableReads`，不写缓存 | `src/host/session/session-content.ts` |
| 解析优化（先证据） | 本轮**不**做跳过字段/worker 解析：宿主 `JSON.parse` 占 71%（见 §11.4），commander 无法在宿主 API 内跳过字段；worker 需宿主改动，列入方案不硬改 | 见 §5 |
| 宿主新增 API | 未改宿主；`readRecentEvents`/`readRecentUserMessages` 作为方案与成本记录在 §5 | — |

补充：
- `readSessionUserQuestions` 现在优先走合并读取/缓存，兜底才直接 `readSessionEvents`。
- `collectWorkspaceSessions` 新增 `headersOnly`：确认 attach 校验只读 header，不读标题/正文。
- `collectDispatchContext` 新增 `content?: { workspaceId, topN?, budgetMs? }`；显式 attach 首调传入。

## 2. 四档实测

### 2.1 live 基线（真实工具调用，改动前）

来自 `docs/analysis/dispatch-latency.md` 的 13/15/8/4 样本，窗口 2026-12-01T16:25Z–12-02T07:25Z：

| 路径 | n | p50 | p95 |
|---|---:|---:|---:|
| attach 首调 | 15 | 34.96 s | 70.22 s |
| 确认调用 | 8 | 29.29 s | 71.73 s |
| 只出卡（new） | 4 | 2.76 s | 5.24 s |
| auto new | 9 | 10.43 s | 20.62 s |

### 2.2 同机同数据隔离基准（旧 vs 新）

环境：同一台机器、同一份真实 `~/.dsh/sessions`（286 个候选 / 378 MB 压缩）；Jev、sessionController、capability panel 全部 fake（0 ms），因此只测**读取层 + 编排/落库**，不是 live 端到端。旧代码来自 worktree `/tmp/dsh-before-read`（`98e2a0c`），新代码为当前 master 工作树。

| 路径 | 旧 p50 / 范围 (n) | 新 p50 / 范围 (n) | 结论 |
|---|---|---|---|
| attach 首调（冷缓存） | **12.59 s** / 12.53–12.65 s (2) | **9.64 s** (首次) | -23% |
| attach 首调（热缓存） | 12.59 s | **2.9 ms** / 2.6–2.9 ms (2) | -99.98% |
| 确认 attach | **12.04 s** / 11.65–12.33 s (3) | **1.02 ms** / 0.55–1.48 ms (2) | 不再读日志 |
| 确认 new | 10.19 s (1) | **0.65 ms** / 0.19–1.09 ms (2) | 不再读日志 |
| 只出卡（new） | 12.7 ms 首跑 / 1.6 ms 热 (2) | 12.9 ms 首跑 / 1.3 ms 热 (2) | 0 读取，无回归 |
| auto new | 13.0 ms 首跑 / 1.7 ms 热 (2) | 13.3 ms 首跑 / 1.4 ms 热 (2) | 0 读取，无回归 |

> 只出卡/auto new 的 12–13 ms 是 fake 首次模块/Jev 初始化的量级；两者都是 headers-only，读取次数均为 0。确认路径的 1 ms 是 fake `listSessions` 的成本；live 中 headers-only 的 `listSessions` 仍是 0.3–0.5 s 量级，不会真的 1 ms，但已不再读 286 个会话正文。

## 3. 读取遍数与缓存

用 fake `readSession`/`readTitleSnapshots` 计数器；同一会话一次读算一遍：

| 路径/阶段 | 旧 | 新（冷） | 新（热） |
|---|---:|---:|---:|
| attach 首调 title 读 | 286 | 248 | 0 |
| attach 首调 readSession 读 | 38 | 38 | 0 |
| attach 首调合计 | **324** | **286** | **0** |
| 确认 attach 追加 | 324 title（total 610） | **0** | **0** |
| 确认 new 追加 | 286 title（total 286） | **0** | **0** |
| 只出卡 / auto new | 0 | 0 | 0 |

缓存（286 候选 / 目标工作区 38，top-N 40）：
- 冷跑：`contentReads=38`、`titleReads=248`、`contentHits=0`、`titleHits=0`、`unstableReads=0`。
- 热跑：`contentReads=0`、`titleReads=0`、`contentHits=38`、`titleHits=248`，**286/286 = 100% 命中**。
- `cacheEntries=286`、`cacheBytes=115,818`（约 113 KB），上限 512 entries / 16 MB；`evictions=0`。
- `unstableReads=0`：读前/读后 revision 未变；宿主 `readStableJsonlFile` 只有在文件变化时才二次整读，本轮样本没有触发。宿主内部 `fs.readFile` 次数没有暴露给 commander，以上是“commander 逻辑读取次数 + revision 稳定性”的口径。

## 4. 正确性抽样

- 真实数据 20 个会话（同一 `prefilter.sessionIds`）：合并读取的 `title` + `questions` 与旧接口（`readSessionsByIds` 的标题 + `readSessionUserQuestions`）**20/20 逐项一致，0 mismatch**。
- 单测：`session-content.test.ts` 断言合并读取 title/questions 与宿主标题快照一致；缓存 revision 变化重读；预算停止启动新读取。
- 集成：显式 attach 只读 top-N 合并 + 其余标题；确认 attach/new 复用 snapshot，不再读 title/readSession；headers-only 列表不读正文/标题。
- 回归：release 分支全量 **642/642 PASS**（含 0.2.13 block 测试）；`m1-e2e` **54/54 PASS**；`m1r-e2e` **33/33 PASS**；typecheck/build PASS。

## 5. 未做/需宿主 API 的方案

- **跳过字段/只解析必要字段**：宿主 `readSession` 已返回完整 events，JSON.parse 在宿主内部；commander 无法在 API 层跳过超大 `content` 字段。除非宿主新增投影 API（如 `readRecentUserMessages`），否则本轮不硬改。
- **worker 解析**：需要宿主在 session-query/persistence 层做，属于宿主改动；成本 L，风险高（线程/内存/顺序）。
- **`readRecentEvents`/`readRecentUserMessages`**：建议宿主在持久化层按 zstd frame 索引/尾部偏移读最近 N 条，返回投影；预计 10–100×，成本 L（5–10 d，fork/继承/替换事件语义）。
- **后台 FTS5 索引**：profile 已记录 887 会话/631 MB 时索引 1.13 GB+WAL 998 MB、主线程建索引卡死；当前 1,233/935 MB 更重。必须 worker/后台化，不在本轮。

## 6. 剩余风险与回滚

- **缓存陈旧**：仅 cold session + revision 未变才缓存；live 会话跳过缓存；title-only 条目不会伪装成 questions-loaded。风险：宿主 `stat.revision` 语义变化/不可用 → 缓存自动禁用（性能退化，不会错）。
- **top-N 40**：目标工作区超过 40 个根会话时，40 之后只读标题；Jev 会话段证据减少。取舍：40 覆盖常见 20–40 会话工作区；如需更高准确率可调到 60（`SESSION_CONTENT_TOP_N`），代价是内容读取增加。
- **确认 snapshot 陈旧**：attach 仍做 headers-only 存在/归档/归属校验；new 仍做 workspace directory allowed 校验；工作区禁用/会话归档会被拒绝，不会写入已失效目标。
- **缓存内存**：512/16 MB 上限；286 会话只占 113 KB；超出淘汰最旧。
- **回滚**：`git revert <commit>`（读取层/快照/top-N 一起回滚）；或从发布前备份目录重装旧包，重启由用户决定。

## 7. 版本/分支/发布

- 仓库 master：0.2.12；已安装：0.2.13（`block-stops-session`，未合 master）。
- 本轮代码提交在 master：`84e357a`（`perf: 合并会话读取并复用确认快照...`）。
- **不直接从 master 发 0.2.14 安装**：会丢掉已安装的 0.2.13 block 停会话行为。
- 发布分支：`release/0.2.14`，起点 `block-stops-session`（`b5cb887`），再合入 master（`644cdad` 合并提交）；`block-stops-session` 本身未改。
- 版本：`0.2.14`；tag：`v0.2.14`。
- Release tarball：`dsh-commander-0.2.14-release.tgz`，SHA256 `21920786cbf73ce4e815a0e894e1f8dbb91445df38bebc416c13ce0362dd8051`。
- 三产物（release 分支构建）：
  - `lib/window.js`：`66945f0e66d0715b53621c98a824b2b4212447c1e40afb9f5ee4848abbe79d1d`
  - `lib/client.js`：`114ea5d16295340d00c3056c3f7713bbc8a186dcba04941f74cb19796efc8003`
  - `native/dist/darwin-arm64/dsh-commander-shell`：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- **native SHA 差异告警**：0.2.13 安装副本 native 是 `f219bc0e...`；`block-stops-session` 与 master 的 native 源码无差异，本机 `build:native` 重建得到的是既有可复现 SHA `35d1ef9f...`（v0.2.7–v0.2.12 一直使用它）。本轮发布包使用 `35d1...`；若要求 native 与 0.2.13 字节一致，则不要安装/重启，先确认 0.2.13 的 native 构建来源。读取优化不依赖 native 改动。
- 安装后 `restart-required`：只提示需要重启，不自动重启；重启时机由用户决定。

> Release：[v0.2.14](https://github.com/xx529/dsh-commander/releases/tag/v0.2.14)。
> 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.14/dsh-commander-0.2.14-release.tgz` → version **0.2.14**，enabled=true，applied。安装副本三 SHA 与上面完全一致（window `66945...` / client `114ea...` / native `35d1...`）。
> **需要重启 DSH 才生效**（Host 代码在运行进程中仍是旧版）；本轮未自动重启，重启时机由用户决定。
