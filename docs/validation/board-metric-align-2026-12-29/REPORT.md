# 指标胶囊图标/文字垂直居中修复（v0.5.29 · 2026-12-29）

## 结论

- 用户截图红框的受阻 `3% + 低`、待验收 `71% + 高`，以及时间/步数/414k/上下文/优先级全部五类指标，均已修复。
- 根因不是 `align-items:center` 缺失，而是 `.dshc-card-metric-icon` 这个 flex item 被块化成 16px 行盒，内部 SVG 仍是 `display:inline`、按基线排版；10px 图标因此比 16px 文字行盒中心高 1px。
- 修复只补图标 wrapper 的居中盒（inline-flex / 10×10 / line-height:0）并让 SVG `display:block`；未改胶囊高度、圆角、颜色、图标语义、指标带位置、gap/padding。
- 版本 **0.5.29**；已发布并安装到 desktop profile（application=restart-required，未自动重启 DSH）；生效方式：手动硬刷新（⌘R），必要时手动完全退出重开 DSH。

## 根因与改动

- `packages/dsh-commander/src/client/styles.ts` v0.5.28 段：新增 `.dshc-card-metric-icon { flex:none; display:inline-flex; align-items:center; justify-content:center; width:10px; height:10px; line-height:0; }`；`.dshc-card-metric svg { display:block; ... }`。不改其他样式值。
- 验证方法：真实生产构建 `lib/client.js` + 5 卡对齐夹具（真实 `BoardPage`）；Chrome 1440/1024 × 明/暗 × 13 个指标 = **52 个样本**。同时做 CSS 几何测量（SVG 中心 − 文字行盒中心）和 1x 截图逐行像素墨迹中心测量（独立于 CSS 行盒，避免只测行盒）。
- 像素法：对每个指标胶囊，在芯片内部取 SVG 墨迹行与数字/文字墨迹行，按亮度差求 ink 边界中点；`alignment.json` 记录每个样本的 `iconMid`、`textMid`、`deltaPx`。

## 量化结果

| 指标样本 | 修复前 iconMid − textMid | 修复后 iconMid − textMid |
|---|---:|---:|
| 受阻 `3%` 圆环 | -1.0px | 0.0px |
| 受阻 `低` 旗帜 | -1.0px | 0.0px |
| 待验收 `71%` 圆环 | -1.0px | 0.0px |
| 待验收 `高` 旗帜 | -1.5px | -0.5px |
| 运行中 时间/步数/414k/4%/普通 | -1.0px | 0.0px |
| 已验收 `41% + 高` | -1.0px | 0.0px |
| 已验收 `23% + 普通` | -1.0px | 0.0px |

- 52 个样本汇总：CSS 几何偏差（图标中心 − 文字行盒中心）修复前全部 **-1.00px**，修复后全部 **0.00px**。
- 1x 截图像素墨迹中心偏差：修复前 **mean 1.058px / max 1.5px**；修复后 **mean 0.173px / max 0.5px**。1x 像素的量化粒度是 0.5px，因此允许误差 ≤0.5 CSS px；`高` 字因字形轮廓/抗锯齿保留 -0.5px 的像素级偏差，视觉上与图标中心重合。
- 164–252px 卡宽（暗/亮，10 卡统一夹具）Chrome 几何 **40/40 PASS**，无横向溢出（`evidence/geometry-164-252.json`）。
- 全部截图/几何文件：`shots/zoom-1440-light.png`、`shots/zoom-1024-light.png`、`shots/zoom-1440-dark.png`、`shots/zoom-1024-dark.png`；完整前后图 `shots/before-*` / `after-*`；原始用户截图路径未改：`/Users/lzx/.dsh/attachments/v1/objects/37/37db77f8b318ea8b377235dae6de5b310c990cd3257744a760afac81c28537a2`。

## 验证与发布

- typecheck PASS；全量单测 **1348/1348**（新增 v0.5.29 样式断言 1 条）。
- build / verify-bundle PASS；client **1,310,043 B**，window **1,191,402 B**；native 未改。
- 全量 client harness **40 脚本 PASS**（37 份汇总 **1430/1430** checks；`board-unified-card` 34/34）。
- 实现提交：`8de5b4f3cb4163751ed149ed43829f357d09a751`（`fix(board): 指标胶囊图标与文字垂直居中 — v0.5.29`）；annotated tag：`v0.5.29`（tag object `af7427a2e93955df40e4ff05794f605a99886aef` → `8de5b4f…`）；master 已 push。
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.5.29>；三个资产已上传并核对 digest（`evidence/gh-release-view.json`、`assets-sha256.txt`、`download-sha256.txt`）。
- tarball：`dsh-commander-0.5.29-release.tgz`，sha256 `d66d1caf8960c6721f3d1e2eb21c1914bc9dc3c74efaeaf0792003d578020c44`；`scripts.prepare` 已移除，version 0.5.29（`evidence/package-check.txt`）。
- desktop profile：`plugin_manager install_bundle` 成功，installed `dsh-commander 0.5.29`、`application=restart-required`、`restartReason=unmanaged-plugin`；安装后 client/window/native 哈希与构建产物一致（`evidence/install-verify.txt`）。
- **未自动重启 DSH**；安装后需要用户手动硬刷新（⌘R），若仍加载旧 Client 再手动完全退出重开 DSH。
- 仅 Client 半改动；Host / 状态机 / 路由 / native 未改。未在重启后的 live desktop 逐项点击验收；hover/focus/展开、触屏、FLIP、紧凑密度、空态实拍、多状态角标组合未额外截图验证；1x 像素测量允许 ±0.5px，字体渲染差异可能影响单像素级结果。
