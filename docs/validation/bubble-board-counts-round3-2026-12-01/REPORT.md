# 六列计数 · 方案 A 落地 + 壳内任务面板（第 3 轮）

> 任务：浮球悬停气泡展示 6 列任务计数，点击数字打开壳内看板 · 日期：2026-12-01
> 代码提交：`2ae69bf`（feat）+ `06a8274`（docs）· 不推远端、不做 P1
> 用户选型：**A 玉衡胶囊** + **看板六色同步** + **空态 76**；点击落点为**应用外壳的 `panel` 窗口**，不是 DSH 页面。

## 1. 实现内容

| 需求 | 实现 |
|---|---|
| 六枚玻璃胶囊 | `BoardCounts.tsx`：3px 色脊 + 数字；约 36×26；只渲染 `count>0`；`flex-wrap` 兜底 |
| 悬停列名 | 左侧标题默认「任务 N」，悬停/聚焦胶囊切成「运行中 3」这类列名（`aria-hidden` 视觉头，按钮自带 aria-label） |
| 点击 | 300ms spinner → active 环 → `invoke('open_board',{column})` → 气泡收起；失败留在气泡内提示，不回退 DSH |
| 六色 | 新增 `board-colors.ts` 单一来源；胶囊、看板列头色点/计数、卡片左边框、状态胶囊、依赖点共用；深/浅两套（运行中青蓝、已验收绿，避免撞色） |
| 空态 76 / 两行 150 | 新增 `set_bubble_height`：76（无待处理卡且无计数）/124（常规）/150（六列都 3 位数，两行不截断）；`quickBubbleHeight` 纯函数 + 单测 |
| 壳内 panel | Rust `open_board`：校验列 → `set_window_mode('board')` → `emit_to('panel','commander:board-open',column)`；`WindowApp` 切 board + 复用列定位信号滚动/高亮 |
| 首开/多屏 | 面板未加载完时列存 `pending_board`，`on_page_load` 补发；450ms 再补发一次；面板首次 frame 以**球所在显示器**为锚 |
| 旧路径下线 | 删除 Host `POST /commander/native/board` + `native.board` SSE + 客户端监听；删除 `focus_dsh` 命令/桥/ACL/权限文件 |
| 不回归 | 状态气泡、peek/平铺卡、6px 间距、三色点、审批信息、快捷输入、每窗 1 SSE 均未改语义 |

关键文件：

- `packages/dsh-commander/src/client/BoardCounts.tsx`（A 胶囊）
- `packages/dsh-commander/src/client/board-colors.ts`（六色单一来源）
- `packages/dsh-commander/src/client/BubbleApp.tsx`（高度/打开面板）
- `packages/dsh-commander/src/client/WindowApp.tsx`（`commander:board-open`）
- `packages/dsh-commander/src/client/window-styles.ts` / `styles.ts`（胶囊 + 看板六色）
- `packages/dsh-commander/native/tauri/src/main.rs`（`open_board` / `set_bubble_height` / 多屏锚点 / pending）
- 契约：`docs/architecture/native-shell-contract.md` §5.1/§5.3

![方案 A 设计参照](../../design/count-badges-redesign/shots/a-hover-dark.png)

## 2. 验证（2026-12-01 14:5x）

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           556/556 PASS
pnpm --filter dsh-commander build          PASS（host + client + window）
cargo check                                PASS（仅既有 5 个 warning）
pnpm --filter dsh-commander build:native   PASS（release）
harness 全套                               PASS
  smoke 53/53
  interact 207/207
  bubble 6/6
  quick 10/10
  counts 25/25（本轮重写）
  board-panel 12/12（本轮新增）
  attention 23/23
  approval-reject 5/5
  peek-actions 12/12
  expired-click 4/4
native IPC 探针                             PASS（ball 常驻 76×76；panel/board 切换）
原生命令 IPC 探针（临时 /tmp 变体）         PASS（open_board=ok、set_bubble_height=ok；ball 常驻）
```

新增/更新的测试：

- `counts.mjs`：五枚非 0 胶囊、blocked 0 隐藏、head「任务 9」、悬停变「运行中 3」、SSE 增加/归档列、点击 `open_board {column:'running'}`、不断言 `focus_dsh`/旧 POST、空态 76、六列 3 位数 150、全程 1 SSE。
- `board-panel.mjs`：role=panel 收到 `commander:board-open` 后切 board、列 `data-focus=true`、第二次事件重新定位、面板页不代调 `open_board`、无 DSH 路径、1 SSE。
- `bubble.test.ts`：`quickBubbleHeight` 76/124/150（含 pending 卡不缩空态）。
- `board-styles.test.ts` / `window-styles.test.ts`：六色 token 深浅值、胶囊 data-column 映射、卡片/列头/状态胶囊引用 token、native `open_board`/76 常量/旧 `focus_dsh` 已删。
- `nav.test.ts`：保留列定位排队/订阅；删除旧 `focusBoardFromNative` 用例。
- `host.test.ts`：删除旧 `/commander/native/board` SSE 用例（路由已下线）。
- `smoke.mjs`：断言 client bundle 不再含 `native.board` / `focus_dsh` / 旧 route。

## 3. 安装

- 旧包备份：`/tmp/dsh-commander-before-round3-20261201-145600`（完整旧包 + profile package.json/pnpm-lock）
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`），版本 `0.2.6`
- 安装副本与仓库构建逐字节一致（`installed-sha.txt` / `repo-sha.txt`）：

| 产物 | SHA256 |
|---|---|
| `lib/window.js` | `6dd32a0a75a698c0f2d36e5ddd7be21f0c1c9e2d8a100859450d692831f84081` |
| `lib/client.js` | `e5306459847e765a8e976a3bc41e8a62d5381b4f002dc22d065fe4bf49bf7e76` |
| 原生壳 arm64 | `57aa70e8dd0bb5b6703e3426c766a45343e5ab208ba64d4475d74c0d9e23b13a` |

- 安装副本含 `dshcn-cap`（20 处）、`commander:board-open`、`open_board`；原生壳字符串含 `open_board`，**不含** `focus_dsh`。
- 安装前 live：`/commander/health` OK、`nativeShell:"running"`、SSE `com.apple` 连接 **3 条**；监听 PID `56567`（重启去重用）。

## 4. 重启

- 作业：`com.dsh.commander.counts.r3.restart.20261201`（`~/Library/LaunchAgents/*.plist`，副本见本目录）
- 脚本：`/tmp/dshcn-r3-restart/restart-and-smoke.sh`（launchd 直接读仓库脚本会被 TCC 拒绝，故放 `/tmp`；结束后尝试回填本目录）
- 延迟：加载后 sleep 120s（等最终消息）；**去重**：执行时若 53548 的监听 PID 不是 `56567`，说明别的作业已重启，只验证不重复退出/重开
- 动作：优雅退出（必要时 TERM/KILL）→ `open -a "DeepSeek Harness"` → 轮询所有 DeepSeek 端口的 `/commander/health`，等 `nativeShell:"running"` → 记录新端口/健康/安装 SHA/壳 PID/SSE/截屏
- 证据：`/tmp/dshcn-r3-restart/restart-smoke.log`、`health-after-restart.json`、`after-restart.png`；脚本会尝试复制回本目录

## 5. 已知限制 / 待真机确认

1. **`open_board` 事件时序**：面板页预创建并常驻；若首开时页面尚未挂载，`pending_board` + `on_page_load` 补发 + 450ms 再补发覆盖。真机首开需走查一次。
2. **多显示器**：首次打开以球窗所在显示器居中；用户移动过的面板 frame 仍在本次运行内沿用。跨屏拖球后首次打开需走查。
3. **窗口 resize**：76/150 依赖 `set_size`（窗口 `resizable(false)` 下程序化设置）；真机确认无闪动/裁剪，空态 76 / 两行 150 各看一次。
4. **颜色同步**：看板卡片/列头/状态胶囊已用六色；依赖连线/选中的品牌蓝仍保留（--dshc-board-accent），只作为交互强调。
5. **旧 DSH 路径删除**：`focus_dsh` 命令与 `native.board` SSE 已移除；若外部脚本曾依赖这些，需要改用壳内 `open_board`。
6. **球角标**：仍表示「可操作待处理数」（派发/审批/提问），与计数行「任务 N」分开；未合并语义。

## 6. 用户复测

1. 悬停浮球 ≈0.8s：输入条下出现 5/6 枚彩色胶囊（0 不显示）；悬停某枚，左侧标题变列名。
2. 点胶囊：出现约 300ms spinner → 壳自己的任务面板弹出，对应列高亮/滚动；DSH 窗口不被激活/切页。
3. 看板卡片左边框、列头色点/计数、状态胶囊与胶囊同色。
4. 清空所有任务（或空 profile）悬停：气泡只剩输入条（高度 76）；有任务时回到 124；六列都 3 位数时 150、两行不截断。
5. 原有平铺卡（审批/提问/派发）、6px 间距、三色点、免展开操作、悬停不灭卡、快捷输入不回归；连接数仍为每窗 1 SSE。

## 7. 回滚

```bash
git revert <本轮 feat commit>
pnpm --filter dsh-commander build && pnpm --filter dsh-commander build:native
# plugin_manager remove/install file:/tmp/dsh-commander-before-round3-20261201-145600/dsh-commander
# 重启 DSH（launchd 作业）
```

存储域数据保留在 `~/.dsh/storages`（域 `commander`），重装可读回。
