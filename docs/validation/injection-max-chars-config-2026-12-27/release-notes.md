# v0.5.22 — 截断最大字符数可配置

指挥官设置页「指挥官」tab 新增「回复注入截断」卡：可填写「截断最大字符数」（默认 **8192**，合法范围 **1024–32768** 的整数，建议 2048–16384，单位 **Unicode 字符/码点**），显示当前生效值、默认值、单位与范围，并写明「管什么 / 不管什么」。

- **配置**：`ConfigRecord.injection.maxChars`，持久化在 commander 域 config 表 singleton；走既有 `GET/PUT /commander/config`。非法/越界/非整数返回 `400 invalid_request`（`injection.maxChars`）；Client 也先拦截并给出可读中文提示。
- **截断**：只控制 `[session-reply]` 注入整条文本的截断预算（含元数据行与截断标记）；`head = min(6144, bodyMax - 32)`、`tail = bodyMax - head - 32`、省略数 N 按实际保留头尾计算。默认 8192 行为不变；修复小上限时不给标记留预算导致超限的问题。
- **投递上限**：`PROMPT_TEXT_MAX=8192` 不合并——仍管指挥官聊天框手动消息；上下文注入准入上限取 `max(8192, maxChars)`，调大同步放宽，调小不收紧其它注入。
- **生效**：热更新，无需重启；下一次 `turn/end` 注入即用新值，已注入消息不回溯。安装本版后需用户手动重启 DSH 以加载新 Host 代码（未自动重启）。
- **验证**：typecheck PASS；全量 **1320/1320**；build / build:native PASS；verify-bundle ok；37 个 harness 全 PASS（`settings-v4` 63/63）。实测 20000 字回复：2000 → 整条 1994 / 头 1878 / 尾 0 / 省略 18138；16384 → 整条 16378 / 头 6144 / 尾 10118 / 省略 3754。

完整证据：`docs/validation/injection-max-chars-config-2026-12-27/REPORT.md`。
