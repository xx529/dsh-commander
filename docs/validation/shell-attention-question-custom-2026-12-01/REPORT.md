# 提问卡每题自由输入（第 17 轮）

> 任务：`task_mx32asco3663ef` · 日期：2026-12-01 · 代码提交：`本轮自由输入提交`
> 不推远端、不做 P1。

## 1. 根因

`questions.ts` 早已支持 `custom` 字段、`draftComplete` 和 `buildAnswerPayload` 的单选/多选语义；缺的是壳卡 UI：选项渲染后没有 textarea，所以只能点选项。

## 2. 改动

- 每题选项下方新增 `textarea.dshcn-attn-peek-custom`，多行、占位符 `自定义回答（可选）…`，B 样式同宽。
- 单选：
  - 输入自定义文本即清空已选项；`buildAnswerPayload` 输出 `{selected:[], custom}`。
  - 再点选项会清空文本，选项胜出。
- 多选：文本与已选项合并，输出 `{selected:[...], custom}`。
- 校验沿用 `draftComplete`：文本非空算已答，不会因“同时有选项和文本”误判。
- 自动跳题：
  - Enter（非 Shift）自动进下一题；
  - 失焦且文本非空、焦点不在同一卡内时进下一题；
  - 草稿仍由父级 `drafts[view.id]` 保存，切题/切卡不丢。
- 保留免展开、只末题提交、三色点、TTL/404、悬停不灭卡、输入条共存、每窗 1 条 SSE。

## 3. 验证

```text
typecheck / test 564 PASS
build window 641.50 kB PASS
harness 全 PASS；attention 40/40
```

harness 覆盖：
- 每题 textarea 渲染；
- 单选纯文本提交（`selected:[] custom`）；
- 单选文本+选项（点选项清文本）；
- 多选选项+文本合并；
- 文本 Enter 自动跳题；
- 切题/返回草稿保留；
- 提交载荷逐字段断言。

336×900 三卡 + 输入 dock + 当前题 textarea：

```json
textareas: [{w:330,h:46.4,placeholder:"自定义回答（可选）…"}]
cards: [253.94, 306.38, 160.69]
stack: client 846, scroll 846 -> 无滚动
dock: 54
```

- [三卡 + 自由输入 + dock](three-cards-custom-textarea-336x900.png)
- [真机当前提问卡](real-question-card.png)

## 4. 安装/重启

- 旧包备份：`/tmp/dsh-commander-before-round17-20261201-163214`
- `window.js`：`14add4ad76427405418d9db0e1abb1435d6571ff99a5da20179666b073e13865`
- native shell：`089efcc3…`（本轮未改 Rust，沿用第 16 轮 1000 高度上限壳）
- WebKit SSE：3 条
- 重启作业：`com.dsh.commander.freetext.restart.20261201`，90s 后执行

## 5. 回滚

```bash
git revert 本轮自由输入提交
# 或从 /tmp/dsh-commander-before-round17-20261201-163214/dsh-commander 重装并重启
```
