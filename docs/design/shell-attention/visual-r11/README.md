# 壳卡视觉原型（第 11 轮）

> 仅静态原型；**未改实现样式**。等用户选型后再落地。

## 方案 A · Signal Cards

- 截图：[深色](scheme-a-dark.png) · [浅色](scheme-a-light.png)
- HTML：[scheme-a.html](scheme-a.html)（`#light` 切浅色）
- 思路：低层级、信息密度高。左侧 3px 类型色条 + 小型类型徽章；卡头「类型 · 归属 · 计时」一行；reason/题干直接正文；命令用黑色等宽块；底部右侧主次按钮。
- 优点：实现成本最低（接近现结构），多卡时视觉噪音小，336 宽信息量最大。
- 取舍：层级偏平，审批准入的“危险感”主要靠黄条和按钮色，不如 B 强。

## 方案 B · Layered Focus

- 截图：[深色](scheme-b-dark.png) · [浅色](scheme-b-light.png)
- HTML：[scheme-b.html](scheme-b.html)（`#light` 切浅色）
- 思路：强层级。顶部 3px 渐变条 + 24px 类型图标 + 淡色 header band；命令区带 `TOOL · bash / COMMAND` 标签；按钮 pill；更重阴影/更大圆角。
- 优点：审批一眼可辨，命令与外框层次更清楚，和 DSH 原生卡更像。
- 取舍：实现成本中（新增 header band/icon/label/阴影），336 宽下每卡更高，多卡更早触发滚动。

## 推荐

- 若优先 **多卡同屏信息密度/实现成本**：选 A。
- 若优先 **审批安全感和品牌一致性**：选 B；建议只把 B 的 header band/图标/命令标签移植到现有结构，不整体重写。
