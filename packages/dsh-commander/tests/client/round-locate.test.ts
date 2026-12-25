// 轮次文本定位的纯选择器测试（DOM 行为由 harness/board-round-switch.mjs 覆盖）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorSelectors, canSwitchConversationSafely, chatNodeKeyForAnchor, conversationVisible } from '../../src/client/round-locate.ts'
import type { TaskRoundAnchorView } from '../../src/client/types.ts'

const anchor = (overrides: Partial<TaskRoundAnchorView> = {}): TaskRoundAnchorView => ({
  kind: 'report', round: 2, commanderSessionId: 'sess-c', messageId: 'msg-1', turnId: 7, seq: 9, at: 1, ...overrides,
})

test('chatNodeKeyForAnchor：按 DSH conversationContextKey 规则拼 input-message 的节点 key', () => {
  assert.equal(chatNodeKeyForAnchor(anchor()), '13:input-messagemsg-1')
  assert.equal(chatNodeKeyForAnchor(anchor({ messageId: undefined })), undefined)
  assert.equal(chatNodeKeyForAnchor(anchor({ messageId: '' })), undefined)
})

test('anchorSelectors：messageId 优先；无 messageId 时退回 data-chat-turn', () => {
  assert.deepEqual(anchorSelectors(anchor()), [
    '[data-chat-node-key="13:input-messagemsg-1"]',
    '[data-chat-turn="7"]',
  ])
  assert.deepEqual(anchorSelectors(anchor({ messageId: undefined })), ['[data-chat-turn="7"]'])
  assert.deepEqual(anchorSelectors(anchor({ messageId: undefined, turnId: undefined })), [])
  // 非法 turn（负数/非整数）不生成选择器。
  assert.deepEqual(anchorSelectors(anchor({ messageId: undefined, turnId: -1 })), [])
  assert.deepEqual(anchorSelectors(anchor({ messageId: undefined, turnId: 1.5 })), [])
})

test('布局保护：会话已可见不切换；窄屏（<768）即使会话不可见也不切换；宽屏才允许切主面板', () => {
  const fakeDoc = (visible: boolean, width: number): Document => ({
    querySelector: () => (visible ? {} : null),
    defaultView: { innerWidth: width },
  } as unknown as Document)
  assert.equal(conversationVisible(fakeDoc(true, 1024)), true)
  assert.equal(conversationVisible(fakeDoc(false, 1024)), false)
  // 会话已显示 → 只滚动/高亮，不调用任何 layout 方法。
  assert.equal(canSwitchConversationSafely(fakeDoc(true, 1024)), false)
  // 会话未显示 + 宽屏 → selectPanel 只改主面板，不动左右栏。
  assert.equal(canSwitchConversationSafely(fakeDoc(false, 1024)), true)
  // 会话未显示 + 窄屏 → selectPanel 会收起左侧抽屉，禁止调用。
  assert.equal(canSwitchConversationSafely(fakeDoc(false, 767)), false)
})
