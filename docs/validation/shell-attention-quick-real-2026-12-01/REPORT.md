# 有卡悬停真机不出输入框：根因与真机复测（第 14 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`2e32ff8`
> 不推远端、不做 P1。

## 1. 版本核对结论

排查开始时运行副本：

- `window.js` SHA：`1115aeb7c50661866c548c634549f1c8abce29ff49cdfce19b346e69ffb3f162`（第 13 轮客户端，正确）
- 原生壳 SHA：`57aa70e8dd0bb5b6703e3426c766a45343e5ab208ba64d4475d74c0d9e23b13a`（**仍是第 12 轮旧壳**）

第 13 轮源码已删除 `show_quick_input` 对 `body_mode == "stack"` 的拦截，但当时只重建了 JS/安装了旧原生壳，**没有重建 `build:native`**。Rust 侧仍在 `stack` 时直接 return，所以客户端 harness（只测 Web 端）28/28 全绿，真机 hover 却到不了 client。

## 2. 根因

1. 第 13 轮改动包含 `native/tauri/src/main.rs` 的 stack 拦截删除；
2. 交付时安装的原生壳仍是 `57aa70e8…`；
3. 真机 hover 命中 Rust `show_quick_input` → `if mode == "card"` 旧逻辑（stack 被拦截）→ 不发 `commander:quick-input`；
4. Client 完全没收到 quick 事件，因此不渲染 dock；卡片不消失但输入框不出现。

## 3. 改动

- 重建原生 release：**392dbe2e2eb5dc16fd8ec96dfb5e344b92559b119561c2df2ba251584a111062**。
- 在 `show_quick_input` 增加 `bubble-state.json` 诊断 note：
  - `quick:show`（已进入 hover quick）；
  - `quick:blocked:card`（仅 card 态拦截）；
  - 配合 `quick:close` 可判断路径是否走到。
- Client 不改：仍保留第 13 轮的 stack + 底部 quick dock。

## 4. 真机复测（真实鼠标，不是 harness）

测试卡：真实 `ask_user_question` 提问卡，浮球在屏幕右下。

| 动作 | bubble-state | 结果 |
|---|---|---|
| hover 浮球 | `quick:true, hover:true` | 卡片保留，底部输入条出现 |
| 移开鼠标 | `quick:false, hover:false` | 输入条收起，`/native/questions` 卡仍在 |

证据：

- [hover：卡片 + 输入条](real-hover-cards-input.png)
- [移开：卡片仍在、输入条收起](real-leave-cards-only.png)
- `bubble-state` 由 `quick:true` → `quick:false`；复测后问题接口仍返回同一张卡。

## 5. 验证

```text
typecheck / test 563 PASS / build 639.63 kB / harness 全 PASS
attention harness 28/28（有卡 hover 出输入、提交、离开只收输入）
cargo build（原生 release）PASS，仅既有 5 warning
```

harness 不能替代真机；本轮以第 4 节真实 hover/leave 为准。

## 6. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round13-20261201-154658`
- 安装副本：
  - `window.js`：`1115aeb7…`
  - native shell：`392dbe2e…`
- 安装后 WebKit SSE：3 条
- 重启作业：`com.dsh.commander.realhover.restart.20261201`，90s 后执行
- 真机截图/状态证据：本目录

## 7. 复测方法（用户）

1. 有卡时把鼠标放到**浮球**（不是卡片）上，保持 1 秒：应出现底部输入条，卡片保留；
2. 输入并回车：输入条收起，卡片仍在；
3. 移开鼠标：只收输入条，卡片仍在；
4. 无卡时行为不变（输入 + 六列计数）。

## 8. 回滚

```bash
git revert 2e32ff8
# 或从备份重装：
# file:/tmp/dsh-commander-before-round13-20261201-154658/dsh-commander
# 重启 DSH
```
