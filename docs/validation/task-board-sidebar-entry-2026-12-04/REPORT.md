# better-sidebar 快捷入口「任务看板」卡片（仅指挥官会话）· 实现与验证报告

> **修订（2026-12-04，v0.2.35）**：v0.2.34 的「点击卡片 → `layout.selectPanel('commander-board')` + 关闭临时页签」实现有严重回归（主区域被切走且无返回入口），已在 v0.2.35 改为**在右侧栏页签内直接渲染 BoardPage**，不再触碰主区域。修复说明见 [`../board-card-sidebar-fix-2026-12-04/REPORT.md`](../board-card-sidebar-fix-2026-12-04/REPORT.md)。

> 日期：2026-12-04（Asia/Shanghai）
> 结论：**可行，已实现**。typecheck / 789 单测 / client 构建 / 全量 client harness 全绿；随 v0.2.34 发布并安装到 Desktop profile（安装记录见 `docs/validation/release-v0.2.34-2026-12-04/`）。
> 发布线：v0.2.33 → v0.2.34；验证在干净 worktree `/tmp/dshc-release-v0.2.34`（从 tag `v0.2.33` 切出）完成。

## 1. 需求对照

| 用户原话 | 实现 |
|---|---|
| 在 better sidebar 快捷入口区出现一个「任务看板」的 tab | better-sidebar 开始页网格新增「任务看板」卡片（图标 + 标题 + 一行描述），点击打开看板。 |
| 仅当前 session 是 commander 会话时出现 | 只有「右侧栏当前会话 == commander 绑定会话」时才注册卡片描述符；切走即注销，卡片从网格消失。 |
| 点击后就是打开任务看板 | 点击走宿主原生页签，代理页挂载后执行 `layout.selectPanel('commander-board')`，复用现有 `BoardPage` 主面板；随后关闭这次点击产生的临时右侧栏页签。 |
| 不改宿主、不动其它插件、不安装/不重启 | 只改 `dsh-commander` 自身；通过 better-sidebar 公开服务 `ctx.betterSidebar.registerTab` 接入；未写 live profile、未重启。 |

## 2. 扩展点调查（结论与源码依据）

### 2.1 快捷入口网格就是 better-sidebar 开始页的 guide 卡片

- 已安装版本：`dsh-better-sidebar@0.32.1`（`~/.dsh/profiles/desktop/node_modules/dsh-better-sidebar/package.json`）。
- 开始页由插件接管：`src/client/native/guide.tsx` 的 `GuideGrid` 绘制两列卡片网格；卡片数据来自宿主注册表
  `sidebarRightTabs.guide()`（`src/client/native/guide-catalog.ts`）。
- 每个非 `hidden` 的描述符都会自动生成一条 guide 卡片：
  `src/client/native/index.ts:502-516`（`guide: [{ id, order, title, description?, icon? }]`）。
  这正是截图里「文件 / 新建终端 / 轮次轨迹 / 任务甘特图 / …」的来源。
- 公开 API：`ctx.betterSidebar.registerTab(descriptor)`，见 `src/client/service.ts:767`；
  描述符含 `id / title / description / icon / order / single / component`（`service.ts:307` 的 `component`）。
- 卡片点击固定走 `openTab(kind, { replaceTab: true })` 再 `close()` 导引页签：
  `src/client/native/guide.tsx:386-389`。没有“点击只切主面板”的钩子，所以需要一个临时代理页。

### 2.2 没有 per-session 显隐钩子（关键限制）

- better-sidebar 的网格只按 `tabsEnabled` 过滤：`src/client/native/guide.tsx:380-381`
  （`entry.descriptorId === undefined || prefs.tabsEnabled[entry.descriptorId] !== false`）。
- `TabDescriptor.available` 只控制“+”菜单的禁用态，不控制 guide 卡片；`guideHidden` 是全局偏好，
  且对 better-sidebar 自己的描述符会被显式忽略（`guide.tsx:215-221`）。
- 宿主侧 guide entry 类型也没有会话条件：`SidebarRightGuideEntry` 只有
  `commandId / id / order / title / description? / icon?`
  （`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-sidebar-right/src/client/tab-registry.ts:61-83`），
  `SidebarRightTabDefinition.guide` 亦然（同文件 `:137-138`）。

**因此“只对 commander 会话显示”只能通过动态注册/注销描述符实现**：注册即出现卡片，
注销即从网格消失。这是当前公开 API 下唯一不改宿主的路径。

### 2.3 当前会话 / 右侧栏会话的来源

- better-sidebar 的活动会话：`Sidebar.tsx:218` `store.setSession(current)`；`current` 来自
  `sidebarRight.mounted`（`src/client/native/surface.ts:101-118`，宿主 0.1.7+ 的“屏上会话”）。
  服务快照 `ctx.betterSidebar.getSnapshot().sessionId` 就是它，且 `subscribeState` 会在会话切换时通知。
- commander 侧会话：`snapshot.binding.sessionId`。
  Host 侧快照组装：`src/host/api/routes/handlers.ts:31`（`binding: deps.binding.view()`）；
  Client 类型：`src/client/types.ts` 的 `CommanderBinding`。
  这与 Host 判定指挥官会话的权威来源一致：`src/host/index.ts:327`
  （`sessionId === stores.config.get().commander.sessionId`），工具门禁
  `src/host/tools/index.ts:1680-1683` 的 `commanderOnly` 用的也是它。

## 3. 实现

### 3.1 改动文件

| 文件 | 作用 |
|---|---|
| `packages/dsh-commander/src/client/board-card.ts` | 纯逻辑：会话判定、动态注册/注销、`ctx.inject(['betterSidebar'])` 可选依赖接入、点击动作 `openBoardFromCard`。无 JSX，可被 `node --test` 直接加载。 |
| `packages/dsh-commander/src/client/BoardCardEntry.tsx` | 卡片描述符与代理页组件：标题/描述走 i18n，图标复用 `BoardNavIcon`；挂载后切看板并关掉临时页签。 |
| `packages/dsh-commander/src/client/index.tsx` | 在 `openBoard` 可用时 `ctx.effect(() => installBoardCard(...))`，并输出 `boardCard` 诊断字段。 |
| `packages/dsh-commander/src/client/locales.ts` | 新增 `sidebar.board.title/description/opening` 中英文案。 |
| `packages/dsh-commander/tests/client/board-card.test.ts` | 11 条契约测试。 |

### 3.2 注册/注销逻辑

```ts
// 仅当 右侧栏当前会话 === snapshot.binding.sessionId 时：
registration = service.registerTab(descriptor)
// 任一侧变化后不再相等时：
registration()  // 注销描述符 → 原生类型 + guide 卡片一起消失
```

- 用 `ctx.inject(['betterSidebar'], …)` 而不是静态 `inject`：better-sidebar 是可选依赖，
  未安装时 commander 必须照常启动。
- 服务 `registerTab`/`subscribeState`/`getSnapshot` 全部 try/catch；注册失败只写诊断，不影响其它入口。
- 描述符 `order: 60`（排在内置入口之后）、`single: true`（重复点击聚焦已有页签）、`id: 'commander-board'`
  （与 commander 的 `main` keyed 面板 key 同名，语义一致）。

### 3.3 点击行为（v0.2.34 历史实现，v0.2.35 已修正）

卡片点击 → 宿主打开页签 → 代理页 `useEffect`：

1. `layout.selectPanel('commander-board')`：切到 commander 的 `main` 看板面板（复用 `BoardPage`）；
2. `ctx.sidebarRight.close(tab.id)`：关掉这次产生的临时右侧栏页签，避免留空壳；
   控制器缺席/抛错则保留一行静态提示，不影响主区域已打开看板。

## 4. 限制与取舍（必须知道）

1. **切换会话可能有一帧延迟**：better-sidebar 的 `store.setSession(current)` 在 React effect 里执行，
   卡片注册状态跟随它，会话切换的同一帧可能还按旧会话判断。
2. **非指挥官会话里该页签类型被注销**：better-sidebar 的「+」菜单和「Side card」设置里的这一项
   也会随之消失/出现；这是没有 per-session 卡片 API 的直接后果，不是额外 bug。
3. **设置页可全局禁用**：用户在 better-sidebar 设置里关掉本卡后，`tabsEnabled[id]=false` 会持续生效。
4. **依赖宿主的 `sidebarRight.close`**：极少数没有该控制器的部署上，临时页签会留下静态占位。
5. **未在 live GUI 截图验证**：约束要求不安装、不重启；仓库产物已构建，等待用户安装/重启后可实测。

## 5. 验证

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS（exit 0） |
| 全量单测 | `pnpm --filter dsh-commander test` | **789 / 789 PASS**（复跑确认；期间有一次 `session-prewarm.test.ts` 的时序断言 `endedAt records the end of the run` 偶发失败，单跑 15/15、整体复跑全绿，与本改动无关） |
| Client 构建 | `pnpm --filter dsh-commander build:client` | PASS，`lib/client.js` 595,879 bytes，SHA-256 `0a848e5eef99d6987c72e8e0ebf4ac0ffb3dbcc73a23a828c63f07f82d4e7ac7` |
| Client harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **PASS**：smoke 53/53、interact 245/245、bubble 6/6、counts 34/34、board-panel 48/48、attention 64/64、open-session-main 10/10、window-ball 7/7 等 15 个脚本全绿 |

新增单测覆盖：

- `isCommanderSessionOnScreen` 真值表；
- 绑定会话上屏时只注册一次、重复通知不重复注册；
- 切到非指挥官会话立即注销、切回重新注册；
- 未绑定不注册、绑定到当前会话后出现、绑定换走注销；
- disposer 注销并断开两路订阅；
- `ctx.inject` 等 `betterSidebar` 就绪后安装、释放时撤销；
- 无 `ctx.inject` / `inject` 抛错时安全退化；
- 点击动作先切看板再关临时页签，控制器缺席/抛错不抛；
- 中英文字典三条文案齐全。

## 6. 后续（用户执行）

1. 需要把改动装进 live 才生效（安装是快照式，`build` 后仍需重装；只重启不生效）。
2. 按仓库规范，安装/重启由用户决定时机；本报告不包含自动重启。
3. 安装后实测路径：打开指挥官会话 → 右侧栏开始页出现「任务看板」卡片 → 点击 → 主区域打开看板；
   切到普通工作会话 → 卡片消失。
