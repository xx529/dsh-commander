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

## 8. 宿主 revision 语义核实（第 2 轮追问）

> 本节为 v0.2.14 安装后的只读核实；不改代码、不重新发布、不重启。
> 结论先行：**`sessionPersistence.stat(sessionId).revision` 是 `SessionPersistenceRevision`（branded `string`），不是 number/bigint，也不是自增计数或内容 hash。** JSONL 后端把它实现为 `dev:ino:size:mtimeNs:ctimeNs` 拼成的**不透明、stat 派生的 best-effort 变更令牌**。宿主契约只承诺“同一服务实例、同一 session id 下，相等可视为未变；不相等不说明任何事”，**没有**承诺单调、全局唯一、跨重启稳定或格式可解析。当前 commander 拿它当缓存键是“契约允许的 best-effort”，不是密码学意义上的内容一致性。

### 8.1 类型与定义

| 项 | 结论 | 代码位置 |
|---|---|---|
| 公开类型 | `SessionPersistenceRevision` = `Branded<'SessionPersistenceRevision'>`，运行时就是 **string** | `dsh-session-persistence/src/revision.ts:7-18` |
| snapshot 字段 | `SessionPersistenceSnapshot.revision: SessionPersistenceRevision` | `dsh-session-persistence/src/index.ts:53-60` |
| JSONL 生成 | `fileRevision(identity)` 返回 `SessionPersistenceRevision([dev, ino, size, mtimeNs, ctimeNs].join(':'))` | `dsh-session-persistence-jsonl/src/index.ts:202-210` |
| 物理身份 | `JsonlPhysicalIdentity = { dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint }` | `dsh-session-persistence-jsonl/src/generation.ts:164-172` |
| 非 number/bigint | 最终 `.join(':')` 为字符串；commander 的 `String(revision)` 只是保底 | 同上；commander `session-content.ts:189-201` |

### 8.2 来源与存储：不是 sidecar/sqlite/文件头

`stat` 的 JSONL 实现（`dsh-session-persistence-jsonl/src/index.ts:485-512`）：

1. `tracker.pendingOf(id)` 命中 → 返回 **内存 pending revision**，不是文件派生。
2. 否则 `findLog` 找到当前代 artifact；
3. `readGenerationHeader` 只读文件头（header line）；
4. `stat(selected.sourcePath, { bigint: true })` 取 `dev/ino/size/mtimeNs/ctimeNs`；
5. 当前格式：`revision = fileRevision(identity)`；历史格式：再拼 `:${historicalCorpusRevision}`。

所以：
- **没有 sidecar meta 文件**、**没有 sqlite**、**不读完整文件头之外的内容**、**不是内容 hash**。
- revision 的“存储”就是文件系统 inode/目录项元数据；重启后只要文件未被替换/触碰，`dev/ino/size/mtimeNs/ctimeNs` 通常保留，revision 不变。
- 历史格式的 revision 额外包含 `historicalCorpusRevision()`：对**所有** historical generation 的 `path + fileRevision` 做 SHA-256（`index.ts:1120-1140`），因此会被“无关历史文件变化”影响。

#### pending 会话的 revision

`JsonlBackendTracker.registerCreated` 给未落盘会话生成：

```text
memory:${backendName}:${++counter}
```

（`dsh-session-persistence-jsonl/src/storage.ts:393-421`）

- 这是**进程内自增计数器**，每个 tracker 实例从 1 开始；
- 只在 create 时生成，不随内容/append 推进；
- 首次 append/flush materialize 后 `tracker.materialized(id)` 删除 pending，之后 stat 改为文件派生 revision；
- 重启后 pending 表不存在；若会话未落盘，stat 直接不可见。

### 8.3 推进时机

| 操作 | 是否推进 revision | 机制/说明 |
|---|---|---|
| **append（非空）** | **会** | `persistBatch` → `appendLines` 写文件并 `handle.sync()`（`index.ts:1411-1450`）；size、mtimeNs、ctimeNs 变化。首次 append 还会 materialize，pending token 切换为文件 revision。 |
| **flush（空会话首次）** | **会** | `persistHeader` → `materialize` 写 header-only 文件；pending `memory:*` → 文件 revision（`index.ts:920-940`）。 |
| **flush（已 materialize）** | **通常不会** | `flush` 在 `state.materialized` 时直接返回（`storage.ts:205-215`）；没有新字节，内容未变。 |
| **materialize（首次写入）** | **会** | temp 写入 + `link` 发布；新 inode/size/mtime/ctime；pending token 失效（`index.ts:1266-1330`）。 |
| **compact / migration（historical→current）** | **会** | 历史源 revision 是 `fileRevision + historicalCorpusRevision`；发布 current generation 后 identity 变化，且不再带 corpus hash（`index.ts:735-770, 1120-1140`）。 |
| **rename / move（同 inode）** | **不保证** | `fileRevision` 不含路径；若 inode/size/mtime/ctime 不变，revision 可能不变。内容相同，对缓存无害；但“路径变化”本身不会体现在 key 里。 |
| **chmod / touch / 重写相同内容** | **可能推进** | ctime 必然因元数据变化而变（touch/chmod），mtime 也可能变；revision 变了但内容没变 → 只会造成缓存 miss。 |
| **torn-tail repair / truncate 重写** | **会** | `repair`/`rollbackAppend` 会 truncate/fsync，size/mtime/ctime 变化（`index.ts:1455-1465`）。 |
| **write ownership claim/release** | **不会** | 契约明确“write-ownership churn does not change a revision”（`dsh-session-persistence/src/index.ts:195-205`）；pending 表变更不等于文件 revision。 |
| **read-only 迁移准备（未发布）** | **不变** | 只解码历史源，revision 仍是历史源的 fileRevision（`index.ts:735-750`）；发布后才换 current identity。 |
| **live 会话内存追加但尚未持久化** | **可能不变** | revision 只看磁盘 stat；commander 已对 live 会话跳过缓存（`session-content.ts:189-201`）。 |

### 8.4 唯一性、单调性、跨重启

- **不是单调递增**：字符串由 dev/ino/size/时间组成，不能比较大小；只能做“相等/不等”。
- **不是全局唯一**：没有内容 hash；inode 复用、同一 size + 同一 `mtimeNs/ctimeNs` 的理论碰撞是可能的（尤其时间戳精度粗的 FS）。`dev+ino` 在单机同时刻通常唯一，但删除/重建后 inode 可复用。
- **跨重启**：文件派生的部分通常保留（同一 inode/size/时间），但**不是契约承诺**；复制、迁移、恢复、换文件系统都会改变 inode/时间，从而改变 revision。pending `memory:*` 一定不跨重启（进程内计数器）。
- **同服务实例/同 session id** 才可比较：宿主契约明确 revision 只能和“同实例、同 session id”的 revision 比较；跨实例/跨文件复制不可比较。
- **并发写**：JSONL 有单写者 lease；append 串行化。`stat` 与 append 并发时可能看到写入前/后两个不同 revision；`readStableJsonlFile` 的 stat 前/后校验用来兜底。相同 size 的原地覆盖在同一时间戳 tick 内是理论碰撞点。

### 8.5 “mtime/size 派生”假设验证

- `fileRevision` 明确包含 **size + mtimeNs + ctimeNs + dev + ino**，所以“mtime/size 派生”成立，但不是只有 size/mtime；inode 和 ctime 也在里面。
- 本机只读探针（`/tmp` 临时文件，连续 append）：
  - size 1 → 2 → 3；
  - `mtimeNs` 从 `1796204588592663471` → `...763345` → `...809137`；
  - 三次 `mtimeMs` 都是 `1796204588592`（同一毫秒），但 `mtimeNs/ctimeNs` 不同 → revision 不同。
  - 这说明本机 APFS + Node `stat({bigint:true})` 提供了纳秒字段；但**时间戳分辨率是文件系统/挂载决定的**，不能假设所有环境都是 ns。
- **同毫秒两次写入**：普通 append 会改变 size，revision 必变；真正危险的是“**同 size 的原地覆盖**”且 mtime/ctime 落在同一时间戳 tick（或被人为保留时间戳）。这时 revision 可能不变，内容却变了。
- **文件被替换/轮转**：`link`/新 generation 会改变 inode；revision 改变，缓存自然 miss。`mv` 同 inode 时本机 probe 显示 **ctime 会变**（因此 revision 变）；但 `fileRevision` 不含路径，不能把“rename 必变”当契约——内容通常没变，安全。
- **内容变了但 revision 不变**：仅在上面“同 size + 同时间戳 + 同 inode”这类极端/外部修改场景；正常 JSONL append/materialize/migration 不会。
- **revision 变了但内容没变**：touch/chmod、重写相同内容、历史 corpus 里无关文件变化、pending→materialize 等；只会多一次读，不会返回错数据。

### 8.6 对 commander 缓存的影响与防御

当前实现（`packages/dsh-commander/src/host/session/session-content.ts`）：

- `revisionOf` 调 `sessionPersistence.stat`；**live 会话直接返回 undefined，跳过缓存**；
- 缓存 key = `${sessionId}\0${revision}`；
- `readSessionContent`：读前 stat → 命中则返回；未命中 `readSession` → 读后 stat，**两次 revision 相等才写缓存**，否则 `unstableReads++` 不缓存；
- `readSessionTitlesCached`：批量 stat → 命中复用；miss 走 `readTitleSnapshots` → 读后 stat，稳定才写；
- 上限 512 entries / 16 MB；无 TTL。

**安全判断：**

- 在宿主契约的“相等可视为未变”语义下，当前用法**是允许的 best-effort**；但“相等 ⇒ 内容绝对未变”**不是硬保证**，所以不是密码学/强一致缓存。
- 风险最高的场景：
  1. 同 size 原地覆盖 + 时间戳精度不足，revision 不变但内容变；
  2. 外部进程/工具绕过 JSONL 写入（直接改文件、保留时间戳）；
  3. 历史格式的 corpus hash 变化导致 revision 变但内容没变（只会 miss，不危险）；
  4. live 会话内存变化但磁盘 revision 未变（当前已跳过 live）；
  5. pending `memory:*` revision 不随 append 推进（当前 live 跳过 + 首次 append 会 materialize，风险低，但仍建议显式拒绝 `memory:` 前缀）。

**建议的防御（按必要性）：**

| 防御 | 必要性 | 理由 | 当前状态 |
|---|---|---|---|
| live 会话跳过缓存 | **必须** | 内存追加不保证反映到 stat revision | 已实现 |
| stat 不可用/失败 → 禁用缓存 | **必须** | 没有 revision 就无法判断变化 | 已实现 |
| 读前/读后 revision 相等才写缓存 | **必须** | 防止读取过程中发生写入 | 已实现 |
| 拒绝 `memory:` pending revision | **建议** | pending token 不随 append 推进；首次 append 才切文件 revision | 未显式实现（live 跳过通常覆盖） |
| TTL（如 30–60 s） | **建议** | 给“revision 相等但内容变”的外部修改设上界；也限制长期占用 | **未实现** |
| 命中前 headers-only 校验 | **建议** | 确认 session 仍存在/未归档/归属正确；缓存不应替代归属校验 | 确认 attach 已做；attach 首调 cache 命中未做 |
| sizeBytes 显式比对 | **防御性** | revision 已含 size；单独比对可在宿主 revision 实现变化时保底 | 未单独存/比 |
| 内容 hash / 强校验 | **仅在强一致要求时** | 宿主不提供；需要新增 API/读全文 | 未做（也不建议为标题/提问付这个成本） |
| 缓存只用于只读候选证据，不用于任务状态/投递目标 | **必须** | stale 只影响推荐/标题，不应影响状态机 | 当前仅 title/questions |

**结论：** 当前缓存对“attach 候选标题/提问”是**可接受的 best-effort**；对“必须绝对新鲜”的场景（如任务状态、目标归属、投递成功）**不能**只靠 revision 缓存。若要进一步收紧：加 TTL + 命中前 `headers-only` 存在/归档校验 + 显式拒绝 `memory:` revision；这些都不改变读取主路径，只是多一次轻量 metadata 检查。

### 8.7 宿主契约/文档位置

- **有显式语义契约**（JSDoc，不是用户文档）：
  - `dsh-session-persistence/src/index.ts:195-205`：`revision` 是 opaque change token；只能和同实例、同 session id 的 revision 比较；相等可视为未变；不相等不说明任何事；write-ownership churn 不改变；用于 `stat`/`list` 派生的 read-model 缓存。
  - `dsh-session-persistence/src/revision.ts:7-18`：backend-owned token 标识“一个存储源 + 一个 revision”。
- **没有**用户级 README/规范承诺：没有承诺格式、单调、全局唯一、跨重启/跨机器稳定；JSONL 的 `dev:ino:size:mtimeNs:ctimeNs` 是**实现细节**，不是公开 ABI。
- 若宿主未来改变 revision 生成方式（例如改成内容 hash 或随机 token），commander 的“相等才缓存”语义仍然成立；但“依赖具体字段/格式”的代码会坏——当前 commander 只做 `String(revision)` 和相等比较，没有解析字段，这是正确的用法。

## 9. v0.2.15 缓存加固与后台预热（本轮）

> 范围：只增加缓存防御、后台预热/stale 刷新与配置/指标；不改派发、能力、Jev、确认协议、block 状态机。缓存不用于任务状态、目标归属、投递结果。

### 9.1 四项防御与实现

| 防御 | 实现 | 代码 |
|---|---|---|
| 拒绝 `memory:` revision | `revisionInfoOf` 看到 `memory:` 前缀直接返回 undefined（不读缓存、不写缓存），记 `memoryRejected` | `session-content.ts:189-220` |
| TTL + 最大复用次数 | 默认 TTL **5 min**、maxUses **20**；到期/超次数返回旧值（`stale:true`）并排后台刷新；命中时 `uses++`，刷新未变则重置 | `session-content.ts:149-186,209-270` |
| attach 首调命中前 headers-only 校验 | `collectSessions` 先用 `readSessionHeaders` 得到 headerById；只对 `headerById.has(id) && !archivedIds.has(id) && 目标工作区` 的 id 使用缓存/读取；缺失/归档 id 不命中缓存 | `candidates.ts:160-215` |
| 命中时比对 sizeBytes | 缓存条目存 `sizeBytes`；当前 stat 的 sizeBytes 不一致按 miss 处理（同步重读），记 `sizeMisses` | `session-content.ts:156-176` |

补充：
- 读失败时保留旧缓存（stale）并记 `refreshFailures`，不把缓存清空。
- live 会话仍跳过缓存；`stat` 不可用/失败仍禁用缓存。
- 后台 stale 刷新单条 single-flight、全局并发 2；未变只重置 TTL/uses，不重读。

### 9.2 启动后台预热

- `createSessionPrewarm`（`src/host/session/prewarm.ts`）在 host apply 时只 `schedule()` 一个 `unref` timer；**不 await**。
- 默认：延迟 **5 s**、每工作区最近 **40** 个根会话、并发 **3**、总预算 **45 s**；关掉可 `sessionCache.prewarmEnabled=false`，或延迟调 0/更大。
- 严格后台：`collectDispatchContext(headersOnly)` 拿 header；按 workspace 分组、按 lastActive 倒序取 topN；分页 `concurrency×2`；每页后 10ms 错峰；总预算内停止。
- 不预热 live 会话（`sessions.get(id)` 有值则跳过）；`sessionPersistence.stat` 不可用直接 `skipped`；失败只记指标，**60s 退避重试一次**；全局 `inFlight` 单飞。
- 实测（真实 286 候选数据，11 工作区）：
  - 预热覆盖 **224** 个会话（每工作区 top40，部分工作区不足 40）；
  - 预热耗时 **9,323 ms**（预算 45 s 内）；
  - 预热后缓存 **286 条 / 274,244 B（约 268 KB）**；
  - 预热后首次 attach first：**1,724 ms**；改动前冷启动 9,644 ms（约 **5.6×**）；
  - attach 只剩 **62** 个未覆盖会话的标题读取；**186 title hits + 38 content hits**，目标工作区 38 个内容全部命中。
- 启动开销（只测 schedule，不含后台工作）：
  - 预热开：**0.09 ms**；预热关：**0.01 ms**；
  - 启动不等待预热；m1/m1r e2e boot 均 PASS。

### 9.3 配置默认值

`ConfigRecord.sessionCache`（可选，旧配置自动回退）：

| 字段 | 默认 | 说明 |
|---|---:|---|
| `enabled` | `true` | 缓存总开关 |
| `ttlMs` | `300000` | 5 min；到期 stale + 后台刷新 |
| `maxUses` | `20` | 单条最大复用次数 |
| `maxEntries` | `512` | LRU 条数上限 |
| `maxBytes` | `16777216` | 16 MB 上限 |
| `prewarmEnabled` | `true` | 启动预热开关 |
| `prewarmDelayMs` | `5000` | 延迟 5s（空闲启动） |
| `prewarmTopN` | `40` | 每工作区最近根会话数 |
| `prewarmConcurrency` | `3` | 预热并发（1–4） |
| `prewarmBudgetMs` | `45000` | 总预算 45s（1–60s） |

API：`PUT /commander/config` 新增顶层 `sessionCache`（严格字段/范围校验）；`GET /commander/config` 返回解析后的默认值。未改 UI。

### 9.4 指标

`GET /commander/state` 的 `metrics.sessionCache`（加法字段）：

- 缓存：`titleBatches`、`titleReads`、`contentReads`、`titleHits`、`contentHits`、`staleHits`、`refreshes`、`refreshFailures`、`sizeMisses`、`memoryRejected`、`unstableReads`、`evictions`、`cacheEntries`、`cacheBytes`。
- 预热：`prewarm.runs/successes/failures/skipped/sessions/attempted/durationMs/lastAt/retries/lastError`。

实测本轮：`contentReads=224`、`titleHits=186`、`contentHits=38`、`staleHits=0`、`refreshes=0`、`refreshFailures=0`、`sizeMisses=0`、`memoryRejected=0`、`evictions=0`、`cacheEntries=286`、`cacheBytes=274244`；预热 `runs=1, successes=1, sessions=224, attempted=224, durationMs=9323`。

### 9.5 防御验收（单测/注入）

| 用例 | 结果 |
|---|---|
| `memory:` 不入缓存 | 2 次读都读宿主，`memoryRejected>=2`，`cacheEntries=0` |
| sizeBytes 变化失效 | 同 revision、size 10→20，第二次强制重读，`sizeMisses=1` |
| TTL 到期 stale + 后台刷新 | 1s TTL 后返回 `stale:true`；未变 revision 只重置 TTL，不重读，`refreshes>=1` |
| maxUses 到期 | maxUses=1 第二次 `stale:true` 并排刷新，未变不重读 |
| 慢刷新不阻塞 | 后台刷新 sleep 80ms，stale 请求 <50ms 返回 |
| 刷新失败保留旧值 | 读失败返回 old stale，`refreshFailures>=1`，缓存不清空 |
| headers-only 拦已删/未列出会话 | 缓存已填充，但 header 缺失时 attach 不走缓存、不新读 |
| 已归档 attach | m1r e2e + `m1r-attach.test.ts` 覆盖（e2e fixture 无归档，INFO） |

### 9.6 回归

- 全量：master **644/644 PASS**；release 分支（含 0.2.13 block）**655/655 PASS**；typecheck/build PASS。
- `m1-e2e` **54/54 PASS**；`m1r-e2e` **33/33 PASS**。
- 启动 e2e boot PASS；预热未阻塞首条消息/工具调用。

### 9.7 发布/安装

- 版本 **0.2.15**；发布分支 `release/0.2.15` 从 `release/0.2.14` 起（已含 0.2.13 block + 0.2.14 读取），合入本轮 master 改动；`block-stops-session` 未改。
- tag：`v0.2.15`
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.15
- Release tarball SHA256：`9dc3685e76193f905e31455fd7240d90c1b309724d2cb0fb5b069306cfb4be7c`
- 三产物（发布分支构建）：
  - `lib/window.js`：`66945f0e66d0715b53621c98a824b2b4212447c1e40afb9f5ee4848abbe79d1d`
  - `lib/client.js`：`114ea5d16295340d00c3056c3f7713bbc8a186dcba04941f74cb19796efc8003`
  - `native/dist/darwin-arm64/dsh-commander-shell`：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.15/dsh-commander-0.2.15-release.tgz` → version **0.2.15**，enabled=true，applied。
- 安装副本三 SHA 与上面一致。
- **需要重启 DSH 才生效**（Host 代码在运行进程中仍是旧版）；本轮未自动重启，重启时机由用户决定。
- native 差异告警沿用 §7：0.2.13 安装副本 native 是 `f219bc0e...`，本次发布使用既有可复现 `35d1...`；native 源码未改。

### 9.8 剩余风险

- TTL 内仍可能短时旧标题/提问；缓存只服务只读候选证据，不参与任务状态/归属/投递。
- `revision` 仍是 best-effort；外部同 size/同时间戳原地改文件理论上可绕过 size/revision（见 §8）；headers-only 与 TTL 降低影响，但无内容 hash 就无强一致。
- 预热是一次性启动任务；如果启动时 `sessionPersistence` 尚未就绪，会 `skipped`，不会自动重试（需重启或手动 `runNow`）。
- 预热会占用 9s 左右的低并发 IO（延迟 5s 后），不影响 apply/首条消息，但可能与用户首个 attach 重叠；并发 3 + 预算 45s 是折中。

### 9.9 v0.2.17 更新（2026-12-02，已取代 §9.2/§9.3/§9.4 的 45s 口径）

`prewarmBudgetMs` 默认已改为 **300000（5 分钟）**；新增 `POST /commander/cache/prewarm` 手动触发、`truncated/target/loaded/skippedNoStat/budgetMs` 等指标。本文 §9.2–§9.4 的 45s 数值是 v0.2.15 当时实测，保留作历史基线；最新契约与实测见 `docs/validation/prewarm-5min-2026-12-02/REPORT.md`。
