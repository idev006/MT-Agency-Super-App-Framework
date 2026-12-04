// UC-ADMIN-13 PR 1 (VC-ADR-090, BRIEF_USER_ACTIVITY_HISTORY_20261204): audit.userActivity — one user's lookups, changes
// and sign-ins, newest first, for audit.read only, every view audited.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError, SAMPLE_PASSWORD} from './support/core-harness.mjs';

// staff signs in twice (one wrong password), looks up a vehicle, searches by part of a plate; reg approves a registration
async function world() {
  const h = createAcceptanceHarness();
  const org = await h.createOrganization(), c = await h.createCampaign();
  const out = assertOk(assert, await h.call('registrations.submit', h.registrationPayload(c.campaignToken, org, await h.stagePhotos(c.campaignToken),
    {plate: 'กท 1234', province: 'TH-10', idempotencyKey: 'ua-1'})), 'submit');
  assertOk(assert, await h.as('reg', 'registrations.review', {requestId: out.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  assert.equal((await h.call('auth.login', {username: 'staff', password: 'wrong-password-1'})).ok, false);
  assertOk(assert, await h.call('auth.login', {username: 'staff', password: SAMPLE_PASSWORD}), 'login');
  assertOk(assert, await h.as('staff', 'vehicles.lookup', {plate: 'กท1234', province: 'TH-10'}), 'lookup');
  assertOk(assert, await h.as('staff', 'vehicles.lookup', {query: 'ฮฮ 999'}), 'search');
  return {h, vehicleId: out.vehicleId};
}
const activity = (h, payload, as = 'sys') => h.as(as, 'audit.userActivity', {page: 1, pageSize: 25, ...payload});

test('UA-01 only audit.read may see a user\'s activity', async () => {
  const {h} = await world();
  for (const role of ['staff', 'reg', 'owner']) assertError(assert, await activity(h, {userId: 'u-staff'}, role), 'FORBIDDEN', role);
});

test('UA-02 / UA-03 the chosen user\'s rows from the three trails: lookups, changes, sign-ins (matched by the login digest)', async () => {
  const {h, vehicleId} = await world();
  const r = assertOk(assert, await activity(h, {userId: 'u-staff'}), 'staff');
  assert.deepEqual(r.user, {userId: 'u-staff', username: 'staff', displayName: 'Test staff', status: 'ACTIVE'});
  const kinds = r.items.map(x => x.kind);
  assert.ok(kinds.includes('LOOKUP') && kinds.includes('LOGIN'), JSON.stringify(kinds));
  const plate = r.items.find(x => x.kind === 'LOOKUP' && x.vehicleId === vehicleId);
  assert.deepEqual([plate.plate, plate.province], ['กท1234', 'TH-10']); assert.ok(plate.action && plate.result, 'source + result');
  const search = r.items.find(x => x.action === 'SEARCH');
  assert.deepEqual([search.vehicleId, search.query, search.result], ['', 'ฮฮ|999|', 'NOT_FOUND']);
  assert.deepEqual(r.items.filter(x => x.kind === 'LOGIN').map(x => x.result).sort(), ['FAILED', 'SUCCESS']);
  // reg's approval is reg's, not staff's
  assert.ok(!r.items.some(x => x.kind === 'CHANGE' && x.action === 'REGISTRATION_APPROVED'));
  const reg = assertOk(assert, await activity(h, {userId: 'u-reg'}), 'reg');
  assert.ok(reg.items.some(x => x.kind === 'CHANGE' && x.vehicleId === vehicleId && x.plate === 'กท1234'), JSON.stringify(reg.items.map(x => x.action)));
  assert.ok(reg.items.every(x => x.kind !== 'LOGIN' || x.result), 'reg login rows carry a status');
});

test('UA-04 newest first, pages, total and the kinds filter', async () => {
  const {h} = await world();
  const all = assertOk(assert, await activity(h, {userId: 'u-staff'}), 'all');
  const times = all.items.map(x => x.at);
  assert.deepEqual(times, [...times].sort().reverse());
  assert.equal(all.total, all.items.length);
  const p1 = assertOk(assert, await activity(h, {userId: 'u-staff', page: 1, pageSize: 1}), 'p1');
  const p2 = assertOk(assert, await activity(h, {userId: 'u-staff', page: 2, pageSize: 1}), 'p2');
  assert.deepEqual([p1.total, p1.totalPages, p1.items.length], [all.total, all.total, 1]);
  assert.deepEqual([p1.items[0].eventId, p2.items[0].eventId], [all.items[0].eventId, all.items[1].eventId]);
  const logins = assertOk(assert, await activity(h, {userId: 'u-staff', kinds: ['LOGIN']}), 'logins');
  assert.ok(logins.items.length >= 2 && logins.items.every(x => x.kind === 'LOGIN'));
  assert.deepEqual(logins.kinds, ['LOGIN']);
  assertError(assert, await activity(h, {userId: 'u-staff', kinds: ['PHONE']}), 'INVALID_REQUEST', 'unknown kind');
  assertError(assert, await activity(h, {userId: 'u-staff', kinds: []}), 'INVALID_REQUEST', 'no kind');
});

test('UA-05 no phone, password, token or hash in any row', async () => {
  const {h} = await world();
  const text = JSON.stringify(assertOk(assert, await activity(h, {userId: 'u-staff'}), 'staff'));
  for (const bad of ['phone', 'password', 'token', 'hash', 'digest', SAMPLE_PASSWORD, '+66']) assert.ok(!text.includes(bad), bad);
});

test('UA-06 every view leaves USER_ACTIVITY_VIEWED: who looked at whom', async () => {
  const {h} = await world();
  assertOk(assert, await activity(h, {userId: 'u-staff'}), 'view');
  const rows = h.read('vc_change_audit').filter(r => r.action === 'USER_ACTIVITY_VIEWED');
  assert.deepEqual(rows.map(r => [r.actor_id, r.entity_type, r.entity_id]), [['u-sys', 'account', 'u-staff']]);
});

test('UA-07 an unknown user → USER_NOT_FOUND, nothing audited', async () => {
  const {h} = await world();
  assertError(assert, await activity(h, {userId: 'u-nobody'}), 'USER_NOT_FOUND', 'unknown');
  assert.equal(h.read('vc_change_audit').filter(r => r.action === 'USER_ACTIVITY_VIEWED').length, 0);
});
