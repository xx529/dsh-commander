import fs from 'node:fs';
const ROOT = '/tmp/dshc-rc3-regression-v046';
const log = fs.readFileSync(ROOT + '/dsh-web.log', 'utf8');
const tokenUrl = log.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)?.[0];
const base = new URL(tokenUrl).origin;
const authRes = await fetch(tokenUrl, { redirect: 'manual' });
const cookie = (authRes.headers.getSetCookie ? authRes.headers.getSetCookie() : [authRes.headers.get('set-cookie')]).filter(Boolean).map(c => c.split(';')[0]).join('; ');
export const api = async (method, pathname, body) => {
  const res = await fetch(base + pathname, { method, headers: { cookie, 'content-type': 'application/json', origin: base }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
};
export const rpc = async (endpoint, args) => {
  const rpcId = crypto.randomUUID();
  const res = await fetch(base + '/api/' + endpoint, { method: 'POST', headers: { cookie, 'content-type': 'application/json', origin: base }, body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload: { args } }) });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
};
