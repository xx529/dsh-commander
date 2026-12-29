## v0.5.35 — 任务卡成员计数合并为一枚「智能体 N」

### 调整

- 按用户反馈「我这个对话只有 6个智能体，为什么这里显示了2个 6」：任务卡指标带只渲染**一枚**「智能体 N」胶囊（机器人 `agents-outline` 图标 + N = `sessionMembers.subagents` 总数），context 之后、priority 之前。
- 不再显示原 subagents / teammates 两枚胶囊（删除 users-outline 图标与对应 accent）；teammate ⊆ subagent，同一批人不再被数两次。
- 悬停/无障碍文案：中文「智能体 {n}：子 agent {n}，其中 teammate {teammates}」、英文 `Agents {n}: {n} subagents, including {teammates} teammates`；teammates=0 时如实写 0。
- 0 / 无数据 / 旧 Host 缺字段仍不显示；HOST 字段、统计口径、刷新机制与其它指标顺序均未改。

### 验证

- typecheck PASS；全量 **1373/1373**；build / verify-bundle PASS（client 1,312,821 B）；全量 client harness 41 脚本 / **1447 checks**。
- Chrome 生产构建 before/after 几何 **1152/1152**（24 场景：明暗 × 1440/1024 × 自然 + 强制 252/220/196/164，9 卡）。
- before 11 枚成员胶囊（4 卡 2 枚 + 3 卡 1 枚）→ after 6 枚（有成员数据的 6 卡各恰 1 枚；0 枚卡 3 张）；每卡成员胶囊数 max=1。
- 12 张 before/after 截图（明暗、1440/1024、164 窄卡；含截图同款 6/6 running 与 14/14 review）。

### 安装后生效

- 仅 Client 侧改动（`lib/client.js` 重建、共享 locale 的 `lib/window.js` 重建；Host / native 未改）。
- 已安装 desktop profile v0.5.35，**未自动重启 DSH**：请手动硬刷新（⌘R）；若仍加载旧 Client，再手动完全退出并重开 DSH。
