# 「继续派发」输入框失焦 / 误提交：根因与修复（2026-12-09）

任务：`task_mxfnpdz64d40c2`。现象：任务明细抽屉底部「继续派发」输入框，输入一段后光标失焦，
或被像自动回车提交一样打断；一段话被截成乱串。边界：只修输入稳定性与提交流程，
不改任务状态语义、不碰依赖档位改造。

## 1. 结论（根因）

**不是 remount，也不是文本状态被重置**：是弹窗的「聚焦/键盘」副作用依赖了每次渲染都变的内联
`onClose`，**每条 SSE `task.updated` 都把焦点从输入框抢回弹窗容器**。

- `src/client/TaskModal.tsx` 原代码：

  ```tsx
  React.useEffect(() => {
    modalRef.current?.focus({ preventScroll: true })   // 弹窗打开时把焦点交给容器
    ... Esc/Tab 键盘处理 ...
  }, [onClose])
  ```

- `src/client/BoardPage.tsx` 传的是内联函数：`onClose={() => { setDrawer(null) }}` —— 每次父渲染都是新引用；
- SSE `task.updated`（turn/end、report、运行时步进等）→ store 更新 → BoardPage 重渲染 → `onClose` 变 →
  上面的 effect 重跑 → `modalRef.focus()` 把焦点从 textarea 抢到 `<section class="dshc-dm">`；
- 从 **0.3.15** 起 `task.updated` 改成整行覆盖，任务对象每次都是新引用，BoardPage 每次都会重渲染，
  所以失焦变成高频。
- 失焦后用户继续敲的键落到弹窗容器/画布上（不产生输入），看起来像「文本被反复重置」；实际已输入的
  文本仍在（harness 修复前：焦点从 TEXTAREA 变成 SECTION，但 value 未丢）。

### 四类排查结论

| 假设 | 结论 | 证据 |
|---|---|---|
| ① 父组件/task 更新导致子树 remount | **不是**。抽屉 `TaskModal` 没有 key；`load.taskId` 不变；输入值在多次 SSE 后仍在 | 修复前 harness：3 次 task.updated 后 value 不变、activeElement 变 SECTION（失焦而非重置） |
| ② 组件 key 不稳定 / 条件渲染卸载 | 继续派发输入框不在条件分支里会卸载的位置（`showRework` 只在打开/提交/取消时变）；标题/需求输入用 `key=task.id:value`，外部改值会重建（见 §5） | 代码审查 + harness |
| ③ 回车被当提交 | 原来 textarea **没有** Enter 处理，回车只是换行；「像自动提交」是失焦后按键落空的观感 | 代码审查；harness 修复前 Enter 不触发 onRework |
| ④ 中文输入法 composing 未处理 | 原来无 Enter 处理，不存在该 bug；**新增 Enter 提交后必须防组合输入**（已加 `isComposing` + `keyCode 229` 守卫） | 浏览器实测：composing Enter 不提交 |

## 2. 复现（修复前 harness 红）

`board-drawer-input.mjs`（真实 `lib/client.js` + jsdom）在修复前：

```
FAIL 打开输入区后焦点在 textarea — dshc-dm
PASS 输入文本已写入 — 把导出改成流式写入，并补回滚步骤
FAIL 3 次 task.updated 后焦点仍在 textarea — SECTION
PASS 3 次 task.updated 后输入文本未丢 — ...
FAIL Enter 提交调用 onRework 且带完整文本 — []
```

手工复现：打开待验收卡详情 → 继续派发 → 输入中文 → 任意任务更新（如工作会话步进/报告）到来 →
光标跳走，继续输入丢字。

## 3. 修复（`packages/dsh-commander/src/client/TaskModal.tsx`）

| 改动 | 说明 |
|---|---|
| 聚焦副作用只跑一次 | `onClose` 放进 ref（`onCloseRef`），键盘监听 effect 依赖改为 `[load.taskId]`：只在打开/切任务时聚焦弹窗容器，SSE 重渲染不再抢焦点 |
| 打开即聚焦输入框 | `showRework` 变 true 时 `textarea.focus()` + 光标落到末尾（不用再点一下才能打字） |
| Enter 提交、Shift+Enter 换行 | `onKeyDown`：Enter 且非 Shift、非 composing（`event.nativeEvent.isComposing` / `keyCode === 229`）→ `preventDefault()` + 提交；Shift+Enter 走默认换行 |
| 提交后清空并回收焦点 | `submitRework()` 清空草稿、收起输入区，下一帧把焦点还给「继续派发」按钮；取消保留草稿 |
| 其他输入框同受益 | 标题/需求/验收备注都在同一弹窗内，SSE 更新不再被抢焦点 |

## 4. 自动化断言

- 新增 `packages/dsh-commander/tests/client/harness/board-drawer-input.mjs`（14 checks）：
  打开详情 → 继续派发入口 → 输入区自动聚焦 → 输入 → 3 次 `task.updated`（整行覆盖）后焦点/文本保持 →
  Shift+Enter 不提交 → composing Enter 不提交 → Enter 提交完整文本并清空收起 → 焦点回按钮 →
  再次打开 → 1000 字长文本完整保留。
- 已注册进 `run-harness.mjs`（全量第 5 个脚本），README 登记；
- 全量：`board-drawer-input 14/14`，`run-harness` **PASS**（smoke 51、board-card 13、board-motion 28、
  board-hover 7、board-keyword-hide 54、interact 257、…、window-ball 7）。

## 5. 真实浏览器验证（Playwright + 真实 `lib/client.js` + 真实 EventSource，页面不刷新）

页面 `tests/client/harness/board-drawer-input-live.mjs`（`window.__loads` 恒为 1）。实测：

| 项 | 结果 |
|---|---|
| 点「继续派发」后 | textarea 自动获得焦点（`document.activeElement` = `TEXTAREA.dshc-field-textarea`） |
| 连续输入 5 段 + 2 次 SSE `task.updated` | **focusLost = 0**，值与预期逐字一致，frames 4 条（`task.updated`/`tasks.changed` ×2） |
| Shift+Enter | 新增换行、未提交、焦点保持 |
| 输入法 composing 时 Enter | 未提交、未 preventDefault、输入框仍在 |
| 粘贴/插入 1000 字 | 受 `maxLength=1000` 截到 1000，焦点保持 |
| Enter 提交 | `reworkTask` 收到 **1000 字**完整文本；输入区收起；弹窗仍开；焦点回到「继续派发」按钮 |
| 标题 / 需求输入框 | SSE 更新后焦点与已输入值都保持 |

截图（同一次页面加载）：

1. 两次 SSE 更新后仍在输入（焦点框可见）：[01-typing-after-sse.png](shots/01-typing-after-sse.png)
2. Enter 提交后输入区收起：[02-after-enter-submit.png](shots/02-after-enter-submit.png)

原始观察：`browser-observations.json`；harness 输出：`harness.log`。

## 6. 门禁（本轮）

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | exit 0 |
| `pnpm --filter dsh-commander test` | **919/919 PASS** |
| `pnpm --filter dsh-commander build` / `build:native` | exit 0 |
| `verify-bundle` | `ok:true`，883,234 B |
| `run-harness.mjs`（21 个脚本） | **PASS**（含新增 `board-drawer-input 14/14`） |
| `tests/e2e/m23-e2e.mjs`（隔离真实 Host） | **29/29 PASS** |

## 7. 已知边界

- 标题/需求输入用了 `key={task.id}:{value}`：如果**外部**（别的客户端/工具）改了标题或需求，
  输入框会按新值重建、丢掉正在输入的内容。这是既有设计（保证外部值可见），与本次「SSE 期间失焦」
  不是同一问题；同类场景保留原行为。
- 提交后清空是产品要求；若 POST 失败，草稿不会自动恢复（现有提示与重试由 store 处理），
  与修复前按钮提交行为一致。

## 8. 发布与 Desktop 安装（v0.3.16）

| 项 | 值 |
|---|---|
| 版本 | **0.3.16** |
| 功能提交 | `3efbaeb` `fix(client): 继续派发输入框在 SSE 更新期间不再失焦，Enter 提交适配输入法` |
| 发布提交 | `d0e8349` `chore: release v0.3.16`（master 已推送） |
| Tag | annotated `v0.3.16`，tag object `43eab256…`，指向 `d0e8349…` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.16 |
| 资产 | tgz 2,863,702 B `aa2fe8a2…`（下载后 cmp 一致）/ shell 5,799,664 B `1c5c6e67…` / sha256 均 `uploaded` |
| 塔包 | 88 files，`version=0.3.16`，`scripts.prepare` 已移除；client/window/host/native 与仓库构建逐项一致 |
| Host 产物 | 与已装 0.3.15 **逐字节相同**（`diff -rq lib/host` 无差异）→ 本轮纯 Client 修复 |

安装：

| 项 | 值 |
|---|---|
| 备份 | `/tmp/dsh-commander-before-release-0316-20261209-131148/dsh-commander`（旧 0.3.15） |
| 安装方式 | `plugin_manager remove_bundle` → `install_bundle .../v0.3.16/dsh-commander-0.3.16-release.tgz` |
| 结果 | `version=0.3.16`，`application=restart-required`（plugin-manager 保守口径），8.3s |
| 安装后核对 | 版本 `0.3.16`，`scripts.prepare` 不存在；client `0a988341…`、window `60809b8d…`、host `e07e8dc1…`、native `1c5c6e67…`，与仓库构建一致 |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → v0.3.16 Release URL |

## 9. 生效方式：**硬刷新即可**（本轮无 Host 改动）

未重启宿主（PID 34075 全程存活）实测：

- live graph `dsh-commander` rev `d9254aae350b → 6767efaeefaa`；
- `GET /plugins/??dsh-commander/client.js&rev=6767efaeefaa` 返回 883,304 B，
  **以已装 `lib/client.js`（883,234 B / `0a988341…`）为前缀 + 70 B sourceMappingURL**（逐字节前缀相等）。

用户操作：**Cmd+Shift+R 硬刷新**一次即可。验收线索：打开待验收卡 → 继续派发 → 连续打字（含中文输入法）
并让工作会话产生更新 → 光标始终在框内、文本不乱；Enter 提交、Shift+Enter 换行。
