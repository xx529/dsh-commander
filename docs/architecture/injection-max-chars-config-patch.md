# 「截断最大字符数」配置 · 契约补丁（2026-12-27）

> 状态：已实现
> 范围：`ConfigRecord.injection.maxChars` + `GET/PUT /commander/config` + 指挥官设置页「回复注入截断」卡；
> **不改** DSH 宿主核心，**不新增**表/路由/事件类型。
> 关联：`m2m3-contract-patch.md` §3.1（turn/end 注入截断）、`implementation-plan.md` §7.2。

## 1. 背景

`[session-reply]` 注入在 `buildInjectionText → truncateInjectionText` 固定按 8192 截断
（`INJECTION_TEXT_MAX`，头 6144 + 尾剩余预算）。投递准入 `deliver.ts` 的 `admit()` 也用写死的
`PROMPT_TEXT_MAX = 8192`，两处都是常量、无配置项。用户要求把「截断最大字符数」做成指挥官配置页可填数值。

## 2. 配置契约

`ConfigRecord` 增加可选顶级段：

```ts
export interface InjectionConfig {
  /** [session-reply] 注入整条文本的截断上限（Unicode 码点，含元数据行与截断标记）。 */
  maxChars?: number
}

export interface ConfigRecord {
  // ...
  injection?: InjectionConfig
}
```

- 默认值 **8192**（`INJECTION_TEXT_MAX`）；旧配置缺 `injection` 字段按 8192 解释，无需迁移。
- `defaultConfigRecord()` 写入 `injection: { maxChars: 8192 }`。
- 读取统一走 `resolveInjectionMaxChars(config.injection)`：缺省/非法/越界回退 8192。
- 合法范围：**1024–32768** 的整数（建议 2048–16384）。单位是 **Unicode 码点**（`Array.from(text).length`），不是字节。
- 持久化位置：`commander` 域 `config` 表的 singleton 记录（SQLite；key=`singleton`）的 `injection.maxChars`。

### 2.1 写入

`PUT /commander/config` 新增可选 `injection` 段：

```json
{ "injection": { "maxChars": 16384 }, "requestId": "req_xxx" }
```

- 只接受 1024–32768 的整数；非整数、越界、未知字段 → `400 invalid_request`，
  `field='injection.maxChars'`，错误信息带范围。
- `GET /commander/config` 始终回显解析后的 `injection.maxChars`（旧配置为 8192）。
- `PUT` 成功后沿用现有 `commander.config` SSE 广播与快照刷新；Client 读回新值。

## 3. 这个数管什么 / 不管什么

### 3.1 管：`[session-reply]` 注入截断预算

`buildInjectionText` 每次注入时读取当前配置（`getInjectionTextMax()`）：

- 元数据行（`truncated=true` 版本）占 L 个码点，正文预算 `bodyMax = max(1, maxChars - L)`。
- `headLen = min(6144, max(0, bodyMax - 32))`；`tailLen = max(0, bodyMax - headLen - 32)`。
  - 32 为截断标记预留（`\n…[truncated N chars]…` + 换行，最坏 26 码点）。
  - 默认 8192 且 L=119 时：`bodyMax=8073`、`headLen=6144`、`tailLen=1897`（与旧实现一致）。
  - 改小到 2000 且 L=119 时：`bodyMax=1881`、`headLen=1849`、`tailLen=0`。
  - 改大到 16384 且 L=119 时：`bodyMax=16265`、`headLen=6144`、`tailLen=10089`。
- `N = bodyChars - headLen - tailLen`，标记仍为 `\n…[truncated N chars]…`，按实际保留的头尾计算。
- 整条注入（正文 + 元数据行）≤ `maxChars`。
- 修正：旧公式 `headLen = min(6144, max - 1)` 在 `max < 6176` 时不给标记留预算，输出会超过 `max`；
  新公式 `headLen = min(6144, max - 32)` 修复该问题。`max >= 6176` 时与旧行为完全一致。

### 3.2 与 `PROMPT_TEXT_MAX`（投递上限 8192）的关系：分开控制，上下文准入随调大放宽

- `PROMPT_TEXT_MAX = 8192` **保持独立、不随该配置变**，继续约束：
  - 指挥官聊天框手动消息（`POST /commander/message` 校验 + `deliverUserMessage` 的 `admit()`）。
- **上下文注入**的投递准入上限 = `max(PROMPT_TEXT_MAX, maxChars)`：
  - 调大（如 16384）时，`[session-reply]` 按新上限截断后的整条文本可以投递，不被 8192 拒绝；
    其它上下文注入（看板改动、交接/依赖提醒、`[task-session-stopped]` 等）共享这个上下文准入上限。
  - 调小（如 2000）时只收紧 `[session-reply]` 的截断，**不会**收紧上下文注入的 8192 底限或用户消息的 8192 上限。
- 不把 `PROMPT_TEXT_MAX` 合并成同一个可调值：两者语义不同（用户输入硬上限 vs 回复注入截断预算）。

### 3.3 不管

- 指挥官聊天框手动消息仍限 8192 字符。
- `[task-session-stopped]` 通知的固定上限（回复 1200 / 整条 7000）。
- 轮换交接简报 `BRIEF_MAX_CHARS = 4096`。
- 消息环/消息通道的 `MESSAGE_MAX_CHARS = 8192`（头 6144 + 尾 2048）截断。
- `steer` 补充指令 `STEER_TEXT_MAX = 4000`。
- 不再引用 `config.ts` 中已删除的 `INJECTION_MAX_BYTES / INJECTION_HEAD_BYTES / INJECTION_TAIL_BYTES` 死常量。

## 4. 生效方式

- **热更新，无需重载/重启**：`GET/PUT /commander/config` 走既有 config store；`turn/end` 注入与上下文投递
  在每次调用时经 `stores.config.get()` 读当前值。
- 对**正在进行的会话**：下一次 `turn/end` 注入即按新值截断；已经注入的消息不回溯、不改写。
- 仅 Host 逻辑与 Client 设置页变化，不新增 `lib/` 文件或 boot `inject` 字段；发布后仍需按项目规则
  重装 desktop profile（安装是快照式），但本功能本身不需要为配置项再重启 DSH 才能生效（新 Host 代码需重启后加载）。

## 5. 前端契约

- 设置页「指挥官」tab 新增「回复注入截断」卡：
  - 输入框「截断最大字符数」，显示**当前生效值**徽标与说明（当前生效 / 默认 8192 / 单位 Unicode 字符（码点））。
  - 提示可填范围 1024–32768、建议 2048–16384；文案明确「管什么 / 不管什么」。
  - 客户端校验：非整数、越界在输入处显示可读中文错误并拒绝保存（不发 PUT）；
    Host 侧同样校验并返回 `400 invalid_request`。
- 字段属于 `injection` 段；`ConfigPatch.injection.maxChars`。`PUT` 成功后输入框与「当前生效」回显新值。

## 6. 兼容与回滚

- Host 旧 / Client 新：旧 Host 不认 `injection` 字段会 400；Client 回退显示默认 8192 并展示保存失败信息。
- Host 新 / Client 旧：`injection` 是加法字段，旧 Client 忽略；默认行为不变。
- 回滚：删除 `injection.maxChars`（或 PUT 回 8192）即回到默认；无需迁移。
