// UC-OWNER-02 (VC-ADR-086): owners.activate — the owner opens his own account / sets a new password with the receipt of an
// approved registration + the primary contact's phone; no system admin. OA-01 … OA-10 of BRIEF_OWNER_SELF_ACTIVATION_20261204.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {thaiPhone, ownerUserIdOf, FAILS_PER_RECEIPT, ACTIVATE_LIMITS} from '../src/use-cases/owner-activate.mjs';

const PASSWORD = 'owner-chosen-pass-1';
const PHONE = '+66810000001', LOCAL = '0810000001'; // the fixture's synthetic primary contact
const anon = (h, op, payload) => h.call(op, payload, null, {anonymous: true});

// the harness ids are a counter, so every submit gets the same receipt: give each request its own (as random ids do live)
let seq = 0;
async function submitted(h, extra = {}) {
  const org = await h.createOrganization(), c = await h.createCampaign();
  const out = assertOk(assert, await h.call('registrations.submit', h.registrationPayload(c.campaignToken, org, await h.stagePhotos(c.campaignToken), extra)), 'submit');
  out.receiptCode = 'P6-TEST-' + 'BCDEFGHJKM'[Math.floor(seq / 10) % 10] + 'BCDEFGHJKM'[seq++ % 10];
  h.store.update('vc_registration_requests', {request_id: out.requestId}, {receipt_code: out.receiptCode});
  return out;
}
// a world with one approved vehicle (staff intake, then approval); extra = registration fields (e.g. another plate)
async function approved(h, extra = {}) {
  const out = await submitted(h, extra);
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: out.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  return out;
}
const activate = (h, receiptCode, phone = LOCAL, newPassword = PASSWORD) => anon(h, 'owners.activate', {receiptCode, phone, newPassword});
async function signIn(h, username, password) {
  const r = await anon(h, 'auth.login', {username, password});
  if (!r.ok) return r;
  h.tokens.activated = r.data.sessionToken;
  return r;
}

test('OA-00 phone forms: 0xx / +66 / spaces and dashes; anything else refused', () => {
  assert.deepEqual(thaiPhone('081-000-0001'), {local: LOCAL, e164: PHONE});
  assert.deepEqual(thaiPhone('+66 81 000 0001'), {local: LOCAL, e164: PHONE});
  assert.deepEqual(thaiPhone('021234567'), {local: '021234567', e164: '+6621234567'});
  for (const bad of ['', '12345', '0012345678', '+1 555 000 0000', '08100000011', 'abc']) assert.equal(thaiPhone(bad), null, bad);
});

test('OA-01 approved + active + matching phone → an OWNER account linked to the vehicle; sign in with the phone and see the vehicle', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  const r = assertOk(assert, await activate(h, out.receiptCode.toLowerCase(), '081 000 0001'), 'activate');
  assert.deepEqual(r, {username: LOCAL, created: true, linked: true});
  const userId = ownerUserIdOf(LOCAL, x => h.security.sha256(x));
  const user = h.read('vc_users').find(u => u.user_id === userId);
  assert.deepEqual([user.username_normalized, user.status, user.password_change_required, user.display_name], [LOCAL, 'ACTIVE', false, 'Synthetic Person']);
  assert.deepEqual(h.read('vc_user_roles').filter(x => x.user_id === userId).map(x => [x.role_id, x.status]), [['OWNER', 'ACTIVE']]);
  assert.equal(h.read('vc_vehicles').find(v => v.vehicle_id === out.vehicleId).owner_user_id, userId);
  assertOk(assert, await signIn(h, LOCAL, PASSWORD), 'sign in with the phone');
  const mine = assertOk(assert, await h.as('activated', 'vehicles.listMine', {}), 'my vehicles');
  assert.deepEqual((mine.items || mine).map(v => v.vehicleId), [out.vehicleId]);
  // OA-09: the audit rows, actor = the owner himself
  const actions = h.read('vc_change_audit').filter(a => a.actor_id === userId).map(a => a.action).sort();
  assert.deepEqual(actions, ['OWNER_ACCOUNT_CREATED', 'OWNER_PASSWORD_SET', 'OWNER_VEHICLE_LINKED']);
});

test('OA-02 not approved / rejected / vehicle cancelled → ACTIVATION_NOT_MATCHED; nothing written', async () => {
  const h = createAcceptanceHarness();
  const pending = await submitted(h);
  assertError(assert, await activate(h, pending.receiptCode), 'ACTIVATION_NOT_MATCHED', 'pending request');
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: pending.requestId, decision: 'REJECT', reason: 'PHOTO_UNCLEAR'}), 'reject');
  assertError(assert, await activate(h, pending.receiptCode), 'ACTIVATION_NOT_MATCHED', 'rejected request');
  const out = await approved(h, {plate: 'กข 9999'});
  assertOk(assert, await h.as('reg', 'vehicles.cancel', {vehicleId: out.vehicleId}), 'cancel');
  assertError(assert, await activate(h, out.receiptCode), 'ACTIVATION_NOT_MATCHED', 'cancelled vehicle');
  assert.equal(h.read('vc_users').filter(u => u.username_normalized === LOCAL).length, 0);
});

test('OA-03 a wrong phone and an unknown receipt give the SAME answer; malformed input is INVALID_REQUEST / INVALID_PASSWORD', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  assertError(assert, await activate(h, out.receiptCode, '0819999999'), 'ACTIVATION_NOT_MATCHED', 'wrong phone');
  assertError(assert, await activate(h, 'P6-AAAA-AA'), 'ACTIVATION_NOT_MATCHED', 'unknown receipt');
  assertError(assert, await activate(h, 'R-1'), 'INVALID_REQUEST', 'bad receipt shape');
  assertError(assert, await activate(h, out.receiptCode, '12345'), 'INVALID_REQUEST', 'bad phone');
  assertError(assert, await activate(h, out.receiptCode, LOCAL, 'short'), 'INVALID_PASSWORD', 'short password');
});

test('OA-04 at most FAILS_PER_RECEIPT wrong tries per receipt per hour (then even the right phone waits); the per-IP limit', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  for (let i = 0; i < FAILS_PER_RECEIPT; i++) assertError(assert, await activate(h, out.receiptCode, '0819999999'), 'ACTIVATION_NOT_MATCHED', 'miss ' + i);
  assertError(assert, await activate(h, out.receiptCode), 'RATE_LIMITED', 'locked for the hour');
  const ip = createAcceptanceHarness();
  for (let i = 0; i < ACTIVATE_LIMITS.perIpPerHour; i++) assertError(assert, await activate(ip, 'P6-AAAA-A' + 'BCDEFGHJKM'[i]), 'ACTIVATION_NOT_MATCHED', 'try ' + i);
  assertError(assert, await activate(ip, 'P6-AAAA-AN'), 'RATE_LIMITED', 'the IP hour limit');
});

test('OA-05 a second vehicle with the same phone links to the SAME account (its own receipt)', async () => {
  const h = createAcceptanceHarness();
  const a = await approved(h), b = await approved(h, {plate: 'ขค 4321'});
  assertOk(assert, await activate(h, a.receiptCode), 'first');
  assert.deepEqual(assertOk(assert, await activate(h, b.receiptCode, LOCAL, 'another-pass-22'), 'second'), {username: LOCAL, created: false, linked: true});
  assert.equal(h.read('vc_users').filter(u => u.username_normalized === LOCAL).length, 1);
  const userId = ownerUserIdOf(LOCAL, x => h.security.sha256(x));
  assert.deepEqual(h.read('vc_vehicles').filter(v => v.owner_user_id === userId).map(v => v.vehicle_id).sort(), [a.vehicleId, b.vehicleId].sort());
});

test('OA-06 forgot password: the same op sets a new one; the old password and the old sessions stop working', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  assertOk(assert, await activate(h, out.receiptCode), 'activate');
  assertOk(assert, await signIn(h, LOCAL, PASSWORD), 'first sign in');
  assert.deepEqual(assertOk(assert, await activate(h, out.receiptCode, LOCAL, 'brand-new-pass-33'), 'reset'), {username: LOCAL, created: false, linked: false});
  assert.equal((await h.as('activated', 'vehicles.listMine', {})).ok, false, 'the old session is revoked');
  assertError(assert, await anon(h, 'auth.login', {username: LOCAL, password: PASSWORD}), 'INVALID_CREDENTIALS', 'old password');
  assertOk(assert, await signIn(h, LOCAL, 'brand-new-pass-33'), 'new password');
});

test('OA-07 a staff account whose username is the phone is never touched', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  const org = await h.createOrganization();
  assertOk(assert, await h.as('sys', 'users.create', {username: LOCAL, displayName: 'Staff with a phone name', organizationId: org, temporaryPassword: 'staff-temp-pass-1'}), 'staff');
  const before = JSON.stringify(h.read('vc_users').find(u => u.username_normalized === LOCAL));
  assertError(assert, await activate(h, out.receiptCode), 'ACTIVATION_NOT_MATCHED', 'staff username');
  assert.equal(JSON.stringify(h.read('vc_users').find(u => u.username_normalized === LOCAL)), before);
});

test('OA-08 a vehicle that already has another owner keeps him', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  const v = h.read('vc_vehicles').find(x => x.vehicle_id === out.vehicleId);
  assertOk(assert, await h.as('reg', 'vehicles.update', {vehicleId: out.vehicleId, expectedVersion: Number(v.version), ownerUserId: 'u-owner'}), 'set owner');
  assertError(assert, await activate(h, out.receiptCode), 'ACTIVATION_NOT_MATCHED', 'owned by someone else');
  assert.equal(h.read('vc_vehicles').find(x => x.vehicle_id === out.vehicleId).owner_user_id, 'u-owner');
});

test('OA-10 one commit: a failing write leaves no half account', async () => {
  const h = createAcceptanceHarness();
  const out = await approved(h);
  const users = h.read('vc_users').length, roles = h.read('vc_user_roles').length;
  const original = h.store.writeMany;
  h.store.writeMany = ops => { if (ops.some(o => o.table === 'vc_users')) throw new Error('WRITE_FAILED'); return original.call(h.store, ops); };
  try { assert.equal((await activate(h, out.receiptCode)).ok, false); } finally { h.store.writeMany = original; }
  assert.deepEqual([h.read('vc_users').length, h.read('vc_user_roles').length], [users, roles]);
  assert.equal(h.read('vc_vehicles').find(v => v.vehicle_id === out.vehicleId).owner_user_id || '', '');
});
