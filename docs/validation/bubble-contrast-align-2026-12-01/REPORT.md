# 胶囊组亮背景可读性 + 与输入框右对齐（第 2 轮）

> 任务：亮背景看不清 + 胶囊组与输入框右侧对齐 · 日期：2026-12-01 · 代码提交：`43fd04c`
> 保留：0 隐藏、六色语义（`board-colors.ts`）、列名在胶囊外单行、点击开壳内 panel 并定位列、空态 76、1 SSE、0.8s 悬停/8px 容差。

## 1. 问题

- 胶囊组只有一块透明区域 + 一条顶部细线；在亮色壁纸/模糊亮区上，列名与数字依赖壁纸对比，低对比度看不清。
- 胶囊组此前是 `flex: 1` 占满 312px、从左侧起，`任务 N` 标签被甩到气泡最左；与输入框的视觉关系松散。

## 2. 修复

- **自带深色玻璃对比底**：`.dshcn-counts` 改为半透明深色容器
  `rgba(9, 15, 23, .80)` + `backdrop-filter: blur(14px)` + 1px 银蓝描边 + 内高光/外投影；
  文本改为浅色（标签 `#c9d7e8`、总数 `#f4f9ff`、胶囊数字 `#eef6ff`），不再依赖壁纸。
- **右对齐**：容器 `width: max-content; max-width: 312px; align-self: flex-end;`
  与 312px 输入框右边缘对齐；内容收缩后左侧自动留白，`任务 N` 标签在组内最左（贴组）。
- **与输入框一致**：内部左右 padding 为 `10/8`（与输入条 10/8 相同），最大宽度同为 312；六色语义不变。
- 胶囊本体仍 26px 高、只有色脊 + 数字；悬停只改背景/描边/位移，不参与宽高过渡。
- 0 仍不渲染；点击仍走 `open_board {column}`；空态 76 不变。

### 亮背景（浅色主题）修复前 / 修复后

| 修复前 | 修复后（悬停） |
|---|---|
| ![before](shots/before-hover-bright.png) | ![after](shots/after-hover-bright.png) |

![默认态](shots/after-default-bright.png)

> 截图：临时假 Host + Chrome 加载真实 `lib/window.js`，强制 `prefers-color-scheme: light` + 亮色壁纸渐变；
> before 用修复前安装包，after 用本轮构建 `cd6cc3e4…`。脚本为 `/tmp/capture-bubble.mjs`（未入库）。

## 3. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           564/564 PASS
pnpm --filter dsh-commander build          PASS（host + client + window）
cargo check                                PASS（仅既有 5 warning；本轮无 Rust 改动）
harness                                    PASS
  counts 33/33（新增：组为 312 stack 直接子节点、标签在组内、align-self:flex-end、
                 自带非透明底/1px 边框/blur、0 隐藏、点击参数不变）
  window-styles 15/15（固定 56px 单行、右对齐/对比底、浅色文本、六色 token）
  smoke 53/53、interact 207/207、bubble 6/6、quick 10/10
  board-panel 20/20、attention 43/43、approval-reject 5/5、peek-actions 12/12、
  expired-click 4/4、transcript-scroll 6/6
```

## 4. 安装

- 旧包备份：`/tmp/dsh-commander-before-contrast-20261201-174400`
- `plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 结果：`restart-required`（`unmanaged-plugin`），版本 `0.2.6`
- 安装副本与仓库一致：`lib/window.js` `cd6cc3e494da8fb27efea5790e7aeef8f1fe1cb63a79bfb1fd29bab40542c5dc`
- 本轮**无原生 Rust 改动**，未重跑 `build:native`；原生壳沿用上一版。
- 安装前 live：`/commander/health` OK、`nativeShell:"running"`、SSE 3 条；监听 PID `52209`（重启去重用）。

## 5. 重启

- 作业：`com.dsh.commander.contrast.restart.20261201`（`~/Library/LaunchAgents/*.plist`，副本见本目录）
- 脚本：`/tmp/dshcn-contrast-restart/restart-and-smoke.sh`（launchd 读仓库脚本会被 TCC 拒绝，故放 `/tmp`）
- 延迟：加载后 sleep 120s；若 63681 监听 PID 不是 `52209`，说明别的作业已重启，只验证不重复重启
- 证据：`/tmp/dshcn-contrast-restart/restart-smoke.log`、`health-after-restart.json`、`after-restart.png`；尝试回填本目录

## 6. 用户复测

1. 亮色壁纸下悬停：胶囊组有自带深色底，列名和数字清晰；不再依赖壁纸。
2. 胶囊组右边缘与输入框右边缘对齐，左侧留白；`任务 N` 在组内最左。
3. 六色、0 隐藏、悬停列名单行、点击打开壳内任务面板并定位列均不回归。
4. 空态无任务时气泡仍 76；每窗 1 条 SSE。

## 7. 回滚

```bash
git revert 43fd04c
pnpm --filter dsh-commander build
# plugin_manager remove/install file:/tmp/dsh-commander-before-contrast-20261201-174400/dsh-commander
# 重启 DSH
```

无原生改动，回滚不需要 `build:native`；存储域数据保留在 `~/.dsh/storages`。
