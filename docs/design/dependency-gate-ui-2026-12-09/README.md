# 看板依赖档位 · 效果图（两档 · chip 浮层）

> 日期：2026-12-09 · 状态：静态设计原型（**不是生产代码**）
> 对应设计：`../dependency-gate-ui-2026-12-09.md` §11 / §13
> 上游决策：`docs/architecture/dependency-gate-acceptance-review-v2-2026-12-09.md`
> 主案：`done`（验收后，缺省）/ `report`（报告后）；`none` 已按 §12 删除，只在 `20-three-tier-compare` 里作回溯对照。

## 文件

| 文件 | 作用 |
|---|---|
| `mock.html` | 单页静态 mock；`?scene=cards\|before\|open\|confirm\|after\|undo\|reset\|drawer\|compare\|three\|sheetOpen\|sheetConfirm\|sheetAfter&w=1440\|1100\|570` |
| `mock.css` | 卡片 / 浮层 / 底部面板 / 抽屉样式 |
| `shots.sh` | Chrome headless 重出全部 22 张 PNG（2x） |
| `shots/01..22-*.png` | 效果图，索引见下 |

重出：

```bash
bash docs/design/dependency-gate-ui-2026-12-09/shots.sh
# 覆盖 Chrome：CHROME=/path/to/Chrome bash .../shots.sh
```

## 尺寸与配色

- 卡片外宽取 `docs/validation/workspace-chip-autowidth-2026-12-09/metrics-{1440,1100,570}.json`：
  **252.39 / 184.39 / 162.00**；内容宽 **226.39 / 158.39 / 136.00**。
- 浮层宽：1440 **260px**、1100 **218px**（= 列宽 − 8，左右各留 4），不越出列边界；
  570 改为全宽底部面板。
- 颜色：DSH 暗色 token（`--dsw-static-neutral-850 #212123` 等）+ `board-colors.ts`
  （proposed `#A9B8CD` / running `#4FD1E0` / blocked `#FF7E7E` / review `#F2C15C` / done `#57D9A3`）。

## 交互一句话

点逐边 chip → 浮层（当前档位 + 两档 + 恢复默认 + 打开完整依赖抽屉）→ 选「报告后」弹二次确认
（报告整理完即解锁，不等人验收；可解锁 N 个下游）→ 确认后 chip 回显 → 收紧回「验收后」立即生效 + 5 秒撤销。
`+N` 与「依赖已放行 · N」打开抽屉，不弹浮层；抽屉负责整条关系、审计、将来的删边/手动放行。

## 图索引

| 图 | 说明 |
|---|---|
| `shots/01-cards-1440.png` | 1440 六态（两档）：无依赖 / 被挡 / 已放行 / +N；无依赖 H=123，有依赖 H=141 |
| `shots/02-cards-1100.png` | 1100：短档位 1 枚 + `+N` |
| `shots/03-cards-570.png` | 570：单字形 `✓/◐` + `+N`；底行与依赖条均无溢出 |
| `shots/04-popover-before-1440.png` | ① 点 chip 前：目标 chip 焦点描边 |
| `shots/05-popover-open-1440.png` | ② 浮层展开：当前档位、两档、恢复默认、抽屉入口 |
| `shots/06-popover-confirm-1440.png` | ③ 验收后 → 报告后：二次确认 |
| `shots/07-popover-after-1440.png` | ④ 确认后 chip 回显（变绿）+ toast |
| `shots/08-popover-undo-1440.png` | ⑤ 收紧回验收后 + 5 秒撤销 |
| `shots/09-popover-reset-1440.png` | ⑥ 恢复默认（验收后） |
| `shots/10-compare-1440.png` | 缺省 done vs 人设 done：卡面完全一致 |
| `shots/11-drawer-1440.png` | 完整依赖抽屉：关系、审计、将来删边/放行 |
| `shots/12-popover-before-1100.png` | 1100 点 chip 前 |
| `shots/13-popover-open-1100.png` | 1100 浮层：空间不足，自动翻到 chip 上方 |
| `shots/14-popover-confirm-1100.png` | 1100 二次确认 |
| `shots/15-popover-after-1100.png` | 1100 确认后回显 |
| `shots/16-popover-undo-1100.png` | 1100 收紧 + 撤销 toast |
| `shots/17-sheet-open-570.png` | 570 底部面板：全宽、遮罩、Esc/点遮罩关闭 |
| `shots/18-sheet-confirm-570.png` | 570 面板内二次确认 |
| `shots/19-sheet-after-570.png` | 570 确认后：面板关闭、chip 变绿 |
| `shots/20-three-tier-compare-1440.png` | 三档对照（仅回溯；§12 已确认 none 待删） |
| `shots/21-drawer-1100.png` | 1100 完整依赖抽屉（两档） |
| `shots/22-drawer-570.png` | 570 完整依赖抽屉（两档，全屏） |

## 看图注意

- 页面脚本把每张卡的 `H / 内容宽 / dep·foot 是否溢出` 写进图注（`dep/foot ✓`）。
- 卡片上的「阻塞 N」是标题徽标；依赖条只画入边。
- 卡片**刻意不区分**缺省 done 与人设 done；差异只在浮层/抽屉的「默认 / 人设」。
- 570 图把单列居中是为了排版；真实看板是五列横向滚动，列宽不变。
- 上轮三档 14 张已全部替换；§12 的结论（两档、none 待删）未改。
