// 原生壳 IIFE 构建专用：替换 Web 壳 seed 的 `@deepseek-ai/dsh-client-ui-primitives`。
//
// 壳窗口没有 DSH 浏览器模块表，`MarkdownText` 不可用；这里改用零依赖的
// `WindowMarkdown`，让窗口页里的任务详情/材料预览也能渲染 Markdown。
import type { ComponentType } from 'react'
import { WindowMarkdown } from './window-markdown'

export interface MarkdownTextProps {
  text: string
  labels?: unknown
  streaming?: boolean
  variant?: 'body' | 'compact'
  omitHtml?: boolean
  textInteractionSource?: boolean
}

export const MarkdownText: ComponentType<MarkdownTextProps> = ({ text }) => <WindowMarkdown text={text} />
