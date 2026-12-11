/**
 * Session-scoped 隐形座位：把当前会话的 Chat 快照交给预览标题桥。
 *
 * `conversation.session.header.utilities` 的 session-scoped 标准 props 带 `useChat`
 * （见 ui-chat 对 `SessionStandardProps` 的扩展），所以这里不需要 import 聊天包，
 * 也不依赖 shell 私有的 React context。
 */
import { useEffect } from 'react'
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
 * 渲染 null，只负责发布/撤回标题映射。
 * @param props - shell 注入的 `useChat`。
 * @returns null。
 */
export function InjectionTitleSeat(props: InjectionTitleSeatProps): null {
  const useChat = typeof props.useChat === 'function' ? props.useChat : noChat
  const snapshot = useChat((value) => value)
  useEffect(() => {
    if (snapshot === undefined) return
    publishInjectionTitles(snapshot)
    return () => { withdrawInjectionTitles() }
  }, [snapshot])
  return null
}
