# 悬停胶囊列名竖排修复（第 1 轮）

> 任务：修掉悬停时列名塞进胶囊/数字竖排的突兀感 · 日期：2026-12-01 · 代码提交：`6d83ca5`
> 保留：0 隐藏、六色语义（`board-colors.ts`）、点击打开壳内 panel 并定位列、空态 76、每窗 1 条 SSE、0.8s 悬停/8px 容差。

## 1. 根因

方案 A 的左侧标题区是 `flex-direction: column` 的两行：
「任务」/「9」默认，悬停变成「待验收」/「1」。它虽然不在按钮内部，但紧贴胶囊组、没有分隔，
视觉上像第一枚胶囊；两行文字（列名在上、数字在下）正是用户截图里“数字很突兀 / 竖排两行”的来源。
胶囊按钮本身只有 `<b>数字</b>`，尺寸固定 26px；问题在左侧标题块，不在胶囊宽高。

## 2. 修复

- **列名改为胶囊组左侧的单行标签**：固定 56px 宽、`flex-direction: row`、右侧一条细分隔线；
  默认「任务 N」（总数），悬停/聚焦时只显示列名（如「待验收」），**不再重复数字**——数字在胶囊里。
- 胶囊本体保持「3px 色脊 + 数字」，高度固定 26px；hover 只改背景/描边/位移，不参与 width/height 过渡。
- 列名完全不进入胶囊 DOM；`<button class="dshcn-cap">` 内只有一个 `<b>数字</b>`。
- 0 隐藏、六色 token、点击 `open_board {column}`、空态 76、每窗 1 SSE 全部未动。

### 修复前 / 修复后（真实 `lib/window.js` 渲染，Chrome 2x）

| 修复前 | 修复后 |
|---|---|
| ![before](shots/before-hover.png) | ![after](shots/after-hover.png) |

> 截图方法：临时假 Host + Chrome 加载真实窗口 bundle；before 使用安装中的旧包 `c1d2356…`，
> after 使用本轮构建 `13b63138…`；两图都聚焦「待验收」胶囊。截图脚本为 `/tmp/capture-bubble.mjs`（未入库）。

## 3. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           564/564 PASS
pnpm --filter dsh-commander build          PASS（host + client + window）
cargo check                                PASS（仅既有 5 个 warning；本轮无 Rust 改动）
harness                                    PASS
  counts 28/28（新增：列名在胶囊外、head 固定单行、hover 不重复数字、胶囊内只有数字）
  board-panel 20/20
  smoke 53/53、interact 207/207、bubble 6/6、quick 10/10
  attention 43/43、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6
```

本轮新增/更新：

- `counts.mjs`：悬停 head 只显示「运行中」；`.dshcn-cap` 内无 label；head 与 `.dshcn-caps` 为兄弟；head 的 `<b>` 在 hover 时不出现。
- `window-styles.test.ts`：`dshcn-count-head` 固定 56px、`flex-direction: row`、右侧分隔线；胶囊 transition 不含 width/height；六色映射继续通过。
- 未改胶囊点击路径/空态/SSE 相关测试；旧断言全部通过。

## 4. 安装

- 旧包备份：`/tmp/dsh-commander-before-col-label-20261201-172700`（完整旧包 + profile package.json/pnpm-lock）
- `plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`application: restart-required`（`unmanaged-plugin`），版本 `0.2.6`
- 安装副本与仓库一致：`lib/window.js` `13b63138f7ca61da6c9c50523325da2aabf7d6c825e424a678f5e43d436ae825`
- 本轮**无原生 Rust 改动**，未重跑 `build:native`；原生壳沿用上一版（`57aa70e8…`）。只重装窗口/客户端包。
- 安装前 live：`/commander/health` OK、`nativeShell:"running"`、SSE 3 条；监听 PID `41506`（重启去重用）。

## 5. 重启

- 作业：`com.dsh.commander.colrestart.20261201`（`~/Library/LaunchAgents/*.plist`，副本见本目录）
- 脚本：`/tmp/dshcn-colrestart/restart-and-smoke.sh`（launchd 直接读仓库脚本会被 TCC 拒绝，故放 `/tmp`）
- 延迟：加载后 sleep 120s；**去重**：若 59094 监听 PID 不是 `41506`，说明别的作业已重启，只验证不重复重启
- 证据：`/tmp/dshcn-colrestart/restart-smoke.log`、`health-after-restart.json`、`after-restart.png`；脚本尝试回填本目录

## 6. 用户复测

1. 悬停浮球 → 输入条下六枚胶囊；悬停任一胶囊：列名只在左侧单行显示，胶囊只显示数字，不跳宽高、不竖排。
2. 0 的列仍隐藏；六色与看板一致。
3. 点胶囊仍打开壳内任务面板并定位该列；DSH 不切页。
4. 空态（无任务）气泡仍为 76；平铺卡/快捷输入/悬停行为不回归；每窗 1 条 SSE。

## 7. 回滚

```bash
git revert 6d83ca5
pnpm --filter dsh-commander build
# plugin_manager remove/install file:/tmp/dsh-commander-before-col-label-20261201-172700/dsh-commander
# 重启 DSH
```

本轮无原生改动，回滚不需要 `build:native`；存储域数据保留在 `~/.dsh/storages`。
