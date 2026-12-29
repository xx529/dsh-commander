/**
 * v4 设置面板结构与保存契约（2026-12-05）。
 *
 * 生产页面是 Client 半的 `SettingsSection.tsx`；React 渲染与交互由
 * `tests/client/harness/settings-v4.mjs` 覆盖，这里锁定源码层面的硬约束：
 * 五模块 B 布局、指挥官无模型面、能力禁用态、紧凑工作区、超时单列、
 * 右侧 secondary 换任、指挥官模块没有验收开关（2026-12-09 验收只属于人）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/SettingsSection.tsx', import.meta.url)), 'utf8')
const STYLES = readFileSync(fileURLToPath(new URL('../../src/client/styles.ts', import.meta.url)), 'utf8')

function between(from: string, to: string): string {
  const start = SOURCE.indexOf(from)
  assert.ok(start >= 0, `missing ${from}`)
  const end = SOURCE.indexOf(to, start)
  assert.ok(end > start, `${to} must follow ${from}`)
  return SOURCE.slice(start, end)
}

test('B 布局只有顶部五 tab 与单列内容，不画第二套左侧导航', () => {
  const modules = between('const MODULES', '\n]\n')
  const keys = [...modules.matchAll(/labelKey: '([^']+)'/gu)].map(match => match[1])
  assert.deepEqual(keys, [
    'settings.group.commander',
    'settings.group.rotation',
    'settings.group.workspace',
    'settings.group.jev',
    'settings.group.appearance',
  ])
  assert.match(SOURCE, /className="dshc-settings-tabs"/u)
  assert.match(SOURCE, /role="tablist"/u)
  assert.equal(SOURCE.includes('dshc-settings-nav'), false)
  assert.equal(SOURCE.includes('dshc-sidebar'), false)
  assert.match(SOURCE, /className="dshc-settings-scroll"/u)
  assert.match(SOURCE, /className="dshc-savebar"/u)
})

test('指挥官模块没有模型与推理，页头 meta 与绑定摘要使用第 N 任', () => {
  const removeStart = SOURCE.indexOf('onClick={() => { setActiveModule(item.id) }}')
  assert.ok(removeStart > 0)
  assert.equal(SOURCE.includes('settings.model.'), false)
  assert.equal(SOURCE.includes('reasoningEffort'), false)
  assert.equal(SOURCE.includes('agentPreset'), false)
  assert.equal(SOURCE.includes('bindingModel'), false)
  assert.equal(SOURCE.includes('模型与 API Key 由 DSH 统一维护'), false)
  assert.match(SOURCE, /settings\.page\.bound/u)
  assert.match(SOURCE, /settings\.binding\.summary\.workspace/u)
  assert.match(SOURCE, /settings\.binding\.summary\.session/u)
  assert.match(SOURCE, /settings\.binding\.summary\.rotation/u)
})

test('指挥官模块没有验收开关，也没有指挥官保存动作（验收只属于人）', () => {
  assert.equal(SOURCE.includes('allowCommanderAccept'), false)
  assert.equal(SOURCE.includes('settings.accept.'), false)
  assert.equal(SOURCE.includes('saveCommander'), false)
  assert.equal(SOURCE.includes('acceptPolicy'), false)
  assert.match(SOURCE, /acceptance is human-only/u)
})

test('能力插件 absent 时 select 与两个 option 都 disabled，并保留原值只读', () => {
  assert.match(SOURCE, /state\.capabilityPanel === 'absent'/u)
  assert.equal((SOURCE.match(/disabled=\{capabilityAbsent\}/gu) ?? []).length, 3)
  assert.match(SOURCE, /value=\{row\.policy\}/u)
  assert.match(SOURCE, /settings\.workspace\.capabilityAutoKept/u)
  assert.match(SOURCE, /settings\.workspace\.capabilityInheritKept/u)
  assert.match(SOURCE, /settings\.workspace\.capabilityPreviewState/u)
})

test('工作区是紧凑行，摘要原地展开且展开区不重复策略/权限', () => {
  assert.match(SOURCE, /className="dshc-ws-row"/u)
  assert.match(SOURCE, /className="dshc-ws-main"/u)
  assert.match(SOURCE, /className="dshc-ws-controls"/u)
  assert.match(STYLES, /\.dshc-ws-main \{ display: grid; grid-template-columns: 36px minmax\(0, 1fr\) auto;/u)
  assert.match(STYLES, /\.dshc-ws-row \{ display: block; border-top: 1px solid var\(--dsw-alias-border-l1\); padding: 8px 0; \}/u)
  const editor = between('className="dshc-ws-summary-editor"', '</div>\n                      ) : null}')
  assert.match(editor, /dshc-field-textarea/u)
  assert.equal(editor.includes('workspace-policy'), false)
  assert.equal(editor.includes('workspace-permission'), false)
})

test('派发超时与确认提醒使用单列 field-stack', () => {
  const timeout = between('className="dshc-field-stack"', 'className="dshc-note dshc-note-subtle">{t(\'settings.jev.note\')}')
  assert.match(timeout, /settings\.jev\.timeout/u)
  assert.match(timeout, /settings\.jev\.confirmTimeout/u)
  assert.equal(timeout.includes('dshc-grid'), false)
  assert.match(STYLES, /\.dshc-field-stack \{ display: flex; flex-direction: column; gap: 14px; \}/u)
})

test('立即换任在绑定卡右侧且是 secondary', () => {
  const buttonStart = SOURCE.indexOf('data-role="rotate-now"')
  assert.ok(buttonStart > 0)
  const before = SOURCE.slice(Math.max(0, buttonStart - 900), buttonStart)
  assert.match(before, /className="dshc-binding-side"/u)
  const buttonTag = SOURCE.lastIndexOf('<button', buttonStart)
  const button = SOURCE.slice(buttonTag, buttonStart + 220)
  assert.match(button, /data-variant="secondary"/u)
  assert.equal(SOURCE.includes('data-variant="danger"'), false)
})

test('历任列表包含当前任与退役行、打开与绑回动作', () => {
  assert.match(SOURCE, /className="dshc-history-row" data-current="true"/u)
  assert.match(SOURCE, /data-role="rebind"/u)
  assert.match(SOURCE, /settings\.rotation\.currentRow/u)
  assert.match(SOURCE, /settings\.rotation\.retiredRow/u)
  assert.match(SOURCE, /settings\.rotation\.runningRow/u)
})

test('已删除工作区草稿会被剔除且保存只提交当前列表中的工作区', () => {
  // 未保存草稿也按最新 state.workspaces 剔除已删除行；保存前再过滤一次。
  assert.match(SOURCE, /const liveIds = new Set\(state\.workspaces\.map\(row => row\.id\)\)/gu)
  assert.match(SOURCE, /return current\.filter\(row => liveIds\.has\(row\.id\)\)/u)
  assert.match(SOURCE, /const rows = workspaces\.filter\(row => liveIds\.has\(row\.id\)\)/u)
  assert.match(SOURCE, /store\.saveWorkspaces\(rows\.map\(row => \(/u)
})


test('轮换模块提供上下文用量阈值配置（开关 + 1–99 整数输入 + 校验文案）', () => {
  assert.match(SOURCE, /contextThresholdEnabled/u)
  assert.match(SOURCE, /contextThresholdPct/u)
  assert.match(SOURCE, /data-role="rotation-context-threshold"/u)
  assert.match(SOURCE, /settings\.rotation\.contextThresholdError/u)
  assert.match(SOURCE, /min=\{1\}/u)
  assert.match(SOURCE, /max=\{99\}/u)
})
