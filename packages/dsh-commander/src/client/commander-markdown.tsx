/**
 * 指挥官聊天消息的 Markdown 渲染（DSH 页内浮层 / 会话预览用）。
 *
 * 普通会话的 ChatView 会把围栏交给 `conversation.chat.markdown.fence` HOC 槽位，
 * dsh-genui 就是挂在这个槽位上的；指挥官的浮层直接调用 primitives 的 `MarkdownText`，
 * 不经过 ChatView，所以拿不到该槽位。这里用 `MarkdownDelegateProvider.renderCode`
 * 把 `dsh-ui` 围栏接到指挥官自己的最小渲染器上；其它语言（含 math）保持宿主默认行为。
 *
 * 旧宿主没有 `MarkdownDelegateProvider` / `FenceCodeBlock` 时退化为普通 MarkdownText，
 * 不抛错、不影响既有消息渲染。
 */
import type { ComponentType, ReactNode } from 'react'
import {
  FenceCodeBlock, FenceMathBlock, MarkdownDelegateProvider, MarkdownText,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  FenceCodeBlockProps, MarkdownDelegateProviderProps, MarkdownFenceInfo, MarkdownLabels,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { DshUiFence, type DshUiTranslate } from './dsh-ui'

export interface CommanderMarkdownProps {
  text: string
  labels: MarkdownLabels
  t: DshUiTranslate
  streaming?: boolean
  variant?: 'body' | 'compact'
  omitHtml?: boolean
}

const Provider = MarkdownDelegateProvider as ComponentType<MarkdownDelegateProviderProps> | undefined
const Fence = FenceCodeBlock as ComponentType<FenceCodeBlockProps> | undefined
const MathFence = FenceMathBlock as ComponentType<{ code: string }> | undefined

export function CommanderMarkdown({ text, labels, t, streaming = false, variant, omitHtml }: CommanderMarkdownProps): ReactNode {
  const markdownProps = {
    text,
    labels,
    streaming,
    ...(variant === undefined ? {} : { variant }),
    ...(omitHtml === undefined ? {} : { omitHtml }),
  }
  if (typeof Provider !== 'function' || typeof Fence !== 'function') {
    return <MarkdownText {...markdownProps} />
  }
  const renderCode = (info: MarkdownFenceInfo): ReactNode => {
    if (info.lang === 'dsh-ui') {
      return (
        <DshUiFence
          code={info.code}
          t={t}
          renderRaw={() => <Fence lang="dsh-ui" code={info.code} streaming={info.streaming} labels={labels.code} />}
        />
      )
    }
    if (info.lang === 'math' && !info.streaming && typeof MathFence === 'function') {
      return <MathFence code={info.code} />
    }
    return <Fence lang={info.lang} code={info.code} streaming={info.streaming} labels={labels.code} />
  }
  return (
    <Provider renderCode={renderCode}>
      <MarkdownText {...markdownProps} />
    </Provider>
  )
}
