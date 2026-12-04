// Partial vehicle search (BRIEF_SMART_VEHICLE_SEARCH_20261204, owner 2026-12-04 "Approve as proposed"): the parser (SS-*),
// the plate-parts store rule + backfill (PP-*), and vehicles.lookup with an incomplete plate / no province (LK-*).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {parsePlateQuery, platePartsOf} from '../src/lib/domain/policies/PlateQuery.js';
import {PROVINCE_LIST} from '../src/use-cases/vehicle-search.mjs';
import {platePartsBackfillOps, backfillPlateParts, PLATE_PARTS_MARKER} from '../src/use-cases/plate-parts.mjs';
import {asyncStoreOver} from './support/core-harness.mjs';

const P = t => { const q = parsePlateQuery(t, PROVINCE_LIST); return [q.series, q.letters, q.number, q.province, q.reason]; };

test('SS-01 the owner\'s examples and the usual ways of typing a plate', () => {
  assert.deepEqual(P('กท'), ['', 'กท', '', '', '']);
  assert.deepEqual(P('1234'), ['', '', '1234', '', '']);
  assert.deepEqual(P('กท  1234'), ['', 'กท', '1234', '', '']);
  assert.deepEqual(P('กท 1234 กรุงเทพ'), ['', 'กท', '1234', '10', '']);
  assert.deepEqual(P('1กท 1234'), ['1กท', 'กท', '1234', '', '']);
  assert.deepEqual(P('กท1234กทม'), ['', 'กท', '1234', '10', '']);
  assert.deepEqual(P('กท-1234'), ['', 'กท', '1234', '', '']);
  assert.deepEqual(P('กท.๑๒๓๔'), ['', 'กท', '1234', '', '']);
});

test('SS-02 province names people use: alias, start of the name, part of the name, จ. prefix; unclear or unknown is said', () => {
  assert.equal(P('1234 โคราช')[3], '30');
  assert.equal(P('1234 อยุธยา')[3], '14');
  assert.equal(P('กข 1 จ.ขอนแก่น')[3], '40');
  assert.equal(P('กข 1 อุบล')[3], '34');
  assert.equal(P('กข 1 เบตง')[3], '9502');
  assert.equal(P('กข 1234 สุ')[4], 'PROVINCE_AMBIGUOUS');
  assert.equal(P('กข 1234 ปารีส')[4], 'PROVINCE_NOT_RECOGNIZED');
});

test('SS-03 too little to search: a number under 3 digits alone, a province alone, nothing', () => {
  for (const t of ['12', 'กรุงเทพ', '', '   ']) assert.equal(P(t)[4], 'SEARCH_TOO_SHORT', t);
  assert.equal(P('123')[4], '');
});

test('PP-01 plate parts of stored plates; other shapes get empty parts', () => {
  assert.deepEqual(platePartsOf('1กท1234'), {plate_series: '1กท', plate_letters: 'กท', plate_number: '1234'});
  assert.deepEqual(platePartsOf('TST61680131'), {plate_series: 'TST', plate_letters: 'TST', plate_number: '61680131'});
  assert.deepEqual(platePartsOf('ทดสอบ'), {plate_series: '', plate_letters: '', plate_number: ''});
});

// approved vehicles with these plates (staff intake + approval); returns their ids
async function world(plates) {
  const h = createAcceptanceHarness();
  const ids = [];
  for (const [plate, province] of plates) {
    const org = await h.createOrganization(), c = await h.createCampaign();
    const out = assertOk(assert, await h.call('registrations.submit', h.registrationPayload(c.campaignToken, org, await h.stagePhotos(c.campaignToken),
      {plate, province, idempotencyKey: 'vs-' + plate + province})), 'submit ' + plate);
    assertOk(assert, await h.as('reg', 'registrations.review', {requestId: out.requestId, decision: 'APPROVE', stickerCategory: 'NCO', platePhotoVerified: true}), 'approve');
    ids.push(out.vehicleId);
  }
  return {h, ids};
}
const search = (h, query) => h.as('staff', 'vehicles.lookup', {query});

test('PP-02 the store rule writes the parts on every new vehicle (no use case knows about it)', async () => {
  const {h, ids} = await world([['1กท 1234', 'TH-10']]);
  const v = h.read('vc_vehicles').find(x => x.vehicle_id === ids[0]);
  assert.deepEqual([v.plate_series, v.plate_letters, v.plate_number], ['1กท', 'กท', '1234']);
});

test('LK-01 the old call (full plate + province) answers exactly as before', async () => {
  const {h, ids} = await world([['กท 1234', 'TH-10'], ['กท 1234', 'TH-30']]);
  const one = assertOk(assert, await h.as('staff', 'vehicles.lookup', {plate: 'กท1234', province: 'TH-30'}), 'lookup');
  assert.equal(one.vehicleId, ids[1]);
  assert.ok(Array.isArray(one.contacts));
  assert.equal((await h.as('staff', 'vehicles.lookup', {plate: 'กท9999', province: 'TH-30'})).data, null);
});

test('LK-02 several matches → a list without contacts; one match → the vehicle itself; none → an empty list', async () => {
  const {h, ids} = await world([['กท 1234', 'TH-10'], ['1กท 1234', 'TH-30'], ['ขค 1234', 'TH-10'], ['กท 5678', 'TH-10']]);
  const many = assertOk(assert, await search(h, 'กท'), 'letters');
  assert.equal(many.total, 3); assert.equal(many.truncated, false);
  assert.deepEqual(many.candidates.map(c => c.vehicleId).sort(), [ids[0], ids[1], ids[3]].sort());
  assert.ok(many.candidates.every(c => !('contacts' in c) && c.plate && c.province));
  assert.equal(assertOk(assert, await search(h, '1234'), 'number').total, 3);
  assert.equal(assertOk(assert, await search(h, 'กท 1234'), 'both').total, 2);
  assert.equal(assertOk(assert, await search(h, '1กท 1234'), 'series').vehicleId, ids[1]);
  const single = assertOk(assert, await search(h, 'กท 5678'), 'single');
  assert.equal(single.vehicleId, ids[3]); assert.ok(Array.isArray(single.contacts));
  const none = assertOk(assert, await search(h, 'ฮฮ 4321'), 'none');
  assert.deepEqual([none.total, none.candidates.length], [0, 0]);
  assert.deepEqual(assertOk(assert, await h.as('staff', 'vehicles.lookup', {plate: 'กท'}), 'plate only').understood, {series: '', letters: 'กท', number: '', province: ''});
});

test('LK-03 more than the list size → the count and truncated; the setting changes the size', async () => {
  const {h} = await world([['กท 1001', 'TH-10'], ['กท 1002', 'TH-10'], ['กท 1003', 'TH-10'], ['กท 1004', 'TH-10'], ['กท 1005', 'TH-10'], ['กท 1006', 'TH-10']]);
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {vehicle_search: {maxResults: 5, partialPerHour: 60}}}), 'setting');
  const r = assertOk(assert, await search(h, 'กท'), 'search');
  assert.deepEqual([r.total, r.candidates.length, r.truncated], [6, 5, true]);
  assertError(assert, await h.as('sys', 'system.config.update', {values: {vehicle_search: {maxResults: 500}}}), 'INVALID_REQUEST', 'out of range');
});

test('LK-04 too short / unclear province / unknown province are refused with their own code; nothing counted', async () => {
  const {h} = await world([]);
  assertError(assert, await search(h, '12'), 'SEARCH_TOO_SHORT', 'short');
  assertError(assert, await search(h, 'กท 1234 สุ'), 'PROVINCE_AMBIGUOUS', 'ambiguous');
  assertError(assert, await search(h, 'กท 1234 ปารีส'), 'PROVINCE_NOT_RECOGNIZED', 'unknown');
  assert.equal(h.read('vc_rate_limits').filter(r => r.key.startsWith('vs:')).length, 0);
});

test('LK-05 partial searches per user per hour; a full plate + province is not counted', async () => {
  const {h} = await world([]);
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {vehicle_search: {maxResults: 20, partialPerHour: 10}}}), 'setting');
  for (let i = 0; i < 10; i++) assertOk(assert, await search(h, 'กท'), 'try ' + i);
  assertError(assert, await search(h, 'กท'), 'RATE_LIMITED', 'over the hour');
  assert.equal((await h.as('staff', 'vehicles.lookup', {plate: 'กท1234', province: 'TH-10'})).ok, true, 'the full lookup still works');
  assertOk(assert, await h.as('reg', 'vehicles.lookup', {query: 'กท'}), 'another user has his own count');
});

test('LK-06 every partial search leaves a lookup-audit row with what was searched and how many matched', async () => {
  const {h} = await world([['กท 1234', 'TH-10'], ['กท 5678', 'TH-10']]);
  assertOk(assert, await search(h, 'กท'), 'list');
  assertOk(assert, await search(h, 'ฮฮ 1'), 'none');
  const rows = h.read('vc_lookup_audit').filter(r => r.lookup_source === 'SEARCH');
  assert.deepEqual(rows.map(r => [r.vehicle_id, r.result, r.query_text]), [['SEARCH', 'MATCHES_2', 'กท||'], ['SEARCH', 'NOT_FOUND', 'ฮฮ|1|']]);
});

test('LK-07 a user without vehicle.lookup cannot search', async () => {
  const {h} = await world([['กท 1234', 'TH-10']]);
  assert.equal((await h.as('owner', 'vehicles.lookup', {query: 'กท'})).ok, false);
});

test('PP-03 backfill: dry run counts, apply writes the parts once, then the marker skips it', async () => {
  const {h, ids} = await world([['กท 1234', 'TH-10']]);
  h.store.update('vc_vehicles', {vehicle_id: ids[0]}, {plate_series: '', plate_letters: '', plate_number: ''}); // a row from before the rule
  const store = asyncStoreOver(h.store);
  assert.deepEqual(platePartsBackfillOps(h.read('vc_vehicles')).length, 1);
  assert.deepEqual(await backfillPlateParts({store}), {status: 'PASS', dryRun: true, wouldUpdate: 1});
  assert.deepEqual(await backfillPlateParts({store, apply: true}), {status: 'PASS', updated: 1});
  assert.equal(h.read('vc_vehicles').find(v => v.vehicle_id === ids[0]).plate_letters, 'กท');
  assert.ok(h.read('vc_settings').some(r => r.key === PLATE_PARTS_MARKER));
  assert.deepEqual(await backfillPlateParts({store, apply: true}), {status: 'PASS', skipped: true});
});

test('LK-08 the province text narrows to the reference code the web app stores ("กท 1234 กรุงเทพ" / "โคราช")', async () => {
  const {h, ids} = await world([['กท 1234', '10'], ['กท 1234', '30']]);
  assert.equal(assertOk(assert, await search(h, 'กท 1234'), 'both').total, 2);
  assert.equal(assertOk(assert, await search(h, 'กท 1234 กรุงเทพ'), 'bangkok').vehicleId, ids[0]);
  assert.equal(assertOk(assert, await search(h, 'กท1234 โคราช'), 'korat').vehicleId, ids[1]);
  assert.equal(assertOk(assert, await search(h, '1234 นครราชสีมา'), 'number + province').vehicleId, ids[1]);
});
