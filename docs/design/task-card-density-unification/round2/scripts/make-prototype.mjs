#!/usr/bin/env node
/**
 * 第 2 轮：生成可交互 HTML 原型 round2/prototype/index.html
 * 起点是 after-detailed.html（v0.5.41 DOM + round2 proposal.css 的隔离静态原型），
 * 注入少量原生 JS：点标题行右端的密度按钮 → 收起/展开正文（紧凑保留指标胶囊行）；按钮节点、位置不变。
 * 仅用于看效果与体验锚点，不是生产实现。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
let html = readFileSync(resolve(root, 'evidence/after-detailed.html'), 'utf8')

const bannerCss = `
<style id="proto-ui">
#proto-bar{position:sticky;top:0;z-index:99;display:flex;align-items:center;gap:10px;padding:9px 20px;background:#0b1016;border-bottom:1px solid #243241;color:#cbd8e6;font:12px/1.5 "PingFang SC","Helvetica Neue",Arial,sans-serif}
#proto-bar b{font-weight:600;color:#eaf1f8}
#proto-bar span{color:#8395a9}
#proto-bar button{margin-left:0;height:24px;padding:0 9px;border-radius:6px;border:1px solid #2a3b4c;background:#121b25;color:#cbd8e6;font:600 11px/1 inherit;cursor:pointer}
#proto-bar button:hover{background:#182432}
#proto-bar .grow{flex:1}
.dshc-board-card [data-proto-hidden="true"]{display:none !important}
</style>`

const script = `
<script id="proto-script">
(function () {
  var board = document.querySelector('.dshc-board');
  var bodyTag = document.createElement('div');
  bodyTag.id = 'proto-bar';
  bodyTag.innerHTML = '<b>交互原型 · 第2轮</b><span>悬停任意卡片 → 标题行右端同一个按钮 → 点击切换 「详细 ⇄ 紧凑」。紧凑保留 顶行 + 标题 + 指标胶囊行；按钮节点不重建，指针不用移动。</span><span class="grow"></span><button type="button" data-proto-all="detailed">全部详细</button><button type="button" data-proto-all="compact">全部紧凑</button>';
  document.body.insertBefore(bodyTag, document.body.firstChild);

  var COLLAPSE_PATHS = ['m6 11 6-6 6 6', 'm6 17 6-6 6 6'];
  var EXPAND_PATHS = ['m6 7 6 6 6-6', 'm6 13 6 6 6-6'];

  function bodyChildren(card) {
    // 第 2 轮：除 顶行 / 标题行（含按钮）/ 指标胶囊行 之外，都是紧凑态要收起的正文。
    return Array.prototype.filter.call(card.children, function (el) {
      return !el.classList.contains('dshc-board-card-top')
        && !el.classList.contains('dshc-board-card-head')
        && !el.classList.contains('dshc-card-metrics');
    });
  }

  function apply(card, mode) {
    var compact = mode === 'compact';
    card.dataset.density = mode;
    bodyChildren(card).forEach(function (el) {
      if (compact) el.setAttribute('data-proto-hidden', 'true');
      else el.removeAttribute('data-proto-hidden');
    });
    var anchor = card.querySelector('.dshc-board-card-density-anchor');
    if (anchor) {
      anchor.dataset.targetDensity = compact ? 'detailed' : 'compact';
      var label = compact ? '展开为详细卡' : '折叠为紧凑卡';
      anchor.setAttribute('title', label);
      anchor.setAttribute('aria-label', label);
      anchor.setAttribute('aria-expanded', compact ? 'false' : 'true');
      var paths = anchor.querySelectorAll('path');
      var ds = compact ? EXPAND_PATHS : COLLAPSE_PATHS;
      if (paths.length === 2) { paths[0].setAttribute('d', ds[0]); paths[1].setAttribute('d', ds[1]); }
    }
    var title = card.querySelector('.dshc-board-card-title');
    if (title) title.setAttribute('title', compact ? (title.textContent || '').trim() : '点击复制任务标题与 ID');
  }

  function setToolbar(mode) {
    if (!board) return;
    board.dataset.density = mode;
    Array.prototype.forEach.call(document.querySelectorAll('.dshc-board-density-option'), function (b) {
      var active = b.dataset.density === mode;
      b.dataset.active = active ? 'true' : 'false';
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }
  function applyAll(mode) {
    Array.prototype.forEach.call(document.querySelectorAll('.dshc-board-card'), function (card) { apply(card, mode); });
    setToolbar(mode);
  }

  document.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    var all = target.closest('[data-proto-all]');
    if (all) { applyAll(all.getAttribute('data-proto-all')); return; }
    var option = target.closest('.dshc-board-density-option');
    if (option) {
      event.preventDefault(); event.stopPropagation();
      applyAll(option.dataset.density === 'compact' ? 'compact' : 'detailed');
      return;
    }
    var anchor = target.closest('.dshc-board-card-density-anchor');
    if (!anchor) return;
    event.stopPropagation();
    event.preventDefault();
    var card = anchor.closest('.dshc-board-card');
    if (!card) return;
    var mode = card.dataset.density === 'compact' ? 'detailed' : 'compact';
    apply(card, mode);
    anchor.focus({ preventScroll: true });
  }, true);

  document.addEventListener('keydown', function (event) {
    if (event.target instanceof Element && event.target.matches('.dshc-board-card-density-anchor') && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      event.stopPropagation();
      event.target.click();
    }
  });
})();
</script>`

html = html.replace('</head>', bannerCss + '\n</head>')
html = html.replace('</body>', script + '\n</body>')
writeFileSync(resolve(root, 'prototype/index.html'), html)
console.log('wrote prototype/index.html')
