// VC-ADR-068 B4: the lifecycle job end to end in the harness — preview → e-mail code → start → the job (DEMO, then
// PRODUCTION): single-use work order, delete by the one keep rule, the demo set through the real operations, mode,
// history, the job's own sessions revoked; in real use a SUCCESSFUL backup is required before anything is deleted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAcceptanceHarness, assertOk, SAMPLE_PASSWORD, asyncStoreOver} from './support/core-harness.mjs';
import {runLifecycleWithFacade} from '../src/facade/jobs.mjs';
import {KEYS, DEMO_SET} from '../src/lib/domain/policies/LifecyclePolicy.js';
import {DEMO_ACCOUNTS} from '../src/use-cases/demo-set.mjs';
import {PHOTO_SLOTS} from '../src/lib/domain/policies/VehicleLifecycle.js';

const OWNER = 'u-sys';
const photos = Object.fromEntries(PHOTO_SLOTS.map(s =>
  [s, readFileSync(new URL('../src/assets/demo-photos/' + s + '.jpg', import.meta.url)).toString('base64')]));

function world() {
  const mails = [], runs = [];
  const h = createAcceptanceHarness({dataOwnerUserId: OWNER, lifecycleRunner: {run: async id => { runs.push(id); return true; }},
    mailOwner: async (subject, body, to) => { mails.push({subject, body, to}); return {sent: true, to: 'o***@x.org'}; }});
  const s = h.security;
  // the master lists the live system already has (reference-seed); the job keeps them (RESET_MASTER_TABLES)
  for (const [catalog, code, parent] of [['PROVINCE', 'BKK'], ['PROVINCE', 'CMI'], ['PLATE_TYPE', 'PRIVATE'], ['VEHICLE_TYPE', 'CAR'], ['VEHICLE_TYPE', 'MOTORCYCLE'],
    ['RELATIONSHIP', 'OWNER'], ['BRAND', 'TOYOTA'], ['MODEL', 'VIOS', 'TOYOTA'], ['COLOR', 'WHITE'], ['COLOR', 'BLACK']])
    h.store.insert('vc_reference_values', {reference_id: catalog + '-' + code, catalog, code, label_th: 'ตัวอย่าง ' + code, parent_code: parent || '', sort_order: 0, status: 'ACTIVE'});
  const setting = key => { const r = h.read('vc_settings').find(x => x.key === key); return r ? JSON.parse(r.value) : null; };
  const media = {read: async r => h.drivePhotos.read(r), upload: async (b, m) => h.drivePhotos.upload(b, m), trash: async r => h.drivePhotos.trash(r),
    organize: async req => (h.drivePhotos.organize ? h.drivePhotos.organize(req) : {folderId: ''}), trashAll: async () => h.drivePhotos.trashAll(),
    stat: async refs => (h.drivePhotos.stat ? h.drivePhotos.stat(refs) : {files: []}), mailOwner: async (subject, body, to) => { mails.push({subject, body, to}); return {sent: true}; }};
  const job = (runId, exporter = null) => runLifecycleWithFacade({store: asyncStoreOver(h.store), media, lifecycle: {runId, exporter, photos,
    passwords: {hash: async p => s.hashPassword(p), verify: async (p, st) => (st == null ? false : s.verifyPassword(p, st))},
    deriveSecret: p => s.deriveSecret(p), now: () => s.now(), id: () => s.secretToken(), sha256: x => s.sha256(x)}});
  return {h, mails, runs, setting, job};
}
async function start(w, kind, extra = {}) {
  const pv = assertOk(assert, await w.h.as('sys', 'system.lifecycle.preview', {kind}), 'preview');
  assertOk(assert, await w.h.as('sys', 'system.lifecycle.requestCode', {kind, planDigest: pv.planDigest, password: SAMPLE_PASSWORD}), 'code');
  const code = (w.mails.at(-1).body.match(/(\d{6})/) || [])[1];
  return assertOk(assert, await w.h.as('sys', 'system.lifecycle.start', {kind, planDigest: pv.planDigest, confirmation: pv.phrase, code, ...extra}), 'start').runId;
}

test('JOB-01 DEMO: deletes usage data, builds the demo set through the real operations, mode DEMO, history, sessions revoked', async () => {
  const w = world();
  const runId = await start(w, 'DEMO', {demoPassword: 'Demo-Pass-1234'});
  const report = await w.job(runId);
  assert.equal(report.status, 'PASS', JSON.stringify(report));
  const vehicles = w.h.read('vc_vehicles').filter(v => v.status === 'ACTIVE');
  assert.equal(vehicles.length, DEMO_SET.vehicles);
  assert.ok(vehicles.every(v => /^สธ\d{4}$/.test(v.plate_normalized) || /สธ/.test(String(v.plate_normalized))), 'demo plates');
  assert.equal(w.h.read('vc_registration_requests').filter(r => r.status === 'PENDING_APPROVAL').length, DEMO_SET.pendingRegistrations);
  assert.equal(w.h.read('vc_change_requests').filter(r => r.status === 'PENDING').length, DEMO_SET.changeRequests);
  const orgs = w.h.read('vc_organizations').filter(o => /\(สาธิต\)$/.test(o.name));
  assert.equal(orgs.length, DEMO_SET.organizations);
  for (const a of DEMO_ACCOUNTS) {
    const u = w.h.read('vc_users').find(x => x.username_normalized === a.username);
    assert.ok(u && u.password_change_required === false, a.username);
    assert.ok(w.h.security.verifyPassword('Demo-Pass-1234', u.password_hash), a.username + ' signs in with the demo password');
  }
  assert.equal(w.setting(KEYS.mode).mode, 'DEMO');
  assert.deepEqual(w.setting(KEYS.history).map(x => x.result), ['STARTED', 'DONE']);
  const run = w.setting(KEYS.run);
  assert.equal(run.status, 'DONE'); assert.equal(run.phase, 'DONE'); assert.equal(run.demoAccounts.length, 6);
  assert.equal(w.setting(KEYS.ticket), null, 'the work order is gone');
  assert.ok(w.h.read('vc_users').some(u => u.user_id === OWNER), 'the data owner is kept');
  const ownerSessions = w.h.read('vc_sessions').filter(x => x.user_id === OWNER && x.status === 'ACTIVE');
  assert.equal(ownerSessions.length, 1, "only the owner's own session stays — the job's sessions are revoked");
  assert.ok(w.mails.some(m => /เสร็จ/.test(m.subject)), 'the done mail');
  assert.equal((await w.job(runId)).code, 'NO_WORK_ORDER', 'the work order is single use');
});

test('JOB-02 PRODUCTION after DEMO: demo data gone, real organizations and the owner kept, mode PRODUCTION', async () => {
  const w = world();
  w.h.store.insert('vc_organizations', {organization_id: 'o-real', name: 'สภ.จริง', org_type: 'POLICE', parent_id: '', status: 'ACTIVE', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z'});
  assert.equal((await w.job(await start(w, 'DEMO', {demoPassword: 'Demo-Pass-1234'}))).status, 'PASS');
  w.h.setTime(new Date(Date.parse(w.h.now()) + 11 * 60000).toISOString()); // past the 10-minute gap, inside the session
  const report = await w.job(await start(w, 'PRODUCTION'));
  assert.equal(report.status, 'PASS', JSON.stringify(report));
  assert.equal(w.h.read('vc_vehicles').length, 0);
  assert.equal(w.h.read('vc_organizations').filter(o => /\(สาธิต\)$/.test(o.name)).length, 0);
  assert.ok(w.h.read('vc_organizations').some(o => o.organization_id === 'o-real'), 'a real organization stays');
  assert.equal(w.h.read('vc_users').filter(u => u.username_normalized.startsWith('demo_')).length, 0);
  assert.equal(w.setting(KEYS.mode).mode, 'PRODUCTION');
});

test('JOB-03 in real use: no SUCCESSFUL backup → nothing deleted, run FAILED, mail says so; with a backup → audit kept', async () => {
  const w = world();
  w.h.store.insert('vc_settings', {key: KEYS.mode, value: JSON.stringify({mode: 'PRODUCTION'}), updated_by: 't', updated_at: 't'});
  w.h.store.insert('vc_change_audit', {audit_id: 'keep-me', actor_id: 'u', entity_type: 'x', entity_id: 'y', action: 'Z', redacted_summary: 'Z', correlation_id: 'c', created_at: 't'});
  const before = w.h.read('vc_users').length;
  const r1 = await w.job(await start(w, 'PRODUCTION'), {export: async () => ({uri: 'gs://b/x', state: 'FAILED'})});
  assert.equal(r1.status, 'FAILED'); assert.equal(r1.code, 'BACKUP_FAILED');
  assert.equal(w.h.read('vc_users').length, before, 'nothing deleted');
  assert.equal(w.setting(KEYS.run).status, 'FAILED');
  assert.ok(w.mails.some(m => /ล้มเหลว/.test(m.subject) && /ยังไม่มีการลบ/.test(m.body)));
  const w2 = world();
  w2.h.store.insert('vc_settings', {key: KEYS.mode, value: JSON.stringify({mode: 'PRODUCTION'}), updated_by: 't', updated_at: 't'});
  w2.h.store.insert('vc_change_audit', {audit_id: 'keep-me', actor_id: 'u', entity_type: 'x', entity_id: 'y', action: 'Z', redacted_summary: 'Z', correlation_id: 'c', created_at: 't'});
  const labels = [];
  const r2 = await w2.job(await start(w2, 'PRODUCTION'), {export: async label => { labels.push(label); return {uri: 'gs://b/' + label, state: 'SUCCESSFUL'}; }});
  assert.equal(r2.status, 'PASS'); assert.equal(labels.length, 1);
  assert.ok(w2.h.read('vc_change_audit').some(x => x.audit_id === 'keep-me'), 'audit kept in real use');
  assert.match(w2.setting(KEYS.run).backupUri, /^gs:\/\/b\/production-/);
});

test('JOB-04 a run id without its work order, or a changed plan, deletes nothing', async () => {
  const w = world();
  assert.equal((await w.job('no-such-run-0001')).code, 'NO_WORK_ORDER');
  const runId = await start(w, 'DEMO', {demoPassword: 'Demo-Pass-1234'});
  w.h.store.insert('vc_organizations', {organization_id: 'o-new', name: 'หน่วยงานใหม่', org_type: 'POLICE', parent_id: '', status: 'ACTIVE', created_at: w.h.now(), updated_at: w.h.now()});
  const vehiclesBefore = w.h.read('vc_vehicles').length;
  const r = await w.job(runId);
  assert.equal(r.code, 'PLAN_STALE'); assert.equal(w.h.read('vc_vehicles').length, vehiclesBefore);
});

test('JOB-05 the demo photos are checked against the photo rules in force BEFORE anything is deleted (live 2026-11-30: PORTRAIT)', async () => {
  const policy = rules => ({key: 'photo_policy', value: JSON.stringify({maxSide: 1600, quality: 0.82, maxBytes: 1500000, thumbSide: 320, ...rules}), updated_by: 't', updated_at: 't'});
  const w = world();
  w.h.store.insert('vc_settings', policy({minSide: 0, orientation: 'PORTRAIT'}));
  const ok = await w.job(await start(w, 'DEMO', {demoPassword: 'Demo-Pass-1234'}));
  assert.equal(ok.status, 'PASS', JSON.stringify(ok)); // square demo photos fit every orientation
  assert.equal(w.h.read('vc_vehicles').filter(v => v.status === 'ACTIVE').length, DEMO_SET.vehicles);
  const w2 = world();
  w2.h.store.insert('vc_settings', policy({minSide: 1200, orientation: 'ANY'}));
  const sessionsBefore = w2.h.read('vc_sessions').length, usersBefore = w2.h.read('vc_users').length;
  const r = await w2.job(await start(w2, 'DEMO', {demoPassword: 'Demo-Pass-1234'}));
  assert.equal(r.status, 'FAILED'); assert.equal(r.phase, 'CHECK'); assert.match(r.code, /^DEMO_PHOTO_[A-Z_]+:PHOTO_TOO_SMALL$/);
  assert.equal(w2.h.read('vc_users').length, usersBefore, 'nothing deleted');
  assert.equal(w2.h.read('vc_sessions').length, sessionsBefore);
  assert.ok(w2.mails.some(m => /ยังไม่มีการลบ/.test(m.body)));
});
