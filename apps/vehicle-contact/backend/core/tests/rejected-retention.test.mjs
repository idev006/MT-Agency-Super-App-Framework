// VC-ADR-065 (owner 2026-11-30 "D1 – ให้ role system_admin เป็นคนกำหนด"): a rejected registration / change request is kept
// for the days the system admin sets (30–3,650, default 90), then Firestore TTL deletes it; its uploads follow.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {createFirestoreRules, TTL_FIELD} from '../src/lib/infrastructure/persistence/firestore/FirestoreRules.js';
import {drivePhotoHousekeepingFlow} from '../src/lib/application/flows/DrivePhotoHousekeepingFlow.js';
import {REJECTED_DAYS_DEFAULT, readRejectedDays, parseRejectedDays, rejectedExpireAt} from '../src/lib/domain/policies/RejectedRetentionPolicy.js';

const days = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString();
let plateNo = 1000;
async function submitted(h) {
  plateNo++;
  const org = await h.createOrganization(), camp = await h.createCampaign(), photos = await h.stagePhotos(camp.campaignToken);
  return assertOk(assert, await h.call('registrations.submit', h.registrationPayload(camp.campaignToken, org, photos, {plate: 'กข ' + plateNo})), 'submit');
}
const ttlOf = (h, table, id) => h.io.ttl.get(table + '/' + id);

test('RJ-01 the policy: 30–3,650 days, default 90; unreadable → default; an unreadable review time never expires early', () => {
  assert.equal(readRejectedDays(null), REJECTED_DAYS_DEFAULT);
  assert.equal(readRejectedDays({value: '29'}), 90); assert.equal(readRejectedDays({value: '120'}), 120);
  assert.throws(() => parseRejectedDays(29), /INVALID_SETTING_VALUE/); assert.throws(() => parseRejectedDays(3651), /INVALID_SETTING_VALUE/);
  assert.equal(parseRejectedDays(3650), 3650);
  assert.equal(rejectedExpireAt('2026-11-30T00:00:00.000Z', 90), '2027-02-28T00:00:00.000Z');
  assert.equal(rejectedExpireAt('not a time', 90), '');
});

test('RJ-02 a rejected registration gets expire_at = reviewed_at + days; an approved one never', async () => {
  const h = createAcceptanceHarness();
  const r1 = await submitted(h), r2 = await submitted(h);
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: r1.requestId, decision: 'REJECT'}), 'reject');
  const row = h.read('vc_registration_requests').find(x => x.request_id === r1.requestId);
  assert.equal(row.status, 'REJECTED');
  assert.equal('expire_at' in row, false, 'like Firestore, a read never shows it');
  assert.equal(ttlOf(h, 'vc_registration_requests', r1.requestId), days(row.reviewed_at, 90));
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: r2.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  assert.equal(ttlOf(h, 'vc_registration_requests', r2.requestId), undefined);
});

test('RJ-03 a rejected change request expires too; the system admin sets the days (audited) and rows already rejected follow', async () => {
  const h = createAcceptanceHarness();
  const reg = await submitted(h);
  const v = assertOk(assert, await h.as('reg', 'registrations.review', {requestId: reg.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  assertOk(assert, await h.as('reg', 'vehicles.update', {vehicleId: v.vehicleId, expectedVersion: 1, ownerUserId: 'u-owner'}), 'owner');
  const change = assertOk(assert, await h.as('owner', 'changes.submit', {vehicleId: v.vehicleId, contactName: 'ชื่อสมมติ'}), 'change');
  assertOk(assert, await h.as('reg', 'changes.review', {requestId: change.requestId, decision: 'REJECT'}), 'reject change');
  const ch = h.read('vc_change_requests').find(x => x.change_id === change.requestId);
  assert.equal(ttlOf(h, 'vc_change_requests', change.requestId), days(ch.reviewed_at, 90));
  const rej = await submitted(h);
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: rej.requestId, decision: 'REJECT'}), 'reject reg');

  assert.equal(assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get').rejected_request_days, 90);
  assertError(assert, await h.as('reg', 'system.config.update', {values: {rejected_request_days: 120}}), 'FORBIDDEN', 'system admin only');
  for (const bad of [29, 3651, '120']) assertError(assert, await h.as('sys', 'system.config.update', {values: {rejected_request_days: bad}}), 'INVALID_REQUEST', String(bad)); // as every bad setting value (the internal code is not public)
  const saved = assertOk(assert, await h.as('sys', 'system.config.update', {values: {rejected_request_days: 120}}), 'save');
  assert.equal(saved.rejected_request_days, 120);
  assert.match(h.read('vc_change_audit').find(x => x.action === 'REJECTED_RETENTION_UPDATED').redacted_summary, /90->120d/);
  assert.equal(ttlOf(h, 'vc_change_requests', change.requestId), days(ch.reviewed_at, 120), 'recomputed');
  const rr = h.read('vc_registration_requests').find(x => x.request_id === rej.requestId);
  assert.equal(ttlOf(h, 'vc_registration_requests', rej.requestId), days(rr.reviewed_at, 120), 'recomputed');
  const next = await submitted(h);
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: next.requestId, decision: 'REJECT'}), 'reject after');
  const nr = h.read('vc_registration_requests').find(x => x.request_id === next.requestId);
  assert.equal(ttlOf(h, 'vc_registration_requests', next.requestId), days(nr.reviewed_at, 120), 'new rejections use the new days');
});

test('RJ-04 Firestore: expire_at in a batch update only on the two request tables, as a real timestamp; elsewhere refused', () => {
  const R = createFirestoreRules();
  const w = R.manyWrite({op: 'update', table: 'vc_change_requests', key: {change_id: 'c1'}, fields: {status: 'REJECTED', expire_at: '2027-02-28T00:00:00.000Z'}});
  assert.ok(w.fields[TTL_FIELD] instanceof Date); assert.equal(w.fields.status, 'REJECTED');
  assert.ok(R.manyWrite({op: 'update', table: 'vc_registration_requests', key: {request_id: 'r1'}, fields: {expire_at: '2027-02-28T00:00:00.000Z'}}).fields[TTL_FIELD] instanceof Date, 'recompute = expiry only');
  assert.throws(() => R.manyWrite({op: 'update', table: 'vc_vehicles', key: {vehicle_id: 'v'}, fields: {expire_at: '2027-02-28T00:00:00.000Z'}}), /INVALID_PATCH/);
  assert.throws(() => R.manyWrite({op: 'update', table: 'vc_change_requests', key: {change_id: 'c1'}, fields: {expire_at: 'soon'}}), /INVALID_EXPIRY/);
});

function runFlow(gen, {staging, photos, requests, files = []}) {
  const trashed = [], removed = [];
  let step = gen.next();
  while (!step.done) {
    const e = step.value;
    if (e.reads && e.reads[0].name === 'vc_operation_journal') step = gen.next(e.reads.map(() => []));
    else if (e.reads) step = gen.next([staging, photos, requests]);
    else if (e.mediaTrash) { trashed.push(e.mediaTrash.ref); step = gen.next(); }
    else if (e.remove) { removed.push(e.remove.filter.photo_id); step = gen.next(); }
    else if (e.mediaList) step = gen.next({files, nextPageToken: null});
    else throw new Error('unexpected effect');
  }
  return {out: step.value, trashed, removed};
}

test('RJ-05 photo housekeeping: uploads of a registration that is gone are trashed; in-use ones and unreadable data are kept', () => {
  const nowMs = Date.parse('2026-12-31T00:00:00.000Z'), old = '2026-11-01T00:00:00.000Z';
  const staging = [
    {photo_id: 'p-gone', storage_ref: 'f-gone', status: 'CLAIMED', used_at: old, created_at: old},
    {photo_id: 'p-pending', storage_ref: 'f-pending', status: 'CLAIMED', used_at: old, created_at: old},
    {photo_id: 'p-vehicle', storage_ref: 'f-vehicle', status: 'CLAIMED', used_at: old, created_at: old},
    {photo_id: 'p-fresh', storage_ref: 'f-fresh', status: 'CLAIMED', used_at: '2026-12-30T12:00:00.000Z', created_at: old}];
  const photos = [{photo_id: 'vp', storage_ref: 'f-vehicle'}];
  const requests = [{request_id: 'r', application_json: JSON.stringify({photos: [{storageRef: 'f-pending'}]})}];
  const run = runFlow(drivePhotoHousekeepingFlow({apply: true, nowMs}), {staging, photos, requests});
  assert.deepEqual(run.trashed, ['f-gone']); assert.deepEqual(run.removed, ['p-gone']);
  assert.equal(run.out.unclaimedUsed, 1); assert.equal(run.out.unclaimedUsedRemoved, 1);
  const unreadable = runFlow(drivePhotoHousekeepingFlow({apply: true, nowMs}), {staging, photos, requests: [...requests, {request_id: 'x', application_json: '{broken'}]});
  assert.deepEqual(unreadable.trashed, [], 'cannot tell what an unreadable application uses → nothing');
});
