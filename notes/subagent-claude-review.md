# Claude Code 子代理原始审核意见（独立上下文，只读）

> 任务：审核「DSH 工具来源误归属」修复方案 v0。cwd 为 `~/Documents/GitHub`，可读三个仓库与 `notes/host-src`。未修改任何仓库，未写 `~/.dsh`。
> 结论：条件放行，且只能按“止血 + 局部加固”验收，不能按“根治”放行。

## 1. 结论摘要

**条件放行，且只能按“止血 + 局部加固”验收，不能按“根治”放行。**

- **B 是本事故的正确解法，应列为第一优先**，但 v0 对 B 的表述不足：不止监听里的“读”会污染，`registerShadow` 的 `agent.ctx.tools.register`（`dsh-trace-inspect/src/desc-inject/index.ts:415`）本身也是一次属性访问、同样发 `internal/get`，B 必须一并改成 `agent.ctx.get('tools')`。
- **A 的“清槽”会主动制造回归**：commander 全程只读一次 `ctx.tools`（`dsh-commander/.../host/tools/index.ts:1597-1604`），靠这次 access 覆盖 10 次注册；每次 capture 后清槽会把 2–10 降为 `medium`，并丢失 `hostInjected`（`runtime.ts:368` 固定 `false`；下游 `manager.ts:1303/1531` 靠它锁定宿主单元）。
- **A 的“身份在注册栈上”不是所有权证明**，有可复现反例（见 a）。
- 缓存 v3 的 9 条错条目 + 4 条旧名不会被现有逻辑清除：`cache.ts:125` 只对 `<3` 过滤，`save()` 只合并、无删除协议；只改版本号不定义迁移 = 旧条目残留/复活。
- 提示中的事实基本属实，仅两处需补正：①行号有 1–2 行偏移（`layers` 实为 316、`definitions` 344/346 正确、监听起于 551）；②B 的污染源不止“读”，还含影子注册的属性访问（415）。dsh-context 的 `lastReader` 因在 `~/.dsh` profile 内、本次无权限直读，其结论沿用既有实测，标注“待本仓库内复测”。

## 2. a–d 逐项

### a) 治根性：未消除启发式，只覆盖 commander

- `read` 模式错因链清晰：`capture` 用 `prepend`（`runtime.ts:475`）先跑 `resolveOwner`（353-369）读 `access`；随后 trace-inspect 监听顶部 `registeredNames()` 读 `ctx.tools.layers`（316）把 `access` 覆盖为 trace-inspect；下一次 `register` 直接取 `access` → 9 连错。这是“最近一次读者 ≠ 注册者”的根问题，A 仍在该启发式上加约束。
- **反例 1（A 仍错·包装器自读）**：`dsh-context` 重写 `tools.register`，包装体里先读 `ctx.tools` 再调原 register。此时 access=包装器、且包装器帧就在注册栈上，“出现在栈上”校验放行 → 全部归给包装器（既有实测 3/3）。
- **反例 2（A 仍错·嵌套注册用缓存服务）**：

```
P.inject(['tools'], s=>{ const t=s.tools; /*access=P*/ t.register(x) })
X.on('tools/change',()=>{ cached.register(shadow) }) // 无新 access
```

注册 shadow 的栈仍含外层 `P.register` 帧，access 残留=P、P 在栈上→shadow 误归 P（应为 X）。“取最后一帧”也落在 P 而非 X。

- **反例 3（TOOL_RULES 不治本）**：任意未入表的插件 `install` 内连续 `t.register(A1..An)`，只要任一其他插件在 `tools/change` 读服务，就回到 1 对 N-1 错。commander 只是被点名填表而已。

### b) 架构合理性：归属事实应由宿主持有

- `register()` 已经在 `ScopedLayers.effect(this.ctx,…)`（`dsh-tools/src/index.ts:148-151`）里拿到**调用方 ctx**（traceable 代理把 `this.ctx` 重绑到 useSite），`scopeOf` 可判层；宿主完全能在 `ToolRegistration`（`index.ts:44-48`）上加 `owner/registrationId/scope/derivedFrom`，无需插件猜栈。
- `global/scoped/agent` 是可见性/生命周期维度，**不等于 owner**；`when` 是 step 门控，也不是来源信号。T0 把“访问者”当“注册者”，语义错位。
- A 与宿主契约不一致：`tools/change` 无 payload（`events.ts:56 'tools/change'(): void`），`view()`/`layers` 是 `private`（`index.ts:106/199`），A 加深对这些非稳定私有的依赖。
- 职责边界：宿主记 provenance；capability-settings 只消费+分组+缓存；trace-inspect 只按 provenance 决定注入并保留 `when/scope`；dsh-context 消费同一源。

### c) 升级扩展隐患

1. **私有 API**：`internal/get`、`view()/layers` 无契约；宿主升级即可能失效，`view()` 读不到 `when` 时 trace-inspect 会“always active”（`index.ts:401`）。
2. **缓存**：v3 加载不过滤冲突（`cache.ts:125`）；`CacheUpdate` 无删除/替换 runtime 字段（`save` 219-220 只合并）；`hostVersion` 现实为 `"unknown"` 不会随宿主失效；runtime 500 条上限不会因工具消失而清。
3. **异步/并发**：`setTimeout(0)` 才清 `access`（303-325），`await`/timer/跨宏任务注册无 access；多进程写缓存按 `at` 合并会互相覆盖/复活。
4. **多 agent**：T0 只取全局 `schemas()`，runtime 只有 `name→package`，无 scope/registrationId，agent 层同名/预设层无法表达。
5. **性能/顺序**：每次 change 都 `schemas()→definitions()→projectToolSchema` 深拷贝（`schema.ts:641` `snapshotJsonValue`），N 次注册为 O(N²)；`prepend` 是 `unshift`，多 prepend 顺序由加载序决定，“第一棒”无保证；监听内嵌套注册使一次差集混入多方工具却只赋一个 owner。

### d) 替代方案对比

| 方案 | 稳定性 | 成本 | 需宿主改 | 主要风险 |
|---|---|---|---|---|
| v0 止血（TOOL_RULES+清缓存） | 已知名单高，未知无 | 低 | 否 | 名称漂移；只修一个消费者；无删除协议 |
| A（access+栈校验/清槽） | 中低 | 中 | 否 | 包装器/嵌套仍错；清槽降 medium、丢 hostInjected |
| **B（trace-inspect 用 `get`，含影子注册）** | 对本次事故高 | 低 | 否 | 只除一个污染源；须验证 agent 层与 `when` 保留 |
| monkey-patch register 取栈 | 中 | 中高 | 否 | 包装顺序冲突、侵入宿主服务 |
| 注册时显式 `source` | 中高 | 中 | 是 | 老插件不传；影子继承语义待定 |
| **宿主 registration 元数据 + 事件 payload** | 高 | 高 | 是 | 旧宿主兼容/消费者迁移；**真正根治** |
| 插件 manifest 前缀登记 | 静态名高 | 低中 | 否 | 动态名不覆盖，仅辅助 |

## 3. 风险清单

- **P0** A 清槽 + 单一 access 批量注册 → 后续降 `medium`、丢 `hostInjected`，可见性锁定回归（与 B 直接冲突）。
- **P0** A “在栈上”放行包装器（反例 1）→ 错归属继续持久化。
- **P0** 缓存无删除协议、v3 不过滤（`cache.ts:125/219`）→ 9+4 条残留/复活。
- **P0** B 只改“读”不改 `registerShadow`（415）→ 影子注册仍发 `internal/get`，污染不闭环。
- **P0** dsh-context 未覆盖 → 两处来源标签不一致；同一事件仍可能被它粘性 `lastReader` 归错（需复测）。
- **P1** 嵌套/共享 helper 回退最后一帧归错外层；拦截器学习用被污染 access 可能误标真实插件为 interceptor（`runtime.ts:286-300/361-362`）。
- **P1** `when` 读不到仍注册影子致指挥官工具外泄；多 agent 同名不可区分。
- **P1** 四模式脚本是 fake 服务、`repro:119` 恒 `exit 0`，不可作验收。
- **P2** 私有 API 漂移、`hostVersion=unknown`、O(N²) 投影、2.7MB 原子写、TOOL_RULES 维护成本。

## 4. 最小修正版 + 验证清单缺口

**修正版（按序）**

1. **B（先做）**：desc-inject 监听顶部/`reconcile`/`activationOf`/`registeredNames` 全部改 `ctx.get('tools')`；影子注册改 `agent.ctx.get('tools').register(def,{when})`（已印证：不发 `internal/get`、仍落 agent 层）；`view()` 不可得时 **fail-closed 不注册影子**（不“always active”）。
2. **止血**：`TOOL_RULES` 增 `commander_` → `dsh-commander`（归一化确认 unit id）；同步处理 4 条旧名。
3. **缓存 v4**：`sanitizeCache` 对 `<4` 逐条与人工表冲突即丢、`interceptors` 清空重学；`CacheUpdate` 增 `removeRuntime?: string[]`（勿用 `replacePackages` 顺带清）；升级后写回并断言无 `conflictsWithTable`。
4. **A 仅作可选加固**：**不清槽**（保留到宏任务末）；校验改为“access 身份 == 最近的非 host/self/interceptor 注册帧”，不一致 → **不归属（unknown）** 而非回退；拒绝用被拒 access 学习 interceptor。B 已足够，A 收益低。
5. **长期**：宿主 `ToolRegistration` 加 `owner/registrationId/scope/derivedFrom`，`tools/change` 携带 `added/removed/replaced`；面板/dsh-context 迁移。

**验证清单缺口**

- 真实 `ToolsService`+`dsh-scope`+`when`+commander 真实 10 工具（而非 fake），断言 capability-settings 与 dsh-context 均 10/10、关闭 trace-inspect 单元不影响 commander、非指挥官 agent 看不到影子。
- 反例矩阵：wrapper-read、nested、nested-cached、async/timer、同名替换、空基线、卸载/热重载、多 prepend、加载顺序（trace-inspect 先/后）。
- 缓存：v3 实文件→v4 迁移、9+4 条清理、删除不复活、多实例并发、500 截断、`hostVersion=unknown`。
- 四模式脚本加断言与非零退出；dsh-context 在仓库内复测 1 对 9。
