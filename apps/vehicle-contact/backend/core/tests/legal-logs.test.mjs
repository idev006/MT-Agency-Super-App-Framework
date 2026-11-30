// VC-ADR-064 (owner 2026-11-30): history rows the Computer-Related Crime Act (s.26) asks for — the source IP on every
// sign-in / vehicle-view / change row, the user on a successful sign-in, never on a failed one.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientIpOf, currentClientIp, withRequestContext} from '../src/adapters/http/request-context.mjs';
import {createFirestoreRules, CLIENT_IP_TABLES} from '../src/lib/infrastructure/persistence/firestore/FirestoreRules.js';
import {auditQuery} from '../src/use-cases/photos-retention-audit.mjs';
import {createAcceptanceHarness, assertOk, SAMPLE_PASSWORD} from '../../gas/tests/acceptance-fixture.mjs';

test('LOG-IP-01 the client IP is the LAST X-Forwarded-For entry (the one Google adds); anything malformed is dropped', () => {
  assert.equal(clientIpOf({'x-forwarded-for': '198.51.100.7'}), '198.51.100.7');
  assert.equal(clientIpOf({'x-forwarded-for': '1.2.3.4, 203.0.113.24'}), '203.0.113.24', 'a forged first entry is ignored');
  assert.equal(clientIpOf({'x-forwarded-for': '2001:DB8::4A'}), '2001:db8::4a');
  assert.equal(clientIpOf({'x-forwarded-for': ['10.0.0.1', '198.51.100.9']}), '198.51.100.9');
  for (const bad of ['', 'unknown', '999.1.1.1', '<script>', '198.51.100.7, evil']) assert.equal(clientIpOf({'x-forwarded-for': bad}), '', bad);
  assert.equal(clientIpOf({}), '');
});

test('LOG-IP-02 the store stamps client_ip on inserts into the 3 history tables only; an explicit value or no request is left alone', () => {
  const rules = createFirestoreRules(undefined, {clientIp: () => '198.51.100.7'});
  const now = '2026-11-30T00:00:00.000Z';
  const rows = {
    vc_security_events: {event_id: 'e1', username_digest: 'd', status: 'FAILED', created_at: now},
    vc_lookup_audit: {audit_id: 'a1', actor_id: 'u', vehicle_id: 'v', lookup_source: 'QR', result: 'FOUND', correlation_id: 'c', created_at: now},
    vc_change_audit: {audit_id: 'c1', actor_id: 'u', entity_type: 'vehicle', entity_id: 'v', action: 'VEHICLE_UPDATED', redacted_summary: 's', correlation_id: 'c', created_at: now}};
  assert.deepEqual(Object.keys(rows).sort(), [...CLIENT_IP_TABLES].sort());
  for (const [t, d] of Object.entries(rows)) assert.equal(rules.createWrite(t, d).fields.client_ip, '198.51.100.7', t);
  assert.equal(rules.manyWrite({op: 'insert', table: 'vc_lookup_audit', data: rows.vc_lookup_audit}).fields.client_ip, '198.51.100.7', 'batch insert too');
  assert.equal('client_ip' in rules.createWrite('vc_settings', {key: 'k', value: '1'}).fields, false, 'other tables untouched');
  assert.equal(rules.createWrite('vc_lookup_audit', {...rows.vc_lookup_audit, client_ip: '203.0.113.1'}).fields.client_ip, '203.0.113.1');
  const noRequest = createFirestoreRules(); // jobs, tools, tests: no request → no field
  assert.equal('client_ip' in noRequest.createWrite('vc_lookup_audit', rows.vc_lookup_audit).fields, false);
});

test('LOG-IP-03 each request sees only its own IP, also across awaits of concurrent requests', async () => {
  const seen = [];
  const handle = withRequestContext(async (req) => { await new Promise(r => setTimeout(r, req.delay)); seen.push([req.name, currentClientIp()]); });
  await Promise.all([handle({name: 'a', delay: 20, headers: {'x-forwarded-for': '198.51.100.1'}}),
    handle({name: 'b', delay: 1, headers: {'x-forwarded-for': '198.51.100.2'}})]);
  assert.deepEqual(seen.sort(), [['a', '198.51.100.1'], ['b', '198.51.100.2']]);
  assert.equal(currentClientIp(), '', 'outside a request');
});

test('LOG-IP-04 a successful sign-in row names the user; a failed one never does', () => {
  const h = createAcceptanceHarness();
  assertOk(assert, h.call('auth.login', {username: 'staff', password: SAMPLE_PASSWORD}), 'login');
  h.call('auth.login', {username: 'staff', password: 'Wrong-Password-999!'});
  h.call('auth.login', {username: 'no-such-user', password: 'Wrong-Password-999!'});
  const rows = h.read('vc_security_events');
  const ok = rows.filter(x => x.status === 'SUCCESS'), failed = rows.filter(x => x.status === 'FAILED');
  assert.ok(ok.length >= 1 && ok.every(x => typeof x.user_id === 'string' && x.user_id.length > 0));
  assert.ok(failed.length >= 2 && failed.every(x => !('user_id' in x)), 'never whether the user exists');
});

test('LOG-IP-05 audit.query shows the IP of each row (empty for rows written before VC-ADR-064)', async () => {
  const lookup = [{audit_id: 'a1', actor_id: 'u', vehicle_id: 'v', lookup_source: 'QR', created_at: '2026-11-30T01:00:00.000Z', client_ip: '198.51.100.7'}];
  const change = [{audit_id: 'c1', actor_id: 'u', entity_id: 'v', action: 'VEHICLE_UPDATED', created_at: '2026-11-30T00:00:00.000Z'}];
  const store = {readMany: async reqs => reqs.map(r => r.kind === 'count' ? (r.name === 'vc_lookup_audit' ? 1 : 1) : r.name === 'vc_lookup_audit' ? lookup : change)};
  const page = await auditQuery({page: 1, pageSize: 10}, null, {store});
  assert.deepEqual(page.items.map(x => [x.eventId, x.ip]), [['a1', '198.51.100.7'], ['c1', '']]);
});

// live 0.9.79 finding: the HTTP handlers read the body with req.on('data' / 'end'), whose listeners ran OUTSIDE the request
// context — the rows had no IP. This test goes through a real HTTP server and the real body-reading handler.
import http from 'node:http';
import {createApiHandler} from '../../cloudrun/http-handler.mjs';
test('LOG-IP-06 through a real HTTP server and the real body-reading handler, the store sees the request IP', async () => {
  const seen = [];
  const app = {dispatch: async () => { await new Promise(r => setTimeout(r, 5)); seen.push(currentClientIp()); return {ok: true, data: {}, error: null}; },
    engineFor: () => 'core'};
  const server = http.createServer(withRequestContext(createApiHandler(app, {headers: {}})));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const post = ip => fetch(url, {method: 'POST', headers: {'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4, ' + ip},
    body: JSON.stringify({apiVersion: 'v1', group: 'system', action: 'health', payload: {}, requestId: 'ipTest' + ip.replace(/\D/g, '')})});
  try { await Promise.all([post('198.51.100.11'), post('198.51.100.12')]); } finally { server.close(); }
  assert.deepEqual(seen.sort(), ['198.51.100.11', '198.51.100.12']);
});
