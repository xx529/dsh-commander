/**
 * `@deepseek-ai/dsh-client-ui-primitives` 由 Web 壳的静态模块表提供（React 同级 seed，
 * 服务端不发布类型），这里只声明本插件用到的 Markdown 渲染面；实现与普通会话 assistant
 * 消息共用（`MarkdownText`），所以样式/功能与聊天区一致。
 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type { ComponentType, MouseEvent, ReactNode } from 'react'

  export interface MarkdownLabels {
    code: {
      copyLabel: string
      copiedLabel: string
      toolbarLabels: { codeLabel: string; wrapLabel: string; unwrapLabel: string }
    }
    footnotes: string
  }

  export interface MarkdownTextProps {
    text: string
    streaming?: boolean
    labels: MarkdownLabels
    variant?: 'body' | 'compact'
    omitHtml?: boolean
    textInteractionSource?: boolean
  }

  /** 普通会话 assistant 文本的 Markdown 渲染器。 */
  export const MarkdownText: ComponentType<MarkdownTextProps>

  /** 普通会话 ChatView 用来给围栏挂自定义渲染器的上下文（DSH 0.3.x）。 */
  export interface MarkdownFenceInfo {
    lang: string
    code: string
    streaming: boolean
    meta?: string
  }

  export interface MarkdownDelegateProviderProps {
    children?: ReactNode
    renderCode?: (info: MarkdownFenceInfo) => ReactNode
  }

  export const MarkdownDelegateProvider: ComponentType<MarkdownDelegateProviderProps>

  export interface FenceCodeBlockProps {
    lang?: string
    code: string
    streaming?: boolean
    labels: MarkdownLabels['code']
  }

  export const FenceCodeBlock: ComponentType<FenceCodeBlockProps>
  export const FenceMathBlock: ComponentType<{ code: string }>

  /** 官方按钮（预览弹层 footer）。 */
  export interface ButtonProps {
    variant?: 'primary' | 'outline' | 'ghost'
    size?: 'sm' | 'md'
    disabled?: boolean
    autoFocus?: boolean
    className?: string
    'data-action'?: string
    onClick?: (event: MouseEvent<HTMLButtonElement>) => void
    children?: ReactNode
  }
  export const Button: ComponentType<ButtonProps>

  /** 官方 Modal：负责遮罩、Esc、焦点与右上角关闭。 */
  export interface ModalProps {
    open: boolean
    onClose?: () => void
    title?: ReactNode
    description?: ReactNode
    closeLabel?: string
    className?: string
    headless?: boolean
    footer?: ReactNode
    children?: ReactNode
  }
  export const Modal: ComponentType<ModalProps>
}
