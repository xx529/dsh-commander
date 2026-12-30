# Client 半构建产物 harness（M0-1 / M0-2 证据）

对 `packages/dsh-commander/lib/client.js` 与 `lib/window.js`（devops 的 build 产物）做三层可复跑验证：

| 脚本 | 做什么 | 断言数 |
|---|---|---|
| `smoke.mjs` | 用假 `window.__ModuleLoader__` 加载官方 factory 包裹，校验产物 id/`exports.apply`/`exports.inject`、四个槽位注册（`shell.overlay`=commander.floating、`settings.section`=commander、`main`=commander-board、`sidebar.panellist`=commander-board「任务看板」入口，含 id 与 main key 一致性、order、label 与图标 SSR）、inject（含 locale/layout）、严格 Cordis 代理下 apply 不抛错、无 remote 直连回退、`[dispatch-confirm]` 模板、attach 会话路由、审批 status 接线、accept/continue 路由、pointer-events 规则、SSR 渲染球与设置页四组 | 51 |
| `bubble.mjs` | jsdom 加载真实 `lib/window.js`（`role=bubble`）+ 假 Host 数据面，驱动 `commander.status`：快照活动、SSE 活动替换、50 字符截成 40 + `...`、`null` 回退「正在思考」、turn/end 切成功文案 | 6 |
| `interact.mjs` | jsdom 挂载 overlay：球→点击开面板→输入→点击发送/Enter 发送（Shift+Enter 不发）→助手回复渲染→Escape 关闭→「看板」按钮 selectPanel(`commander-board`)；C 面板：状态条→指挥状态浮层（绑定/任务/连接）、待处理 FAB→底部抽屉、审批卡在抽屉而非 transcript、无 disabled「总是允许」、候选折叠 disclosure；M1 确认卡：新 decision 自动开面板+抽屉→采用建议/自定义/取消各发 `[dispatch-confirm]` 用户消息→pendingDispatch=null 收起+状态条更新→过期置灰；M1R attach：自定义→切「已有会话」→`GET /commander/sessions` 列表/选中/确认发出 `mode:attach;sessionId` 模板→路由缺失降级；M2 看板：五列/卡片/受阻/依赖与待确认 badge（queued 并入运行中并带「排队中」徽标）→抽屉（五段进度/依赖面板/六分区）→取消按钮（无状态拖拽/无 status PATCH）→回收站列表+恢复（archived/cancelled，二次确认）→返回对话；M3：审批卡渲染/允许 answer/answerable 守卫/角标、review 抽屉验收确认+返工批注、系统消息样式、**`reportSummary`「结论」卡（结论胶囊/4 行折叠/展开收起/中文字典/摘要只渲染一次）**；**方案 A 材料区（缩略图/链接/文档行/验收 chips/灯箱/文件动作单）**；ask_user_question 问答卡（渲染/选项选中/提交走官方 `PendingQuestion.answer`、请求结束后消失）；**生产 zh 字典渲染**（看板/抽屉 5 个 kv 值非空且本地化、无 `board./approval./system.` key 直出；C 抽屉本地化）、**依赖连线覆盖层（固定矩形驱动绘制：等待中琥珀箭头 / ready 绿色箭头）**；卡片图标操作（四图标顺序/中文 label/无跳高）与运行统计（正常在跑无补投、停后补投、queued 徽标保留）；**详情 goal 空态/全文、userRequest 来源与审计说明、edit 前→后/依赖增删/block→recover 两行、版本 N（审计）同源 timeline**；设置页：四组/autoDispatch 固定/`TYPESAFE_API_KEY`/测试连接/**绑定已有会话选择器（打开→加载→已绑定高亮→确认→POST binding body、空态/错误/重试/禁用、标题/未命名/短id/相对时间/水位/创建时间、错误码映射，incl. invalid_request 原文；会话列表 limit=20 与 truncated 提示）**；**关系轨（静止态无轨、组内按关系种类分段、组外暗淡无轨、鼠标/键盘一致、移出恢复）**；**任务需求（卡片小字、同需求成组、需求+依赖+会话传递、明细输入/已有名候选/清空）** | 259 |
| `counts.mjs` | 悬停气泡五列计数：queued 并入 running、0 列不渲染、SSE 实时更新、点数字 `invoke('open_board', {column})`、空 76 / 常规 124 / 五列 3 位数 150 | 34 |
| `board-panel.mjs` | 壳内面板：`commander:board-open` 切看板并定位五列之一；queued 卡在运行中列带「排队中」、详情显示「待运行」；降级卡只显示能力数量（0 数量用 `—` 占位） | 56 |
| `board-motion.mjs` | 看板卡片移动动效：jsdom + 固定布局/WAAPI stub，跨列 ghost/目标槽/落位清理、列内排序抬升、快速连点不堆叠、reduced-motion 即时路径；同时输出事务耗时 p50/p95 | 28 |
| `board-hover.mjs` | 看板悬停迟滞：横穿 8px 卡片间隙 10 次锚点不掉空、快速扫过 5 张逐个响应、停在空隙超过 120ms 收起、离开看板根节点立即收起；输出事件日志 | 7 |
| `board-drawer-input.mjs` | 任务明细「继续派发」输入稳定性：打开即聚焦、连续 `task.updated`（整行覆盖、对象引用变化）期间焦点与已输入文本保持、Shift+Enter 换行不提交、输入法 composing 时 Enter 不提交、Enter 提交完整文本并清空收起、提交后焦点回触发按钮、1000 字长文本完整保留 | 14 |
| `board-task-reference.mjs` | 任务卡标题点击复制「标题 taskId」+「已复制」短反馈且不打开明细；卡片其他区域仍打开加载中明细；加载中按 Esc 关闭后请求完成不得重新弹出（关闭优先）；再次点击才重新打开并展示详情 | 11 |
| `board-dependency-gate.mjs` | 依赖门禁行内切换（2026-12-11）：单条=锁链 icon+标题+两档开关（无彩色圆点、无浮层）、多条折叠「依赖 N · 阻塞 n · 等待 n」/展开逐条、无依赖不渲染、右上角阻塞胶囊移除而待报/未读保留、悬停依赖行只高亮对应入边、点开关直接写 `setDependencyUnlock`（无二次确认）、明细抽屉同一开关与默认/人设判定；**人用依赖编辑器**：开工提示/移除/添加/全量保存/5 秒撤销回归 | 43 |
| `board-edge-label.mjs` | 连线档位标签：hover 显示验收后/报告后（与 chip/抽屉同文案）、标签盒不压卡片内容且不越出看板可视区、570 档退化为 ✓/◐、卡片位移/隐藏列后重算 | 18 |
| `board-filter-edges.mjs` | 筛选/搜索后依赖连线同步：扇出 3 条、筛选隐藏依赖只保留两端可见的边且无悬空线、隐藏锚点/空结果/单卡片 0 边、清空筛选恢复完整且对齐、密度切换位移重算、隐藏列恢复后滚动仍对齐 | 15 |
| `board-filter-scroll.mjs` | 用户截图场景（待派发 2 → 待验收 10/筛选后 6、已验收 15/筛选后 6）列内滚动 + 多维筛选：被列滚动区/横向容器裁剪但仍留在 DOM 的卡片不画线；滚动到底部/中间/恢复顶部、工作区/需求/优先级/时间筛选、隐藏列恢复、容器高度/列宽变化、动效结束后按实际可见卡片重算且坐标对齐（无悬空线） | 42 |
| `board-keyword-hide.mjs` | 看板关键词模糊匹配 + 整列隐藏泳道：标题/需求/会话标题（含 `workSessions` 索引兜底）命中、大小写不敏感、中文子串、与工作区 AND、清空筛选、inline 高亮；隐藏按钮让整列（含列头）消失、grid 轨道减少、列计数/筛选语义不变、「已隐藏 N 列（列名）· 恢复」一键恢复、localStorage v2 持久化、重新挂载后保持 | 54 |
| `board-density.mjs` | 全局 + 单卡密度：默认详细、单卡折叠/展开只改该卡、顶部按全局基准高亮（单卡覆盖不改顶部选中态、无 pill）、全局一键重置覆盖、覆盖表按 taskId 持久化、重挂载保留、主面板/侧栏同步、紧凑按钮键盘可达、点击不打开详情 | 42 |
| `board-density-unified.mjs` | 密度统一（v0.5.45；v0.5.53 起按钮移至指标行末）：jsdom 三份快照 + 无头 Chrome 量 detailed/compact/override 的真实几何、容器 token、宽度带、无溢出/重叠 | 30 |
| `board-density-toggle-chip.mjs` | 密度按钮移到指标行最后一个 chip 之后（v0.5.53）：jsdom 结构/点击切换/同节点 + Chrome 间距/换行/hover 显隐/1440·1024·164·208·252 无溢出 + before/after 截图（含截图同款 42%/11/P2/10/10 review 卡） | 32 |
| `board-title-wrap.mjs` | 标题自然换行（v0.5.52）：no text-wrap balance/pretty、首行填满可用宽、两行 clamp、长标题省略、窄卡/明暗/两密度无溢出 | 18 |
| `board-activity-shot.mjs` | 运行中卡片实时活动：默认一行折叠（icon + 工具名/摘要/耗时）、点击展开最近 5 条/再点/点外部/Esc 收起、已完成时间冻结而进行中每秒递增、缺 endTime 不显示时间、新 tool 入场 `data-fresh`、`prefers-reduced-motion` 直接跳变、紧凑卡单行脉冲点+工具名、queued 卡无活动块；**状态只由 icon 表达**（折叠/展开都不渲染「执行中/完成/失败」文字，icon 带 aria-label）；**展开列表已完成行必须是勾、不得是转圈**，running→done 的 `task.updated` 到达后 icon 立即切换且耗时冻结；**description 优先**与展开混排；icon→工具名间距 `getComputedStyle(...).columnGap === 6px`（复用身份行变量）；输出折叠/展开/过渡帧/前后对照 HTML | — |
| `board-comment-history.mjs` | 任务卡评论历史（57 checks）：打开评论区拉 `GET /commander/tasks/:id` 的 `comments`；按 `parentId` 一级分组；角色 / 第 N 轮 / 评论时状态 / 当天只显示 HH:mm、非当天 MM-DD HH:mm / `title` 到秒；两行小字移除；图标 toggle 保留草稿；发送中 pending → 成功追加（保持展开、清空、聚焦、toast）与失败保留草稿；长评论按渲染溢出展开/收起；10 串窗口（最近 8 串 + 更早的 N 条）；新回复 pill（不在底部不抢滚动，点击跳转聚焦）与在底部自动滚；空态 / 错误重试；归档卡复用评论区并走 detail；**真实回归**：`task_mya7ajja77b6a9` 夹具（评论在 round 1 / status review，任务 running 第 2 轮）经 `getTaskDetail → normalizeTaskDetail` 后评论区显示 2 条评论与 1 条指挥官回复，不是空态。 |
| `attention.mjs` | jsdom 加载真实 `lib/window.js`（`role=bubble`）+ 多卡平铺：审批完整原因/工具/命令、黄色主题、提问完整题干/单选自动跳题/多选/末题提交、派发取消、B 卡头/图标/命令标签/标题换行、无展开/card、悬停不灭卡、有卡 hover 输入/提交/离开只收输入、6px 紧间距、卡/输入同宽、1–3 卡不压扁/紧凑、每题自由输入/草稿、打开会话/失败提示、m/n+三色点、末题无跳过、派发目标/候选/自定义入口、超时自动移除、会话下拉 | 52 |
| `approval-reject.mjs` | 审批拒绝一次点击只发一次 POST 并收卡（平铺）；无「确认允许/确认拒绝」 | 5 |
| `peek-actions.mjs` | 审批允许/提问选项+提交/派发采用都能在 336×124 peek 直接完成，全程不展开 card；多卡通过 set_bubble_stack 自适应高度 | 12 |
| `expired-click.mjs` | staleAt 过期后按钮仍可点；Host 404 显示明确「请求已过期」且不静默收卡 | 4 |
| `open-session-main.mjs` | 主窗口 bundle：SSE `?client=main`、`native.open-session` → `uiWorkspace.openSession` → ack switched；uiWorkspace 缺失 / 同步抛错 → ack failed；脏帧/重复 requestId 不重复执行 | 10 |
| `workspace-mention.mjs` | 指挥官 `@` 工作区与看板任务：bundle 经 `ctx.inject` 晚解析 `inputTriggers` 且不进入 boot inject、注册工作区与任务两个 `@` 来源；普通会话零候选；指挥官会话工作区只列 `allowed=true`、名称+路径、去重名 id8，任务只列活跃看板任务（不含回收站）、标题+id、按标题/id 过滤；选中分别返回 `@name ` 与「标题 taskId 」纯文本 | 26 |
| `injection-titles.mjs` | 注入消息预览标题桥：真实 bundle 注册 session-scoped 隐形座位；`useChat` 快照只把 `source.previewTitle` 写到指挥官 turn-trigger 卡片；非指挥官来源不动；聊天重渲染后自动补写；卡片晚出现时首帧同步补写（不排 rAF）；**改标题保留 React 文本节点；标题映射不变的流式快照不重写属性、不重扫全页；无关聊天文本变化（60 批）不写标题属性**；座位卸载后停止 | 16 |
| `window-ball.mjs` | 原生球窗口（role=ball）：running=3 时 F Canvas 存在、review 不显示球角标、`ui.orbActivity=off` 卸载 Canvas、`commander.config` 推送后设置即时生效 | 7 |
| `run-harness.mjs` | 依次跑上面全部脚本并汇总退出码 | — |

实测（2026-11-26，气泡活动 + 依赖连线箭头）：`52/52 checks passed`、`197/197 checks passed`、`6/6 checks passed`。

实测（2026-12-03，五列看板 + queued 并入运行中）：`interact.mjs 228/228`、`counts.mjs 34/34`、`board-panel.mjs 48/48`。

实测（2026-12-06，卡片移动动效）：`board-motion.mjs 28/28`，全量 harness PASS。

实测（2026-12-03，卡片悬停图标 + 运行时长/步数）：`interact.mjs 230/230`。

实测（2026-12-03，任务详情 goal + 审计 timeline）：`interact.mjs 239/239`，全量 harness PASS。

实测（2026-12-06，任务明细改为居中双列 modal）：`interact.mjs 245/245`、`board-panel.mjs 53/53`，全量 harness PASS。任务明细断言已切到 `.dshc-dm`（轮次 chip / 角色 icon / 整卡展开 / 当前轮左列 / 材料预览）。

实测（2026-12-07，关系图整组高亮 + 统一虚线外框）：`interact.mjs 250/250`，全量 harness PASS（612 checks 合计）。

实测（2026-12-07，方案 A「关系轨」仅高亮时显示）：`interact.mjs 252/252`，全量 harness PASS（614 checks 合计，17 个脚本）。

实测（2026-12-07，任务「需求」字段与同需求关系）：`interact.mjs 259/259`，全量 harness PASS（621 checks 合计，18 个脚本；含 settings-v4）。

实测（2026-12-07，指挥官 `@` 工作区快捷方式）：`workspace-mention.mjs 18/18`，全量 harness PASS（639 checks 合计，19 个脚本）。同轮把 `peek-actions.mjs` 的审批等待从「任意 peek」收紧为「审批 peek」：审批数据是独立 fetch，晚于 dispatch 快照到达，原先的断言会偶发读到 dispatch 行（jsdom/fetch 时序，不是产品回归）。

实测（2026-12-07，任务卡隐藏能力降级、只显示数量）：`board-panel.mjs 56/56`，全量 harness PASS（642 checks 合计，19 个脚本）。

实测（2026-12-11，依赖门禁行内切换）：`board-dependency-gate.mjs 43/43`；`settings-v4.mjs 47/47`（指挥官模块新增依赖默认档位，保存 `board.dependencyDefaultMode=report` 并回显）；`board-edge-label.mjs 18/18`；全量 harness 27 脚本 PASS。真实看板截图见 `tests/artifacts/dependency-gate-inline/`。
实测（2026-12-10，运行中卡片实时活动第 2/3/4 轮：折叠/点击/Esc/时间冻结/入场动画/reduced-motion + description 优先与混排 + icon-only 状态与 6px 间距）：`board-activity-shot.mjs` 38 项断言通过，截图见 `tests/artifacts/board-activity/`。实测（2026-12-11，已完成 tool 仍转圈回归）：展开列表已完成行断言勾、不得转圈，running→done 的 `task.updated` 后 icon 立即切换且耗时冻结；全量 harness 27 脚本 PASS。实测（2026-12-10，连线档位标签）：`board-edge-label.mjs 18/18`，全量 harness PASS。实测（2026-12-10，列内排序改为「进入当前状态的时间」）：`board-motion.mjs 28/28`（fixture 改用 `statusEnteredAt` 驱动同列重排），全量 harness 24 脚本 828 checks PASS。实测（2026-12-10，人用依赖编辑器 + 关明细收浮层）：`board-dependency-gate.mjs 59/59`，全量 harness 24 脚本 784 checks PASS；同轮把 `message-images.mjs` 的两条异步断言从立即读取改为有界等待（全量复跑偶发时序，不是产品回归）。实测（2026-12-09，看板关键词筛选 + 整列隐藏）：`board-keyword-hide.mjs 54/54`（0.3.14 起整列隐藏；0.3.13 的 `board-keyword-collapse.mjs` 已改名）。实测（2026-12-09，继续派发输入稳定性）：`board-drawer-input.mjs 14/14`；实测（2026-12-09，依赖两档）：`board-dependency-gate.mjs 31/31`，全量 harness PASS。

实测（2026-12-10，卡片密度单卡覆盖）：`board-density.mjs 42/42`（单卡折叠/展开、顶部保持全局高亮、全局重置、覆盖持久化、主/侧栏同步），全量 harness 27 脚本 PASS。

实测（2026-12-11，工作区筛选多选）：`board-panel.mjs 110/110`、`board-keyword-hide.mjs 58/58`、`board-density.mjs 43/43`，全量 harness 27 脚本 PASS。覆盖 checkbox 多选 / 并集摘要与 hover 名单 / 与优先级和关键词 AND / ↑↓+空格+Esc / 卡片工作区「替换为单个」/ 清空筛选 / 已隐藏列旁路状态；主面板（client bundle）与 panel（window bundle）分别验证。

### 任务卡 C「进度徽章」（2026-12-21）

`board-work-timeline.mjs`：真实 `lib/client.js` + jsdom，33 checks。验证状态白名单（仅 running / blocked；queued / review / done / draft / proposed 即使带旧 `workTimeline` 也不渲染）、闭合徽章 75% / 3/4 / 当前阶段、点击浮层（计划标题、四色图例、4 阶段、当前 note、列容器之外）、Esc / 点外 / 关闭按钮与焦点归还、`task.updated` 下 running→review 立刻移除徽章与浮层、全 pending 0% 省略 / active 0% 显示、紧凑密度省略、CSS 容器查询（200px / 166px 内容宽）与语义令牌。输出到 `tests/artifacts/board-work-timeline/`（`result.json`、`board.html`、`open.html`、`responsive.html`）。

`board-work-timeline-responsive.mjs`：接续上面的 `responsive.html`，用无头 Chrome CDP 做真实布局测量，82 checks。场景含列宽 180（卡片 162，实际最窄）、182（164）、214（196）、270（252）与 2000 宽视口（卡 368），暗/亮各一套；断言徽章占满卡片内容宽、进度条永不 `display:none`、最窄 162 卡仍 >=40px（实测 51.7）、top 行贴右无空白、间距统一、0/20/75/100% 四档百分比右缘 spread=0、宽卡 bar 193.3px 且随卡片增宽、品牌字在窄卡隐藏但图标保留、浮层大进度条仍铺满 334px 内容宽。输出 `responsive-result.json`、9 张 `responsive-*.png` 与 `responsive-open-dark.png`。需要本机 Chrome；无 Chrome 时脚本明确 SKIP。

## 前置

1. 先构建产物（`lib/client.js` + `lib/window.js`，gitignored，由 build 流程维护）：

   ```bash
   pnpm --filter dsh-commander build
   ```

   `typecheck`/`node --test tests/client/*.test.ts` 不需要这一步。

2. Node ≥ 22。

3. harness 运行需要 `react`、`react-dom`（SSR 用 `react-dom/server`）与 `jsdom`。它们**不是**插件的 devDependencies：client bundle 保持零运行时依赖，运行时 React 由 DSH 浏览器模块表提供。两种提供方式：

   **A. 临时目录（推荐，不污染仓库/package.json）**

   ```bash
   mkdir -p /tmp/dshc-harness-modules
   npm install --prefix /tmp/dshc-harness-modules --no-audit --no-fund \
     --cache /tmp/dshc-npm-cache \
     --registry=https://mirrors.cloud.tencent.com/npm/ react@19 react-dom@19 jsdom

   DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
     node packages/dsh-commander/tests/client/harness/run-harness.mjs
   ```

   > 若本机 `~/.npm` 含 root-owned 文件导致 `npm` 报 `EPERM`（tester 复跑时遇到），加 `--cache /tmp/dshc-npm-cache` 即可绕过。

   **B. 若 devops 后续把 `react`/`react-dom`/`jsdom` 加入包 devDependencies**，直接：

   ```bash
   node packages/dsh-commander/tests/client/harness/run-harness.mjs
   ```

   也可只跑单个脚本：`node .../harness/smoke.mjs [lib/client.js 路径]`、`node .../harness/interact.mjs [lib/client.js 路径]`（默认 `../../../lib/client.js`）、`node .../harness/bubble.mjs`（固定 `lib/window.js`）。

## 输出摘要示例

```text
== smoke.mjs (client=…/lib/client.js)
PASS loader called
PASS module id — dsh-commander
… 
52/52 checks passed

== interact.mjs (client=…/lib/client.js)
PASS bundle registers module
PASS ball rendered
PASS click opens panel
PASS click send posts text — ["你好指挥官"]
PASS Enter sends message — ["你好指挥官","Enter 发送"]
PASS Escape closes panel
PASS settings renders four groups — 4
…
195/195 checks passed

== bubble.mjs
PASS bubble page loads and shows snapshot activity — 查看当前目录
…
6/6 checks passed

[harness] PASS (smoke + interact + bubble)
```

## 边界（写进验收证据时必须带）

- 这些 harness **不替代 live Desktop 走查**：jsdom 无真实布局/主题样式计算，仍需要 M0-1 的 live 截图、明暗主题与「无 slot entry crashed」的 console 证据。
- 它们**不在** `package.json` 的 `test` 脚本里：需要可选依赖与已构建产物，避免让 `pnpm --filter dsh-commander test` 依赖网络安装的 react。
- jsdom 环境有两个已知坑，脚本内已处理：`react-dom` 必须在 jsdom globals 之后加载（否则 input 事件走 legacy `attachEvent` 路径）；`attachEvent`/`detachEvent` 需 stub（React 19 legacy polyfill）。
- 假 store 只验证组件装配与交互，不验证 Host 语义；Host/SSE 契约由 backend 单测与 tester e2e 覆盖。

实测（2026-12-14，筛选后依赖连线同步）：`board-filter-edges.mjs 15/15`；`board-edge-label 18/18`、`board-keyword-hide 58/58`、`board-dependency-gate 43/43` 回归通过。

实测（2026-12-14，第 2 轮：列内滚动/多维筛选依赖连线）：`board-filter-scroll.mjs 42/42`；`board-filter-edges 15/15`、`board-edge-label 18/18`、`board-keyword-hide 58/58`、`board-dependency-gate 43/43` 回归通过；真实浏览器无头 Chrome 探针 `tools/dev/board-filter-scroll-probe.mjs` 15/15（列内真实滚动 + 筛选 6/6 + 截图）。

### 任务卡计时胶囊按占位长度预设固定宽 + 数字左靠（v0.5.44）

`board-duration-width.mjs`：真实 `lib/client.js` + jsdom 生成静态看板，再由无头 Chrome 做真实布局测量。
20 张 running 样本卡覆盖 `0:01/0:02`、`0:09→0:10`、`9:59→10:00`、`30:31/30:32`、`59:59→1:00:00`、
`1:06:49`、`1:11:11`、`8:48:48`、`9:59:59→10:00:00`、`11:11:11`、`88:48:48`、`99:59:59→100:00:00`、`999:59:59`；
矩阵为 detailed/compact × light/dark × (1440/1024 自然宽 + 1440 强制 252/220/196/164)。
v0.5.44 断言：数字 `transform` 为 none、font-size 10.5px / 字重 500 / 字距 normal / font-stretch 100%；
占位 `data-duration-placeholder` = 当前文本数字→4 且等长，CSS `::before content:attr(...)` 隐藏撑宽；
同占位长度内 width/right 恒定（1440 实测 44.95/51.80/62.03/68.89/75.73px 五档，跨档增长），
首字左缘固定在图标右侧 17px；相邻胶囊宽度不变、不重叠/不挤压；按实测容器宽度模拟 flex-wrap
最小必要换行并与实际行分组一致；额外注入 `font-variant-numeric:normal/font-feature-settings:normal`
模拟比例字体回退，要求同档 width/right 仍恒定（v0.5.43 旧 bundle 在该场景会出现右缘 1–11px 抖动）。
当前生产 bundle 的 compact 按既有设计不渲染指标带时，退化为 20 卡/无溢出检查；若 compact
复用指标行，则同一套几何断言同样适用。detailed/compact 分别由同一 bundle
按初始 localStorage 偏好渲染。默认产物 `tests/artifacts/board-duration-width/{result.json,shots/}`；
可用 `DSH_COMMANDER_DURATION_OUT` 指向验证目录重跑 before/after。完整全量 harness 纳入本脚本。

### 看板视图切换移入筛选行最右侧（v0.5.42）

`board-view-tabs.mjs`：真实 `lib/client.js` + jsdom 做结构/行为断言，再由无头 Chrome 对同一生产
构建导出的静态页做真实布局测量。jsdom 覆盖：无顶部独立 header 行、视图切换位于筛选行
`filter-tail` 最后一项、计数与 `aria-selected`/`data-active`、点击切换回收站并渲染归档列表、
切回后焦点仍在同一个 tab DOM 节点、回收站自身搜索/状态筛选、切回后关键词筛选与全局密度
保持、筛选展开收起、密度切换仍可用、focus-visible 样式存在。Chrome 覆盖：1440/1024/900/800/
720/640/560/480/420/360/320 宽 × 明暗 × detailed/compact × 筛选展开/激活 × 回收站，共 452
条断言：无横向溢出、控件零重叠、不裁剪、视图切换右缘贴齐筛选行右侧 20px 内边距、24px 行高
不变、≥560 单行且内容起点 y=41（旧版 94，省 53px）、≤480 尾组整组换第二行（filters 73px）。
before 对照：同一脚本加 `DSH_COMMANDER_VIEW_TABS_BEFORE=1` 只记录旧构建几何（不跑 after 断言）。
产物默认 `tests/artifacts/board-view-tabs/{result.json,shots/,*.html}`；用
`DSH_COMMANDER_VIEW_TABS_OUT` 指向验证目录。完整全量 harness 纳入本脚本。

### 任务卡详细 / 紧凑统一（v0.5.45）

`board-density-unified.mjs`：真实 `lib/client.js` + jsdom 生成 detailed / compact / 单卡 override 三份生产快照，
再由无头 Chrome 量真实几何。断言：紧凑共享 顶行 + 标题 + 指标胶囊行、其余正文不渲染；1440 详细 198–325 /
紧凑 101–144，1024 详细 196–374 / 紧凑 119–167（≤208 时 chip 19px、按钮所在行 20px → +1px）；
v0.5.53 起按钮在 `.dshc-card-metrics` 末尾、紧跟最后一个 chip：1440 全部同排 3px 居中 / 放不下时随
flex-wrap 落到下一行左缘，26×26，detailed⇄compact 逐卡 bbox 相同（Δ=0）；顶行 flags 右缘 13px
（与无按钮基线一致）；同一 override 快照证明单卡切换到紧凑后按钮 bbox 不动、卡片高度 301→144；
1440/1024 × 明暗 × 164/208/252 强制宽：
无横向溢出 / 无子元素越界 / 无胶囊重叠 / 无 flag-anchor 重叠；容器 padding 12 / gap 6 / radius 10 /
标题 15/20（≤208 → 14/19）/ chip 22 在 detailed 与 compact 完全相同。30/30 checks。
默认产物 `tests/artifacts/board-density-unified/{result.json,shots/,fixture-*.html}`；
可用 `DSH_COMMANDER_DENSITY_OUT` 指向验证目录重跑；无 Chrome 时 SKIP。

### 任务卡标题自然换行（v0.5.52）

`board-title-wrap.mjs`：真实 `lib/client.js` + jsdom 生成 detailed / compact 静态页，再由无头 Chrome 量真实行盒。
夹具 8 张卡覆盖五列 / 六种状态：用户截图同款 Research review 卡「调研 dsh-commander 跨实例的 Agent 协议与架构」
（轮次面板 + 结论关键词 + 4/4 验收）、超长标题（>60 字，验证两行 clamp + 省略号）、短标题（单行）、
中等标题（自然折行）。断言：`text-wrap` 计算结果为 `wrap`（不是 `balance`/`pretty`），样式表无
`text-wrap: balance|pretty` 规则；目标标题在 1440 下首行 186.52 / 196.41px（95%）且比第二行长，
1920 宽屏下首行 281.59 / 292.41px（96%），不再与第二行近似等长；长标题仍只显示 2 行 + 省略号；
短标题仍单行；`-webkit-line-clamp: 2` + `overflow: hidden` + `overflow-wrap: anywhere` 保留；标题
不压右侧密度按钮、不横向溢出、不越出卡片；轮次面板 / chip 行 / 指标带 / 页脚几何与改前一致；
detailed/compact 共用同一标题样式；1024 与强制 164/208/252 窄卡无溢出。1440/1920/1024 × 明暗、
`DSH_COMMANDER_TITLE_WRAP_BEFORE=1` 时用旧 bundle 记录 balance 基线（3 checks）。
默认产物 `tests/artifacts/board-title-wrap/{result-before.json,result-after.json,shots/,fixture-*.html}`；
可用 `DSH_COMMANDER_TITLE_WRAP_OUT` 指向验证目录、`DSH_COMMANDER_TITLE_WRAP_SHOTS=0` 关闭截图。
完整全量 harness 纳入本脚本；无 Chrome 时 SKIP。

### 任务卡密度切换按钮移至指标行末 chip 之后（v0.5.53）

`board-density-toggle-chip.mjs`：真实 `lib/client.js` + jsdom 做结构与交互，再由无头 Chrome 量真实布局。
夹具 7 张卡覆盖 5 列 / 6 状态与 1–7 枚指标 chip，含用户截图同款 review 卡「设计任务卡评论区的历史评论展示界面」
（四枚 chip `42% / 11 / P2 / 10/10`）。jsdom：每张卡唯一密度按钮在 `.dshc-card-metrics` 内、是最后一个子元素、
前一个兄弟节点是最后一个 `.dshc-card-metric` chip；标题行不再有按钮；点击切换详细⇄紧凑、同一 DOM 节点、
焦点保留、不打开明细、`aria-expanded` / `aria-label` / `data-target-density` 翻转；紧凑仍保留指标行 + 按钮。
Chrome：1440/1024/明暗/强制 164·208·252：按钮 26×26、圆角 6、14px 双箭头、1px 透明边框、透明底；
同排时距末 chip 3px 且垂直居中，放不下时随 chip 行 flex-wrap 落到下一行左缘；无 chip/toggle 重叠、无横向溢出、
无子元素越界；指标行高度 = chips-only 行高（±3px 负外边距不撑高，≤208 窄卡 +1px）；detailed⇄compact 逐卡
chip 数/换行模式/间距一致；hover 前 opacity 0 / pointer-events none，鼠标移入卡片后 opacity 1 且 bbox 不变，
移出恢复。32/32 checks（jsdom 11 + Chrome 21）。
默认产物 `tests/artifacts/board-density-toggle-chip/{result-after.json,shots/,fixture-*.html}`；
`DSH_COMMANDER_TOGGLE_BEFORE=1` + 旧 bundle 可采集 before 几何与截图（`result-before.json`）；
`DSH_COMMANDER_TOGGLE_OUT` 指定输出目录、`DSH_COMMANDER_TOGGLE_SHOTS=0` 关闭截图；无 Chrome 时 SKIP。

### 任务卡元信息 chip 悬停浮窗（7 类，2026-12-31）

`board-metric-tooltip.mjs`：真实 `lib/client.js` + jsdom + 无头 Chrome。7 类可悬停 chip
（duration/steps/tokens/context/agents/capability/priority；verdict 不做悬停）：
真实证据数值（主会话 38,192,989；子会话 2,992,513 / 3,929,184 / 9,096,261；合计 54,210,947；
24 个真实能力名称 + Qwen 8 个 teammate 任务）与旧 Host/旧任务/未知类型降级夹具。
jsdom：7 类内容（zh/en、M/B 与精确 aria、能力排序/来源/类型图标语义、agents 排序/任务选择/+N/已认领未运行/
diagnostic、旧 Host 只显示聚合/计数）；hover 350ms、focus 0ms、离开 120ms、热切换 80ms、鼠标移入浮窗保持；
单浮窗；Esc 关闭并保留焦点；`aria-describedby` 仅打开时设置；role=tooltip 只读、无 aria-live、
不抢焦点；下方 gap 8 / 翻转上方 / 水平夹取 / 箭头 x；resize/scroll(capture) 重定位、出视口/DOM 移除关闭；
键盘 ↓↑/PageDown/PageUp 滚动并 preventDefault；running 时长每秒刷新；SSE 原地更新；触屏不模拟 hover。
Chrome：实测紧凑 288 / 列表 336、圆角 12、z-index 35、列表 max-height 与可滚动、浅色/深色主题 token
（背景+文字对比）、完整截图；无 Chrome 时 SKIP 几何与截图，jsdom 部分仍运行。
产物默认 `tests/artifacts/board-metric-tooltip/{result.json,fixtures/,shots/}`（20 张截图：zh 7 类 + agents-many +
capability-unknown/names + English + light + overview）；可用 `DSH_COMMANDER_METRIC_TIP_PORT` 改 CDP 端口。
同步更新：`board-round-tokens.mjs`（M/B + aria 精确原值 + 无 title）、`board-session-members.mjs`（新 agents
aria 摘要）、`board-duration-width.mjs`（aria 替代 title 对照）、`board-unified-card.mjs` / `board-panel.mjs`
（能力 aria 摘要）、`run-harness.mjs` 列表。
