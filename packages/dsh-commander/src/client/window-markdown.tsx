// 窗口页专用轻量 Markdown 渲染（无 DSH 依赖）：覆盖对话里常见的块级/行内语法，
// 包括标题、段落、有序/无序列表（含续行）、GFM 表格、代码块、引用、链接与行内标记。
import type { ReactNode } from 'react'
import { WindowImage, isLocalImagePath } from './window-image'
import { DshUiFence } from './dsh-ui'
import { createTranslate } from './locales'

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s+(.*)$/
const HEADING = /^(#{1,4})\s+(.*)$/
const FENCE = /^```([A-Za-z0-9_+-]*)\s*$/
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/

/**
 * 把 commander assistant 消息渲染为 Markdown。`sessionId` 用于解析本地/相对图片路径。
 * `locale` 只影响 ```dsh-ui 围栏降级提示的语言（默认 zh）。
 */
export function WindowMarkdown({ text, sessionId = '', locale = 'zh' }: { text: string; sessionId?: string; locale?: string }): ReactNode {
  return <div className="dshcn-md">{parseBlocks(preprocess(text), sessionId, createTranslate(locale))}</div>
}

function preprocess(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    // 跨行链接 `[text](\n/url)` 合并成一行，避免 URL 泄漏成普通文本。
    .replace(/\]\s*\(\s*\n\s*/g, '](')
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function parseBlocks(input: string, sessionId: string, t: (key: string, vars?: Record<string, string | number>) => string): ReactNode[] {
  const lines = input.split('\n')
  const nodes: ReactNode[] = []
  let index = 0
  let key = 0
  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (line.trim() === '') {
      index += 1
      continue
    }
    const fence = FENCE.exec(line.trim())
    if (fence !== null) {
      const lang = fence[1] ?? ''
      const body: string[] = []
      index += 1
      let closed = false
      while (index < lines.length && !/^```\s*$/.test(lines[index]?.trim() ?? '')) {
        body.push(lines[index] ?? '')
        index += 1
      }
      if (index < lines.length) {
        closed = true
        index += 1
      }
      const code = body.join('\n')
      if (lang.toLowerCase() === 'dsh-ui') {
        // dsh-ui 围栏：能解析就渲染组件；非法 JSON / 未闭合 / 未知组件等回退原文 + 提示。
        nodes.push(
          <DshUiFence
            key={key++}
            code={code}
            closed={closed}
            t={t}
            renderRaw={() => (
              <pre className="dshcn-md-pre" data-lang={lang}>
                <code>{code}</code>
              </pre>
            )}
          />,
        )
      } else {
        nodes.push(
          <pre key={key++} className="dshcn-md-pre" data-lang={lang}>
            <code>{code}</code>
          </pre>,
        )
      }
      continue
    }
    const heading = HEADING.exec(line)
    if (heading !== null) {
      const level = Math.min(4, heading[1]?.length ?? 1)
      const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4'
      nodes.push(<Tag key={key++} className="dshcn-md-h">{inline(heading[2] ?? '', key, sessionId)}</Tag>)
      index += 1
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line.trim())) {
      nodes.push(<hr key={key++} />)
      index += 1
      continue
    }
    // GFM 表格：当前行以 | 开头，下一行是分隔行。
    if (line.trimStart().startsWith('|') && TABLE_SEPARATOR.test(lines[index + 1] ?? '')) {
      const header = splitTableRow(line)
      index += 2
      const rows: string[][] = []
      while (index < lines.length && (lines[index] ?? '').trimStart().startsWith('|')) {
        rows.push(splitTableRow(lines[index] ?? ''))
        index += 1
      }
      nodes.push(
        <table key={key++} className="dshcn-md-table">
          <thead>
            <tr>{header.map((cell, cellIndex) => <th key={cellIndex}>{inline(cell, key + cellIndex, sessionId)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => <td key={cellIndex}>{inline(cell, key + rowIndex * 10 + cellIndex, sessionId)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>,
      )
      continue
    }
    if (line.trimStart().startsWith('>')) {
      const quoted: string[] = []
      while (index < lines.length && (lines[index] ?? '').trimStart().startsWith('>')) {
        quoted.push((lines[index] ?? '').trimStart().slice(1).trim())
        index += 1
      }
      nodes.push(<blockquote key={key++}>{inline(quoted.join('\n'), key, sessionId)}</blockquote>)
      continue
    }
    if (LIST_ITEM.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items: string[][] = []
      while (index < lines.length) {
        const match = LIST_ITEM.exec(lines[index] ?? '')
        if (match !== null) {
          items.push([match[2] ?? ''])
          index += 1
          continue
        }
        // 续行（缩进 ≥2 空格）并入上一项。
        const current = lines[index] ?? ''
        if (items.length > 0 && /^\s{2,}\S/.test(current)) {
          items[items.length - 1]?.push(current.trim())
          index += 1
          continue
        }
        break
      }
      const Tag = ordered ? 'ol' : 'ul'
      nodes.push(
        <Tag key={key++} className="dshcn-md-list">
          {items.map((item, itemIndex) => <li key={itemIndex}>{inline(item.join(' '), key + itemIndex, sessionId)}</li>)}
        </Tag>,
      )
      continue
    }
    const paragraph: string[] = []
    while (index < lines.length) {
      const current = lines[index] ?? ''
      if (
        current.trim() === ''
        || FENCE.test(current.trim())
        || HEADING.test(current)
        || LIST_ITEM.test(current)
        || current.trimStart().startsWith('>')
        || (current.trimStart().startsWith('|') && TABLE_SEPARATOR.test(lines[index + 1] ?? ''))
        || /^(-{3,}|\*{3,})\s*$/.test(current.trim())
      ) break
      paragraph.push(current)
      index += 1
    }
    nodes.push(<p key={key++} className="dshcn-md-p">{inline(paragraph.join('\n'), key, sessionId)}</p>)
  }
  return nodes
}

function parseImageToken(token: string): { alt: string; src: string } | undefined {
  const match = /^!\[([^\]\n]*)\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+["'][^)]*["'])?\s*\)$/u.exec(token)
  if (match === null) return undefined
  return { alt: match[1] ?? '', src: match[2] ?? match[3] ?? '' }
}

function inline(text: string, seed: number, sessionId = ''): ReactNode[] {
  const pattern = /(!\[[^\]\n]*\]\([^)\n]+\))|(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g
  const nodes: ReactNode[] = []
  let last = 0
  let key = seed * 1000
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) pushText(nodes, text.slice(last, match.index), key++, sessionId)
    const token = match[0]
    if (token.startsWith('![')) {
      const image = parseImageToken(token)
      if (image !== undefined && image.src !== '') {
        nodes.push(<WindowImage key={key++} src={image.src} alt={image.alt} sessionId={sessionId} />)
      } else {
        pushText(nodes, image?.alt ?? token, key++, sessionId)
      }
    } else if (token.startsWith('`')) {
      const content = token.slice(1, -1)
      if (isLocalImagePath(content)) {
        nodes.push(<WindowImage key={key++} src={content.trim()} alt={content.trim()} sessionId={sessionId} />)
      } else {
        nodes.push(<code key={key++} className="dshcn-md-code">{content}</code>)
      }
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>)
    } else {
      const link = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/.exec(token)
      if (link !== null && /^https?:\/\//i.test(link[2] ?? '')) {
        nodes.push(<a key={key++} href={link[2]} target="_blank" rel="noreferrer">{link[1] ?? ''}</a>)
      } else if (link !== null && isLocalImagePath(link[2] ?? '')) {
        // 指向本地图片的普通 markdown 链接：按图片渲染，避免只剩标题。
        nodes.push(<WindowImage key={key++} src={(link[2] ?? '').trim()} alt={link[1] ?? ''} sessionId={sessionId} />)
      } else if (link !== null) {
        // 本地绝对路径不是可点击链接：只显示标题，避免长 URL 泄漏成一坨文本。
        pushText(nodes, link[1] ?? '', key++, sessionId)
      } else {
        pushText(nodes, token, key++, sessionId)
      }
    }
    last = match.index + token.length
  }
  if (last < text.length) pushText(nodes, text.slice(last), key++, sessionId)
  return nodes
}

/** 文本片段：识别裸本地图片路径（绝对/相对/file://）并渲染成图片，其余保持纯文本。 */
function pushText(nodes: ReactNode[], text: string, key: number, sessionId = ''): void {
  const lines = text.split('\n')
  lines.forEach((line, lineIndex) => {
    if (lineIndex > 0) nodes.push(<br key={`${key}-br-${lineIndex}`} />)
    if (line.length === 0) return
    const tokens = line.split(/(\s+)/u)
    tokens.forEach((token, tokenIndex) => {
      if (token === '') return
      if (/^\s+$/u.test(token)) {
        nodes.push(token)
        return
      }
      if (isLocalImagePath(token) && !token.startsWith('![')) {
        const clean = token
          .replace(/^[([{'"`]+/u, '')
          .replace(/[)\]}>.,;:!?，。；：！？）】」』]+$/u, '')
        nodes.push(<WindowImage key={`${key}-img-${lineIndex}-${tokenIndex}`} src={clean} alt={clean} sessionId={sessionId} />)
        return
      }
      nodes.push(token)
    })
  })
}
