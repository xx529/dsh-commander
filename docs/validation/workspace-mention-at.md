# 指挥官会话 `@` 工作区快捷方式 · 实现与验证

- 日期：2026-12-07
- 范围：**仅 dsh-commander Client 半**（未改 Host / HTTP 路由 / 存储 / SSE）
- 包版本：`dsh-commander` 0.3.4
- 运行 DSH：0.2.2-rc.3（Desktop，`/Applications/DeepSeek Harness.app`）
- 仓库 HEAD：`ebeb238` + 本轮工作树改动
- 产物：`lib/client.js` sha256 `4704f2351f9935ffc0eeb275b541d03825bb2d7de838bcc005b128cd7e8fee20`（853,879 B）

## 1. 行为

在**当前会话是指挥官绑定会话**时，于输入框键入 `@`（词首 / 空白后 / 标点后）：

1. 打开 DSH 官方输入触发菜单，最上方是「指挥官工作区」组；
2. 组内列出快照中 `allowed === true` 的工作区，行内显示名称与完整路径；
3. `↑/↓` 移动、`Enter` 确认、`Esc` 关闭、鼠标点选，均由 DSH 触发管线处理；
4. 选中后把 `@工作区名 ` 纯文本写回输入框（保留原有文本，光标落在尾部空格后）；
5. 重名工作区写 `@工作区名(id前8位) `，避免解析歧义；
6. 普通会话（当前会话不是绑定指挥官会话）该来源返回空候选，原生 `@文件` / `@会话` 菜单保持原样；
7. 没有已启用工作区时显示说明行「没有已启用的工作区 / 在「设置 → 指挥官 → 工作区」里启用后可用」，快照未到时显示「正在加载工作区…」。

不产生结构化 payload：插入的只是文本，指挥官直接按 `@名称` / `@名称(id8)` 解析。

## 2. 实现位置

| 文件 | 说明 |
|---|---|
| `packages/dsh-commander/src/client/workspace-mention.ts` | 候选投影、重名/空态处理、`@` 来源工厂、晚注入安装 |
| `packages/dsh-commander/src/client/index.tsx` | apply 中安装来源，`ctx.inject(['inputTriggers'], …)` |
| `packages/dsh-commander/src/client/types.ts` | 本地声明 input-trigger 最小契约（避免跨插件运行时 import） |
| `packages/dsh-commander/src/client/locales.ts` | `at.*` 中英文案 |
| `packages/dsh-commander/tests/client/workspace-mention.test.ts` | 12 条单测 |
| `packages/dsh-commander/tests/client/harness/workspace-mention.mjs` | 18 条构建产物 harness |
| `packages/dsh-commander/tests/client/harness/peek-actions.mjs` | 仅修等待条件（见 §5） |

接入方式：DSH 已有一个 `/` + `@` 的共享输入触发服务 `ctx.inputTriggers`。本插件向它注册**额外一个** `@` 来源：

```ts
{
  trigger: '@',
  name: 'commander-workspace',
  order: -10,
  showGroupTitle: false,
  candidates(session) { /* 仅 binding.sessionId === session.sessionId 时有行 */ },
  onPick({ candidate }) { return { text: `${candidate.value} ` } },
}
```

- `inputTriggers` 是**晚激活软依赖**：通过 `ctx.inject(['inputTriggers'], …)` 解析，不写进 `package.json dsh.client.inject` / bundle `inject`，因此不需要 boot 变更（客户端单文件改动）。
- 候选数据来自已运行的 client store 快照（`/commander/state` + SSE 的 `workspaces`），过滤 `allowed === true`，不新增 Host 接口、不读宿主工作区数据文件。
- `onPick` 返回 `{ text }`，走 DSH 触发管线的 plain-text reference 路径：只替换 `@query` 的 span，不动前后文本；光标由编辑器放在插入内容之后。

## 3. 与原生 `@` 的关系

| 关注点 | 处理 |
|---|---|
| 原生 `@文件` / `@会话` | 保留：原生来源 `name='reference'`，本来源 `name='commander-workspace'`，同一触发字符下不冲突；两者同菜单分组显示 |
| 优先级 | 本组 `order=-10`，排在原生「文件 / 会话」组之前；原生组仍可键盘下移选择，鼠标可直接点 |
| 普通会话 | `candidates()` 返回 `[]`，原生菜单行为不变 |
| 触发边界 | 由 DSH `detectTrigger` 处理（行首、空白后、标点后；词中不触发），本插件不拦截键盘 |
| 中文输入法 | 触发来自草稿文本变化，不是 keydown；组合输入期间 DSH keymap 有 IME guard；手测用 composition 提交 `@` 可正常打开 |
| 粘贴 | 多字符插入后由同一 `detectTrigger` 判断；`foo@bar` 这类词中 `@` 不触发 |
| 空列表 | 返回一条说明候选，菜单不会因本组为空而自动关闭；不会写成消息内容 |

## 4. 验证结果（2026-12-07）

| 项目 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS |
| 全量测试 | `pnpm --filter dsh-commander test` | **868/868 PASS**（新增 12 条） |
| 构建 | `pnpm --filter dsh-commander build` / `build:client` | PASS（host + client + window；client 853,879 B） |
| 产物包裹校验 | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，9 项检查全过 |
| Client harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | **639/639 PASS，19 个脚本**；新增 `workspace-mention.mjs 18/18` |

说明：`board-motion.mjs` / `dispatch-timeout.mjs` 不打印「N/N checks passed」汇总行，但 639 条 `PASS` = 621（上一轮基线）+ 18（本轮新增），0 条 `FAIL`。

## 5. 手测（隔离实例，未碰 live）

环境：一次性 `DSH_HOME=/tmp/dshc-at/home`、`DSH_AGENTS_HOME=/tmp/dshc-at/agents`、profile `atprobe`；用 `dsh plugin add file:<repo>/packages/dsh-commander` 安装到隔离 profile，`--port 51987 --no-open` 启动；工作区 `Alpha`（两个同名，路径不同）、`Beta`；通过 `PUT /commander/workspaces` 启用，`POST /commander/binding` 绑定 Alpha 的新会话。**没有安装到 live profile，没有重启 live DSH。**

| 场景 | 操作 | 结果 | 截图 |
|---|---|---|---|
| 指挥官会话打开面板 | 在绑定会话输入 `请派发给 @` | 菜单出现「指挥官工作区」，列 Alpha/Alpha/Beta（名称+路径），下方保留原生「对话」组 | [menu-open](workspace-mention-at-artifacts/menu-open.png) |
| 选中写回 | 按 `Enter` 选第一行 Alpha | 输入框为 `请派发给 @Alpha(aaaaaaaa) `，原有前缀保留，光标在尾部空格后 | [picked](workspace-mention-at-artifacts/picked.png) |
| 普通会话 | 把指挥官改绑到 Beta，保持 Alpha 会话打开后输入 `@` | 只出现原生「对话」组，无「指挥官工作区」 | [normal-session](workspace-mention-at-artifacts/normal-session.png) |
| 空工作区 | 禁用全部工作区后输入 `@` | 显示「没有已启用的工作区 / 在「设置 → 指挥官 → 工作区」里启用后可用」，菜单不自动关闭 | [empty-workspaces](workspace-mention-at-artifacts/empty-workspaces.png) |
| 输入法 | 用 CDP `imeSetComposition('@')` + 提交 | `@` 写入草稿后菜单打开 | [ime-composition](workspace-mention-at-artifacts/ime-composition.png) |
| 词中 `@` | 草稿为 `@foo` 时再输入 `@`（词中） | 不打开菜单 | 文本断言（无截图） |

## 6. live 状态 / 交付

- **live 未改动**：`~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js` 仍是安装时旧产物 `sha256 8e31f43d…`；按用户要求没有安装、没有重启。
- repo 内已构建出新 `lib/client.js`（`4704f235…`）。要让 live 生效，需要用户按发布流程安装新包并重启（或按团队约定硬刷新已更新的安装副本）。
- 已知取舍：工作区名中的空格/标点按名称原样插入；重名仅用 id 前 8 位区分；没有结构化 payload。HTML/文件引用仍由原生 `@` 来源负责。

## 7. 附带测试修复

`peek-actions.mjs` 原来的「审批 peek 出现」只等任意 `.dshcn-attn-peek`；审批数据来自独立 fetch，晚于 dispatch 快照到达，所以首帧可能读到 dispatch 行，导致 10/12。本轮把等待条件收紧为 `.dshcn-attn-peek[data-kind="approval"]`，不改产品代码。修复后 `peek-actions.mjs 12/12`，全量 harness 639/639。
