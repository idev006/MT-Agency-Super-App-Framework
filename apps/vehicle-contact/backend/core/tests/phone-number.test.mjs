// One stored form for phone numbers (owner 2026-12-04: "ตอนเก็บควรเก็บเป็นรูปแบบนี้ 0991546895 แต่ตอนแสดงอาจแสดงในรูปแบบ
// เช่น 09-9154-6895 เพราะมีผลกับการค้นหา"): the rule, the store rule on every write path, the once-only backfill, and the
// write paths that now take a number however it was typed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {needThaiPhone, phoneE164, phoneHref, phoneText, thaiPhone} from '../src/lib/domain/policies/PhonePolicy.js';
import {PHONE_MARKER, backfillPhoneNumbers, phoneFields, withPhoneNumbers} from '../src/use-cases/phone-number.mjs';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';

test('PH-01 any way of typing a Thai number → one stored form, one shown form', () => {
  for (const typed of ['0991546895', '099-154-6895', '099 154 6895', '+66 99 154 6895', '+66991546895', '66991546895', '(099) 154-6895', '099.154.6895'])
    assert.deepEqual([thaiPhone(typed), phoneText(typed), phoneE164(typed), phoneHref(typed)],
      ['0991546895', '09-9154-6895', '+66991546895', 'tel:0991546895'], typed);
  assert.deepEqual([thaiPhone('02-123-4567'), phoneText('+6621234567')], ['021234567', '02-123-4567'], 'landline');
  for (const bad of ['', null, '12345', '+1 555 123 4567', '0191546895', '0991546895x', '09915468951', '=0991546895'])
    assert.equal(thaiPhone(bad), '', String(bad));
  assert.equal(phoneText('+1 555 123 4567'), '+1 555 123 4567', 'not Thai: shown as given');
  assert.throws(() => needThaiPhone('12345'), /INVALID_PHONE/);
});

test('PH-02 the store rule: contacts get phone, requests get contact_phone, on every write path; a trim never erases it', async () => {
  const writes = [];
  const raw = {insert: async (t, d) => writes.push(['insert', t, d]), update: async (t, k, f) => writes.push(['update', t, f]),
    patch: async (t, k, f) => writes.push(['patch', t, f]), writeMany: async ops => writes.push(['many', ops]),
    readMany: async (r, o) => writes.push(['read', o.inserts]), sequence: async fn => fn(raw)};
  const s = withPhoneNumbers(raw);
  await s.insert('vc_vehicle_contacts', {contact_id: 'c1', phone_e164: '+66810000001'});
  await s.update('vc_vehicle_contacts', {contact_id: 'c1'}, {phone_e164: '+66810000002'});
  await s.writeMany([{op: 'insert', table: 'vc_registration_requests', data: {request_id: 'r1', application_json: JSON.stringify({contactPhone: '+66810000003'})}},
    {op: 'update', table: 'vc_registration_requests', key: {request_id: 'r1'}, fields: {application_json: JSON.stringify({contactPhoneLast4: '0003'})}}]);
  await s.readMany([], {inserts: [['vc_vehicle_contacts', {contact_id: 'c2', phone_e164: '+66810000004'}]]});
  await s.sequence(tx => tx.insert('vc_vehicle_contacts', {contact_id: 'c3', phone_e164: '+66810000005'}));
  assert.equal(writes[0][2].phone, '0810000001');
  assert.equal(writes[1][2].phone, '0810000002');
  assert.equal(writes[2][1][0].data.contact_phone, '0810000003');
  assert.equal('contact_phone' in writes[2][1][1].fields, false, 'a trimmed application keeps the stored contact_phone');
  assert.equal(writes[3][1][0][1].phone, '0810000004');
  assert.equal(writes[4][2].phone, '0810000005');
  assert.deepEqual(phoneFields('vc_vehicles', {plate_normalized: 'x'}), {plate_normalized: 'x'}, 'other tables untouched');
  assert.deepEqual(phoneFields('vc_vehicle_contacts', {phone_e164: '+1 555'}), {phone_e164: '+1 555'}, 'not Thai: no phone field');
});

test('PH-03 backfill: dry run counts, apply writes once, then the marker skips it', async () => {
  const rows = {vc_settings: [], vc_vehicle_contacts: [{contact_id: 'a', phone_e164: '+66810000001'}, {contact_id: 'b', phone_e164: '+66810000002', phone: '0810000002'}],
    vc_registration_requests: [{request_id: 'r', application_json: JSON.stringify({contactPhone: '+66810000003'})}, {request_id: 's', application_json: '{}'}]};
  const written = [];
  const store = {readMany: async reqs => reqs.map(r => (r.kind === 'one' ? rows[r.name].find(x => x.key === r.filter.key) || null : rows[r.name])),
    writeMany: async ops => { written.push(...ops); for (const o of ops) if (o.op === 'insert') rows[o.table].push(o.data); }};
  assert.deepEqual(await backfillPhoneNumbers({store}), {status: 'PASS', dryRun: true, wouldUpdate: 2, contacts: 1, requests: 1});
  assert.equal(written.length, 0);
  assert.deepEqual(await backfillPhoneNumbers({store, apply: true}), {status: 'PASS', updated: 2, contacts: 1, requests: 1});
  assert.deepEqual(written.slice(0, 2).map(o => [o.table, o.fields]), [['vc_vehicle_contacts', {phone: '0810000001'}], ['vc_registration_requests', {contact_phone: '0810000003'}]]);
  assert.equal(written[2].data.key, PHONE_MARKER);
  assert.deepEqual(await backfillPhoneNumbers({store, apply: true}), {status: 'PASS', skipped: true});
  assert.deepEqual(await backfillPhoneNumbers({store: {readMany: async () => { throw new Error('x'); }}}), {status: 'FAILED', code: 'PHONE_BACKFILL_FAILED'});
});

test('PH-04 write paths take the number however it was typed; reads answer the stored form', async () => {
  const h = createAcceptanceHarness();
  const org = await h.createOrganization(), camp = await h.createCampaign();
  const r = assertOk(assert, await h.call('registrations.submit', h.registrationPayload(camp.campaignToken, org, await h.stagePhotos(camp.campaignToken), {contactPhone: '081-000-0009'})), 'submit');
  const req = h.store.one('vc_registration_requests', {request_id: r.requestId});
  assert.equal(JSON.parse(req.application_json).contactPhone, '+66810000009', 'the application keeps the E.164 form while rows move');
  const v = assertOk(assert, await h.as('reg', 'registrations.review', {requestId: r.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
  assert.equal(h.store.list('vc_vehicle_contacts', {vehicle_id: v.vehicleId})[0].phone, '0810000009', 'contact stored as 0810000009');
  assertOk(assert, await h.as('reg', 'contacts.update', {vehicleId: v.vehicleId, contactName: 'New', contactPhone: '+66 81 000 0010'}), 'update');
  assert.equal(assertOk(assert, await h.as('staff', 'contacts.read', {vehicleId: v.vehicleId}), 'read')[0].phone, '0810000010');
  assertError(assert, await h.as('reg', 'contacts.update', {vehicleId: v.vehicleId, contactName: 'New', contactPhone: '12345'}), 'INVALID_REQUEST', 'not a Thai number');
});
