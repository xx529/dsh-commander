import fs from 'node:fs';
import { api, rpc } from './rpc.mjs';
const out = { ok: false, steps: {} };
const ids = {};
const state0 = await api('GET', '/commander/state');
for (const w of state0.body.workspaces) ids[w.name] = w.id;
out.steps.ids = ids;
// 1) configure all three workspaces
const wsBody = (all) => ({ workspaces: all });
const initial = await api('PUT', '/commander/workspaces', wsBody([
  { id: ids['ws-a'], allowed: true, summary: 'A 初始摘要', policy: 'auto', permissionPreset: 'workspace-write' },
  { id: ids['ws-b'], allowed: false, summary: 'B 初始摘要', policy: 'inherit' },
  { id: ids['ws-old'], allowed: true, summary: '将被删除的工作区', policy: 'auto' },
]));
out.steps.initialSave = { status: initial.status, ok: initial.body?.ok };
if (initial.status !== 200) throw new Error('initial save failed: ' + JSON.stringify(initial.body));
// 2) delete ws-old via DSH rc3 workspace/delete RPC
const del = await rpc('workspace/delete', { request: { workspaceId: ids['ws-old'] } });
out.steps.deleteRpc = { status: del.status, body: del.body?.result ?? del.body };
if (del.body?.result?.ok !== true) throw new Error('workspace/delete failed');
// 3) GET state: deleted workspace must not appear
const state1 = await api('GET', '/commander/state');
const listed1 = state1.body.workspaces.map(w => ({ id: w.id, name: w.name, allowed: w.allowed, summary: w.summary }));
out.steps.afterDeleteList = listed1;
if (listed1.some(w => w.id === ids['ws-old'])) throw new Error('deleted workspace still listed');
// 4) stale settings draft save (still includes ws-old, toggles ws-a / updates summary / toggles ws-b)
const stale = await api('PUT', '/commander/workspaces', wsBody([
  { id: ids['ws-a'], allowed: true, summary: 'A 更新摘要', policy: 'auto', permissionPreset: 'read-only' },
  { id: ids['ws-b'], allowed: true, summary: 'B 更新摘要', policy: 'auto' },
  { id: ids['ws-old'], allowed: false, summary: '残留草稿摘要', policy: 'auto' },
]));
out.steps.staleSave = { status: stale.status, ok: stale.body?.ok, code: stale.body?.code, message: stale.body?.message, returned: (stale.body?.workspaces ?? []).map(w => w.id) };
if (stale.status !== 200) throw new Error('stale save failed: ' + JSON.stringify(stale.body));
// 5) verify normal workspaces persisted and deleted absent
const state2 = await api('GET', '/commander/state');
const rows = state2.body.workspaces.map(w => ({ id: w.id, name: w.name, allowed: w.allowed, summary: w.summary, policy: w.policy, permissionPreset: w.permissionPreset }));
out.steps.afterStaleSaveList = rows;
const a = rows.find(w => w.id === ids['ws-a']); const b = rows.find(w => w.id === ids['ws-b']);
if (!a || a.summary !== 'A 更新摘要' || a.allowed !== true || a.policy !== 'auto' || a.permissionPreset !== 'read-only') throw new Error('ws-a config wrong: ' + JSON.stringify(a));
if (!b || b.summary !== 'B 更新摘要' || b.allowed !== true || b.policy !== 'auto') throw new Error('ws-b config wrong: ' + JSON.stringify(b));
if (rows.some(w => w.id === ids['ws-old'])) throw new Error('deleted workspace re-appeared');
// 6) fresh save of only remaining workspaces (normal)
const normal = await api('PUT', '/commander/workspaces', wsBody([
  { id: ids['ws-a'], allowed: false, summary: 'A 关闭', policy: 'inherit' },
  { id: ids['ws-b'], allowed: true, summary: 'B 最终', policy: 'auto', permissionPreset: 'danger-full-access' },
]));
out.steps.normalSave = { status: normal.status, ok: normal.body?.ok };
if (normal.status !== 200) throw new Error('normal save failed: ' + JSON.stringify(normal.body));
const state3 = await api('GET', '/commander/state');
const rows3 = state3.body.workspaces.map(w => ({ id: w.id, allowed: w.allowed, summary: w.summary, policy: w.policy, permissionPreset: w.permissionPreset }));
out.steps.finalList = rows3;
const a3 = rows3.find(w => w.id === ids['ws-a']); const b3 = rows3.find(w => w.id === ids['ws-b']);
if (!a3 || a3.allowed !== false || a3.summary !== 'A 关闭' || a3.policy !== 'inherit') throw new Error('final ws-a wrong: ' + JSON.stringify(a3));
if (!b3 || b3.allowed !== true || b3.summary !== 'B 最终' || b3.policy !== 'auto' || b3.permissionPreset !== 'danger-full-access') throw new Error('final ws-b wrong: ' + JSON.stringify(b3));
out.ok = true;
fs.writeFileSync('/tmp/dshc-rc3-regression-v046/regression-result.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
