# 任务卡状态色条与边框衔接修复（v0.2.39，2026-12-04）

> 用户反馈：「这里的色条跟边框没有很好的衔接」——hover/focus 时卡片左缘的 3px 状态色条与左边框之间像露出亮线/缝隙，上下端与卡片圆角不贴合。
> 结论：**根因是 v0.2.38 色条盒子的几何写法**（3px 宽的小盒子 + 10px 圆角，被 CSS 压成 3px 圆角），不是颜色或层级问题。
> 版本：**0.2.39**（patch）；Desktop profile 已安装；`plugin_manager` 返回 `restart-required`；未自动重启。

## 1. 根因

v0.2.38 的实现：

```css
.dshc-board-card::before {
  content: ''; position: absolute; inset: -1px auto -1px -1px; width: 3px;
  border-radius: 10px 0 0 10px;
  background: var(--dshc-card-status, transparent);
  opacity: 0; pointer-events: none; transition: opacity .14s ease;
}
```

`::before` 是一个 **3px 宽、卡片高**的盒子，却写了 `border-radius: 10px`（左上/左下）。CSS 规定：当相邻两个圆角之和超过盒子边长时，所有圆角按比例缩小。这里宽度只有 3px：

- 水平半径 10px + 0px > 3px → 缩放系数 `3 / 10 = 0.3`；
- 左上/左下圆角实际只剩 **3px × 3px**，而卡片外框是 **10px** 圆角。

由此产生两处可见缺陷：

1. **上下端不贴合**：3px 圆角的色条矩形在 y=0 处仍占据 x=0..3，而卡片的 10px 圆角在 y=0 时左边界约在 x=10 —— 色条上下端分别「戳出」卡片圆角之外，形成小方角。
2. **露边框亮线**：色条右缘是直线 x=3，与弯曲的左边框（`border: 1px solid var(--dsw-alias-border-l1)`，半透明白，比卡底色亮）相交处露出 1px 边框亮线；圆角处更明显。

修复前（左上角 8×）：

![修复前左上角](shots/corner-before-8x.png)

## 2. 修复

`packages/dsh-commander/src/client/styles.ts:612`：

```css
.dshc-board-card::before {
  content: ''; position: absolute; inset: -1px; border-radius: inherit;
  background: linear-gradient(90deg, var(--dshc-card-status, transparent) 0 3px, transparent 3px);
  opacity: 0; pointer-events: none; transition: opacity .14s ease;
}
```

为什么这样就无缝：

- 绝对定位伪元素的包含块是卡片 **padding box**；`inset: -1px` 四周各外扩 1px，伪元素盒子正好等于卡片的 **border box**（含那 1px 边框），宽高与卡片一致。
- `border-radius: inherit` 直接继承卡片的 10px 圆角，伪元素外轮廓与卡片外轮廓是**同一条曲线**；背景按该圆角裁剪。
- 90deg 渐变硬切：0..3px 是状态色，3px 之后透明。于是可见区域 = 「卡片圆角外框 ∩ 左 3px」——外沿贴合边框、内沿是 x=3 的直线、上下端随 10px 圆角自然收拢，与旧版 `border-left: 3px` 的几何一致。
- 色条是伪元素、绘制在卡片边框之上，1px 左边框被状态色完全覆盖，不再有亮线。
- 行为不变：默认 `opacity: 0`，仅 `:hover` / `:focus-visible` / `:focus-within` 时 `opacity: 1`；未读角标与其它布局零改动。

修复后（左上角 8×）：

![修复后左上角](shots/corner-after-8x.png)

真实 hover 的整卡（3×，900×273）：[`shots/after-hover-3x.jpg`](shots/after-hover-3x.jpg)；修复前同尺寸对照：[`shots/before-hover-3x.jpg`](shots/before-hover-3x.jpg)。

浏览器计算样式（DPR=3，真实 hover）：

```json
{
  "card": { "width": 300, "height": 92, "radius": "10px" },
  "bar":  { "width": "300px", "height": "91.5px", "radius": "10px", "inset": "-1px", "opacity": "1" }
}
```

伪元素与卡片同宽（300px）、圆角同为 10px；高度 91.5 是卡片真实布局高度的亚像素值，`offsetHeight` 取整为 92，两者一致。

## 3. 测试

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **797 / 797 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `verify-bundle` | PASS（`ok: true`，`sizeBytes: 601691`） |
| 全量 client harness | **PASS**（16 个脚本，538 条 PASS，0 FAIL） |

`tests/client/board-styles.test.ts:269` 更新为锁新几何，并防回退：

- `inset: -1px`（伪元素覆盖整个边框盒，压住 1px 左边框）；
- `border-radius: inherit`，且卡片本体仍是 `border-radius: 10px`；
- `linear-gradient(90deg, var(--dshc-card-status, transparent) 0 3px, transparent 3px)` 只保留左 3px；
- `doesNotMatch(width: 3px)`：禁止再回到会被压扁圆角的窄盒写法；
- 默认 `opacity: 0`、`pointer-events: none`，三条 reveal 选择器仍为 `opacity: 1`；
- 7 个状态 → 泳道 token 的映射不变，静态卡片本体仍无 `border-left`。

> 说明：本轮 `pnpm --filter` 首次运行因 pnpm 要重建 worktree 的 `node_modules` 而报 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`，用 `CI=true` 重跑后全部通过；属本地环境交互提示，不是代码问题。

## 4. 发布物

| 项 | 值 |
|---|---|
| 功能提交 | `ca7e1ed`（`fix(board): 状态色条与卡片圆角/左边框无缝衔接`） |
| 版本提交 / 代码 head | `147c6ec`（`chore: release v0.2.39`） |
| Tag | annotated `v0.2.39`（tag object `9d750fb6b3fb214ee6e24b00ed1121bea498d465`，指向 `147c6ec`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.39 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.39-release.tgz` | 2,850,105 | `f73009cf5f8f5ca2f9dfbe04b3253cece254ecca9f7bfe32ff9c488cd721e585` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验（与仓库构建逐项一致）：

- `package.json` version=`0.2.39`，**无 `scripts.prepare`**；
- `lib/client.js` = `1bfae4e5bd87cfef817eeb6c9b8c56ebbc2f4c6e92826563cd97969ad6329849`；
- `lib/window.js` = `4a9b5e8e708b6c21f9be9e71708f6f5361ed8877ab82669f5d880f2f68217142`；
- `lib/host/index.js` = `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（未变）；
- native shell = `ae37eb79…56d46`（与 v0.2.38 同一产物，native 源码未改）。

`git ls-remote`：`refs/tags/v0.2.39^{}` 与 `refs/heads/master` 均为 `147c6ec`；快进推送，未 force push。

## 5. Desktop profile 安装

备份：`/tmp/dsh-commander-before-v0.2.39-20261204-230345/`（0.2.38 包 + profile `package.json` + `pnpm-lock.yaml`）。

| 项 | 安装前（0.2.38） | 安装后（0.2.39） |
|---|---|---|
| profile 依赖 URL | v0.2.38 release tgz | **v0.2.39 release tgz** |
| 版本 | 0.2.38 | **0.2.39** |
| `lib/client.js` SHA | `0aa8059a…5cf40b` | **`1bfae4e5…29849`** |
| `lib/window.js` SHA | `f4911e9e…5b7212` | **`4a9b5e8e…17142`** |
| `lib/host/index.js` SHA | `c6108825…37185` | `c6108825…37185`（未变） |
| native shell SHA | `ae37eb79…56d46` | `ae37eb79…56d46`（未变） |
| `pnpm-lock.yaml` | v0.2.38 specifier | **v0.2.39 specifier + integrity** |

一致性核对：

- profile `pnpm-lock.yaml` 的 integrity（sha512）= `ZZjoDyO8lza7hXMmY8qP1d0iEnOx19ErzLCR+cVJMcg44J4WDknGZILiSRsuF1pvlQUTN9o2l4Un1FxZDt72/w==`，与本机 release tarball 的 sha512 一致；
- 安装目录四个产物的 SHA-256 均与仓库构建及 tarball 内文件逐项一致；
- `plugin_manager install_bundle` 返回 `version=0.2.39`、`application=restart-required`、`restartReason=unmanaged-plugin`。

## 6. 重启后验证

**需要手动重启 DSH**（运行中的 Host 仍持有 0.2.38 的 client entry；刷新页面无效）。未自动重启、未创建定时任务。

重启后：

1. 打开指挥官会话 → 右侧栏任务看板；
2. 鼠标悬停任意任务卡：左侧出现与泳道同色的 3px 色条；重点看**左上/左下圆角**——色条随卡片 10px 圆角连续收拢，不突出、不内缩；左缘无亮线/缝隙；
3. 移开鼠标：色条消失，卡片左缘恢复 1px 普通边框；
4. Tab 聚焦卡片：蓝色 2px 焦点环 + 同款状态色条；
5. 待验收未读卡：角标位置与 0.2.38 相同（本轮未动）。

## 7. 回退

1. 重装 v0.2.38 release tarball（`https://github.com/xx529/dsh-commander/releases/download/v0.2.38/dsh-commander-0.2.38-release.tgz`），手动重启；
2. 或停 DSH 后用备份 `/tmp/dsh-commander-before-v0.2.39-20261204-230345/` 覆盖 `node_modules/dsh-commander`、`package.json`、`pnpm-lock.yaml`，再启动。
