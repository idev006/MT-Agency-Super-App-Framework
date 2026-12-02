// VC-ADR-073 PR 1 (owner 2026-12-02 "รับทั้งหมด"): a registration request nobody reviewed expires after its campaign closed
// N days ago — only when the system admin turned it on; until then the nightly job counts what it would expire.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {pendingExpiryFlow} from '../src/lib/application/flows/RequestLifecycleFlow.js';
import {runFlowAsync} from '../src/lib/application/flows/FlowRunner.js';
import {DATA_LIFECYCLE_KEY, LIFECYCLE_DEFAULTS, duePendingRequests, campaignClosedMs} from '../src/lib/domain/policies/DataLifecyclePolicy.js';
import {asyncStoreOver} from './support/core-harness.mjs';

const DAY = 86400000, NOW = Date.parse('2026-12-31T00:00:00.000Z');
const iso = ms => new Date(ms).toISOString();

test('LC-EXP-01 the setting: OFF by default; a system admin changes it in range, audited; others refused', async () => {
  const h = createAcceptanceHarness();
  assert.deepEqual(assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get')[DATA_LIFECYCLE_KEY], LIFECYCLE_DEFAULTS);
  const next = {pendingExpireEnabled: true, pendingExpireDays: 45};
  assert.deepEqual(assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: next}}), 'save')[DATA_LIFECYCLE_KEY], next);
  assert.match(h.read('vc_change_audit').find(a => a.action === 'DATA_LIFECYCLE_UPDATED').redacted_summary, /pendingExpire=off,days=30 -> pendingExpire=on,days=45/);
  for (const bad of [{...next, pendingExpireDays: 6}, {...next, pendingExpireDays: 366}, {...next, pendingExpireEnabled: 'yes'}, {pendingExpireEnabled: true}, {...next, extra: 1}])
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: bad}}), 'INVALID_REQUEST', JSON.stringify(bad));
  assertError(assert, await h.as('reg', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: next}}), 'FORBIDDEN');
});

test('LC-EXP-02 which requests are due: pending + campaign closed (end or revocation, the earlier) more than N days ago', () => {
  const camps = new Map([
    ['old', {campaign_id: 'old', ends_at: iso(NOW - 40 * DAY)}],
    ['recent', {campaign_id: 'recent', ends_at: iso(NOW - 10 * DAY)}],
    ['revoked', {campaign_id: 'revoked', ends_at: iso(NOW + 30 * DAY), revoked_at: iso(NOW - 31 * DAY)}],
    ['open', {campaign_id: 'open', ends_at: iso(NOW + 5 * DAY)}]]);
  const reqs = [{request_id: 'a', status: 'PENDING_APPROVAL', campaign_id: 'old'}, {request_id: 'b', status: 'PENDING_APPROVAL', campaign_id: 'recent'},
    {request_id: 'c', status: 'PENDING_APPROVAL', campaign_id: 'revoked'}, {request_id: 'd', status: 'PENDING_APPROVAL', campaign_id: 'open'},
    {request_id: 'e', status: 'APPROVED', campaign_id: 'old'}, {request_id: 'f', status: 'PENDING_APPROVAL', campaign_id: 'gone'}];
  assert.deepEqual(duePendingRequests(reqs, camps, NOW, 30).map(r => r.request_id), ['a', 'c'], 'oldest close first; unknown campaign never expires');
  assert.equal(campaignClosedMs(null), null);
  assert.equal(campaignClosedMs({ends_at: 'not a date'}), null);
});

function world({setting = null, keepDays = null} = {}) {
  const rows = {
    vc_settings: [...(setting ? [{key: DATA_LIFECYCLE_KEY, value: JSON.stringify(setting)}] : []), ...(keepDays ? [{key: 'rejected_request_days', value: String(keepDays)}] : [])],
    vc_campaigns: [{campaign_id: 'old', ends_at: iso(NOW - 40 * DAY)}, {campaign_id: 'open', ends_at: iso(NOW + 5 * DAY)}],
    vc_registration_requests: [{request_id: 'r-old', status: 'PENDING_APPROVAL', campaign_id: 'old'}, {request_id: 'r-open', status: 'PENDING_APPROVAL', campaign_id: 'open'}],
    vc_change_audit: []
  };
  const writes = [];
  const match = (r, f) => Object.entries(f || {}).every(([k, v]) => r[k] === v);
  const store = {
    readMany: async reqs => reqs.map(q => q.kind === 'one' ? (rows[q.name] || []).find(r => match(r, q.filter)) || null : (rows[q.name] || []).filter(r => match(r, q.filter))),
    writeMany: async ops => { writes.push(ops); for (const o of ops) {
      if (o.op === 'update') Object.assign(rows[o.table].find(r => match(r, o.key)), o.fields); else rows[o.table].push(o.data); } return true; }
  };
  let n = 0;
  return {rows, writes, run: apply => runFlowAsync(pendingExpiryFlow({apply, nowMs: NOW, id: () => 'id' + (++n) + 'x'.repeat(20)}), {store})};
}

test('LC-EXP-03 OFF (default) or a dry run: counts what is due, writes nothing', async () => {
  const off = world();
  const r = await off.run(true);
  assert.deepEqual([r.enabled, r.mode, r.pending, r.due, r.expired, r.sample], [false, 'COUNT_ONLY', 2, 1, 0, ['r-old']]);
  assert.equal(off.writes.length, 0);
  const dry = world({setting: {pendingExpireEnabled: true, pendingExpireDays: 30}});
  assert.equal((await dry.run(false)).mode, 'COUNT_ONLY'); assert.equal(dry.writes.length, 0);
});

test('LC-EXP-04 ON + apply: the due request becomes EXPIRED with expire_at = now + the rejected-request days, audited in the same commit', async () => {
  const w = world({setting: {pendingExpireEnabled: true, pendingExpireDays: 30}, keepDays: 60});
  const r = await w.run(true);
  assert.deepEqual([r.mode, r.due, r.expired, r.status], ['APPLY', 1, 1, 'PASS']);
  const old = w.rows.vc_registration_requests.find(x => x.request_id === 'r-old');
  assert.deepEqual([old.status, old.reviewed_by, old.review_reason, old.expire_at], ['EXPIRED', 'SYSTEM_EXPIRY', 'EXPIRED', iso(NOW + 60 * DAY)]);
  assert.equal(w.rows.vc_registration_requests.find(x => x.request_id === 'r-open').status, 'PENDING_APPROVAL', 'open campaign untouched');
  assert.equal(w.writes.length, 1); assert.deepEqual(w.writes[0].map(o => o.table), ['vc_registration_requests', 'vc_change_audit']);
  assert.equal(w.rows.vc_change_audit[0].action, 'REGISTRATION_EXPIRED');
  assert.equal((await w.run(true)).due, 0, 'run again: nothing more');
});

test('LC-EXP-05 an expired request: the status page says EXPIRED; the reviewer can no longer approve it', async () => {
  const h = createAcceptanceHarness();
  const org = await h.createOrganization();
  const c = assertOk(assert, await h.as('sys', 'campaigns.create', {name: 'หมดอายุ', startsAt: '2026-11-17T00:00:00.000Z', endsAt: '2026-11-20T00:00:00.000Z', maxSubmissions: 5, publicIntake: true}), 'campaign');
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {public_registration: {enabled: true, perIpPerHour: 10, perIpPerDay: 50, noticeText: 'ข้อความ'}}}), 'public on');
  const photos = [];
  for (const slot of ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'FRONT_ANGLE']) photos.push({slot, photoId: assertOk(assert, await h.call('photos.upload', {campaignToken: c.campaignToken, slot, base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}, null, {anonymous: true}), 'up').photoId});
  const out = assertOk(assert, await h.call('registrations.submit', h.registrationPayload(c.campaignToken, org, photos, {idempotencyKey: 'exp-1'}), null, {anonymous: true}), 'submit');
  const phone = JSON.parse(h.read('vc_registration_requests').find(r => r.request_id === out.requestId).application_json).contactPhone;
  // the nightly job (ON) after the campaign closed long ago
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: {pendingExpireEnabled: true, pendingExpireDays: 7}}}), 'lifecycle on');
  const report = await runFlowAsync(pendingExpiryFlow({apply: true, nowMs: Date.parse('2027-02-01T00:00:00.000Z'), id: () => 'x'.repeat(32) + Math.random().toString(16).slice(2)}), {store: asyncStoreOver(h.store)});
  assert.equal(report.expired, 1);
  assert.equal(assertOk(assert, await h.call('registrations.status', {receiptCode: out.receiptCode, phoneLast4: phone.slice(-4)}, null, {anonymous: true}), 'status').status, 'EXPIRED');
  assertError(assert, await h.as('reg', 'registrations.review', {requestId: out.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'INVALID_REQUEST_STATE');
  assert.equal(assertOk(assert, await h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10}), 'queue').items.some(x => x.requestId === out.requestId), false);
});
