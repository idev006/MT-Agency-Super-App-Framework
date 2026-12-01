// UAT 2026-12-01 findings (owner "ทำ F2-F9"): F2 the audit rows carry the actor's name; F4 a rejection carries a reason
// CODE (never free text), stored on the request and in the audit summary, unknown codes refused, older clients (no reason)
// still work; F5 the review queues carry the plate + province code.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {REJECT_REASONS, parseRejectReason} from '../src/lib/domain/policies/RejectReasons.js';

let plateNo = 5000;
async function submitted(h) {
  plateNo++;
  const org = await h.createOrganization(), camp = await h.createCampaign(), photos = await h.stagePhotos(camp.campaignToken);
  return assertOk(assert, await h.call('registrations.submit', h.registrationPayload(camp.campaignToken, org, photos, {plate: 'กข ' + plateNo})), 'submit');
}

test('UAT-F4-01 the reason list: codes only; empty = not given; anything else refused', () => {
  assert.deepEqual(REJECT_REASONS, ['PHOTO_UNCLEAR', 'PLATE_MISMATCH', 'INCOMPLETE', 'DUPLICATE', 'NOT_ELIGIBLE', 'OTHER']);
  assert.equal(parseRejectReason(undefined), ''); assert.equal(parseRejectReason(''), '');
  assert.equal(parseRejectReason('PHOTO_UNCLEAR'), 'PHOTO_UNCLEAR');
  assert.throws(() => parseRejectReason('ชื่อคนขับ 089…'), /INVALID_REJECT_REASON/);
});

test('UAT-F4-02 a registration rejected with a reason keeps the code on the request and in the audit; unknown code refused; no reason still works', async () => {
  const h = createAcceptanceHarness();
  const r1 = await submitted(h), r2 = await submitted(h), r3 = await submitted(h);
  assertError(assert, await h.as('reg', 'registrations.review', {requestId: r1.requestId, decision: 'REJECT', reason: 'free text'}), 'INVALID_REQUEST', 'unknown code');
  assert.equal(h.read('vc_registration_requests').find(x => x.request_id === r1.requestId).status, 'PENDING_APPROVAL', 'nothing written');
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: r1.requestId, decision: 'REJECT', reason: 'PHOTO_UNCLEAR'}), 'reject');
  const row = h.read('vc_registration_requests').find(x => x.request_id === r1.requestId);
  assert.equal(row.status, 'REJECTED'); assert.equal(row.review_reason, 'PHOTO_UNCLEAR');
  assert.ok(h.read('vc_change_audit').some(a => a.entity_id === r1.requestId && a.redacted_summary === 'REGISTRATION_REJECTED reason=PHOTO_UNCLEAR'));
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: r2.requestId, decision: 'REJECT'}), 'older client');
  assert.equal('review_reason' in h.read('vc_registration_requests').find(x => x.request_id === r2.requestId), false);
  // an approval ignores a reason
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: r3.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true, reason: 'OTHER'}), 'approve');
  assert.equal('review_reason' in h.read('vc_registration_requests').find(x => x.request_id === r3.requestId), false);
});

test('UAT-F4-03 a change request rejected with a reason keeps the code; F5 both queues carry the plate + province', async () => {
  const h = createAcceptanceHarness();
  const reg = await submitted(h), pending = await submitted(h);
  const queue = assertOk(assert, await h.as('reg', 'registrations.listPending', {page: 1, pageSize: 10}), 'queue');
  const item = queue.items.find(i => i.requestId === pending.requestId);
  assert.equal(item.plate, 'กข' + plateNo); assert.ok(item.provinceCode);
  const v = assertOk(assert, await h.as('reg', 'registrations.review', {requestId: reg.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  assertOk(assert, await h.as('reg', 'vehicles.update', {vehicleId: v.vehicleId, expectedVersion: 1, ownerUserId: 'u-owner'}), 'owner');
  const change = assertOk(assert, await h.as('owner', 'changes.submit', {vehicleId: v.vehicleId, contactName: 'ชื่อสมมติ'}), 'change');
  const changes = assertOk(assert, await h.as('reg', 'changes.listPending', {page: 1, pageSize: 10}), 'change queue');
  assert.equal(changes.items[0].plate, 'กข' + (plateNo - 1)); assert.equal(changes.items[0].provinceCode, item.provinceCode);
  assertError(assert, await h.as('reg', 'changes.review', {requestId: change.requestId, decision: 'REJECT', reason: 'nope'}), 'INVALID_REQUEST');
  assertOk(assert, await h.as('reg', 'changes.review', {requestId: change.requestId, decision: 'REJECT', reason: 'INCOMPLETE'}), 'reject change');
  assert.equal(h.read('vc_change_requests').find(x => x.change_id === change.requestId).review_reason, 'INCOMPLETE');
});

test('UAT-F2-01 audit rows carry the actor display name ("" for system / public actors)', async () => {
  const h = createAcceptanceHarness();
  const reg = await submitted(h);
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: reg.requestId, decision: 'REJECT', reason: 'OTHER'}), 'reject');
  const page = assertOk(assert, await h.as('sys', 'audit.query', {page: 1, pageSize: 50}), 'audit');
  const row = page.items.find(i => i.action === 'REGISTRATION_REJECTED');
  const reviewer = h.read('vc_users').find(u => String(u.user_id) === String(row.actorId));
  assert.ok(row.actorName, 'a name'); assert.equal(row.actorName, reviewer.display_name || reviewer.username_normalized);
  for (const i of page.items) assert.equal(typeof i.actorName, 'string');
});

test('UAT-F8-01 vehicles.listMine carries the Thai colour name (the registry label rule)', async () => {
  const rounds = [];
  const {vehiclesListMine} = await import('../src/use-cases/vehicle-own-list.mjs');
  const store = {readMany: async reqs => { rounds.push(reqs);
    if (reqs[0].name === 'vc_reference_values') return reqs.map(r => (r.filter.reference_id === 'REF-COLOR-WHITE' ? {label_th: 'ขาว'} : null));
    return [null, [{vehicle_id: 'v1', plate_normalized: 'กข1', province_code: '10', color: 'WHITE', status: 'ACTIVE', version: 1, owner_user_id: 'o'}], 1]; }};
  const page = await vehiclesListMine({page: 1, pageSize: 10}, {userId: 'o'}, {store});
  assert.equal(page.items[0].colorLabel, 'ขาว');
  assert.equal(rounds.length, 2);
});
