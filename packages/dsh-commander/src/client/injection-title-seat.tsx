/**
 * Session-scoped 隐形座位：把当前会话的 Chat 快照交给预览标题桥。
 *
 * `conversation.session.header.utilities` 的 session-scoped 标准 props 带 `useChat`
 * （见 ui-chat 对 `SessionStandardProps` 的扩展），所以这里不需要 import 聊天包，
 * 也不依赖 shell 私有的 React context。
 */
import { useEffect, useLayoutEffect } from 'react'
import { publishInjectionTitles, withdrawInjectionTitles } from './injection-titles'

/** `useChat` 的选择器钩子最小面（返回值类型由选择器决定）。 */
export type UseChatLike = <T>(selector: (snapshot: unknown) => T) => T

export interface InjectionTitleSeatProps {
  /** shell 注入的 Chat 快照选择器；旧 shell 缺席时座位不发布任何标题。 */
  useChat?: UseChatLike
}

/** 空选择器：shell 没给 `useChat` 时仍满足 hooks 调用顺序。 */
const noChat: UseChatLike = <T,>(selector: (snapshot: unknown) => T): T => selector(undefined)

/**
 * 稳定选择器：每次都新传 `(value) => value` 会让 useSyncExternalStore 的 selector
 * memo 失效；模块级函数保证引用不变。
 */
const wholeSnapshot = (value: unknown): unknown => value

/**
 * 浏览器里用 layout effect：标题映射在 DOM 提交后、浏览器绘制前发布；
 * 服务端/无 DOM 环境退回普通 effect，避免 React 的 SSR useLayoutEffect 警告。
 */
const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * 渲染 null，只负责发布/撤回标题映射。
 * @param props - shell 注入的 `useChat`。
 * @returns null。
 */
export function InjectionTitleSeat(props: InjectionTitleSeatProps): null {
  const useChat = typeof props.useChat === 'function' ? props.useChat : noChat
  const snapshot = useChat(wholeSnapshot)
  // 只在快照变化时发布，不在每次变化前 withdraw：否则映射会被清空再发布，
  // 流式输出期间每个 commit 都会触发一次全页扫描。映射本身是整表替换，
  // 会话切换时新快照会覆盖旧 key，不会把上一个会话的标题写给新会话。
  useCommitEffect(() => {
    if (snapshot === undefined) {
      // shell 暂时没给快照：撤回旧映射，避免把上一个会话的标题写给新会话。
      withdrawInjectionTitles()
      return
    }
    publishInjectionTitles(snapshot)
  }, [snapshot])
  // 只有座位真正卸载才撤回映射，避免把映射留给下一个会话。
  useCommitEffect(() => () => { withdrawInjectionTitles() }, [])
  return null
}
