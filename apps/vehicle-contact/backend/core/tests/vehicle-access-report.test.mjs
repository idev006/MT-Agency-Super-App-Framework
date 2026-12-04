// UC-ADMIN-13 (VC-ADR-090, owner 2026-12-04): the three questions a legal request asks — who opened this vehicle
// (audit.vehicleAccessReport), what did this user look up and when did this user sign in (audit.userActivityReport with
// kinds) — in a range of days or minutes, the IP whole with IPv4 / IPv6, every file's SHA-256 recorded and verifiable.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import PDFDocument from 'pdfkit';
import {createAcceptanceHarness, assertOk, assertError, SAMPLE_PASSWORD} from './support/core-harness.mjs';
import {wrapLines} from '../src/adapters/pdf/report-layout.mjs';
import {ipText, ipVersion, rangeEdgeMs, reportTitleOf} from '../src/lib/domain/policies/ActivityLabels.js';

const V6 = '2403:6200:8853:abcd:1234:5678:9abc:def0';
function world() {
  const h = createAcceptanceHarness();
  h.store.insert('vc_vehicles', {vehicle_id: 'v-old', plate_normalized: 'กข1234', province_code: '30', status: 'CANCELLED', created_at: '2025-01-01T00:00:00.000Z'});
  h.store.insert('vc_vehicles', {vehicle_id: 'v-new', plate_normalized: 'กข1234', province_code: '30', status: 'ACTIVE', created_at: '2026-06-01T00:00:00.000Z'});
  h.store.insert('vc_vehicles', {vehicle_id: 'v-other', plate_normalized: 'กข1234', province_code: '10', status: 'ACTIVE', created_at: '2026-06-01T00:00:00.000Z'});
  const look = (id, actor, vehicle, source, at, ip) => h.store.insert('vc_lookup_audit', {audit_id: id, actor_id: actor, vehicle_id: vehicle,
    lookup_source: source, result: 'FOUND', created_at: at, client_ip: ip});
  look('l1', 'u-staff', 'v-old', 'PLATE', '2026-01-10T03:00:00.000Z', '203.0.113.9');
  look('l2', 'u-staff', 'v-new', 'DETAIL', '2026-12-01T01:00:00.000Z', V6);
  look('l3', 'u-sys', 'v-new', 'CONTACT', '2026-12-01T02:30:00.000Z', V6);
  look('l4', 'u-staff', 'v-other', 'PLATE', '2026-12-01T01:00:00.000Z', '198.51.100.1'); // another province: not this vehicle
  return h;
}
const vehicleReport = (h, payload, as = 'sys') => h.as(as, 'audit.vehicleAccessReport', payload);

test('VAR-01 only audit.read may make the vehicle report', async () => {
  const h = world();
  for (const role of ['staff', 'reg', 'owner']) assertError(assert, await vehicleReport(h, {plate: 'กข 1234', province: '30'}, role), 'FORBIDDEN', role);
});

test('VAR-02 everyone who opened this plate + province (every vehicle row under it), newest first; hash recorded and verifiable', async () => {
  const h = world();
  const r = assertOk(assert, await vehicleReport(h, {plate: 'กข 1234', province: '30', reference: 'ตช 0026.6/77'}), 'report');
  const bytes = Buffer.from(r.pdfBase64, 'base64');
  assert.equal(r.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual([r.plate, r.province, r.provinceName, r.rows, r.users, r.reference], ['กข1234', '30', 'นครราชสีมา', 3, 2, 'ตช 0026.6/77']);
  assert.match(r.reportId, /^VAR-\d{8}-[0-9a-f]{8}$/);
  const rec = h.read('vc_change_audit').filter(x => x.action === 'VEHICLE_ACCESS_REPORTED');
  assert.deepEqual(rec.map(x => [x.actor_id, x.entity_type, x.entity_id]), [['u-sys', 'access_report', r.sha256]]);
  const v = assertOk(assert, await h.as('sys', 'audit.verifyActivityReport', {sha256: r.sha256}), 'verify');
  assert.deepEqual([v.match, v.reportKind, v.reportId, v.plate, v.province, v.rows], [true, 'VEHICLE', r.reportId, 'กข1234', '30', 3]);
});

test('VAR-03 the range in days or minutes (Bangkok); an unknown plate or bad input is refused', async () => {
  const h = world();
  const rows = async (from, to) => assertOk(assert, await vehicleReport(h, {plate: 'กข1234', province: '30', from, to}), `${from}..${to}`).rows;
  assert.equal(await rows('2026-12-01', '2026-12-01'), 2);
  assert.equal(await rows('2026-12-01T08:00', '2026-12-01T09:00'), 1); // 01:00Z = 08:00 Bangkok; 02:30Z = 09:30
  assert.equal(await rows('2026-12-01T09:30', '2026-12-01T09:30'), 1);
  assertError(assert, await vehicleReport(h, {plate: 'ขค 9', province: '30'}), 'VEHICLE_NOT_FOUND', 'unknown');
  assertError(assert, await vehicleReport(h, {plate: 'กข1234', province: 'นครราชสีมา!'}), 'INVALID_REQUEST', 'bad province');
  assertError(assert, await vehicleReport(h, {plate: 'กข1234', province: '30', from: '2026-12-01T25:00'}), 'INVALID_REQUEST', 'bad time');
  assertError(assert, await vehicleReport(h, {plate: 'กข1234', province: '30', from: '2026-12-02', to: '2026-12-01'}), 'INVALID_REQUEST', 'reversed');
  assert.equal(h.read('vc_change_audit').filter(x => x.action === 'VEHICLE_ACCESS_REPORTED').length, 3, 'only the good ones recorded');
});

test('VAR-04 the user report answers one question: lookups only / sign-ins only, and says so', async () => {
  const h = world();
  assert.equal((await h.call('auth.login', {username: 'staff', password: 'wrong-password-1'})).ok, false);
  assertOk(assert, await h.call('auth.login', {username: 'staff', password: SAMPLE_PASSWORD}), 'login');
  const lookups = assertOk(assert, await h.as('sys', 'audit.userActivityReport', {userId: 'u-staff', kinds: ['LOOKUP']}), 'lookups');
  const logins = assertOk(assert, await h.as('sys', 'audit.userActivityReport', {userId: 'u-staff', kinds: ['LOGIN']}), 'logins');
  assert.deepEqual([lookups.rows, lookups.kinds, lookups.title], [3, ['LOOKUP'], 'รายงานการค้นและเปิดดูข้อมูลรถของผู้ใช้']);
  assert.deepEqual([logins.rows, logins.kinds, logins.title], [2, ['LOGIN'], 'รายงานการเข้าสู่ระบบของผู้ใช้']);
  const v = assertOk(assert, await h.as('sys', 'audit.verifyActivityReport', {sha256: logins.sha256}), 'verify');
  assert.deepEqual([v.reportKind, v.kinds, v.title], ['USER', ['LOGIN'], 'รายงานการเข้าสู่ระบบของผู้ใช้']);
  assertError(assert, await h.as('sys', 'audit.userActivityReport', {userId: 'u-staff', kinds: ['PHONE']}), 'INVALID_REQUEST', 'bad kind');
  assert.equal(reportTitleOf([]), 'รายงานประวัติการใช้งานระบบของผู้ใช้');
});

test('VAR-05 the IP is shown whole with its kind; a long IPv6 wraps, never cut', () => {
  assert.deepEqual([ipVersion('203.0.113.9'), ipVersion(V6), ipVersion('')], ['IPv4', 'IPv6', '']);
  assert.deepEqual([ipText('203.0.113.9'), ipText(V6), ipText('')], ['IPv4 203.0.113.9', `IPv6 ${V6}`, '']);
  const doc = new PDFDocument({size: 'A4'});
  doc.fontSize(8.5);
  for (const width of [192, 90, 40]) {
    const lines = wrapLines(doc, ipText(V6), width);
    assert.equal(lines.join('').replace(/\s/g, ''), `IPv6${V6}`, `width ${width}: every character kept`);
    assert.ok(lines.every(l => !l.includes('…')));
  }
  assert.deepEqual(wrapLines(doc, '', 100), ['']);
});

test('VAR-06 range edges: a day covers 00:00–23:59:59.999 Bangkok, a minute its 60 s; nonsense dates are refused', () => {
  assert.equal(new Date(rangeEdgeMs('2026-12-01', false)).toISOString(), '2026-11-30T17:00:00.000Z');
  assert.equal(new Date(rangeEdgeMs('2026-12-01', true)).toISOString(), '2026-12-01T16:59:59.999Z');
  assert.equal(new Date(rangeEdgeMs('2026-12-01T09:30', true)).toISOString(), '2026-12-01T02:30:59.999Z');
  for (const bad of ['2026-02-30', '2026-12-01T24:00', '2026-12-1', 7]) assert.ok(Number.isNaN(rangeEdgeMs(bad, false)), String(bad));
  assert.equal(rangeEdgeMs('', false), null);
});
