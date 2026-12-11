# 注入标题桥卡死页面 · 根因与修复验证

- 日期：2026-12-12
- 任务：`task_mxj8uf0j7c9a53`「修注入标题桥卡死页面」第 1 轮
- 环境：DSH 0.2.2-rc.3（Desktop 内置）/ dsh-commander 0.3.32（含 `8e99189` 首帧修复）
- 范围：只改 Client 注入标题桥（`injection-titles.ts` / `injection-title-seat.tsx`）与相关测试/文档；
  未改宿主、未改注入正文与投递时机、未安装到 live、未重启 DSH。
- 结论：0.3.32 的卡死不是「单张卡片一出现就必然无限循环」，而是 **8e99189 把补写改成同步
  MutationObserver 后，桥对 `document.body` 的每一批 mutation 都做全页扫描，并无条件给
  所有已映射卡片写标记属性**；在真实页面（流式输出、打字机/其它全局观察者、聊天重渲染）
  的 mutation 负载下主线程被写爆；若页面上还有另一个写者持续把标题改回去，桥自己的写入
  又会触发自己，形成无上限的 microtask 互写。两者都表现为「整页卡死」。

## 1. 现场与复现边界

用户截图：指挥官会话里一张「任务回报 · 第 1 轮 · 说hello并等待归档」注入卡，下方
「已完成，用时 15 秒」。附件：`ea7eac63…`（676×179）。

复现做了三层，结论必须分开说：

| 复现 | 结果 |
|---|---|
| 真实隔离 Host（默认 web profile，stub 模型）+ 浏览器，运行中补投「任务回报」 | **不卡**：23 次 MutationObserver 回调、0 个 long task，卡片标题正确。说明单张卡 + 默认 profile 不足以触发。 |
| 真实隔离 Host 加载 live 指挥官会话副本（286 个事件、3 张注入卡） | **不卡**：首帧 2 张卡标题即最终值，7 次回调。说明历史数据本身也不是触发器。 |
| 真实 `lib/client.js` + React 19 + 无头 Chromium 的负载/共写者探针 | **旧版可打满/可无限互写**，新版有界。见 §2。 |

因此根因不是「注入卡渲染」这一件事，而是 **标题桥对页面级 mutation 的处理方式**：
默认 profile 的 mutation 量小，问题被掩盖；live profile 装了 `dsh-smooth-stream`
（typewriter 打字机）、`@changfenhuang/dsh-genui`（全局 DOM 观察者）、`dsh-quick-action`
等会高频改 DOM 的插件，桥的每一批回调都变成一次全页扫描 + N 张卡写入。

## 2. 根因（代码级）

### 2.1 0.3.32 的桥

```ts
// 0.3.32
const observer = new MutationObserver(run)
observer.observe(document.body, { childList: true, subtree: true, characterData: true })
const unsubscribe = subscribeInjectionTitles(run)
```

- `run()` = `titleInjectionCards(document, published)`：`querySelectorAll` 全页找
  turn-trigger 卡，再对每张已映射卡写标题与 `data-commander-injection-title`。
- **没有过滤**：页面上任何文本/结构变化（流式回复、打字机逐字改写、计时器、输入框）
  都触发一次全页扫描。
- **没有吞掉自己的写入**：`span.textContent = title` 会替换 React 的文本节点，产生
  childList 记录；桥自己的回调会再次被自己的写入唤醒。
- **无变化也写 DOM**：标题已经一致时仍然 `card.setAttribute(...)`；60 批无关 mutation
  × 2 张卡 = 120 次属性写（旧 harness 实测）。
- 座位每次快照变化都先 `withdraw()` 再 `publish()`，导致 `published` 变成空 Map 再变回
  完整 Map；`publish()` 又无条件 `notify()`。流式输出每个 commit 都会触发一次全页扫描
  （旧 harness：10 个内容不变的新快照 → 10 次全页扫描、20 次属性写）。
- `useLayoutEffect` 里只发布映射，不 setState；**没有 React 反复提交的证据**。

### 2.2 两种卡死路径

1. **写爆主线程（无共写者）**：无关 mutation 每批 → 全页扫描 + N 张卡属性写。
   探针（100 张卡、1.5s）：旧版 8,208 批 / **820,800 次属性写**；新版同场景
   185,222 批 / 0 次。旧版 1.5s 只处理了新版 4.4% 的批次数，主线程几乎全部耗在
   无意义的标题写上。
2. **自触发互写（有共写者）**：另一个观察者/插件/React 重置把标题改回默认 → 桥同步
   写回 → 对方再改 → 桥再写……每轮都是 mutation microtask，不回到任务队列，页面
   无法渲染。探针（1 张卡、对方最多改 5000 次）：旧版 301ms 内 **5,002 次回调 /
   5,002 次写入 / 57ms long task**；若不设 5000 上限就是无限循环（用户看到的卡死）。
   新版：12 次回调后熔断，无 long task。

> 说明：没有在隔离环境里稳定复现「live profile 全部插件组合」，所以不能声称某一个
> 第三方插件就是共写者；但 §2.1 的两条机制在探针里可重复、可量化，且不依赖具体是谁
> 在写标题。

## 3. 修复

文件：`packages/dsh-commander/src/client/injection-titles.ts`、`injection-title-seat.tsx`。

| 改动 | 作用 |
|---|---|
| MutationObserver 回调先过 `affectsInjectedCards(records)`：只放行「卡片内部的 characterData / childList」和「新增/删除卡片或包含卡片的子树」 | 流式回复、打字机、计时器、输入框等页面文本变化不再触发全页扫描；新卡挂载仍会在绘制前的 microtask 里补写。 |
| `run()` 写完后 `observer.takeRecords()` | 丢弃本次写产生的 mutation，桥不会自己唤醒自己。因为每次 `run` 都做完整扫描，丢掉自己的记录不会漏卡。 |
| 标题写入改为 `firstChild.nodeValue`（单文本节点时），不再替换 `textContent` | 保留 React 持有的文本节点；只产生一条 characterData 记录，避免 fiber 指向脱离文档的节点。 |
| 标记属性只在缺失时写 | 无变化不写 DOM；旧版 60 批无关 mutation 的 120 次属性写降为 0。 |
| `publishInjectionTitles` 做映射内容比较，内容不变不 `notify`；座位只在卸载（或快照明确缺失）时 `withdraw` | 流式快照每帧都变但标题映射通常不变：不再每个 commit 触发全页扫描（旧版 10 次 → 新版 0 次）。 |
| 每张卡 1s 内最多 12 次重写，超出熔断 2s；发布新标题时重置预算 | 共写者持续抢文本节点时停止互写，避免主线程锁死。失败形态是保留最后一次/对方的标题（通常是 DSH 默认文案），而不是卡死。 |

安全性：

- `takeRecords()` 只会丢掉「本次 `run` 自己写出的记录」或同一次提交里已被全页扫描覆盖的
  记录；不会丢掉未来卡片挂载。
- 过滤器只看「是否能影响注入标题」：卡片新增/删除/标题文本变化必过；其它 mutation 与
  标题无关，跳过不影响历史不回填、40 码点截断、`commander-*` 过滤。
- 熔断阈值（12 次/s）远高于正常路径（一张卡一次；React 重渲染重置时再一次），只在
  页面存在持续共写者时生效；新标题发布立即重置，不会让正常的新注入卡写不进去。
- 首帧仍然是同步的：座位 `useLayoutEffect` 发布 → 同步 `run`；新卡挂载走绘制前的
  MutationObserver microtask；**没有新增异步延迟，也没有 rAF**。

## 4. 回归数字

| 命令/探针 | 修复前 | 修复后 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | — | PASS（host + client 两个 tsc） |
| `pnpm --filter dsh-commander test` | 1093/1093 | **1098/1098**（新增 5 条标题桥单测） |
| `pnpm --filter dsh-commander build` | — | PASS（host + client + window） |
| `injection-titles.mjs`（新增文本节点/不重扫/无关 mutation 断言） | **12/16** | **16/16** |
| 全量 client harness（28 脚本） | — | PASS；25 个带计数脚本合计 **896** checks |
| 浏览器探针 storm（100 卡 / 1.5s） | 8,208 批 / 820,800 属性写 | 185,222 批 / **0** 属性写 |
| 浏览器探针 hostile（1 卡 / 300ms） | 5,002 回调 / 5,002 写 / 57ms long task | 12 回调 / 0 属性写 / 无 long task |
| 真实隔离 Host（修复版）首帧 | — | 首帧 2 张卡即最终标题、均带标记；7 次回调、1 个 73ms 加载 long task |
| 真实隔离 Host 无关 mutation（300 批） | — | 标题属性写 **0**、标题保持不变 |

探针原始数据：`probe-results.json`；探针源码与运行方法：`probe/`。

## 5. 用户临时缓解

如果 live 页面仍然卡：

1. **先强制刷新**（Desktop：Cmd+R / Ctrl+R；Web：浏览器刷新）。这只解开当前主线程，
   不改变安装。
2. 仍会卡时，先回退 **0.3.31**（0.3.31 的桥是 `useEffect + rAF`，会把补写合并到下一帧，
   不会在 mutation microtask 里互写；代价是首帧可能闪一下默认文案）：
   ```bash
   plugin_manager remove_bundle dsh-commander
   plugin_manager install_bundle \
     https://github.com/xx529/dsh-commander/releases/download/v0.3.31/dsh-commander-0.3.31-release.tgz
   ```
   安装后由用户手动重启 DSH；不自动重启。
3. 若只是想暂时禁用标题桥而不回退：当前 Client 没有运行时开关，**不要**手改
   `~/.dsh` 里的宿主/插件产物；等修复版安装。需要临时绕开时可回退 0.3.31。

## 6. 部署

- 只改 Client（`lib/client.js` 半）与测试/文档；Host 未改。
- 已 `build`，但**未安装到 live、未重启 DSH**。要把修复放到 Desktop：
  - 由用户按仓库 Release 流程发布/安装预构建 tarball；安装后**硬刷新**（Client-only
    改动理论上不需要重启；若安装器提示 `restart-required`，由用户决定何时手动重启）。
- 本报告的数字来自隔离 `DSH_HOME`、无头 Chromium 与 `tests/artifacts` 之外的临时
  `probe/`，不写 live。
