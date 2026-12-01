# 方案 B · 审批卡一次点击批准（第 8 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`02967ff`
> 只改审批卡交互；派发确认本轮不改；不推远端、不做 P1。

## 1. 改动

- `src/client/BubbleAttention.tsx`
  - 删除 `confirmAllow` 状态、`allowConfirm` 文案与 `setConfirmAllow` 传递链。
  - 审批「允许本次」按钮点击一次直接 `onApproval('allowed-once')`；发送中只显示 `提交中…`。
  - 「拒绝」保持一次点击直接 `rejected`。
  - 成功/失败清理由既有 `answerApproval` + 队列逻辑处理，卡片按原有路径关闭/切下一张。
- 派发确认卡**保留现有二次确认**（采用建议 → 确认派发）。本轮以审批为准，未改派发；「在面板中处理」等入口保留。
- harness：
  - `attention.mjs`：允许一次点击只发一次 POST，断言无「确认允许」。
  - 新增 `approval-reject.mjs`：拒绝一次点击只发一次 POST，无确认 UI，随后收卡。
  - runner/README 更新。

## 2. 风险（按要求记录）

单次点击批准降低了误触保护，尤其 `danger-full-access` 类审批。本轮按用户要求改；若后续需要防误触，另开任务做长按/短撤销窗口等，不放进本轮。

## 3. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           537/537 PASS
pnpm --filter dsh-commander build          window 621.61 kB PASS
pnpm --filter dsh-commander build:native   PASS（Rust 未改）
cargo check / cargo build                  PASS（仅既有 5 个 warning）
harness                                    attention 23/23, approval-reject 5/5, quick 10/10, 全套 PASS
```

## 4. 安装与重启

- 旧包备份：`/tmp/dsh-commander-before-round8-20261201-111546`
- 流程：`plugin_manager remove_bundle dsh-commander` → `install_bundle file:/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander`
- 安装结果：`application: restart-required`（`unmanaged-plugin`）
- 安装副本 `lib/window.js` SHA：`53e81cdca82d61d23197dd49eb0d74436f5304f51abda53d31542927b0f2f346`
- 安装副本「确认允许」字符串：**0**
- 安装后 WebKit 到 Host 的 SSE：**3 条**
- 重启作业：`com.dsh.commander.approval.restart.20261201`，最终消息后 90s 执行
- 日志：`restart-smoke.log`；截屏：`after-restart.png`

## 5. 用户复测

1. 审批卡点一次「允许本次」立即批准，不再出现「确认允许」；
2. 「拒绝」仍一次生效；
3. 批准/拒绝后卡片正常关闭或切下一张；
4. 派发确认仍保留「采用建议 → 确认派发」两步（本轮未改）；
5. 审批卡头/尺寸/失焦行为不回归。

## 6. 回滚

```bash
git revert 02967ff
# 重新 build，然后 plugin_manager remove/install：
# file:/tmp/dsh-commander-before-round8-20261201-111546/dsh-commander
# 重启 DSH
```

存储域数据保留在 `~/.dsh/storages`（域 commander），重装可读回。
