// Security test of the LIVE system from the outside, as an attacker without an account would see it (VC-ADR-088, owner
// 2026-12-04 "ทำส่วนที่ยังขาด ยกเว้นเรื่อง PDPA"). Read-only and small: about 25 requests, no account, no data written
// except what a refused request leaves (nothing), safe to run any time:
//   node scripts/live-security-probe.mjs            → SEC-xx PASS / FAIL lines + test-results/p6vc-live-security-probe.json
// What it does NOT cover (see docs/SECURITY_ASSESSMENT_20261204.md): signed-in attacks (the live suite's fail-closed stage and
// the RBAC matrix tests), brute force (offline tests; never hammered live), Google account / GitHub org security.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {botProofFor} from './live-public-checks.mjs';

const root = new URL('../../../', import.meta.url);
const trusted = JSON.parse(fs.readFileSync(new URL('contracts/trusted-endpoints.v1.json', root), 'utf8')).endpoints;
const CORE = trusted.find(e => e.id === 'cloud-run-core').url + '/api/frontend';
const BRIDGE = trusted.find(e => e.id === 'gas-webapp').url;
const PROJECT = trusted.find(e => e.projectId)?.projectId || '';
const SITE = 'https://p6-vehicle-contact.github.io';
const APP = {origin: SITE, 'content-type': 'application/json'};
const results = [];
let n = 0;
const env = (group, action, payload = {}, extra = {}) => JSON.stringify({apiVersion: 'v1', group, action, payload, requestId: 'secprobe' + (++n), ...extra});
const post = async (body, headers = APP) => {
  const r = await fetch(CORE, {method: 'POST', headers, body, signal: AbortSignal.timeout(30000)});
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return {status: r.status, headers: r.headers, text, json, code: json?.error?.code || json?.error || ''};
};
const LEAK = /at [\w.<>]+ \(|\/(home|usr|app|workspace)\/|node_modules|stack|Error:/; // stack traces, paths
async function check(id, what, fn) {
  try { const note = await fn(); results.push({id, what, status: 'PASS', note: note || ''}); console.log(`PASS ${id} ${what}${note ? ' — ' + note : ''}`); }
  catch (e) { results.push({id, what, status: 'FAIL', note: String(e.message).slice(0, 200)}); console.log(`FAIL ${id} ${what} — ${String(e.message).slice(0, 200)}`); }
}

const health = await post(env('system', 'health'));
const version = health.json?.data?.backendVersion || '?';

await check('SEC-01', 'another site cannot call the core from a browser (CORS)', async () => {
  const pre = await fetch(CORE, {method: 'OPTIONS', headers: {origin: 'https://evil.example', 'access-control-request-method': 'POST'}});
  assert.notEqual(pre.headers.get('access-control-allow-origin'), 'https://evil.example', 'preflight allowed');
  const r = await post(env('system', 'health'), {origin: 'https://evil.example', 'content-type': 'application/json'});
  assert.ok(r.code === 'ORIGIN_NOT_ALLOWED' || r.status >= 400, 'answered: ' + r.status + ' ' + r.code);
  assert.notEqual(r.headers.get('access-control-allow-origin'), 'https://evil.example');
  return 'preflight ' + pre.status + ', POST ' + r.code;
});
await check('SEC-02', 'a request without any origin (a script, not a browser) is refused', async () => {
  const r = await post(env('system', 'health'), {'content-type': 'application/json'});
  assert.equal(r.code, 'ORIGIN_NOT_ALLOWED'); return r.status + ' ' + r.code;
});
await check('SEC-03', 'protected operations need a session; a made-up token gets the same answer as none', async () => {
  const ops = [['users', 'list'], ['vehicles', 'lookup', {query: 'กท'}], ['contacts', 'read', {vehicleId: 'x'}], ['audit', 'query', {}], ['system', 'config']];
  const codes = [];
  for (const [g, a, p] of ops) {
    const none = await post(env(g, a, p || {})), fake = await post(env(g, a, p || {}, {sessionToken: 'f'.repeat(64)}));
    // refused either at the HTTP gate ({error}, 4xx) or by the operation (ok:false) — never ok, never data
    assert.ok(none.json?.ok !== true && (none.status >= 400 || none.json?.ok === false), g + '.' + a + ' answered without a session');
    assert.ok(fake.json?.ok !== true && (fake.status >= 400 || fake.json?.ok === false), g + '.' + a + ' answered a fake token');
    assert.equal(none.json?.data ?? null, null); assert.equal(fake.json?.data ?? null, null);
    codes.push(none.code === fake.code ? none.code : none.code + '/' + fake.code);
  }
  return [...new Set(codes)].join(',');
});
await check('SEC-04', 'broken requests are refused with a fixed code and no internal detail', async () => {
  const bad = [await post('{not json'), await post(env('__proto__', 'x')), await post(env('system', 'health', {}, {apiVersion: 'v2'})),
    await post(JSON.stringify({apiVersion: 'v1', group: 'auth', action: 'login', payload: {['__proto__']: {admin: true}, username: 'a', password: 'b'}, requestId: 'secprobe-pp'})),
    await post(env('vehicles', 'delete')), await post(env('system', 'health', {}, {sessionToken: 'x'.repeat(500)}))];
  for (const r of bad) { assert.ok(!r.json?.ok, 'accepted: ' + r.text.slice(0, 80)); assert.ok(!LEAK.test(r.text), 'leaks: ' + r.text.slice(0, 120)); }
  return bad.map(r => r.code || r.status).join(',');
});
await check('SEC-05', 'a very large request is refused and the core keeps answering', async () => {
  const big = await post(env('registrations', 'status', {receiptCode: 'x'.repeat(3 * 1024 * 1024)})).catch(e => ({status: 'conn ' + e.name, text: ''}));
  assert.ok(!(big.json && big.json.ok), 'accepted a 3 MB body');
  const after = await post(env('system', 'health'));
  assert.equal(after.json?.ok, true, 'core down after the big request'); return 'big: ' + (big.code || big.status);
});
await check('SEC-06', 'answers are not cached and not sniffed; no server stack is named', async () => {
  const h = health.headers;
  assert.equal(h.get('x-content-type-options'), 'nosniff'); assert.match(h.get('cache-control') || '', /no-store/);
  assert.equal(h.get('x-powered-by'), null); return 'server: ' + h.get('server');
});
await check('SEC-07', 'the public lookups need a proof of work (bot check, VC-ADR-088)', async () => {
  const r = await post(env('registrations', 'status', {receiptCode: 'P6-AAAA-AA', phoneLast4: '0000'}));
  assert.equal(r.code, 'BOT_CHECK_FAILED');
  // and WITH a proof the request passes the HTTP gate and the core (live 2026-12-04: the gate once refused the field)
  const ok = await post(env('registrations', 'status', {receiptCode: 'P6-AAAA-AA', phoneLast4: '0000'}, await botProofFor('registrations.status', null)));
  assert.equal(ok.code, 'RECEIPT_NOT_FOUND', 'with a proof: ' + ok.status + ' ' + ok.code); return r.code + ' / with proof ' + ok.code;
});
await check('SEC-08', 'the database cannot be read without Google credentials', async () => {
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/vc_users?pageSize=1`);
  assert.ok(r.status === 401 || r.status === 403, 'Firestore answered ' + r.status); return 'HTTP ' + r.status;
});
await check('SEC-09', 'the photo bridge refuses a request that is not signed by the core', async () => {
  const r = await fetch(BRIDGE, {method: 'POST', redirect: 'follow', headers: {'content-type': 'text/plain'}, body: JSON.stringify({op: 'list', ts: Date.now(), args: {}, sig: 'x'.repeat(64)})});
  const t = await r.text();
  assert.ok(/BRIDGE_UNAUTHORIZED|BAD_REQUEST|"ok"\s*:\s*false/.test(t) && !/"files"\s*:\s*\[\s*\{/.test(t), 'bridge answered: ' + t.slice(0, 120)); return (t.match(/BRIDGE_[A-Z_]+|BAD_REQUEST/) || ['refused'])[0];
});
await check('SEC-10', 'the web site: CSP in the page, HTTPS forced, no source maps, no secrets in the code', async () => {
  const r = await fetch(SITE + '/'), html = await r.text();
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self';/, 'no CSP');
  assert.ok((r.headers.get('strict-transport-security') || '').includes('max-age'), 'no HSTS');
  const js = [...html.matchAll(/src="([^"]+\.js)"/g)].map(m => new URL(m[1], SITE + '/').href);
  assert.ok(js.length > 0, 'no script found');
  for (const u of js) {
    const code = await (await fetch(u)).text();
    assert.ok(!/BEGIN [A-Z ]*PRIVATE KEY|"private_key"|AIza[0-9A-Za-z_-]{35}|ghp_[0-9A-Za-z]{36}/.test(code), 'secret-like text in ' + u);
    assert.notEqual((await fetch(u + '.map')).status, 200, 'source map served: ' + u);
  }
  return js.length + ' script(s) checked';
});

const out = {when: new Date().toISOString(), core: CORE, version, pass: results.filter(r => r.status === 'PASS').length, fail: results.filter(r => r.status === 'FAIL').length, results};
fs.mkdirSync(new URL('../../test-results/', root), {recursive: true});
fs.writeFileSync(new URL('../../test-results/p6vc-live-security-probe.json', root), JSON.stringify(out, null, 1));
console.log('SECURITY_PROBE ' + JSON.stringify({status: out.fail ? 'FAIL' : 'PASS', pass: out.pass, fail: out.fail, version}));
process.exitCode = out.fail ? 1 : 0;
