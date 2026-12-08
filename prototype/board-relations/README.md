# 任务卡「多关系视觉表达」· 三方案原型

> 日期：2026-12-07 · 一次性设计原型，只回答「一张卡同时命中 2~3 种关系时，怎么画才不叠框、不吵、还能扩展」。
> **不修改生产代码**：`BoardPage.tsx` / `styles.ts` / `board.ts` 均未改动；本目录独立预览。
> 数据为演示假数据，不接 store / SSE，不发请求，不写 localStorage。

---

## 0. 一句话结论

推荐 **方案 A「关系轨」**：把关系从「卡片外框」移到**卡片右缘的一条 4px 分段竖轨**上。1 种关系 = 1 段，2 种 = 2 段，3 种 = 3 段；轨是唯一载体，永不叠第二圈外框。悬停 / 键盘聚焦时，在卡侧展开一张关系清单；整组高亮时，组内轨提亮加宽并带对应色辉光，组外轨退成 2px 中性灰。新增关系类型 = 往注册表加一条定义 + 一个色槽，版式自动多一段，不改任何关系专属 CSS。

![同一状态、同一组卡：现状 vs 方案 A](shots/compare-baseline-vs-A.png)

现状的问题在对比图左侧：同一张卡命中依赖 + 会话时，外框一圈蓝虚线 + `::after` 一圈紫虚线；三关系卡再叠一次，卡片的边界被两层虚线吃掉，组高亮时整板都是「虚线框」。

---

## 1. 问题与现状核对（只读）

| 事实 | 位置 | 影响 |
|---|---|---|
| 关系视觉现在是「外框」：`outline` 画第一圈，`::after` 画第二圈 | `packages/dsh-commander/src/client/styles.ts:811-834` | 一张卡最多画 2 圈；第三种关系没有任何可见载体，只参与 BFS 高亮 |
| 卡片渲染只取 `relations[0]` / `relations[1]` 两种颜色 | `packages/dsh-commander/src/client/BoardPage.tsx:639-651` | 视觉与关系注册表脱节：注册了 3 种，界面只画 2 种 |
| 关系图已经是可注册的边：`BoardRelationEdge` + `DEFAULT_BOARD_RELATIONS` + 合并邻接表 + BFS | `packages/dsh-commander/src/client/board.ts:1228-1337` | **扩展点已经存在**，本次设计只需要换「每张卡怎么显示自己的关系种类」 |
| 依赖覆盖层只画依赖边 | `BoardDependencies.tsx`、`BoardPage.tsx:829-833` | 会话 / 目标这类「超边」没有线，也不应画两两连线（会变成 n² 面条） |
| hover / focus 触发 BFS 连通分量；组外 `opacity: .3`；卡片有 hover 抬升、焦点环、FLIP 移动 | `BoardPage.tsx:392-418`、`styles.ts:590-685`、`useBoardMotion.ts` | 新载体必须跟着卡走、不能自己动，也不能挡住键盘焦点环 |

设计边界：

- 不碰状态机、派发、Host 写入口；只改 Client 的关系视觉层。
- 不改看板五列、卡片信息层级、BFS 口径。
- 保持 dark 主题为主；浅色只做可行性验证。

---

## 2. 设计基线（三方案共用）

### 2.1 五种状态

| 状态 | 定义 |
|---|---|
| **单关系** | 一张卡只有 1 种直接关系（1 个前置 / 1 个下游 / 1 个共享会话 / 1 个同目标） |
| **双关系** | 同一张卡命中 2 种关系 |
| **三关系** | 同一张卡命中 3 种关系（当前产品没有第 3 种，原型用「同目标」演示扩展） |
| **组高亮** | hover / focus / 固定一张卡后，沿合并邻接表 BFS 得到的连通分量；组内关系载体全部点亮 |
| **暗淡** | 组外卡片；整卡降不透明度，关系载体从「颜色」退成「位置痕迹」 |

组高亮与暗淡是**同一个 BFS 结果的两面**，不是两个独立状态。下文每个方案的五态表会分开写，因为它们对载体的处理不同。

### 2.2 关系注册表（示意，非生产代码）

```ts
interface BoardRelationEdge {
  id: string                    // 稳定 id，写进 data-rel-kinds
  accent: string                // 关系色（CSS 变量）
  glyph: 'link' | 'session' | 'goal' | 'batch'
  order: number                 // 固定顺序，决定轨段 / token / 微条顺序
  kind: 'edge' | 'hyperedge'    // 只有 edge 画卡间线
  neighbors(task, ctx): readonly string[]
}
```

演示注册 3 种（第 4 种用 `?extra=1` 打开）：

| id | 名称 | 类型 | 图标 | 深色 | 浅色 | 说明 |
|---|---|---|---|---|---|---|
| `dependency` | 先后依赖 | edge | 两节点连线 | `#7FA6FF` | `#3563D6` | 前置 ⇄ 下游，无向边；唯一画卡间线的类型 |
| `session` | 共享会话 | hyperedge | 对话气泡 | `#C4B5FD` | `#7C3AED` | 同一 primarySession 下 ≥2 张可见卡 |
| `goal` | 同目标 | hyperedge | 同心圆 | `#5FD3C4` | `#0F8F80` | 演示「未来新增的关系」；同一目标/里程碑 |
| `batch` | 同批次 | hyperedge | 层叠页 | `#F2A6C0` | `#C2410C` | 仅 `?extra=1` 时注册，用于验证扩展规则 |

配色规则：

1. 关系色是**独立色槽**，不复用五列状态色（`#A9B8CD` / `#4FD1E0` / `#FF7E7E` / `#F2C15C` / `#57D9A3`）。
2. 关系载体永远只占很小的面积（4px 轨 / 15px token / 18px 封印），不铺大面积底色。
3. 颜色不是唯一通道：图例常驻、悬停清单有文字、多关系有数量/分段、卡片 aria-label 有种类。
4. 固定顺序 = 注册顺序：依赖 → 会话 → 目标 → 批次。不要按「先遇到谁」排序，否则同一种组合在不同卡上颜色顺序会漂移。
5. 新增色槽从下面 6 个里按顺序取，不在卡片里写死 hex：

| 槽位 | 深色 | 浅色 |
|---|---|---|
| 1 | `#7FA6FF` | `#3563D6` |
| 2 | `#C4B5FD` | `#7C3AED` |
| 3 | `#5FD3C4` | `#0F8F80` |
| 4 | `#F2A6C0` | `#C2410C` |
| 5 | `#E7C27D` | `#A16207` |
| 6 | `#C9E87E` | `#4D7C0F` |

---

## 3. 方案 A · 关系轨（推荐）

**一句话**：关系是卡的一条「侧边脊」，不是一圈「外框」。

![方案 A · 静止](shots/A-rest.png)

### 3.1 核心规则

| 项 | 规则 |
|---|---|
| 载体 | 卡片右缘内缩 4px 的一条 4px 竖轨；`top/bottom: 9px`，圆角，不占布局高度 |
| 单关系 | 整条轨 1 个颜色（关系色），不显示数字；颜色由图例解释 |
| 双关系 | 同一根轨等分成 2 段，段间 2px 卡背景色缝；不新增第二个框 |
| 三关系 | 同上 3 段；第 4 种仍是 4 段上限 |
| 4+ | 第 5 种起：前 3 段保留，第 4 段变成剩余色的 `linear-gradient` 色谱段；完整列表在悬停清单里，不在轨上堆 |
| 位置 | 右侧；避开左侧 hover 状态条，也不和标题右侧的徽标抢位 |
| 颜色 | 由注册表 `accent` 下发；CSS 只认 `--seg`，不认关系 id |
| 数字 | 静态不显示数量；数量与明细在悬停清单。段数回答「几种」，颜色回答「哪几种」 |
| 悬停 / 聚焦 | 卡右外侧浮出一张 238px 关系清单（见 3.3）；不改变卡片尺寸、不挤动布局 |
| 键盘 | 卡片 `tabIndex=0`；focus 与 hover 同一条通路；`Esc` 清高亮；`aria-label` 含「N 种关联：…」 |
| 动效 | 轨宽/亮度 `160ms`；组高亮时轨有同色 drop-shadow；卡 hover 的 `translateY(-1px)` 保持；FLIP 时轨是卡子节点，跟着 ghost 走 |

单关系 / 双关系 / 三关系并排：

![方案 A · 五态矩阵](shots/lab-A.png)

### 3.2 组高亮与暗淡

![方案 A · 组高亮](shots/A-group.png)

| 状态 | 轨 | 卡片 | 其他 |
|---|---|---|---|
| 组高亮（组内） | 4px → 5px，opacity 1，段色饱和，`drop-shadow(0 0 5px rel-primary)` | 保持原样；锚点边框染 50% 主关系色 | 依赖线只画组内边；会话/目标超边不画两两连线 |
| 组高亮（锚点） | 5px → 6px；主关系色辉光最强 | 边框染色，但**不加 outline** | 头部出现「整组 8 张 · 依赖 5 条 · 会话 1 组 · 目标 1 组」摘要 |
| 暗淡（组外） | 2px；所有段改成中性灰 `rgba(255,255,255,.24)`；去掉 filter | `opacity: .3`（强聚焦预设 `.16`） | 保留 2px 灰轨作为「这里有关联」的位置痕迹，不用颜色抢注意力 |
| 无关系 | 不渲染轨 | 正常 | hover 不会触发整板暗淡（BFS 组为 null） |

> 强暗淡预设见 `shots/A-dim.png`：`?variant=A&state=dim` 把组外压到 0.16，验证灰轨仍可辨；日常联动仍用 `.3`。

### 3.3 悬停展开内容

![方案 A · 三关系悬停清单](shots/A-hover.png)

浮层位置：卡右侧 +12px；右侧空间不够时翻到左侧；顶部按视口 clamp。内容模板：

```
这张卡的关联 3 种                      整组 8 张
[⇄] 先后依赖 2      前置 2 · 下游 0 · 关系数据模型对齐 / 卡片关系标记组件
[◉] 共享会话 2      3 张卡共享「看板关系重构」 · 关系数据模型对齐 / 关系索引缓存
[◎] 同目标 2        与 2 张卡同属「看板 0.3 · 关系表达」 · 关系类型扩展规则 / 多关系视觉验收
整组 8 张 · 依赖线已高亮 · Esc 取消
```

- 行 = 关系类型，数量 = 直接关联卡数（不含自己）。
- 依赖行用「前置 a · 下游 b」而不是笼统的「N 个」。
- 会话/目标行带共享对象的名字；名字只取快照，不发请求。
- 底部显示整组规模与「Esc 取消」，让用户知道高亮是可以退出的。

### 3.4 五态表现

| 状态 | 表现 |
|---|---|
| 单关系 | 1 段实色轨（4px），整卡只有这一条关系痕迹；不显示数字 |
| 双关系 | 同一根轨 2 段；没有第二圈、没有第二个角标 |
| 三关系 | 同一根轨 3 段；段数与图例共同回答「哪三种」 |
| 组高亮 | 组内轨提亮、加宽、带色辉光；锚点最宽；头部出现整组摘要；依赖线出现 |
| 暗淡 | 组外卡 `.3`；轨退成 2px 中性灰，只留位置痕迹；关系色全部退场 |

### 3.5 100+ 卡压力

![方案 A · 120 卡](shots/A-stress.png)

- 零垂直空间成本，列内每张卡还是原来的高度；100+ 卡只多出右缘的细色条。
- 单关系卡占多数时，整板呈现「右缘有细彩色脊」的节奏；比 120 张双层虚线安静得多。
- 代价：颜色是主通道，必须常驻图例；对色觉差异用户依赖图例文字与 aria-label。

### 3.6 优缺点

**优点**

- 只有一个载体，天然解决「多关系叠框」。
- 不占高度、不改变卡片布局，最适合 100+ 卡和现有紧凑卡片。
- 与 BFS 组高亮天然联动：轨就是卡的边缘，组一亮轨就亮。
- 与依赖连线同源：依赖仍是蓝线，但卡上的「有关系」由轨承担。
- 扩展成本最低：注册表加一条，轨自动多一段。

**缺点**

- 静态只靠颜色区分类别，需要图例；单关系时尤其像一条装饰边。
- 一张卡 5+ 关系时第 4 段色谱会变抽象，必须靠清单。
- 悬停清单是浮层，可能遮住相邻列；需要 flip/clamp，生产应放进 portal。
- 轨在右缘，和列滚动条/卡片边框距离近，需要内缩 + 对比度控制（原型已内缩 4px）。

---

## 4. 方案 B · 关系行

**一句话**：关系是卡片底部的一行「账目」，多关系并排记账，不扩框。

![方案 B · 三关系展开](shots/B-hover.png)

### 4.1 核心规则

| 项 | 规则 |
|---|---|
| 载体 | 卡片在 chips 与 footer 之间新增一行 18px「关系行」 |
| 单关系 | 1 枚 token：图标 + 计数；底部 1 色 1.5px 细线 |
| 双关系 | 2 枚 token 并排，共用一条双色下划线 |
| 三关系 | 3 枚 token 并排，共用三色下划线 |
| 4+ | 只显示 3 枚 + `+N`；完整列表在展开页 |
| 位置 | 卡片底部、footer 之上；下划线贴住行底，像一条「关系账本线」 |
| 颜色 | token 边框/图标/下划线取关系色；静态 token 文字保持中性 |
| 悬停 / 聚焦 | 卡底垂下一张「关系页」（`top: calc(100% - 5px)`），列出所有关系、计数、明细；不改变卡片高度、不挤动其它卡 |
| 键盘 | 与 A 相同：focus = hover；卡片 aria-label 汇总关系；Esc 清高亮 |
| 动效 | token 着色 140ms；下划线 160ms；关系页 `transform/opacity` 140ms；不参与 FLIP，卡整体移动 |

五态并排：

![方案 B · 五态矩阵](shots/lab-B.png)

### 4.2 组高亮与暗淡

![方案 B · 组高亮](shots/B-group.png)

| 状态 | 关系行 | 卡片 | 其他 |
|---|---|---|---|
| 组高亮（组内） | token 实色、底色 tint、下划线 2px 全亮 | 保持原样 | 锚点的行首从「关联」变成「本卡」；组摘要仍出现 |
| 组高亮（锚点） | token 边框更实；关系页展开 | 无外框 | 关系页头显示「关联 3 种 · 整组 8 张」 |
| 暗淡（组外） | token 去色 `grayscale(1)`；下划线降到 20% | `.3` | 关系行仍占高度，但不再抢颜色 |
| 无关系 | 不渲染关系行 | 正常 | 卡片比有关系卡矮约 24px |

### 4.3 五态表现

| 状态 | 表现 |
|---|---|
| 单关系 | 1 枚 token + 1 色下划线；信息最直白，但一行只放 1 个关系略重 |
| 双关系 | 2 枚 token 并排；不需要第二个载体 |
| 三关系 | 3 枚 token 并排；第 4 种起 3 + `+N` |
| 组高亮 | token 实色 + 下划线加粗；锚点行首变「本卡」；卡底关系页展开 |
| 暗淡 | 组外 token 去色/下划线变淡；整卡淡出 |

### 4.4 100+ 卡压力

![方案 B · 120 卡](shots/B-stress.png)

- 每张有关联的卡都多 18~22px；120 张卡时，列内滚动长度和视觉节奏都明显增加。
- 单关系卡也占一整行，信息密度换来了可读性；这是 B 的核心取舍。
- 100+ 规模下 B 是三者中最吵的：即使颜色克制，重复的「关联 + token + 下划线」仍形成第二层信息带。

### 4.5 优缺点

**优点**

- 「几种 + 分别是什么 + 各几张」在同一行就能读完，不依赖颜色图例。
- 无障碍最好：图标 + 文字计数 + aria-label；色觉差异用户也能数 token。
- 展开页是卡内语义，不需要侧栏或全局面板。
- 与既有 footer 的信息层级一致，落地时最容易复用现有卡片样式。

**缺点**

- 每张有关联的卡都增高，100+ 卡时列表更长、更吵。
- 单一关系占一整行，性价比低；关系少的看板会显得空。
- 卡底关系页会盖住下一张卡；列底还可能被 `overflow` 裁掉，生产需要 portal 或向上翻。
- token 数量上限 3，4+ 要 `+N`，静态不能一次看全。

---

## 5. 方案 C · 封印 + 关系检视栏

**一句话**：卡上只留一枚「封印」（数量 + 微条），细节全部交给右侧检视栏。

![方案 C · 静止](shots/C-rest.png)

### 5.1 核心规则

| 项 | 规则 |
|---|---|
| 载体 | 标题行最右端一枚 18×17px 封印；数量 + 底部微条 |
| 单关系 | 8px 实色圆点，**不显示数字**；大多数卡只有一种关系时最安静 |
| 双关系 | 数字 `2` + 底部 2 段微条 |
| 三关系 | 数字 `3` + 底部 3 段微条 |
| 4+ | 数字继续增长；微条最多 4 段，第 5 种起第 4 段用色谱段 |
| 位置 | 卡片右上角，紧贴标题行右端；不进入 chips/footer，不占额外高度 |
| 颜色 | 封印边框/圆点/微条取关系色；数字为正文色 |
| 悬停 / 聚焦 | 右侧滑出 268px 关系检视栏；不改变卡片布局 |
| 键盘 | focus 更新检视栏；检视栏内容可读、可复制；Esc 关闭 |
| 动效 | 封印 `scale(1.06)` 160ms；锚点外环 160ms；检视栏 180ms 滑入 |

五态并排：

![方案 C · 五态矩阵](shots/lab-C.png)

### 5.2 组高亮与暗淡

![方案 C · 三关系 + 检视栏](shots/C-hover.png)

| 状态 | 封印 | 卡片 | 其他 |
|---|---|---|---|
| 组高亮（组内） | 放大 1.06；边框/微条实色；单关系点变成带辉光的实心点 | 保持原样 | 检视栏出现：这张卡的关系 + 整组成员 + 关系类型图例 |
| 组高亮（锚点） | 放大 1.1；外圈 2px 同色光环 | 无外框 | 检视栏头显示卡片标题、状态、工作区、轮次 |
| 暗淡（组外） | 收成 5px 空心点；数字与微条隐藏 | `.3` | 只保留位置痕迹，不显示数量/颜色 |
| 无关系 | 不渲染封印 | 正常 | 检视栏不出现 |

### 5.3 五态表现

| 状态 | 表现 |
|---|---|
| 单关系 | 8px 实色点（无数字）；图例解释颜色 |
| 双关系 | `2` + 2 段微条；一眼知道「2 种」，微条给出颜色组合 |
| 三关系 | `3` + 3 段微条；不扩卡、不叠框 |
| 组高亮 | 封印放大/发光；锚点外环；右侧检视栏给出全量信息 |
| 暗淡 | 组外封印变 5px 空心点，数量和颜色都退场 |

### 5.4 100+ 卡压力

![方案 C · 120 卡](shots/C-stress.png)

- 三者中最安静：单关系只是一个 8px 点，多关系才出现数字。
- 大量卡片都是单关系时，整板像一排小 LED；安静，但「关系感」弱，容易被误读成状态点。
- 检视栏固定占 268px，会盖住最右一列；这是 C 的主要代价。

### 5.5 优缺点

**优点**

- 静态噪声最低，最适合 100+ 卡。
- 多关系的「几种」是明确数字，不依赖段数/图例。
- 检视栏是最完整的无障碍/键盘方案：文字列表、整组成员、图例、规则说明都在一个地方。
- 不占卡片高度，不改变看板布局。

**缺点**

- 单关系圆点与状态灯/未读点容易混淆；颜色是唯一类别线索。
- 细节在右侧，需要眼动；检视栏遮挡最右列。
- 检视栏是全局面板，hover 进入面板与离开卡片的时序要处理（原型用 pointerenter/leave + 130ms 延迟）。
- 单关系不显示数量，「有几种」在单关系时是隐含的（0/1 的区别）。

---

## 6. 三方案对比

| 维度 | A 关系轨 | B 关系行 | C 封印 + 检视 |
|---|---|---|---|
| 唯一载体 | 右缘分段轨 | 底行 token | 标题右封印 |
| 一眼看到「几种」 | 段数 | token 数 | 数字（多关系）；单关系无数字 |
| 一眼看到「分别是什么」 | 颜色 + 常驻图例；悬停清单 | 图标 + 颜色 + 计数 | 微条颜色；悬停检视栏 |
| 静态高度成本 | 0 | +18~22px / 有关系卡 | 0 |
| 100+ 卡噪声 | 低~中（彩色边） | 中~高（每卡一行） | 最低（点/小徽标） |
| 卡片被遮挡 | 悬停清单小面积 | 卡下关系页盖住下一张 | 检视栏盖住最右列 |
| 键盘可访问 | 好 | 好 | 最好（文字检视栏） |
| 扩展 5+ 关系 | 3 段 + 色谱段 | 3 token + `+N` | 数字 + 4 微条 + 色谱段 |
| 实现风险 | 低（注册表 + CSS + portal） | 中（新增行 + 浮层/裁切） | 中（新增检视栏 + 遮挡/时序） |
| 适合的场景 | 关系密集、卡片紧凑、依赖视觉优先 | 关系少但每条都要读清楚 | 卡片极多、关系细节按需查看 |

---

## 7. 推荐：方案 A「关系轨」

### 7.1 为什么是 A

1. **它真的只有一个载体**：一张卡再命中 3 种关系，仍然只有右缘这一条轨；没有 outline、没有 `::after`、没有第二枚角标。
2. **不付布局代价**：零高度、零宽度变化。B 每张有关系卡都要多一行，120 卡时是实打实的滚动长度和视觉噪声；A 在 100+ 卡上仍然是一列紧凑卡片。
3. **和现有关系语义最顺**：依赖是「卡与卡之间的边」，共享会话/同目标是「卡属于某个组」。A 把「这张卡有哪几类关系」集中到卡边缘，把「这张卡和谁相连」留给依赖线；职责清楚。
4. **组高亮最自然**：轨就是卡的边界，BFS 组出现时，组内轨变亮、组外轨变灰，用户不需要重新学习一套「外框」语言；相比 C 的右侧检视栏，A 的信息就在卡片上，不用眼动到屏幕右边。
5. **扩展最省**：新增关系 = 注册表加一条 + 一个色槽 + 图标；轨的模板不需要改。B 和 C 也能扩展，但 B 要处理 `+N`，C 要处理微条上限。

### 7.2 从 B / C 借来的两点

- **从 B 借「计数」**：A 的悬停清单用 B 的「图标 + 数量 + 明细」行结构，而不是只写一句「共享会话」。
- **从 C 借「常驻图例 + 组摘要」**：A 的工具栏保留关系图例；组高亮时用同一位置显示「整组 N 张 · 依赖 a 条 · 会话 b 组 · 目标 c 组」，避免颜色没有解释。

### 7.3 推荐方案的五态验收

| 状态 | 截图 | 验收点 |
|---|---|---|
| 单关系 | `shots/lab-A.png` 01 | 只有 1 段轨；没有外框；悬停有清单 |
| 双关系 | `shots/lab-A.png` 02 | 同一根轨 2 段；无第二载体 |
| 三关系 | `shots/A-hover.png` / `lab-A.png` 03 | 3 段 + 清单 3 行；锚点卡唯一 |
| 组高亮 | `shots/A-group.png` | 组内 8 张轨提亮加宽；锚点 6px；依赖线只画组内；组摘要出现 |
| 暗淡 | `shots/A-dim.png` | 组外 `.3`（强预设 `.16`）；轨 2px 中性灰；位置痕迹仍在 |
| 100+ | `shots/A-stress.png` | 120 张卡无外框、轨仍按卡出现、列高不变 |
| 扩展 | `shots/A-extra.png` | 注册第 4 种后锚点 4 段 + 清单 4 行，不改版式 |

### 7.4 什么时候选 B / C

- 如果团队更看重「不靠颜色也能读」→ 选 **B**，接受每卡多一行。
- 如果团队更看重「绝对安静 + 键盘检视」→ 选 **C**，接受右侧检视栏遮挡一列。
- 如果三者都想要：A 的轨 + B 的清单行 + C 的常驻图例，就是本推荐的实际组合。

---

## 8. 推荐方案的实现规则

> 下面是给生产实现的规格，不是本原型的代码。原型只用于评审。

### 8.1 数据：把「展示元数据」加进关系注册表

```ts
// packages/dsh-commander/src/client/board.ts
export interface BoardRelationEdge {
  id: string
  accent: string
  glyph: 'link' | 'session' | 'goal' | 'batch'
  order: number
  kind: 'edge' | 'hyperedge'
  neighbors: (task: TaskView, context: BoardRelationContext) => readonly string[]
}
```

- `accent` 保留现有字段，但值改为关系色变量（`var(--dshc-rel-dependency)` 等）。
- 新增 `glyph/order/kind`；`order` 只用于稳定排序，不参与 BFS。
- `DEFAULT_BOARD_RELATIONS` 已是数组，注册顺序即视觉顺序；不要按 `relationsByTask` 的遇到顺序画。
- `BoardRelationIndex.relationsByTask` 已经能给出每张卡的关系 id 列表；视觉层直接消费它，不再只取前两个。

### 8.2 卡片 DOM

```tsx
const relations = inGroup ? relationIndex.relationsByTask.get(task.id) ?? [] : []
const primary = relations[0]

<article
  className="dshc-board-card"
  data-rel-count={String(relations.length)}
  data-rel-kinds={relations.join(' ')}
  data-rel-group={inGroup ? 'true' : 'false'}
  data-rel-anchor={isAnchor ? 'true' : 'false'}
  data-rel-dim={dimmed ? 'true' : 'false'}
  style={{ '--dshc-rel-primary': accentOf(primary) }}
>
  …
  {relations.length > 0 ? (
    <span className="dshc-rel-rail" aria-hidden="true">
      {relations.slice(0, 4).map((id, i) => (
        <i key={id} className="dshc-rel-seg" style={{ '--seg': accentOf(id) }} />
      ))}
    </span>
  ) : null}
</article>
```

- 原有 `data-rel-chain` / `data-rel-active` / `data-rel-secondary` 可以删除；`data-rel-active` 的语义迁移到 `data-rel-anchor`。
- 不要再用 `outline` 或 `::after` 表达关系；`outline` 只留给 `:focus-visible`，`::before` 只留给 hover 状态条。
- 悬停清单放 portal / fixed 层，不放进卡片；卡片只负责 `data-rel-*` 和轨。

### 8.3 CSS

```css
.dshc-rel-rail {
  position: absolute; right: 4px; top: 9px; bottom: 9px; width: 4px;
  display: flex; flex-direction: column; gap: 2px;
  border-radius: 99px; pointer-events: none;
  opacity: .82; transition: width .16s ease, opacity .16s ease, filter .16s ease;
}
.dshc-rel-seg { flex: 1 1 0; min-height: 3px; border-radius: 99px; background: var(--seg); }
.dshc-board-card[data-rel-group='true'] .dshc-rel-rail {
  width: 5px; opacity: 1;
  filter: drop-shadow(0 0 5px color-mix(in srgb, var(--dshc-rel-primary) 50%, transparent));
}
.dshc-board-card[data-rel-anchor='true'] .dshc-rel-rail { width: 6px; }
.dshc-board-card[data-rel-anchor='true'] { border-color: color-mix(in srgb, var(--dshc-rel-primary) 50%, var(--dsw-alias-border-l1)); }
.dshc-board-card[data-rel-dim='true'] { opacity: .3; }
.dshc-board-card[data-rel-dim='true'] .dshc-rel-seg { background: var(--dsw-alias-border-l1); }
```

注意：

- 卡片原本的 `:focus-visible { outline: 2px solid ... }` 保持不变；关系不再用 outline。
- 不要给 `data-rel-group` 卡片加 `box-shadow: 0 0 0 1px ...` 之类的「环」，否则又会变成另一种外框；只在轨上做宽度/辉光/边框染色。
- 浅色主题下把 `--dshc-rel-*` 换成 8.2 的浅色槽位；检查 `#0F8F80`、`#C2410C` 在 `#FFFFFF` 上的对比度。
- 5+ 关系：取前 3 段，第 4 段用 `linear-gradient(180deg, c4 0 25%, c5 25% 50%, …)`；不要把 5 段硬塞进 100px 高度。

### 8.4 悬停清单（A 的展开）

- **触发**：`hover` / `focus-visible` / 键盘 focus；`activeTaskId` 的口径沿用现有 `hoveredTaskId ?? drawer?.taskId`。
- **位置**：卡右缘 +12px；右侧不足 `panelWidth + 20` 时翻到左侧；top 按视口 clamp；pointer 进出面板有 130ms 关闭延迟（原型已实现）。
- **DOM**：`role="status"` / `aria-live="polite"`，不抢焦点、不 trap focus；面板不拦截滚轮（`pointer-events: auto` 只用于文字选择/滚动）。
- **内容**：标题行「这张卡的关联 N 种 / 整组 M 张」；每行 `icon + label + count + detail + relatedTitles`；底部「整组 M 张 · 依赖线已高亮 · Esc 取消」。
- **空关系**：不显示面板，不触发整板暗淡。
- **窄屏**：右侧不足时翻左；再不足则改为 `position: fixed; left: 12px; right: 12px;` 的底部 sheet（生产可先不做，但要定义降级）。

### 8.5 与 BFS 整组高亮 / 暗淡的联动

现有逻辑不动，只新增视觉映射：

1. `activeTaskId = hoveredTaskId ?? drawer?.taskId ?? null`
2. `activeGroup = relationGroup(relationIndex, activeTaskId)`（BFS 连通分量）
3. 对每张卡：
   - `data-rel-group = activeGroup?.has(task.id)`
   - `data-rel-dim = activeGroup !== null && !activeGroup.has(task.id)`
   - `data-rel-anchor = activeTaskId === task.id`
4. 关系轨：
   - 组内：轨 4→5px、opacity 1、同色辉光；**每张卡保留自己的多色分段**，这样能看出它为什么在组里。
   - 锚点：轨 5→6px，边框染主关系色；这是「当前焦点」，不是关系种类。
   - 组外：轨 2px 中性灰；整卡 `opacity: .3`；不再显示关系色。
5. 依赖覆盖层：
   - 只对**组内**的依赖边画线（现有 `DependencyOverlay` 已按 `activeTaskId` 过滤；把过滤改成 `activeGroup` 即可）。
   - 会话 / 目标 / 批次是超边：**不画两两连线**。组内的高亮由每张卡的轨表达，组规模/组成由头部摘要和悬停清单表达。
6. 头部摘要（替换/扩展现有 session hint）：
   - `整组 N 张 · 依赖 a 条 · 会话 b 组 · 目标 c 组`
   - 会话提示可保留「共享会话标题」，但不要让它成为唯一解释。
7. 清除：
   - `Esc` / 点空白 / 关闭抽屉 → 清 `activeTaskId`；组高亮和暗淡同时恢复。
   - 键盘 focus 到组外卡：按现有 `onFocus` 逻辑切到新组，不保留旧组。

### 8.6 与 `board-motion` 的联动

- 轨是卡片的子节点，FLIP ghost 克隆卡片时自然带着轨；不要在飞行层单独画轨。
- 飞行期间（`data-motion='true'`）把轨的 `transition` 设为 `none`；落位后再恢复 160ms，避免宽度和位置同时动画。
- 组高亮的 `opacity` 不与 FLIP 的 `transform` 叠加；两者作用于不同属性，可以同时存在。
- `prefers-reduced-motion: reduce` 时，轨的宽度/辉光过渡设为 0；组高亮直接切换。
- 卡片 `hover` 的 `translateY(-1px)` 保持；轨随卡移动，不额外做位移动画。

### 8.7 无障碍

- 卡片 `aria-label`：`${title}。${n} 种关联：${labels.join('、')}`；0 关系时 `无关联`。
- 轨 `aria-hidden="true"`；颜色不承担唯一信息。
- 悬停清单 `aria-live="polite"`，只在 active 卡变化时更新，避免每帧播报。
- 键盘：Tab 聚焦即高亮；Esc 清除；Enter 仍保持现有「打开详情」语义，不改成固定组（原型里的 Enter 固定只是演示）。
- 颜色对比：轨是非文本图形，深色下 4px 色条对 `#171B23` 的对比度按 3:1 目标检查；浅色下同样。

### 8.8 边界情况

| 情况 | 规则 |
|---|---|
| 0 关系 | 不渲染轨；hover 不淡出整板 |
| 1 关系 | 1 段实色轨；无数字；图例解释颜色 |
| 2~3 关系 | 2~3 段；段数=种类数 |
| 4 关系 | 4 段（上限）；清单列全 |
| 5+ 关系 | 前 3 段 + 第 4 段色谱；清单列全；不增加轨宽度 |
| 同一邻居同时是依赖 + 会话 | 两种关系各一段；清单两行；不合并、不叠框 |
| 共享会话只有 1 张可见卡 | 不构成 session 关系（沿用 `SESSION_RELATION.neighbors` 的 ≥2 口径） |
| 依赖的另一端在筛选外 | 索引按 `boardVisibleTasks` 构建，不画、不计数 |
| 回收站/归档卡 | 不在看板列，不渲染轨 |
| 窄卡片（<210px） | 轨位置不变；chips 的 round 收起（现有 container query） |
| 颜色不足 | 图例 + 清单文字 + aria-label；不新增「仅颜色」的动作 |
| 关系类型很多 | 注册表继续加；视觉上限：4 段 + 清单；不要为每种关系新增 CSS 选择器 |

### 8.9 测试建议

- `tests/client/board.test.ts`：注册表顺序、`relationGroup` 合并三种关系、4 种关系仍只产生一个连通分量。
- `tests/client` BoardPage DOM：
  - 三关系卡只有一个 `.dshc-rel-rail`，段数=3；
  - 4 关系卡段数=4；
  - `data-rel-dim` 的组外卡不显示彩色段（或段背景为中性 token）；
  - 无关系卡没有轨；
  - `:focus-visible` 仍使用 outline，关系不使用 outline。
- 视觉回归：`A-rest` / `A-hover` / `A-group` / `A-dim` / `A-stress` 五张基线（可用本原型的截图作为参考）。
- 键盘：Tab 到卡 → 组高亮；Esc → 清除；Enter 仍打开详情。

---

## 9. 新增一种关系的扩展规则（SOP）

三个方案都不是「为依赖 + 会话写死两种」，扩展上限如下：

| 方案 | 1~4 种 | 5 种以上 | 新增一种时要改什么 |
|---|---|---|---|
| A 关系轨 | 1~4 段，一段一色 | 前 3 段 + 第 4 段色谱；清单列全 | 注册表加定义 + 色槽 + 图标；CSS 不变 |
| B 关系行 | 1~3 枚 token；4 种 = 3 枚 + `+1` | 3 枚 + `+N`；关系页列全 | 注册表 + 色槽 + 图标；行模板不变 |
| C 封印 + 检视 | 1~4 段微条；数字继续增长 | 4 段微条 + 色谱；检视栏列全 | 注册表 + 色槽 + 图标；封印模板不变 |

以「同批次」为例：

1. **注册**：在 `DEFAULT_BOARD_RELATIONS` 加一条 `BoardRelationEdge`：
   ```ts
   export const BATCH_RELATION: BoardRelationEdge = {
     id: 'batch',
     accent: 'var(--dshc-rel-batch)',
     glyph: 'batch',
     order: 3,
     kind: 'hyperedge',
     neighbors: (task, ctx) => ctx.batch.byBatch.get(task.batchId ?? '') ?? [],
   }
   ```
2. **色槽**：取第 4 个色槽（深 `#F2A6C0` / 浅 `#C2410C`）；不要复用状态色。若色槽不够，按 2.2 的表继续加，不在卡片里写 hex。
3. **语义**：超边必须只在同组 ≥2 张可见卡时成立；`neighbors` 返回同组其他卡；不要自己画两两连线。
4. **视觉自动生效**：轨多一段、token 多一枚/`+N`、封印数字 +1、微条 +1、图例 +1；不需要新增关系专属 CSS。
5. **文案**：补 `label`、`short`、`detail` 模板（例如「与 N 张卡同批『…』」）；i18n 的 zh/en 两套字典同改。
6. **验证**：1/2/3/4/5 种关系各截一张；确认 4 段上限、5+ 色谱段、清单仍列全；BFS 组仍只高亮连通分量；暗淡时灰轨仍可见。
7. **上限**：视觉上最多 4 段；第 5 种起不再增加分段数，用色谱段 + 清单承载。这样「新增关系」永远不会把卡片变宽或变高。

`?extra=1` 就是这条 SOP 的可运行 demo：注册「同批次」后，锚点从 3 段变 4 段，清单多一行，图例多一项，版式/卡片高度不变。

![方案 A · 注册第 4 种关系](shots/A-extra.png)

---

## 10. 原型使用与自检

### 打开

直接双击：

```
prototype/board-relations/index.html
```

或起静态服务（纯静态、无构建、无外部依赖）：

```bash
python3 -m http.server 4320 --directory prototype/board-relations
# http://127.0.0.1:4320/
```

### URL 参数

| 参数 | 取值 | 说明 |
|---|---|---|
| `variant` | `A` / `B` / `C` / `baseline` | 三方案；`baseline` 复刻现状双层虚线 |
| `state` | `rest` / `single` / `dual` / `triple` / `group` / `dim` / `stress` | 状态预设；`stress` 自动切 120 张 |
| `density` | `normal` / `120` | 24 张 / 120 张 |
| `theme` | `dark` / `light` | 默认深色 |
| `lab` | `1` | 五态矩阵（每方案 5 格 + 截图） |
| `extra` | `1` | 注册第 4 种关系「同批次」 |
| `variant=baseline&state=group` | — | 现状对照：双层虚线 |

### 交互

- 鼠标悬停 / Tab 聚焦卡片 → BFS 整组高亮 + 组外暗淡 + 关系清单/检视栏。
- 点击卡片 / Enter → 固定或取消固定整组（原型行为；生产 Enter 仍打开详情）。
- `Esc` / 点空白 → 清除。
- 底部浮条：`←` / `→` 切方案；状态/密度/主题下拉；`A/B/C` 对应三套；lab 页隐藏浮条，用顶部方案导航。
- 浅色主题仅用于确认色板可迁移，不是最终交付。

### 自检

```bash
node prototype/board-relations/probe.mjs
# 76/76 PASS
```

覆盖：三方案打开、单一载体、无虚线外框、单/双/三关系数量、BFS 组 8 张/组外 16 张、键盘 focus、五态矩阵 5 格、第 4 种关系扩展、120 张压力态。

### 截图

| 文件 | 说明 |
|---|---|
| `shots/compare-baseline-vs-A.png` | 同一组卡：现状双层虚线 vs A |
| `shots/baseline-group.png` | 现状对照（`baseline` + 组高亮） |
| `shots/lab-A.png` / `lab-B.png` / `lab-C.png` | 三方案五态矩阵 |
| `shots/A-rest.png` | A 静止 |
| `shots/A-hover.png` | A 三关系悬停清单 |
| `shots/A-group.png` | A 组高亮（固定） |
| `shots/A-dim.png` | A 强暗淡（组外 0.16） |
| `shots/A-stress.png` | A 120 张压力 |
| `shots/A-extra.png` | A 第 4 种关系扩展 |
| `shots/A-light.png` | A 浅色可行性 |
| `shots/B-hover.png` / `B-group.png` / `B-stress.png` | B 展开 / 组高亮 / 120 张 |
| `shots/C-rest.png` / `C-hover.png` / `C-stress.png` | C 静止 / 检视 / 120 张 |

### 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 壳 |
| `styles.css` | 主题、三套载体、五态矩阵、浮层 |
| `app.js` | 假数据、关系注册表、BFS、三套渲染、交互 |
| `shot.mjs` | Chrome CDP 截图（`--url --out --width --height --scale --full`） |
| `probe.mjs` | 交互与结构自检（76 项） |
| `shots/` | 设计稿截图 |

### 已知限制

- 数据全在内存，刷新还原；不接真实 store/SSE。
- 第 3 种关系「同目标」是**为演示扩展性造的未来关系**；当前生产只有依赖 + 共享会话。
- B 的关系页在列底部可能被列滚动容器裁切；生产应使用 portal 或向上翻转。
- C 的检视栏会遮住最右列；生产可考虑打开时把看板右 padding 让出，或改为可钉住的右侧栏。
- A 的悬停清单可能遮住相邻卡；原型已做左右翻转与视口 clamp，生产需要 portal 与 pointer 延迟。
- 浅色主题仅验证色板，不是最终设计稿。

---

## 11. 交付验收对照

- [x] 3 个候选方案，每个都有静态原型（`index.html?variant=A|B|C`）与截图。
- [x] 每个方案给出核心规则（颜色/形状/位置/动效）、优缺点、五种状态表现。
- [x] 一个明确推荐（A）+ 理由 + 实现规则（色板、图标、hover 展开、BFS 联动）。
- [x] 「新增关系类型」的扩展规则 + 可运行的 `?extra=1` demo。
- [x] 只新增 `prototype/board-relations/`，未改 `BoardPage.tsx` / `styles.ts` / `board.ts`，未安装/重启 DSH。
