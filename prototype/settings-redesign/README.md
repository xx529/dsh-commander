# 指挥官设置 · v4 定稿

在 v3 基础上按三条拍板结论收口：插件缺失时保留工作区原始能力值只读展示、两个能力选项都禁用、立即换任改次要色。B 布局、单列卡片、紧凑工作区与历任列表保持不变。

本轮只改 `prototype/settings-redesign`，不改生产代码、不安装依赖、不重启 DSH。

> **仓库状态**：本任务只触达 `prototype/settings-redesign`，未修改任何 `packages` 文件。若并行任务在仓库内留下 materials / BoardPage 等改动，它们与本任务无关；本任务没有修改、暂存或回滚这些文件。

![v4 关键状态](shots/contact-sheet-v4.png)

## 打开

```bash
cd prototype/settings-redesign
python3 -m http.server 4321
# http://127.0.0.1:4321/            默认 B（v4）
# http://127.0.0.1:4321/gallery.html v4 画廊
```

也可以直接双击 `index.html`。A/C 仅作为 v1 历史：

- `index.html?variant=A`：v1 左侧导航
- `index.html?variant=C`：v1 长页锚点

| 参数 | 取值 | 说明 |
|---|---|---|
| `variant` | `B`（默认）/ `A` / `C` | B 为 v4 主方案；A/C 仅历史 |
| `module` | `commander` / `rotation` / `workspace` / `dispatch` / `appearance` | 初始模块 |
| `focus` | `accept` / `former` / `workspace` / `dispatch` / `timeout` / `appearance` | B 初始滚动到对应卡片 |
| `ws` | 工作区 id，如 `htdot` | 展开该工作区的摘要编辑器 |
| `capability` | `off` | 演示未安装 `dsh-capability-settings`；默认已安装 |
| `picker` | `1` | 初始展开会话选择器 |
| `theme` | `light` | 浅色预览 |
| `shot` | `1` | 隐藏底部原型浮条，用于截图 |
| `dirty` | `1` | 演示未保存态 |

底部浮条：B 主方案、历史 A/C、画廊、重置、截图模式；`⌘S` / `Ctrl+S` 保存当前模块，`Esc` 关闭浮层，`1/2/3` 切换版本。


## v4 三条定稿

| # | 拍板结论 | v4 落地 | 截图 |
|---|---|---|---|
| 1 | 插件缺失 + 已有 auto：保留原值只读展示，不强制写回 inherit | 下拉保持 disabled，但仍显示工作区原有值（如「自动选择能力」）；每行下方写明「当前值按继承处理，不会被改写」；列表上方保留未检测插件原因。 | `B-v4-capability-off.png` / `B-v4-capability-options.png` |
| 2 | 两个能力选项都禁用，已装/未装切换后状态一致 | 未安装：select + 两个 option 都 disabled，并展示「下拉选项预览」两项均禁用；已安装：两项正常可选。开关来回切换已验证一致。 | `B-v4-capability-options.png` |
| 3 | 立即换任弱化为 secondary | 按钮保留右侧与启用状态同一水平区域，颜色从 danger 改为 secondary。 | `B-v4-rotation.png` |

第 4 项确认：A/C 历史页的旧模型卡保留，不清除；v3/v4 主方案已无模型模块。

## v3 四条批注（已确认）

| # | 批注 | v3 实现 | 截图 |
|---|---|---|---|
| 1 | 模型这整个模块不需要了，在对话 session 就可以换 | 删除整个「模型与推理」卡；绑定摘要不再显示模型；指挥官只剩「会话绑定」+「验收权限」。保存指挥官只保留验收权限设置，不再提交 provider / model / reasoningEffort / agentPreset。 | `B-v3-default.png` / `B-v3-commander.png` |
| 2 | 文案改为「继承工作区能力」「自动选择能力」；未装 dsh-capability-settings 时不可用 | 两个 option 文案更新；未安装时 select 与两个 option 都 disabled，并显示「未检测到 dsh-capability-settings 插件」原因句。工作区卡内提供已安装 / 未安装演示开关，也可用 `?capability=off`。 | `B-v3-workspace.png` / `B-v3-workspace-off.png` |
| 3 | 超时与确认提醒一行一个配置 | Jev 超时、派发确认超时改为纵向 `field-stack`，每个输入框独占整行，标签、输入、范围说明按行排。 | `B-v3-timeout.png` |
| 4 | 立即换任位置改到右边 | 从卡片左下移到右侧，与「已启用」状态同一水平区域；底部不再保留孤立按钮。 | `B-v3-rotation.png` |

### 1. 删除「模型与推理」

- 指挥官 tab 现在只有两张卡：`会话绑定`、`验收权限`。
- 绑定摘要从「工作区 / 会话 / 模型」改为「工作区 / 会话 / 轮换」；页头模块 meta 从模型名改为「第 N 任」。
- 不再出现 Provider、模型、推理力度、Agent 预设，也不出现「模型与 API Key 由 DSH 统一维护」说明块或「查看模型配置」入口。
- 删除该卡后没有空白锚点、`data-focus="model"` 或悬空链接；模块顺序为绑定 → 验收。
- 保存指挥官 payload 只保留 `allowCommanderAccept`。模型在对话 session 或 DSH 模型设置里换，本面板不再维护。
- A/C 历史页仍保留 v1 的模型卡，仅用于对照，不是 v3 主方案。

### 2. 能力策略文案与插件缺失禁用

- 文案：`继承工作区能力` / `自动选择能力`。
- 已安装时：两个选项正常可选；权限模式下拉不受影响。
- 未安装时：`select` 和两个 `option` 都 `disabled`；下拉保留工作区原有值，不渲染空值或默认占位。
- 未安装时列表上方显示原因，并且每行策略下方追加只读说明：
  > 未检测到 dsh-capability-settings 插件。能力策略不可选；工作区原始值只读保留，按「继承工作区能力」处理，不会被改写。
- 未安装时额外展示「下拉选项预览」：`继承工作区能力` / `自动选择能力` 两项都带锁与删除线，标明「两项均禁用」。
- 已安装时两个选项正常可选；`已安装 / 未安装` 演示开关来回切换，select 与两个 option 的 disabled 状态一致。
- 工作区摘要、权限模式、白名单开关在插件缺失时仍正常工作。

### 3. 超时一行一个

`超时与确认提醒` 从两列 `fieldGrid` 改为 `field-stack`：

- Jev 超时（毫秒）：标签、输入框、范围说明各占一行。
- 派发确认超时（分钟）：同样独占整行。
- 不再左右并排，不再需要展开。

### 4. 立即换任靠右

- 「已启用」pill 与「立即换任」按钮放进同一个 `.b-binding-side`，位于卡片头部右侧。
- 卡片底部的 `.b-actions` 行被移除。
- 按钮保持危险色，避免把破坏性操作弱化成普通次要按钮。

## v2 → v3 变化

| 项目 | v2 | v3 |
|---|---|---|
| 指挥官模型 | 只读引用卡（Provider / 模型 / 推理力度 / Agent 预设） | 整卡删除；绑定摘要与页头也不再显示模型 |
| 指挥官结构 | 会话绑定 → 模型与推理 → 验收权限 | 会话绑定 → 验收权限 |
| 指挥官保存 | 只提交验收权限，但仍有模型展示 | 只提交验收权限，模型入口完全移除 |
| 能力策略 | `继承` / `自动选择` | `继承工作区能力` / `自动选择能力`；插件缺失时 disabled + 原因 |
| 能力插件状态 | 未处理 | 已安装 / 未安装演示开关，`?capability=off`；生产由 Host 检测 |
| 超时 | 两列并排 | 一行一个 |
| 立即换任 | 卡片左下 | 卡片右侧，与启用状态同行 |
| 截图 | v2 九张 | v3 十一张 |

## v3 → v4 变化

| 项目 | v3 | v4 |
|---|---|---|
| 插件缺失时的 auto | 禁用下拉，提示按继承处理 | 保留 auto 值只读显示；每行写明按继承处理、不会被改写 |
| 能力选项禁用 | select + 两个 option disabled | 保持；增加「下拉选项预览」直观展示两项均禁用；已装/未装切换验证 |
| 立即换任 | 右侧 danger | 右侧 secondary，位置与层级不变 |
| A/C 历史模型卡 | 保留 | 保留，不清除 |
| 截图 | v3 11 张 | v4 新增 3 张，其余沿用 v3 |

## 能力插件检测（生产做法）

不需要在 Client 里按包名猜，也不需要在浏览器里读 `node_modules`。Host 已经有唯一的软依赖解析入口：

`packages/dsh-commander/src/host/api/panel.ts`

- `resolvePanel(ctx)`：读取 `ctx.get('capabilityPanel')`；兼容工厂函数；调用后检查 `jev.rank` / `jev.apply` 是否都是 function。
- `panelPresence(ctx)`：返回 `present` / `absent`。
- 插件未安装、未启用、provide 形状不符、调用抛错，都会得到 `absent`；这与 `docs/research/capability-panel-api.md` 的实测口径一致。

生产接入建议：

1. Host 在 `GET /commander/state`（或只读 config 视图）增加 `capabilityPanel: 'present' | 'absent'`。
2. Client 读取这个只读字段，`absent` 时禁用两个能力 option 并显示原因，`present` 时正常可选。
3. 不要在 Client 端加载/检测插件包；Host 是唯一能访问 Cordis ctx 的地方。
4. 如果这个字段暂时不暴露，也可以先由 Host 在配置视图里返回布尔值，但不要用“工作区能派发”反推能力插件已安装。

## 数据结构与取舍

| 点 | 结论 | 实现 / 备注 |
|---|---|---|
| 插件缺失 + 已有 auto | **保留原值只读，不改写** | select disabled 显示 auto；行内说明该值按继承处理；保存不强制写回 inherit。 |
| 两个能力选项 | **未安装时都禁用** | select 与两个 option 同时 disabled；已安装时两项可用；演示开关切换后状态一致。 |
| 模型字段 | B 完全不显示、不提交 | A/C 历史页保留 v1 模型卡，不清除。 |
| 立即换任 | secondary，位置不变 | 仍在卡片右侧，与「已启用」同一水平区域。 |
| 历任任免时间 | 无结构冲突 | `FormerCommander` 已有 `startedAt` / `retiredAt`（number）；原型格式化展示；当前任起始用示例 `currentSince`。 |
| 工作区超过 20 行 | 紧凑行 + 可选滚动 | 生产建议加 max-height / 内滚动或按允许状态分组。 |

## 仍需确认

无剩余待确认项。三条结论已按用户拍板落地；A/C 历史页模型卡按第 4 项保留。

## v1 审计（仍然成立）

| 问题 | 证据 | 影响 |
|---|---|---|
| 五张卡直排，无页内导航 | `SettingsSection.tsx:417–1033` | 模块定位靠滚动 |
| 指挥官卡读写混排，保存按钮在卡底 | `:423–626`，保存 `:614–625` | 编辑后要滚到底保存 |
| 工作区每项常驻展开 | `:745–798` | 工作区多时下滚很久 |
| 必填 / 高级同权重 | 仅 `:214–217` 校验 Provider / 模型 | 不知道哪些必须先填 |
| 控件不统一 | 8 个原生 `dshc-check` + 1 个自定义 `dshc-switch`（`:816–830`） | 开关形态不一致 |
| 控件小、焦点弱 | `styles.ts:252–265`：30px 输入、15px checkbox | 键鼠 / 触控成本高 |
| 没有全局脏状态 | 五个保存按钮分散 | 不知道哪些模块改过 |
| 配置读取失败只在外观提示 | `:943` | 其他模块可能静默保存默认值 |

## B 布局的视觉规则

- 桌面内容宽 760px，单列卡片；卡片内字段纵向排列。
- 顶部 tab 与内容列左对齐；五个 tab 在窄屏用文字即可全部放下。
- 底部保存条常驻：脏状态、放弃、保存、上次保存时间。
- 页面只用一个品牌蓝做交互色；绿 / 琥珀 / 红只表达状态。
- 控件统一：输入框 34px、开关 36×20、下拉 34px；工作区行内下拉 28px、宽度 104/116px。
- 工作区约 48px 紧凑行；摘要按需展开；策略 / 权限始终在行内。
- 移动端 430px：DSH 侧栏隐藏，五个 tab 可见；工作区控件折行，保存条固定底部。

## 交互与状态

- 模块切换：顶部 tab；未保存草稿跨 tab 保留。
- 脏状态：输入、下拉、开关、滑块、工作区摘要都会点亮 tab 点、页头计数、保存条。
- 保存：校验 → spinner → `已保存 · 模块名` toast + 上次保存时间；成功才更新 baseline。
- 放弃：恢复 baseline。
- 校验：B 的指挥官不再校验模型字段；派发 Endpoint / 模型 / 超时范围仍校验。
- 绑定：选择工作区 → 选择已有会话 / 绑定新会话；即时生效，不进入草稿保存。
- 换任：确认框；按钮右侧；确认后当前会话写入历任，generation +1。
- 绑回：历任列表旧会话设为当前，不生成新简报。
- 能力插件演示：工作区卡内切换已安装 / 未安装；未安装时能力下拉 disabled，原因句可见。
- Jev 测试：独立 loading；不改自动派发门禁。
- 外观：原生壳改动保存后显示“重启 DSH 后生效”。
- 键盘：`⌘S` 保存，`Esc` 关闭浮层，`1/2/3` 切换版本；表格 / 折叠头支持 Enter / Space。

## 落地改动清单（v3）

| 文件 / 组件 | 动作 | 要点 |
|---|---|---|
| `settings/CommanderPane.tsx` | 删减 | 删除模型与推理卡；只留会话绑定 + 验收权限；保存 payload 去掉 provider / model / reasoningEffort / agentPreset |
| `settings/WorkspacesPane.tsx` | 修改 | 能力 option 文案；读取 Host 的 capabilityPanel 状态；absent 时 select + option disabled，显示原因 |
| `packages/dsh-commander/src/host/api/panel.ts` | 复用 | 已有 `resolvePanel` / `panelPresence`；把 present/absent 接到只读 state/config 字段 |
| `settings/DispatchPane.tsx` | 修改 | 超时区改为单列 field stack |
| `settings/RotationPane.tsx` | 修改 | 立即换任放进 binding card 右侧状态区 |
| `settings/Controls.tsx` / `draft.ts` | 保留 | 统一控件与 dirty / baseline / savedAt |
| `src/client/styles.ts` | 追加 | 能力禁用提示、单列超时、右侧换任；用 `--dsw-alias-*`；断点 760 |
| `src/client/locales.ts` | zh / en 同改 | 能力文案与原因、超时、换任、验收权限 key |
| `tests/client/settings-*.test.tsx` | 补 harness | 模型卡不存在、保存 payload 不含模型、能力 absent 禁用、超时单列、换任按钮位置 |

### 契约与边界（不变）

- 不改 Host 路由；保存仍走现有 config / workspaces 路由。
- 绑定 / 换任 / 绑回 / Jev 测试仍是即时动作，不进入草稿保存。
- 自动派发仍只是开关；没有“全部自动”、没有自动验收、没有新增工作区的捷径。
- 工作区仍来自 DSH 注册表；列表只维护白名单、摘要、策略、权限。
- Host 仍是唯一写者；Client 不直接写 `commander` 域。

### 验证

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build:client
node packages/dsh-commander/tests/client/harness/run-harness.mjs
```

生产落地只动 Client 文件；用户硬刷新即可。本次原型没有执行这些命令，也没有改 live。

## 截图

| 文件 | 说明 |
|---|---|
| `shots/contact-sheet-v4.png` | v4 关键状态拼图：默认 / 指挥官 / 次要色换任 / 工作区两态 / 超时 |
| `shots/B-v4-capability-off.png` | v4：未安装插件 + auto 原值只读态 |
| `shots/B-v4-capability-options.png` | v4 细节：两个能力选项均禁用 |
| `shots/B-v4-rotation.png` | v4：立即换任 secondary |
| `shots/B-v3-default.png` | v3 默认态：无模型模块 |
| `shots/B-v3-commander.png` | 指挥官剩余区块：绑定 + 验收 |
| `shots/B-v3-rotation.png` | 会话轮换：立即换任在右侧 |
| `shots/B-v3-rotation-history.png` | 历任指挥官列表 |
| `shots/B-v3-workspace.png` | 工作区：插件已安装 |
| `shots/B-v3-workspace-off.png` | 工作区：插件未安装，能力下拉 disabled |
| `shots/B-v3-workspace-summary.png` | 工作区：摘要展开 |
| `shots/B-v3-dispatch.png` | 派发设置顶部 |
| `shots/B-v3-timeout.png` | 超时一行一个 |
| `shots/B-v3-appearance.png` | 外观 |
| `shots/B-v3-mobile.png` | 430px 移动端 |
| `shots/gallery.png` | v4 画廊全页 |

## 历史

v1 的 A/C 仍可通过 `index.html?variant=A` / `variant=C` 进入；v2 的截图与说明保留在 `shots/B-v2-*.png` 和本文件的 v2→v3 对照中。v3 默认只推 B。

## 已知限制

- 纯本地演示：无 Host、无 SSE、无持久化；保存 / 绑定 / 换任 / 绑回 / 测试都只改内存。
- 能力插件状态在原型中是本地演示开关；生产必须由 Host 的 `panelPresence` 上报。
- 模型字段从 B 删除后，A/C 历史页仍有 v1 模型卡；这不是 v3 主方案。
- 历任任免时间字段已在 `FormerCommander` 中；原型展示用格式化示例。
- 工作区超过 20 行时仍未分页；需要生产补滚动容器或分组。
- 浅色主题是原型预览；生产由 DSH 主题接管。

## 文件

```
prototype/settings-redesign/
├── index.html      v3 B 布局原型 + A/C 历史
├── styles.css      DSH token + B 卡片 + 紧凑工作区 + 能力禁用 + 单列超时
├── app.js          状态、五模块、保存 / 校验 / 绑定 / 换任 / 绑回 / 能力演示
├── gallery.html    v4 画廊 + 三条定稿 + 能力检测 + 无待确认
├── gallery.css     画廊样式
├── shot.mjs        CDP 截图脚本
├── shots/          v1 / v2 / v3 截图
└── README.md       本文件
```
