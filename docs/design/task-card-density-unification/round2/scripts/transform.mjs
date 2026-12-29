#!/usr/bin/env node
/**
 * 第 2 轮：把 v0.5.41 的真实 before-detailed.html 变成 after-detailed / after-compact 静态原型。
 *
 * 只做 DOM 层的小手术（不运行 React、不改生产构建）：
 *  - 把页脚操作条里的密度按钮搬到「标题行右端」（.dshc-board-card-head 的末尾），
 *    改名为 .dshc-board-card-density-anchor；顶行 padding 保持基线值（无槽位）；
 *  - 紧凑态只保留「顶行 + 标题（+ 行内按钮）+ 指标胶囊行」，其余正文节点删除；
 *  - 注入 proposal.css，更新工具栏「详细/紧凑」选中态。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES ?? '/tmp/dshc-harness-modules/node_modules'
const { JSDOM } = createRequire(resolve(modules, 'harness-anchor.cjs'))('jsdom')
const beforeHtml = readFileSync(resolve(root, 'evidence/before-detailed.html'), 'utf8')
const css = readFileSync(resolve(root, 'prototype/proposal.css'), 'utf8')

const DETAILED_LABEL = '折叠为紧凑卡'
const COMPACT_LABEL = '展开为详细卡'

function toAfter(mode) {
  const dom = new JSDOM(beforeHtml)
  const doc = dom.window.document
  const board = doc.querySelector('.dshc-board')
  if (board === null) throw new Error('no .dshc-board in before html')

  // 1) detailed after: move density toggle from footer action strip to title-row right anchor
  for (const card of doc.querySelectorAll('.dshc-board-card')) {
    const actions = card.querySelector('.dshc-board-card-actions')
    if (actions === null) throw new Error(`card ${card.dataset.taskId} has no actions`)
    const toggle = actions.querySelector('[data-action="toggle-density"]')
    if (toggle === null) throw new Error(`card ${card.dataset.taskId} has no density toggle`)
    const sep = toggle.nextElementSibling
    if (sep !== null && sep.classList.contains('dshc-board-card-action-sep')) sep.remove()
    toggle.remove()
    if (actions.querySelector('button') === null) actions.remove()

    const anchor = doc.createElement('button')
    anchor.setAttribute('type', 'button')
    anchor.className = 'dshc-board-card-icon dshc-board-card-density-anchor'
    anchor.dataset.action = 'toggle-density'
    anchor.dataset.targetDensity = 'compact'
    anchor.setAttribute('title', DETAILED_LABEL)
    anchor.setAttribute('aria-label', DETAILED_LABEL)
    anchor.setAttribute('aria-expanded', 'true')
    anchor.innerHTML = toggle.innerHTML
    const head = card.querySelector('.dshc-board-card-head')
    if (head === null) throw new Error(`card ${card.dataset.taskId} has no head`)
    head.appendChild(anchor)
  }

  // 2) compact after: same card, only top row + title row + metrics capsule row remain
  if (mode === 'compact') {
    for (const card of doc.querySelectorAll('.dshc-board-card')) {
      for (const child of [...card.children]) {
        const keep = child.classList.contains('dshc-board-card-top')
          || child.classList.contains('dshc-board-card-head')
          || child.classList.contains('dshc-card-metrics')
        if (!keep) child.remove()
      }
      card.dataset.density = 'compact'
      const anchor = card.querySelector('.dshc-board-card-density-anchor')
      anchor.dataset.targetDensity = 'detailed'
      anchor.setAttribute('title', COMPACT_LABEL)
      anchor.setAttribute('aria-label', COMPACT_LABEL)
      anchor.setAttribute('aria-expanded', 'false')
      const paths = anchor.querySelectorAll('path')
      if (paths.length !== 2) throw new Error('unexpected toggle icon')
      paths[0].setAttribute('d', 'm6 7 6 6 6-6')
      paths[1].setAttribute('d', 'm6 13 6 6 6-6')
      const title = card.querySelector('.dshc-board-card-title')
      if (title !== null) title.setAttribute('title', (title.textContent ?? '').trim())
    }
    board.dataset.density = 'compact'
    for (const option of doc.querySelectorAll('.dshc-board-density-option')) {
      const active = option.dataset.density === 'compact'
      option.dataset.active = active ? 'true' : 'false'
      option.setAttribute('aria-pressed', active ? 'true' : 'false')
    }
    for (const option of doc.querySelectorAll('.dshc-board-density-option')) {
      if (option.dataset.density === 'compact') {
        option.setAttribute('title', '紧凑卡片：同一张卡收起正文，只留工作区、状态徽标、标题与指标胶囊行')
      }
    }
  }

  // 3) proposal CSS last in body so it wins the cascade over BoardPage's inline <style>
  const style = doc.createElement('style')
  style.id = 'proposal-css'
  style.textContent = css
  doc.body.appendChild(style)
  return '<!doctype html>\n' + doc.documentElement.outerHTML
}

writeFileSync(resolve(root, 'evidence/after-detailed.html'), toAfter('detailed'))
writeFileSync(resolve(root, 'evidence/after-compact.html'), toAfter('compact'))
console.log('wrote evidence/after-detailed.html, evidence/after-compact.html')
