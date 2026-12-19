import { api, rpc } from './rpc.mjs';
const ROOT = '/tmp/dshc-rc3-regression-v046';
for (const name of ['ws-a','ws-b','ws-old']) {
  const r = await rpc('workspace/create', { request: { path: ROOT + '/' + name } });
  console.log('create', name, r.status, JSON.stringify(r.body?.result ?? r.body).slice(0, 300));
}
const state = await api('GET', '/commander/state');
console.log('state workspaces', JSON.stringify(state.body?.workspaces));
