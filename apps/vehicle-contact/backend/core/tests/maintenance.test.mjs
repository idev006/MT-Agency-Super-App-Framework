// VC-ADR-083 (UC-ADMIN-12): ปิดปรับปรุงระบบ — a SYSTEM_ADMIN sets a window + message; inside it everyone who is not a
// SYSTEM_ADMIN is refused (MAINTENANCE_MODE), signed in or not; the window opens and closes by the clock alone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, SAMPLE_PASSWORD} from './support/core-harness.mjs';
import {MAINTENANCE_KEY, MAINTENANCE_OPEN_OPS, maintenanceState, readMaintenance, validateWindow, WINDOW_MAX_MS}
  from '../src/lib/domain/policies/MaintenancePolicy.js';
import {KEEP_SETTING_KEYS} from '../src/use-cases/restore-all.mjs';
import {TRANSIENT_KEYS} from '../src/lib/domain/policies/LifecyclePolicy.js';
import {validateOperationPayload} from '../src/lib/api/dto/OperationPayloadValidator.js';

const T0 = '2026-11-17T12:00:00.000Z'; // the harness clock (FIXED_NOW)
const plus = (iso, min) => new Date(Date.parse(iso) + min * 60000).toISOString();
const code = r => (r.ok ? 'OK' : r.error.code);

test('MT-01 the rules: OFF / SCHEDULED / ACTIVE by the clock; a bad or missing row = OFF; input checks', () => {
  const w = {startsAt: plus(T0, 60), endsAt: plus(T0, 120), message: 'ปิดปรับปรุง'};
  const at = min => Date.parse(plus(T0, min));
  assert.equal(maintenanceState(null, at(0)).state, 'OFF');
  assert.equal(maintenanceState(w, at(0)).state, 'SCHEDULED');
  assert.equal(maintenanceState(w, at(60)).state, 'ACTIVE', 'starts exactly at startsAt');
  assert.equal(maintenanceState(w, at(119)).state, 'ACTIVE');
  assert.equal(maintenanceState(w, at(120)).state, 'OFF', 'opens exactly at endsAt');
  assert.equal(readMaintenance({value: 'not json'}), null);
  assert.equal(readMaintenance({value: JSON.stringify({startsAt: w.endsAt, endsAt: w.startsAt})}), null, 'end before start');
  assert.match(readMaintenance({value: JSON.stringify({...w, message: ''})}).message, /ปิดปรับปรุง/, 'default message');
  const now = Date.parse(T0);
  assert.deepEqual(validateWindow(w, now), w);
  assert.equal(validateWindow({...w, startsAt: plus(T0, -30)}, now).startsAt, plus(T0, -30), 'a start in the past = from now');
  for (const bad of [{...w, endsAt: w.startsAt}, {...w, endsAt: plus(T0, -1), startsAt: plus(T0, -60)}, {...w, startsAt: 'x'},
    {...w, endsAt: new Date(Date.parse(w.startsAt) + WINDOW_MAX_MS + 1).toISOString()}, {...w, startsAt: plus(T0, 91 * 1440), endsAt: plus(T0, 91 * 1440 + 60)}])
    assert.throws(() => validateWindow(bad, now), /MAINTENANCE_WINDOW_INVALID/, JSON.stringify(bad));
  assert.throws(() => validateWindow({...w, message: '  '}, now), /MAINTENANCE_MESSAGE_INVALID/);
  assert.throws(() => validateWindow({...w, message: 'ก'.repeat(501)}, now), /MAINTENANCE_MESSAGE_INVALID/);
  assert.ok(KEEP_SETTING_KEYS.includes(MAINTENANCE_KEY) && TRANSIENT_KEYS.includes(MAINTENANCE_KEY), 'a restore / Init leaves it as it is');
  assert.doesNotThrow(() => validateOperationPayload('system.maintenance.set', {startsAt: w.startsAt, endsAt: w.endsAt, message: 'x'}));
  assert.throws(() => validateOperationPayload('system.maintenance.set', {startsAt: w.startsAt, endsAt: w.endsAt}), /INVALID_REQUEST/);
  assert.throws(() => validateOperationPayload('system.maintenance.clear', {x: 1}), /INVALID_REQUEST/);
});

test('MT-02 only a SYSTEM_ADMIN sets / clears; status is public; set writes the row + an audit row without the message', async () => {
  const h = createAcceptanceHarness();
  const w = {startsAt: plus(T0, 60), endsAt: plus(T0, 120), message: 'ปิดปรับปรุงระบบฐานข้อมูล'};
  for (const actor of ['reg', 'staff', 'owner', 'worker']) assert.match(code(await h.as(actor, 'system.maintenance.set', w)), /FORBIDDEN|PERMISSION/, actor);
  assert.equal(code(await h.call('system.maintenance.set', w)), 'UNAUTHENTICATED');
  assert.deepEqual((await h.call('system.maintenance.status', {}, null, {anonymous: true})).data, {state: 'OFF', serverTime: T0});
  const set = await h.as('sys', 'system.maintenance.set', w);
  assert.equal(code(set), 'OK');
  assert.deepEqual([set.data.state, set.data.startsAt, set.data.endsAt, set.data.message], ['SCHEDULED', w.startsAt, w.endsAt, w.message]);
  const pub = await h.call('system.maintenance.status', {}, null, {anonymous: true});
  assert.equal(pub.data.state, 'SCHEDULED');
  assert.equal(JSON.parse(h.store.one('vc_settings', {key: MAINTENANCE_KEY}).value).endsAt, w.endsAt);
  const a = h.store.list('vc_change_audit', {action: 'MAINTENANCE_SCHEDULED'});
  assert.equal(a.length, 1);
  assert.equal(a[0].redacted_summary.includes('ฐานข้อมูล'), false, 'never the message text');
  assert.equal(code(await h.as('sys', 'system.maintenance.set', {...w, endsAt: w.startsAt})), 'MAINTENANCE_WINDOW_INVALID');
  const clear = await h.as('sys', 'system.maintenance.clear', {});
  assert.deepEqual([code(clear), clear.data.state], ['OK', 'OFF']);
  assert.equal(h.store.one('vc_settings', {key: MAINTENANCE_KEY}), null);
  assert.equal(h.store.list('vc_change_audit', {action: 'MAINTENANCE_CLEARED'}).length, 1);
});

test('MT-03 inside the window: every role but SYSTEM_ADMIN is refused, signed in or public; login of a non-admin issues no session', async () => {
  const h = createAcceptanceHarness();
  assert.equal(code(await h.as('sys', 'system.maintenance.set', {startsAt: T0, endsAt: plus(T0, 60), message: 'ปิดปรับปรุง'})), 'OK');
  assert.equal(code(await h.as('sys', 'users.list', {})), 'OK', 'the admin works on');
  assert.equal(code(await h.as('sys', 'auth.session', {})), 'OK');
  for (const [actor, op] of [['reg', 'registrations.listPending'], ['owner', 'vehicles.listMine'], ['staff', 'auth.session']])
    assert.equal(code(await h.as(actor, op, {})), 'MAINTENANCE_MODE', actor + ' ' + op);
  assert.equal(code(await h.call('campaigns.validate', {campaignToken: 'x'.repeat(64)}, null, {anonymous: true})), 'MAINTENANCE_MODE', 'the public form too');
  assert.equal(code(await h.call('registrations.status', {receiptCode: 'R-1', phoneLast4: '1234'}, null, {anonymous: true})), 'MAINTENANCE_MODE');
  // open for everyone: the screen's status, health, the mode, sign-out
  assert.equal((await h.call('system.maintenance.status', {}, null, {anonymous: true})).data.state, 'ACTIVE');
  assert.equal(code(await h.call('system.mode', {}, null, {anonymous: true})), 'OK');
  assert.ok(MAINTENANCE_OPEN_OPS.includes('auth.logout'));
  const sessions = () => h.store.list('vc_sessions', {}).length, before = sessions();
  assert.equal(code(await h.call('auth.login', {username: 'staff', password: SAMPLE_PASSWORD}, null, {anonymous: true})), 'MAINTENANCE_MODE');
  assert.equal(sessions(), before, 'no session for the non-admin');
  assert.equal(code(await h.call('auth.login', {username: 'staff', password: 'wrong-password-xyz'}, null, {anonymous: true})), 'INVALID_CREDENTIALS', 'a wrong password says nothing more');
  const admin = await h.call('auth.login', {username: 'sys', password: SAMPLE_PASSWORD}, null, {anonymous: true});
  assert.equal(code(admin), 'OK', 'a SYSTEM_ADMIN signs in');
  assert.equal(sessions(), before + 1);
  assert.equal(code(await h.as('staff', 'auth.logout', {})), 'OK', 'sign-out still works');
});

test('MT-04 the window opens and closes by the clock alone (no job): before = normal, at start = refused, at end = normal again', async () => {
  const h = createAcceptanceHarness();
  const w = {startsAt: plus(T0, 5), endsAt: plus(T0, 15), message: 'ปิดปรับปรุง'}; // inside the 30-minute idle time
  assert.equal(code(await h.as('sys', 'system.maintenance.set', w)), 'OK');
  const lookup = () => h.as('reg', 'registrations.listPending', {});
  assert.equal(code(await lookup()), 'OK', 'scheduled, not yet');
  h.setTime(w.startsAt);
  assert.equal(code(await lookup()), 'MAINTENANCE_MODE');
  h.setTime(plus(w.endsAt, -1));
  assert.equal(code(await lookup()), 'MAINTENANCE_MODE');
  h.setTime(w.endsAt);
  const r = await lookup();
  assert.notEqual(code(r), 'MAINTENANCE_MODE', 'open again at endsAt');
  assert.equal((await h.call('system.maintenance.status', {}, null, {anonymous: true})).data.state, 'OFF');
});

test('MT-05 clear opens the system at once; a broken row never locks anyone out', async () => {
  const h = createAcceptanceHarness();
  await h.as('sys', 'system.maintenance.set', {startsAt: T0, endsAt: plus(T0, 60), message: 'ปิดปรับปรุง'});
  assert.equal(code(await h.as('reg', 'registrations.listPending', {})), 'MAINTENANCE_MODE');
  assert.equal(code(await h.as('sys', 'system.maintenance.clear', {})), 'OK');
  assert.equal(code(await h.as('reg', 'registrations.listPending', {})), 'OK');
  const h2 = createAcceptanceHarness();
  h2.store.insert('vc_settings', {key: MAINTENANCE_KEY, value: '{broken', updated_at: T0, updated_by: 'test'});
  assert.equal(code(await h2.as('reg', 'registrations.listPending', {})), 'OK');
});
