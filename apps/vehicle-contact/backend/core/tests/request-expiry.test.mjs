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
  // PR 1 shape (2 keys, sent by FE ≤0.9.49) still accepted: the PR 2 keys keep their defaults
  assert.deepEqual(assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: next}}), 'save')[DATA_LIFECYCLE_KEY],
    {...next, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: false});
  assert.match(h.read('vc_change_audit').find(a => a.action === 'DATA_LIFECYCLE_UPDATED').redacted_summary,
    /pendingExpire=off,days=30,approvedTrim=off,trimDays=30,cancelledDelete=off -> pendingExpire=on,days=45,approvedTrim=off,trimDays=30,cancelledDelete=off/);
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

// ---- PR 2: approved requests drop the applicant's personal data after N days (the vehicle holds it) ----
import {approvedTrimFlow} from '../src/lib/application/flows/RequestLifecycleFlow.js';
import {dueApprovedRequests, trimmedApplication} from '../src/lib/domain/policies/DataLifecyclePolicy.js';

test('LC-TRIM-01 the trim settings: range 7–365, OFF by default; unknown keys or a missing PR 1 key refused', async () => {
  const h = createAcceptanceHarness();
  const all = {pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: true, approvedTrimDays: 60};
  assert.deepEqual(assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: all}}), 'save')[DATA_LIFECYCLE_KEY], {...all, cancelledDeleteEnabled: false});
  for (const bad of [{...all, approvedTrimDays: 6}, {...all, approvedTrimDays: 366}, {...all, approvedTrimEnabled: 1}, {approvedTrimEnabled: true, approvedTrimDays: 30}])
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: bad}}), 'INVALID_REQUEST', JSON.stringify(bad));
});

test('LC-TRIM-02 due: APPROVED, reviewed more than N days ago, not trimmed yet; the summary keeps no personal data', () => {
  const app = {plate_normalized: 'กข1234', province_code: '10', make: 'TOYOTA', model: 'X', color: 'WHITE', organization_id: 'org', relationship: 'OWNER',
    contactName: 'สมชาย ใจดี', contactPhone: '081-234-5678', sticker_category: 'NCO', photos: [{slot: 'FRONT', photoId: 'p1', storageRef: 'f1'}]};
  const rows = [{request_id: 'old', status: 'APPROVED', reviewed_at: iso(NOW - 40 * DAY), application_json: JSON.stringify(app)},
    {request_id: 'new', status: 'APPROVED', reviewed_at: iso(NOW - 5 * DAY), application_json: JSON.stringify(app)},
    {request_id: 'done', status: 'APPROVED', reviewed_at: iso(NOW - 90 * DAY), application_json: JSON.stringify(trimmedApplication(app, 'T'))},
    {request_id: 'rej', status: 'REJECTED', reviewed_at: iso(NOW - 90 * DAY), application_json: JSON.stringify(app)},
    {request_id: 'bad', status: 'APPROVED', reviewed_at: iso(NOW - 90 * DAY), application_json: '{broken'}];
  assert.deepEqual(dueApprovedRequests(rows, NOW, 30).map(r => r.request_id), ['old']);
  const t = trimmedApplication(app, 'T');
  assert.deepEqual(Object.keys(t).sort(), ['contactPhoneLast4', 'photos', 'sticker_category', 'trimmed', 'trimmedAt']);
  assert.deepEqual([t.contactPhoneLast4, t.sticker_category, t.photos], ['5678', 'NCO', app.photos]);
  assert.ok(!/สมชาย|กข1234|TOYOTA|081/.test(JSON.stringify(t)), 'no name, plate, vehicle or full phone');
});

test('LC-TRIM-03 end to end: OFF counts only; ON trims; the applicant still checks the status; the photos stay in use', async () => {
  const h = createAcceptanceHarness();
  const org = await h.createOrganization();
  const c = assertOk(assert, await h.as('sys', 'campaigns.create', {name: 'ตัดข้อมูล', startsAt: '2026-11-17T00:00:00.000Z', endsAt: '2026-11-20T00:00:00.000Z', maxSubmissions: 5, publicIntake: true}), 'campaign');
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {public_registration: {enabled: true, perIpPerHour: 10, perIpPerDay: 50, noticeText: 'ข้อความ'}}}), 'public on');
  const photos = [];
  for (const slot of ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'FRONT_ANGLE']) photos.push({slot, photoId: assertOk(assert, await h.call('photos.upload', {campaignToken: c.campaignToken, slot, base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}, null, {anonymous: true}), 'up').photoId});
  const out = assertOk(assert, await h.call('registrations.submit', h.registrationPayload(c.campaignToken, org, photos, {idempotencyKey: 'trim-1'}), null, {anonymous: true}), 'submit');
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: out.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  const before = JSON.parse(h.read('vc_registration_requests').find(r => r.request_id === out.requestId).application_json);
  const later = Date.parse('2027-06-01T00:00:00.000Z'), store = asyncStoreOver(h.store), ids = () => 'y'.repeat(32) + Math.random().toString(16).slice(2);
  const off = await runFlowAsync(approvedTrimFlow({apply: true, nowMs: later, id: ids}), {store});
  assert.deepEqual([off.mode, off.due, off.trimmed], ['COUNT_ONLY', 1, 0]);
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: {pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: true, approvedTrimDays: 30}}}), 'trim on');
  const on = await runFlowAsync(approvedTrimFlow({apply: true, nowMs: later, id: ids}), {store});
  assert.deepEqual([on.mode, on.trimmed, on.status], ['APPLY', 1, 'PASS']);
  const after = JSON.parse(h.read('vc_registration_requests').find(r => r.request_id === out.requestId).application_json);
  assert.equal(after.trimmed, true);
  assert.equal(after.contactName, undefined); assert.equal(after.plate_normalized, undefined);
  assert.deepEqual(after.photos, before.photos, 'photo list kept (housekeeping still sees the files in use)');
  assert.ok(h.read('vc_change_audit').some(a => a.action === 'REGISTRATION_TRIMMED' && a.entity_id === out.requestId));
  const st = assertOk(assert, await h.call('registrations.status', {receiptCode: out.receiptCode, phoneLast4: before.contactPhone.replace(/\D/g, '').slice(-4)}, null, {anonymous: true}), 'status');
  assert.equal(st.status, 'APPROVED', 'the last 4 digits still answer the status lookup');
  assert.equal((await runFlowAsync(approvedTrimFlow({apply: true, nowMs: later, id: ids}), {store})).due, 0, 'run again: nothing more');
});

// ---- PR 3: the nightly job carries out APPROVED deletions of cancelled vehicles (setting ON); OFF = counts ----
import {runApprovedVehicleDeletes} from '../src/facade/jobs.mjs';


test('LC-DEL-02 the decision table on retention jobs (fake store; execution through retention.execute)', async () => {
  const day = 86400000, now = Date.parse('2027-12-31T00:00:00.000Z'), past = iso(now - day), future = iso(now + 30 * day);
  const rows = {
    vc_settings: [], vc_change_audit: [], vc_vehicle_photos: [{photo_id: 'p1', vehicle_id: 'v-ok', storage_ref: 'f1'}],
    vc_vehicle_contacts: [], vc_qr_tokens: [], vc_change_requests: [], vc_registration_requests: [],
    vc_vehicles: [{vehicle_id: 'v-ok'}, {vehicle_id: 'v-wait'}, {vehicle_id: 'v-hold'}, {vehicle_id: 'v-future'}],
    vc_retention_jobs: [
      {job_id: 'j-ok', vehicle_id: 'v-ok', status: 'DELETION_APPROVED', approved_by: 'u1', due_at: past, attempts: 0},
      {job_id: 'j-wait', vehicle_id: 'v-wait', status: 'WAITING_RETENTION', approved_by: '', due_at: past, attempts: 0},
      {job_id: 'j-hold', vehicle_id: 'v-hold', status: 'DELETION_APPROVED', approved_by: 'u1', due_at: past, legal_hold: true, attempts: 0},
      {job_id: 'j-future', vehicle_id: 'v-future', status: 'DELETION_APPROVED', approved_by: 'u1', due_at: future, attempts: 0}]
  };
  const match = (r, f) => Object.entries(f || {}).every(([k, v]) => r[k] === v);
  const trashed = [];
  const store = {
    readMany: async reqs => reqs.map(q => q.kind === 'one' ? (rows[q.name] || []).find(r => match(r, q.filter)) || null : (rows[q.name] || []).filter(r => match(r, q.filter))),
    one: async (t, f) => (rows[t] || []).find(r => match(r, f)) || null,
    list: async (t, f) => (rows[t] || []).filter(r => match(r, f)),
    update: async (t, f, fields) => { Object.assign(rows[t].find(r => match(r, f)), fields); return true; },
    remove: async (t, f) => { rows[t] = rows[t].filter(r => !match(r, f)); return true; },
    writeMany: async ops => { for (const o of ops) { if (o.op === 'update') Object.assign(rows[o.table].find(r => match(r, o.key)), o.fields); else rows[o.table].push(o.data); } return true; }
  };
  const media = {trash: async ref => { trashed.push(ref); return true; }};
  let n = 0; const id = () => 'z'.repeat(30) + (++n);
  const off = await runApprovedVehicleDeletes({store, media, apply: true, nowMs: now, id});
  assert.deepEqual([off.enabled, off.mode, off.executable, off.waitingApproval, off.onHold, off.deleted], [false, 'COUNT_ONLY', 1, 1, 1, 0]);
  assert.equal(rows.vc_vehicles.length, 4, 'OFF: nothing deleted');
  rows.vc_settings.push({key: DATA_LIFECYCLE_KEY, value: JSON.stringify({pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: true})});
  const dry = await runApprovedVehicleDeletes({store, media, apply: false, nowMs: now, id});
  assert.equal(dry.mode, 'COUNT_ONLY'); assert.equal(rows.vc_vehicles.length, 4, 'dry run: nothing deleted');
  const on = await runApprovedVehicleDeletes({store, media, apply: true, nowMs: now, id});
  assert.deepEqual([on.mode, on.deleted, on.failed, on.status], ['APPLY', 1, 0, 'PASS']);
  assert.deepEqual(rows.vc_vehicles.map(v => v.vehicle_id).sort(), ['v-future', 'v-hold', 'v-wait'], 'only the approved, due, not held vehicle is gone');
  assert.deepEqual(trashed, ['f1'], 'its photo went to the Drive trash');
  assert.equal(rows.vc_retention_jobs.find(j => j.job_id === 'j-ok').status, 'DELETION_COMPLETED');
  assert.ok(rows.vc_change_audit.some(a => a.action === 'DELETION_COMPLETED' && a.actor_id === 'SYSTEM_RETENTION'));
  assert.equal((await runApprovedVehicleDeletes({store, media, apply: true, nowMs: now, id})).executable, 0, 'run again: nothing more');
});

test('LC-DEL-03 the setting: cancelledDeleteEnabled is a boolean, OFF by default; older 2- and 4-key values still accepted', async () => {
  const h = createAcceptanceHarness();
  assert.equal(assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get')[DATA_LIFECYCLE_KEY].cancelledDeleteEnabled, false);
  const all = {pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: true};
  assert.equal(assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: all}}), 'on')[DATA_LIFECYCLE_KEY].cancelledDeleteEnabled, true);
  assert.match(h.read('vc_change_audit').filter(a => a.action === 'DATA_LIFECYCLE_UPDATED').at(-1).redacted_summary, /cancelledDelete=off -> .*cancelledDelete=on/);
  assertError(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: {...all, cancelledDeleteEnabled: 'yes'}}}), 'INVALID_REQUEST');
  const four = {pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30};
  assert.equal(assertOk(assert, await h.as('sys', 'system.config.update', {values: {[DATA_LIFECYCLE_KEY]: four}}), 'four')[DATA_LIFECYCLE_KEY].cancelledDeleteEnabled, false);
});
