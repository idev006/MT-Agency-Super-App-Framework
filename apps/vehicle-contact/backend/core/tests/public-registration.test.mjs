// VC-ADR-071 (UC-REG-03): a vehicle owner who is not staff submits the request himself through the campaign link. The public
// path (no session): closed unless the system switch AND the campaign's flag are on; limited per client IP (as a digest);
// never tells that a plate exists; gives a receipt. Staff intake (with a session) keeps its rules.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError, PHOTO_SLOTS} from './support/core-harness.mjs';
import {PUBLIC_DEFAULTS, PUBLIC_REGISTRATION_KEY, RECEIPT, rateCheck, isRateRace} from '../src/lib/domain/policies/PublicRegistrationPolicy.js';
import {thaiDay} from '../src/use-cases/registration-status.mjs';

const anon = (h, op, payload) => h.call(op, payload, null, {anonymous: true});
const open = {enabled: true, perIpPerHour: 3, perIpPerDay: 10, noticeText: 'ข้อความแจ้งผู้ยื่น (สมมติ)'};
async function world({setting = open, publicIntake = true} = {}) {
  const h = createAcceptanceHarness();
  const org = await h.createOrganization();
  const c = assertOk(assert, await h.as('sys', 'campaigns.create', {name: 'เปิดรับประชาชน', startsAt: '2026-11-17T00:00:00.000Z', endsAt: '2026-11-20T00:00:00.000Z',
    maxSubmissions: 20, publicIntake}), 'campaign');
  if (setting) assertOk(assert, await h.as('sys', 'system.config.update', {values: {[PUBLIC_REGISTRATION_KEY]: setting}}), 'setting');
  const stage = async () => {
    const photos = [];
    for (const slot of PHOTO_SLOTS) photos.push({slot, photoId: assertOk(assert, await anon(h, 'photos.upload', {campaignToken: c.campaignToken, slot, base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}), 'upload').photoId});
    return photos;
  };
  const payload = (photos, extra) => h.registrationPayload(c.campaignToken, org, photos, extra);
  return {h, org, c, stage, payload};
}
const requests = h => h.read('vc_registration_requests');

test('PR-01 closed by default: the system switch is off; a campaign not marked public stays staff-only even with the switch on', async () => {
  const off = await world({setting: null});
  assert.deepEqual(assertOk(assert, await off.h.as('sys', 'system.config.get', {}), 'get')[PUBLIC_REGISTRATION_KEY], PUBLIC_DEFAULTS);
  assertError(assert, await anon(off.h, 'campaigns.validate', {campaignToken: off.c.campaignToken}), 'CAMPAIGN_INVALID', 'switch off');
  assertError(assert, await anon(off.h, 'photos.upload', {campaignToken: off.c.campaignToken, slot: 'FRONT', base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}), 'CAMPAIGN_INVALID', 'upload, switch off');
  const staffOnly = await world({publicIntake: false});
  assertError(assert, await anon(staffOnly.h, 'campaigns.validate', {campaignToken: staffOnly.c.campaignToken}), 'CAMPAIGN_INVALID', 'campaign not public');
  // the same campaign through staff intake (a REGISTRATION_ADMIN session) still works, and says it is not public
  assert.equal(assertOk(assert, await staffOnly.h.as('reg', 'campaigns.validate', {campaignToken: staffOnly.c.campaignToken}), 'staff').publicIntake, false);
  assertError(assert, await staffOnly.h.as('staff', 'campaigns.validate', {campaignToken: staffOnly.c.campaignToken}), 'FORBIDDEN', 'a session without vehicle.registration.approve');
});

test('PR-02 open: validate gives the name, notice and reference lists; upload + submit → a receipt; the request is marked PUBLIC', async () => {
  const w = await world();
  const v = assertOk(assert, await anon(w.h, 'campaigns.validate', {campaignToken: w.c.campaignToken}), 'validate');
  assert.equal(v.publicIntake, true); assert.equal(v.campaignName, 'เปิดรับประชาชน'); assert.equal(v.noticeText, open.noticeText);
  assert.ok(Array.isArray(v.references.lists.provinces) && v.references.organizations.length > 0 && v.references.version, 'the form gets the lists without a session');
  const out = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(await w.stage(), {idempotencyKey: 'pub-1'})), 'submit');
  assert.match(out.receiptCode, RECEIPT);
  const row = requests(w.h).find(r => r.request_id === out.requestId);
  assert.deepEqual([row.source, row.receipt_code, row.possible_duplicate, row.status], ['PUBLIC', out.receiptCode, false, 'PENDING_APPROVAL']);
  assert.ok(w.h.read('vc_change_audit').some(a => a.action === 'CAMPAIGN_CREATED_PUBLIC'));
  // the counters keep a digest, never an address
  const keys = w.h.read('vc_rate_limits').map(r => r.key).filter(k => !k.startsWith('bp:')); // bp: = used bot proofs (VC-ADR-088)
  assert.ok(keys.length >= 4 && keys.every(k => /^[su]:[hd]:\d+:[0-9a-f]{32}$/.test(k)), keys.join(','));
});

test('PR-03 finding 1: the public path never tells that a plate exists — accepted with possible_duplicate for the reviewer; staff intake still refuses', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 20}});
  assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(await w.stage(), {idempotencyKey: 'pub-a'})), 'first');
  const photosB = await w.stage();
  const second = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(photosB, {idempotencyKey: 'pub-b'})), 'same plate, public');
  assert.match(second.receiptCode, RECEIPT);
  assert.equal(requests(w.h).find(r => r.request_id === second.requestId).possible_duplicate, true);
  const staffPhotos = await w.h.stagePhotos(w.c.campaignToken); // staff intake (the harness uses the REGISTRATION_ADMIN session)
  assertError(assert, await w.h.call('registrations.submit', w.payload(staffPhotos, {idempotencyKey: 'staff-c'})), 'DUPLICATE_VEHICLE', 'staff intake');
  // a same-key replay on the public path returns the same answer (idempotent), no new request
  const again = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(photosB, {idempotencyKey: 'pub-b'})), 'replay');
  assert.equal(again.requestId, second.requestId);
});

test('PR-04 finding 2: per-IP limits on submits AND photo uploads (× 6); staff intake is not limited', async () => {
  const w = await world({setting: {...open, perIpPerHour: 1, perIpPerDay: 5}});
  const photos = await w.stage(); // 5 uploads of the 6 allowed this hour
  assertOk(assert, await anon(w.h, 'photos.upload', {campaignToken: w.c.campaignToken, slot: 'FRONT', base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}), '6th upload');
  assertError(assert, await anon(w.h, 'photos.upload', {campaignToken: w.c.campaignToken, slot: 'FRONT', base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}), 'RATE_LIMITED', '7th upload');
  assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(photos, {idempotencyKey: 'pub-x'})), 'first submit');
  const before = requests(w.h).length;
  assertError(assert, await anon(w.h, 'registrations.submit', w.payload(photos, {idempotencyKey: 'pub-y', plate: 'ขข9999'})), 'RATE_LIMITED', 'second submit this hour');
  assert.equal(requests(w.h).length, before, 'nothing written');
  for (let i = 0; i < 3; i++) await w.h.stagePhotos(w.c.campaignToken); // staff uploads are not counted
});

test('PR-05 the setting: a system admin changes it inside safe ranges, audited; a non-admin is refused', async () => {
  const w = await world({setting: null});
  const next = {enabled: true, perIpPerHour: 5, perIpPerDay: 50, noticeText: 'ข้อความใหม่'};
  assert.deepEqual(assertOk(assert, await w.h.as('sys', 'system.config.update', {values: {[PUBLIC_REGISTRATION_KEY]: next}}), 'save')[PUBLIC_REGISTRATION_KEY], next);
  assert.match(w.h.read('vc_change_audit').find(a => a.action === 'PUBLIC_REGISTRATION_UPDATED').redacted_summary, /enabled=false.*-> enabled=true,perIpPerHour=5/);
  for (const bad of [{...next, perIpPerHour: 0}, {...next, perIpPerDay: 1001}, {...next, perIpPerDay: 2}, {...next, enabled: 'yes'}, {...next, noticeText: '=cmd'},
    {...next, noticeText: ''}, {...next, extra: 1}, {enabled: true}])
    assertError(assert, await w.h.as('sys', 'system.config.update', {values: {[PUBLIC_REGISTRATION_KEY]: bad}}), 'INVALID_REQUEST', JSON.stringify(bad));
  assertError(assert, await w.h.as('reg', 'system.config.update', {values: {[PUBLIC_REGISTRATION_KEY]: next}}), 'FORBIDDEN');
});

// ---- PR 3 (UC-REG-04): the submitter checks his request — receipt + last 4 phone digits, status only, no oracle ----
test('ST-01 the status by receipt + the last 4 digits of the contact phone: status only, then APPROVED / REJECTED with the reason', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 50}});
  const out = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(await w.stage(), {idempotencyKey: 'st-1'})), 'submit');
  const phone = JSON.parse(requests(w.h).find(r => r.request_id === out.requestId).application_json).contactPhone;
  const st = assertOk(assert, await anon(w.h, 'registrations.status', {receiptCode: out.receiptCode.toLowerCase(), phoneLast4: phone.slice(-4)}), 'status');
  assert.deepEqual(Object.keys(st).sort(), ['receiptCode', 'reviewedAt', 'status', 'submittedAt'], 'no name, phone, plate or photo');
  assert.equal(st.status, 'PENDING');
  assertOk(assert, await w.h.as('reg', 'registrations.review', {requestId: out.requestId, decision: 'REJECT', reason: 'PHOTO_UNCLEAR'}), 'reject');
  const after = assertOk(assert, await anon(w.h, 'registrations.status', {receiptCode: out.receiptCode, phoneLast4: phone.slice(-4)}), 'status after');
  assert.deepEqual([after.status, after.reason], ['REJECTED', 'PHOTO_UNCLEAR']);
});

test('ST-02 every miss gives the same RECEIPT_NOT_FOUND (unknown receipt, wrong digits); malformed input is INVALID_REQUEST', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 50}});
  const out = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(await w.stage(), {idempotencyKey: 'st-2'})), 'submit');
  assertError(assert, await anon(w.h, 'registrations.status', {receiptCode: out.receiptCode, phoneLast4: '0000'}), 'RECEIPT_NOT_FOUND', 'wrong digits');
  assertError(assert, await anon(w.h, 'registrations.status', {receiptCode: 'P6-AAAA-AA', phoneLast4: '1234'}), 'RECEIPT_NOT_FOUND', 'unknown receipt');
  for (const bad of [{receiptCode: 'P6-0000-00', phoneLast4: '1234'}, {receiptCode: out.receiptCode, phoneLast4: '12a4'}, {receiptCode: out.receiptCode, phoneLast4: '123'}])
    assertError(assert, await anon(w.h, 'registrations.status', bad), 'INVALID_REQUEST', JSON.stringify(bad));
});

test('ST-03 lookups are limited per IP (the submit limits × 5) and counted even when they miss', async () => {
  const w = await world({setting: {...open, perIpPerHour: 1, perIpPerDay: 5}});
  for (let i = 0; i < 5; i++) assertError(assert, await anon(w.h, 'registrations.status', {receiptCode: 'P6-AAAA-AA', phoneLast4: '1234'}), 'RECEIPT_NOT_FOUND', 'try ' + (i + 1));
  assertError(assert, await anon(w.h, 'registrations.status', {receiptCode: 'P6-AAAA-AA', phoneLast4: '1234'}), 'RATE_LIMITED', '6th lookup this hour');
  assert.ok(w.h.read('vc_rate_limits').some(r => r.key.startsWith('q:h:') && r.count === 5));
});

test('ST-04 live proof 2026-12-02: the dates are the day in Thailand (UTC+7), not the UTC day', () => {
  assert.equal(thaiDay('2026-12-01T22:41:31.173Z'), '2026-12-02', '05:41 Bangkok is 2 Dec');
  assert.equal(thaiDay('2026-12-01T16:59:59.999Z'), '2026-12-01', '23:59 Bangkok is still 1 Dec');
  assert.equal(thaiDay('2026-12-01T17:00:00.000Z'), '2026-12-02', 'midnight Bangkok');
  for (const none of ['', null, undefined, 'not a date']) assert.equal(thaiDay(none), '', String(none));
});

test('PR-08 load test 2026-12-02: the counter write is guarded by the version read (no lost increment); plain rows still work', () => {
  const buckets = [{key: 'u:h:x', limit: 10}, {key: 'u:d:x', limit: 50}];
  const ops = rateCheck(buckets, [{row: {key: 'u:h:x', count: 3}, version: 'v-h'}, {row: null, version: null}], 'T');
  assert.deepEqual(ops[0], {op: 'update', table: 'vc_rate_limits', key: {key: 'u:h:x'}, fields: {count: 4, updated_at: 'T'}, ifVersion: 'v-h'});
  assert.equal(ops[1].op, 'insert');
  assert.equal(rateCheck(buckets, [{key: 'u:h:x', count: 3}, null], 'T')[0].fields.count, 4, 'a plain row (no version)');
  assert.throws(() => rateCheck(buckets, [{row: {count: 10}, version: 'v'}, null], 'T'), /RATE_LIMITED/);
  assert.ok(isRateRace(new Error('WRITE_CONFLICT')) && isRateRace(new Error('DUPLICATE_KEY')) && !isRateRace(new Error('RATE_LIMITED')));
});

test('PR-09 a counter write that meets a change (WRITE_CONFLICT) is re-read and counted once; the upload succeeds', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 50}});
  const writeMany = w.h.store.writeMany.bind(w.h.store);
  let conflicts = 0;
  w.h.store.writeMany = ops => {
    if (!conflicts && ops.some(o => o.table === 'vc_rate_limits')) { conflicts++; throw new Error('WRITE_CONFLICT'); }
    return writeMany(ops);
  };
  const up = await anon(w.h, 'photos.upload', {campaignToken: w.c.campaignToken, slot: 'FRONT', base64Image: 'AAAA-binary-fake', mimeType: 'image/png'});
  assert.equal(up.ok, true, JSON.stringify(up.error));
  assert.equal(conflicts, 1);
  assert.equal(w.h.read('vc_rate_limits').find(r => r.key.startsWith('u:h:')).count, 1);
  assert.equal(w.h.read('vc_photo_staging').length, 1);
});

// MASTER_PLAN 2026-12-02 phase 1.2 (SOP-PUB-01/02): the review queue finds a request by receipt (exact) or plate (part)
test('LP-S1 search the pending queue: receipt (any case) → that request; plate part → its matches; a reviewed request is not listed', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 50}});
  const a = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(await w.stage(), {idempotencyKey: 'lp-a'})), 'submit a');
  const plateA = JSON.parse(requests(w.h).find(r => r.request_id === a.requestId).application_json).plate_normalized;
  const byReceipt = assertOk(assert, await w.h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10, receiptCode: a.receiptCode.toLowerCase()}), 'receipt');
  assert.deepEqual(byReceipt.items.map(x => x.requestId), [a.requestId]); assert.equal(byReceipt.total, 1); assert.equal(byReceipt.truncated, false);
  const part = plateA.slice(-3);
  const byPlate = assertOk(assert, await w.h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10, plate: ' ' + part.split('').join(' ') + ' '}), 'plate');
  assert.ok(byPlate.items.some(x => x.requestId === a.requestId), 'spaces in the search are ignored');
  assert.ok(byPlate.items.every(x => x.plate.includes(part)));
  const none = assertOk(assert, await w.h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10, plate: 'ไม่มีทะเบียนนี้'}), 'no match');
  assert.deepEqual([none.items, none.total], [[], 0]);
  assertOk(assert, await w.h.as('reg', 'registrations.review', {requestId: a.requestId, decision: 'REJECT', reason: 'PHOTO_UNCLEAR'}), 'reject');
  const after = assertOk(assert, await w.h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10, receiptCode: a.receiptCode}), 'after');
  assert.deepEqual(after.items, [], 'only the pending queue');
});

test('LP-S2 search input: a malformed receipt, a too-long plate or both at once → INVALID_REQUEST; no search = the queue as before', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 50}});
  for (const bad of [{receiptCode: 'P6-0000-00'}, {receiptCode: 'nope'}, {plate: 'ก'.repeat(25)}, {receiptCode: 'P6-AAAA-AA', plate: '1'}])
    assertError(assert, await w.h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10, ...bad}), 'INVALID_REQUEST', JSON.stringify(bad));
  const out = assertOk(assert, await anon(w.h, 'registrations.submit', w.payload(await w.stage(), {idempotencyKey: 'lp-b'})), 'submit');
  const plain = assertOk(assert, await w.h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10}), 'plain');
  assert.ok(plain.items.some(x => x.requestId === out.requestId)); assert.equal(plain.truncated, undefined, 'no search → same shape as before');
  assertError(assert, await w.h.as('staff', 'registrations.listPending', {page: 1, pageSize: 10, plate: '1'}), 'FORBIDDEN');
});

test('PR-06 live proof 2026-12-01: the 5 photos go up TOGETHER — no DUPLICATE_KEY on the per-IP counter; then the submit works', async () => {
  const w = await world({setting: {...open, perIpPerHour: 10, perIpPerDay: 50}});
  const ups = await Promise.all(PHOTO_SLOTS.map(slot => anon(w.h, 'photos.upload', {campaignToken: w.c.campaignToken, slot, base64Image: 'AAAA-binary-fake', mimeType: 'image/png'})));
  for (const u of ups) assert.equal(u.ok, true, JSON.stringify(u.error));
  const hour = w.h.read('vc_rate_limits').find(r => r.key.startsWith('u:h:'));
  assert.ok(hour && hour.count >= 1 && hour.count <= 5, 'counted (a soft limit: a lost +1 under a race is allowed)');
  const photos = ups.map((u, i) => ({slot: PHOTO_SLOTS[i], photoId: u.data.photoId}));
  const [a, b] = await Promise.all([anon(w.h, 'registrations.submit', w.payload(photos, {idempotencyKey: 'race-a'})),
    anon(w.h, 'registrations.submit', w.payload(photos, {idempotencyKey: 'race-a'}))]);
  assert.equal(a.ok && b.ok, true, JSON.stringify([a.error, b.error]));
  assert.equal(a.data.requestId, b.data.requestId, 'the same request (idempotent), no DUPLICATE_KEY');
});

test('PR-07 live proof: an upload that fails on the counter leaves NO staging row (its file is trashed) — the photo audit stays clean', async () => {
  const w = await world({setting: {...open, perIpPerHour: 1, perIpPerDay: 5}});
  for (let i = 0; i < 6; i++) await anon(w.h, 'photos.upload', {campaignToken: w.c.campaignToken, slot: 'FRONT', base64Image: 'AAAA-binary-fake', mimeType: 'image/png'});
  const before = w.h.read('vc_photo_staging').length;
  assertError(assert, await anon(w.h, 'photos.upload', {campaignToken: w.c.campaignToken, slot: 'FRONT', base64Image: 'AAAA-binary-fake', mimeType: 'image/png'}), 'RATE_LIMITED');
  assert.equal(w.h.read('vc_photo_staging').length, before, 'no row for the refused upload');
});
