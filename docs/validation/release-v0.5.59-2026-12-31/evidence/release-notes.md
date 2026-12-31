# dsh-commander v0.5.59 — 思考强度文案与模型选择器统一

## 修复（第 2 轮）

- 任务卡「会话模型 + 思考强度」chip 与浮窗「思考强度」值改为与 DSH 输入框模型选择器一致的口径：
  - 中文界面不再显示 `高`，统一显示 provider catalog 的英文名 `High`（`Off / Minimal / Low / Medium / High / Xhigh / Max`）。
  - 缺省显示 `Default`；Host 能从 `ctx.llm.resolveModelInfo()` 取得 `defaultEffort` 时显示对应 name（与选择器一致）。
  - 未知 effort id 原样显示；不本地化、不改写。
  - 口径来源：DSH 0.3.0-rc.5 `ModelSelect.tsx:155-163`（`efforts.find(id)?.name ?? effectiveEffort`；无档位用 `effort.providerDefault` 字面量 `Default`，zh/en 相同）。
- Host additive 字段 `TaskSessionModel.reasoningEffortLabel`（从 `ctx.llm.resolveModelInfo()` 的 reasoning 元数据解析；30s 缓存 / 1s 超时 / 失败回退）。
- 其它 7 类浮窗内容与行为、验收证据 chip 不悬停、chip 位置/样式/交互均不变。
- 测试：全量 1538/1538 PASS；`board-session-model.mjs` 49/49；`board-metric-tooltip.mjs` 105/105；全量 client harness 50 脚本 PASS；typecheck / build / verify-bundle PASS。
- 详见 `docs/validation/task-card-session-model-chip-effort-label-2026-12-31/REPORT.md` 与 `docs/validation/release-v0.5.59-2026-12-31/REPORT.md`。
- 安装返回 `restart-required`：需要用户手动完全退出并重开 DSH 后生效（未自动重启）。
