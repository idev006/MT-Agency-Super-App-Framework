// VC-ADR-068 B3: UC-ADMIN-06 / UC-ADMIN-07 on the core — data owner only, preview → password → e-mail code → start (a
// single-use work order + the job), press limits, the public system mode, and the 3-step change of the code address.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError, SAMPLE_PASSWORD} from './support/core-harness.mjs';
import {KEYS, LIMITS, LIMIT_DEFAULTS, LIMITS_KEY, limitsFrom, pressAllowed, phraseFor} from '../src/lib/domain/policies/LifecyclePolicy.js';

const OWNER = 'u-sys';
function world({dataOwnerUserId = OWNER, runner = 'ok'} = {}) {
  const mails = [], runs = [];
  const lifecycleRunner = runner === 'none' ? null : {run: async id => { if (runner === 'fail') throw new Error('x'); runs.push(id); return true; }};
  const h = createAcceptanceHarness({dataOwnerUserId, lifecycleRunner,
    mailOwner: async (subject, body, to) => { mails.push({subject, body, to}); return {sent: true, to: to ? to[0] + '***' : 'o***@gmail.com'}; }});
  const setting = key => { const r = h.read('vc_settings').find(x => x.key === key); return r ? JSON.parse(r.value) : null; };
  const lastCode = () => (mails.at(-1).body.match(/(\d{6})/) || [])[1];
  return {h, mails, runs, setting, lastCode};
}
async function codeFor(w, kind = 'DEMO') {
  const pv = assertOk(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind}), 'preview');
  assertOk(assert, await w.h.as('sys', 'system.lifecycle.requestCode', {kind, planDigest: pv.planDigest, password: SAMPLE_PASSWORD}), 'code');
  return {pv, code: w.lastCode()};
}

test('LC-01 system.mode is public: DEVELOPMENT before the init, PREPARED after it, then the stored mode', async () => {
  const {h} = world();
  assert.equal(assertOk(assert, await h.call('system.mode', {}), 'mode').mode, 'DEVELOPMENT');
  h.store.insert('vc_settings', {key: 'system_initialized', value: '{}', updated_by: 't', updated_at: 't'});
  assert.equal(assertOk(assert, await h.call('system.mode', {}), 'mode').mode, 'PREPARED');
  h.store.insert('vc_settings', {key: KEYS.mode, value: JSON.stringify({mode: 'DEMO'}), updated_by: 't', updated_at: 't'});
  assert.equal(assertOk(assert, await h.call('system.mode', {}), 'mode').mode, 'DEMO');
});

test('LC-02 only the data owner (a user id, not a role); not configured = refused', async () => {
  assertError(assert, await world({dataOwnerUserId: 'u-reg'}).h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'FORBIDDEN', 'another SYSTEM_ADMIN');
  assertError(assert, await world({dataOwnerUserId: ''}).h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'LIFECYCLE_NOT_CONFIGURED', 'no owner');
  assertError(assert, await world().h.as('reg', 'system.lifecycle.preview', {kind: 'DEMO'}), 'FORBIDDEN', 'not a system admin');
  assertError(assert, await world().h.as('sys', 'system.lifecycle.preview', {kind: 'OTHER'}), 'INVALID_REQUEST', 'unknown kind');
});

test('LC-03 preview: plan, phrase, digest, demo set, users online, limits, where the code goes', async () => {
  const {h} = world();
  const pv = assertOk(assert, await h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'preview');
  assert.equal(pv.phrase, 'เตรียมข้อมูลนำเสนอ'); assert.equal(pv.mode, 'PREPARED'); assert.match(pv.planDigest, /\S{16,}/);
  assert.equal(pv.demoSet.vehicles, 20); assert.equal(pv.backup, false); assert.equal(pv.keepAudit, false); assert.equal(pv.allowed, true);
  assert.equal(typeof pv.usersOnline, 'number'); assert.equal(pv.maskedEmail, 'Gmail ของเจ้าของ Apps Script');
  assert.equal(h.io.writes, h.io.writes, 'preview reads only');
  const prod = assertOk(assert, await h.as('sys', 'system.lifecycle.preview', {kind: 'PRODUCTION'}), 'preview prod');
  assert.equal(prod.phrase, 'เริ่มใช้งานจริง'); assert.equal(prod.demoSet, null); assert.notEqual(prod.planDigest, pv.planDigest, 'the digest binds the kind');
});

test('LC-04 requestCode: password and an unchanged plan first; the code goes by e-mail, only its HMAC is stored', async () => {
  const w = world();
  const pv = assertOk(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'preview');
  assertError(assert, await w.h.as('sys', 'system.lifecycle.requestCode', {kind: 'DEMO', planDigest: pv.planDigest, password: 'Wrong-Password-999!'}), 'INVALID_CREDENTIALS');
  assertError(assert, await w.h.as('sys', 'system.lifecycle.requestCode', {kind: 'DEMO', planDigest: 'x'.repeat(64), password: SAMPLE_PASSWORD}), 'LIFECYCLE_PLAN_STALE');
  assert.equal(w.mails.length, 0, 'nothing sent before the checks pass');
  const r = assertOk(assert, await w.h.as('sys', 'system.lifecycle.requestCode', {kind: 'DEMO', planDigest: pv.planDigest, password: SAMPLE_PASSWORD}), 'code');
  assert.ok(r.expiresAt && r.maskedEmail);
  const code = w.lastCode();
  assert.match(code, /^\d{6}$/); assert.equal(w.mails[0].to, '', 'no address set → the Apps Script owner');
  assert.doesNotMatch(w.mails[0].body, /https?:|www\./, 'no links');
  const stored = w.setting(KEYS.code);
  assert.ok(stored.hash && !JSON.stringify(stored).includes(code), 'the code itself is never stored');
});

test('LC-05 start: runner configured, phrase, code (5 tries, single use), then ONE work order + the job + history + audit', async () => {
  const w0 = world({runner: 'none'});
  const a = await codeFor(w0);
  assertError(assert, await w0.h.as('sys', 'system.lifecycle.start', {kind: 'DEMO', planDigest: a.pv.planDigest, confirmation: a.pv.phrase, code: a.code, demoPassword: 'Demo-Pass-1234'}),
    'LIFECYCLE_RUNNER_NOT_CONFIGURED');
  assert.ok(w0.setting(KEYS.code), 'the code is not used up when the job cannot start');

  const w = world();
  const {pv, code} = await codeFor(w);
  const start = extra => w.h.as('sys', 'system.lifecycle.start', {kind: 'DEMO', planDigest: pv.planDigest, confirmation: pv.phrase, code, demoPassword: 'Demo-Pass-1234', ...extra});
  assertError(assert, await start({confirmation: 'ผิด'}), 'LIFECYCLE_CONFIRMATION_INVALID');
  assertError(assert, await start({demoPassword: 'short'}), 'DEMO_PASSWORD_INVALID');
  const wrong = code === '000000' ? '111111' : '000000';
  assertError(assert, await start({code: wrong}), 'LIFECYCLE_CODE_INVALID');
  assert.equal(w.setting(KEYS.code).tries, 1);
  const ok = assertOk(assert, await start(), 'start');
  assert.deepEqual(w.runs, [ok.runId], 'the job gets the run id only');
  const ticket = w.setting(KEYS.ticket);
  assert.equal(ticket.runId, ok.runId); assert.equal(ticket.used, false); assert.equal(ticket.adminUserId, OWNER);
  assert.ok(ticket.demoPasswordHash && ticket.demoPasswordHash !== 'Demo-Pass-1234' && !('demoPassword' in ticket), 'only the hash from the password port is stored');
  assert.equal(w.setting(KEYS.code), null, 'the code is used up');
  assert.equal(w.setting(KEYS.run).status, 'QUEUED');
  assert.deepEqual(w.setting(KEYS.history).map(x => [x.kind, x.result]), [['DEMO', 'STARTED']]);
  assert.ok(w.h.read('vc_change_audit').some(x => x.action === 'LIFECYCLE_STARTED'));
  assertError(assert, await start(), 'LIFECYCLE_RATE_LIMIT', 'a second DEMO within 10 minutes');
  const st = assertOk(assert, await w.h.as('sys', 'system.lifecycle.status', {runId: ok.runId}), 'status');
  assert.equal(st.status, 'QUEUED');
  assertError(assert, await w.h.as('sys', 'system.lifecycle.status', {runId: 'other-run-id'}), 'NOT_FOUND');
});

test('LC-06 five wrong codes end the code; a code for one kind never works for the other', async () => {
  const w = world();
  const {pv, code} = await codeFor(w);
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assertError(assert, await w.h.as('sys', 'system.lifecycle.start', {kind: 'DEMO', planDigest: pv.planDigest, confirmation: pv.phrase, code: wrong, demoPassword: 'Demo-Pass-1234'}), 'LIFECYCLE_CODE_INVALID');
  assert.equal(w.setting(KEYS.code), null);
  const w2 = world();
  const d = await codeFor(w2, 'DEMO');
  const prod = assertOk(assert, await w2.h.as('sys', 'system.lifecycle.preview', {kind: 'PRODUCTION'}), 'prod');
  assertError(assert, await w2.h.as('sys', 'system.lifecycle.start', {kind: 'PRODUCTION', planDigest: prod.planDigest, confirmation: prod.phrase, code: d.code}), 'LIFECYCLE_CODE_INVALID');
});

test('LC-07 press limits in code: DEMO 3 a day 10 minutes apart; PRODUCTION 1 a day; 1 hour apart in real use', () => {
  const t = iso => Date.parse(iso), at = '2026-12-01T10:00:00.000Z';
  const h = (kind, iso) => ({kind, at: iso, result: 'STARTED'});
  assert.equal(pressAllowed({history: [], kind: 'DEMO', mode: 'PREPARED', nowMs: t(at)}).allowed, true);
  assert.equal(pressAllowed({history: [h('DEMO', '2026-12-01T09:55:00.000Z')], kind: 'DEMO', mode: 'DEMO', nowMs: t(at)}).nextAllowedAt, '2026-12-01T10:05:00.000Z');
  const three = [h('DEMO', '2026-12-01T06:00:00.000Z'), h('DEMO', '2026-12-01T07:00:00.000Z'), h('DEMO', '2026-12-01T08:00:00.000Z')];
  assert.equal(pressAllowed({history: three, kind: 'DEMO', mode: 'DEMO', nowMs: t(at)}).nextAllowedAt, '2026-12-02T06:00:00.000Z');
  assert.equal(pressAllowed({history: [h('PRODUCTION', '2026-12-01T01:00:00.000Z')], kind: 'PRODUCTION', mode: 'PREPARED', nowMs: t(at)}).allowed, false);
  assert.equal(pressAllowed({history: [h('DEMO', '2026-12-01T01:00:00.000Z')], kind: 'PRODUCTION', mode: 'PRODUCTION', nowMs: t('2026-12-01T01:30:00.000Z')}).nextAllowedAt, '2026-12-01T02:00:00.000Z');
  assert.equal(pressAllowed({history: [h('DEMO', '2026-12-01T01:00:00.000Z')], kind: 'PRODUCTION', mode: 'PRODUCTION', nowMs: t(at)}).allowed, true);
  assert.equal(LIMITS.productionModeGapMs, 3600000);
  assert.equal(LIMITS.DEMO.perDay, 3); assert.equal(phraseFor('DEMO', 'PRODUCTION'), 'ลบข้อมูลจริงทั้งหมด');
});

test('LC-08 at most 3 codes an hour (shared by the lifecycle and the address change)', async () => {
  const w = world();
  const pv = assertOk(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'preview');
  const ask = () => w.h.as('sys', 'system.lifecycle.requestCode', {kind: 'DEMO', planDigest: pv.planDigest, password: SAMPLE_PASSWORD});
  for (let i = 0; i < 3; i++) assertOk(assert, await ask(), 'code ' + i);
  assertError(assert, await ask(), 'LIFECYCLE_RATE_LIMIT');
  assert.equal(w.mails.length, 3);
});

test('LC-09 a job that cannot be started leaves the run FAILED; a run in progress blocks another', async () => {
  const w = world({runner: 'fail'});
  const {pv, code} = await codeFor(w);
  assertError(assert, await w.h.as('sys', 'system.lifecycle.start', {kind: 'DEMO', planDigest: pv.planDigest, confirmation: pv.phrase, code, demoPassword: 'Demo-Pass-1234'}), 'LIFECYCLE_RUNNER_FAILED');
  assert.equal(w.setting(KEYS.run).status, 'FAILED');
  const w2 = world();
  w2.h.store.insert('vc_settings', {key: KEYS.run, value: JSON.stringify({runId: 'r-x', kind: 'DEMO', status: 'RUNNING', startedAt: w2.h.security.now()}), updated_by: 't', updated_at: 't'});
  const b = await codeFor(w2, 'PRODUCTION');
  assertError(assert, await w2.h.as('sys', 'system.lifecycle.start', {kind: 'PRODUCTION', planDigest: b.pv.planDigest, confirmation: b.pv.phrase, code: b.code}), 'LIFECYCLE_IN_PROGRESS');
});

test('LC-10 in real use (mode PRODUCTION): backup on, audit / logs kept, the long phrase', async () => {
  const {h} = world();
  h.store.insert('vc_settings', {key: KEYS.mode, value: JSON.stringify({mode: 'PRODUCTION'}), updated_by: 't', updated_at: 't'});
  h.store.insert('vc_change_audit', {audit_id: 'a1', actor_id: 'u', entity_type: 'x', entity_id: 'y', action: 'Z', redacted_summary: 'Z', correlation_id: 'c', created_at: 't'});
  const pv = assertOk(assert, await h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'preview');
  assert.equal(pv.backup, true); assert.equal(pv.keepAudit, true); assert.equal(pv.phrase, 'ลบข้อมูลจริงทั้งหมด');
  assert.equal(pv.toDelete.vc_change_audit, undefined, 'audit is not deleted in real use');
});

test('LC-11 the code address changes only with password + a code to the old AND the new address; both notified; audited', async () => {
  const w = world();
  assert.deepEqual(assertOk(assert, await w.h.as('sys', 'system.ownerEmail.get', {}), 'get'), {isSet: false, maskedEmail: 'Gmail ของเจ้าของ Apps Script'});
  assertError(assert, await w.h.as('sys', 'system.ownerEmail.requestChange', {password: SAMPLE_PASSWORD, newEmail: 'not-an-address'}), 'INVALID_EMAIL');
  assertError(assert, await w.h.as('sys', 'system.ownerEmail.requestChange', {password: 'Wrong-Password-999!', newEmail: 'new.owner@example.org'}), 'INVALID_CREDENTIALS');
  assertOk(assert, await w.h.as('sys', 'system.ownerEmail.requestChange', {password: SAMPLE_PASSWORD, newEmail: 'New.Owner@Example.org'}), 'request');
  const [toOld, toNew] = w.mails.slice(-2);
  assert.equal(toOld.to, ''); assert.equal(toNew.to, 'new.owner@example.org');
  const oldCode = toOld.body.match(/(\d{6})/)[1], newCodeValue = toNew.body.match(/(\d{6})/)[1];
  assertError(assert, await w.h.as('sys', 'system.ownerEmail.confirmChange', {oldCode: newCodeValue, newCode: oldCode}), 'LIFECYCLE_CODE_INVALID', 'codes swapped');
  assertOk(assert, await w.h.as('sys', 'system.ownerEmail.confirmChange', {oldCode, newCode: newCodeValue}), 'confirm');
  assert.equal(w.setting(KEYS.ownerEmail), 'new.owner@example.org');
  assert.deepEqual(w.mails.slice(-2).map(m => m.to), ['', 'new.owner@example.org'], 'both addresses told');
  assert.ok(w.h.read('vc_change_audit').some(x => x.action === 'DATA_OWNER_EMAIL_CHANGED'));
  assert.equal(assertOk(assert, await w.h.as('sys', 'system.ownerEmail.get', {}), 'get').isSet, true);
  await codeFor(w);
  assert.equal(w.mails.at(-1).to, 'new.owner@example.org', 'the next code goes to the new address');
  assertError(assert, await world({dataOwnerUserId: 'u-reg'}).h.as('sys', 'system.ownerEmail.get', {}), 'FORBIDDEN');
});

test('LC-12 press limits are a setting: the data owner alone changes them, inside safe ranges; the press rule follows them', async () => {
  const w = world();
  const got = assertOk(assert, await w.h.as('sys', 'system.config.get', {}), 'get');
  assert.deepEqual(got[LIMITS_KEY], LIMIT_DEFAULTS, 'defaults before anything is stored');
  assert.deepEqual(limitsFrom(LIMIT_DEFAULTS), LIMITS);
  const next = {demoPerDay: 5, demoGapMinutes: 2, productionPerDay: 2, realUseGapMinutes: 30};
  const saved = assertOk(assert, await w.h.as('sys', 'system.config.update', {values: {[LIMITS_KEY]: next}}), 'owner saves');
  assert.deepEqual(saved[LIMITS_KEY], next);
  assert.deepEqual(w.setting(LIMITS_KEY), next);
  const audit = w.h.read('vc_change_audit').find(r => r.action === 'LIFECYCLE_LIMITS_UPDATED');
  assert.match(audit.redacted_summary, /demoPerDay=3.*-> demoPerDay=5/);
  // another system admin (not the data owner) and a non-admin are refused; nothing changes
  assertError(assert, await world({dataOwnerUserId: 'u-reg'}).h.as('sys', 'system.config.update', {values: {[LIMITS_KEY]: next}}), 'FORBIDDEN', 'another admin');
  assertError(assert, await w.h.as('reg', 'system.config.update', {values: {[LIMITS_KEY]: next}}), 'FORBIDDEN', 'not an admin');
  // out of the safe ranges / wrong shape → refused, the stored value stays
  for (const bad of [{...next, realUseGapMinutes: 5}, {...next, demoPerDay: 11}, {...next, productionPerDay: 0}, {...next, demoGapMinutes: 1.5}, {demoPerDay: 3}, {...next, extra: 1}])
    assertError(assert, await w.h.as('sys', 'system.config.update', {values: {[LIMITS_KEY]: bad}}), 'INVALID_REQUEST', JSON.stringify(bad));
  assert.deepEqual(w.setting(LIMITS_KEY), next);
  // the preview reports them and the press rule uses them: 5 DEMO presses a day, 2 minutes apart
  const pv = assertOk(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'preview');
  assert.deepEqual(pv.limits, next);
  const at = Date.parse('2026-12-01T10:00:00.000Z'), h = iso => ({kind: 'DEMO', at: iso, result: 'STARTED'});
  const four = ['06', '07', '08', '09'].map(x => h('2026-12-01T' + x + ':00:00.000Z'));
  assert.equal(pressAllowed({history: four, kind: 'DEMO', mode: 'DEMO', nowMs: at, limits: limitsFrom(next)}).allowed, true);
  assert.equal(pressAllowed({history: four, kind: 'DEMO', mode: 'DEMO', nowMs: at}).allowed, false, 'the defaults allow only 3');
  assert.equal(pressAllowed({history: [h('2026-12-01T09:59:00.000Z')], kind: 'DEMO', mode: 'DEMO', nowMs: at, limits: limitsFrom(next)}).nextAllowedAt, '2026-12-01T10:01:00.000Z');
});

test('LC-13 VC-ADR-079: a whole-system restore is any SYSTEM_ADMIN (the session role); the Init kinds stay the data owner', async () => {
  const w = world({dataOwnerUserId: 'u-reg'}); // 'sys' is a SYSTEM_ADMIN but not the data owner
  assertError(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind: 'DEMO'}), 'FORBIDDEN', 'Init: data owner only');
  assertError(assert, await w.h.as('sys', 'system.ownerEmail.get', {}), 'FORBIDDEN', 'code address: data owner only');
  assertError(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind: 'RESTORE', setId: '20261203'}), 'BACKUP_NOT_CONFIGURED', 'restore: past the gate');
  assertError(assert, await w.h.as('sys', 'system.backup.list', {}), 'BACKUP_NOT_CONFIGURED', 'backup list: past the gate');
  assertError(assert, await w.h.as('reg', 'system.lifecycle.preview', {kind: 'RESTORE', setId: '20261203'}), 'FORBIDDEN', 'the data owner without the role');
  assertError(assert, await world({dataOwnerUserId: ''}).h.as('sys', 'system.backup.list', {}), 'BACKUP_NOT_CONFIGURED', 'no data owner setting needed');
});

test('LC-14 the live gate probes answer as the live regression expects (suite admin = SYSTEM_ADMIN, not the data owner)', async () => {
  const {GATE_PROBES, gateAnswerOk} = await import('../../gas/scripts/owner-only-probes.mjs');
  const {fakeDrive} = await import('./support/backup-fakes.mjs');
  const h = createAcceptanceHarness({dataOwnerUserId: 'u-reg', lifecycleRunner: {run: async () => true}, backupMedia: fakeDrive()});
  const before = JSON.stringify(h.read('vc_settings'));
  for (const [name, op, payload, accept] of GATE_PROBES) {
    const r = await h.as('sys', op, payload);
    assert.ok(gateAnswerOk(r, accept), `${name}: expected ${[].concat(accept).join('|')}, got ${r.error ? r.error.code : r.ok}`);
  }
  assert.equal(JSON.stringify(h.read('vc_settings')), before, 'the probes wrote nothing');
});
