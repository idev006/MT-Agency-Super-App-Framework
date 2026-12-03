// VC-ADR-082 (UC-ADMIN-11): back up now — a SYSTEM_ADMIN presses, confirms, and the lifecycle job writes a complete set
// YYYYMMDDTHHMM to the backup folder; the run is followed with system.lifecycle.status; a restore can use the set.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {backupNow} from '../src/use-cases/backup-now.mjs';
import {lifecycleStatus, lifecyclePreview} from '../src/use-cases/system-lifecycle.mjs';
import {runLifecycleJob} from '../src/use-cases/system-lifecycle-job.mjs';
import {BACKUP_CODEC} from '../src/facade/jobs.mjs';
import {KEYS, pressAllowed, LIMITS} from '../src/lib/domain/policies/LifecyclePolicy.js';
import {summarizeSets} from '../src/lib/domain/policies/BackupPolicy.js';
import {createFirestoreStoreAsync} from '../src/adapters/firestore/store.mjs';
import {validateOperationPayload} from '../src/lib/api/dto/OperationPayloadValidator.js';
import {fakeGateway, fakeDrive} from './support/backup-fakes.mjs';

const sha = t => createHash('sha256').update(String(t), 'utf8').digest('hex');
const ADMIN = {userId: 'adm-2', roles: ['SYSTEM_ADMIN']}; // a system admin who is NOT the data owner
const row = (pk, id, extra = {}) => ({id, fields: {[pk]: id, _seq: 1, ...extra}});

function world() {
  const gw = fakeGateway({vc_vehicles: [row('vehicle_id', 'v1', {plate_normalized: 'กข1'}), row('vehicle_id', 'v2', {plate_normalized: 'กข2'})],
    vc_users: [row('user_id', 'adm-2')], vc_settings: [row('key', 'photo_policy', {value: '{"maxKb":500}'})]});
  const store = createFirestoreStoreAsync({gateway: gw}), media = fakeDrive(), mails = [], runs = [];
  media.mailOwner = async (subject, body) => { mails.push({subject, body}); return {sent: true}; };
  let clock = Date.parse('2026-12-04T05:07:00.000Z'), k = 0;
  const ctx = {store, media, sha256: sha, dataOwnerUserId: 'owner-1', now: () => new Date(clock).toISOString(), id: () => sha('id' + (++k)),
    lifecycleRunner: {run: async id => { runs.push(id); return true; }}};
  const job = runId => runLifecycleJob({store, media, exporter: null, runId, now: ctx.now, id: ctx.id, sha256: sha, codec: BACKUP_CODEC, backendVersion: 't'});
  return {gw, store, media, mails, runs, ctx, job, tick: ms => { clock += ms; }};
}
const setting = async (store, key) => JSON.parse((await store.one('vc_settings', {key})).value);

test('BN-01 a system admin presses → the job writes a complete set YYYYMMDDTHHMM, DONE, history + audit + mail; no data changes', async () => {
  const w = world();
  const {runId} = await backupNow({confirm: true}, ADMIN, w.ctx);
  assert.deepEqual(w.runs, [runId]);
  assert.equal((await lifecycleStatus({runId}, ADMIN, w.ctx)).status, 'QUEUED', 'a non-owner system admin follows the run');
  const r = await w.job(runId);
  assert.equal(r.status, 'PASS', JSON.stringify(r));
  assert.equal(r.setId, '20261204T1207');
  const st = await lifecycleStatus({runId}, ADMIN, w.ctx);
  assert.deepEqual([st.kind, st.status, st.phase, st.setId, st.backupUri], ['BACKUP', 'DONE', 'DONE', '20261204T1207', 'drive:20261204T1207']);
  assert.ok(st.counts.rows >= 4 && st.counts.files >= 3, JSON.stringify(st.counts));
  const sets = summarizeSets([...w.media.files.values()]);
  assert.ok(sets.some(s => s.date === '20261204T1207' && s.complete), JSON.stringify(sets));
  assert.deepEqual((await setting(w.store, KEYS.history)).map(h => h.result), ['STARTED', 'DONE']);
  assert.equal(await w.store.one('vc_settings', {key: KEYS.ticket}), null, 'work order gone');
  const audits = (await w.store.list('vc_change_audit', {}, 50)).map(a => a.action);
  assert.deepEqual(audits.sort(), ['BACKUP_NOW_DONE', 'BACKUP_NOW_STARTED']);
  assert.match(w.mails.at(-1).subject, /สำรองข้อมูล/);
  assert.equal(JSON.stringify([st, w.mails]).includes('กข'), false, 'no row content in the run or the mail');
  assert.equal((await w.store.list('vc_vehicles', {}, 50)).length, 2);
  assert.equal(await w.job(runId).then(x => x.code), 'NO_WORK_ORDER', 'a second start of the job does nothing');
});

test('BN-02 the gate: not a system admin → FORBIDDEN; no confirm → BACKUP_NOW_NOT_CONFIRMED; no runner; nothing written', async () => {
  const w = world(), before = w.gw.commits.length;
  await assert.rejects(backupNow({confirm: true}, {userId: 'u', roles: ['REGISTRAR']}, w.ctx), /FORBIDDEN/);
  await assert.rejects(backupNow({confirm: true}, null, w.ctx), /FORBIDDEN/);
  await assert.rejects(backupNow({}, ADMIN, w.ctx), /BACKUP_NOW_NOT_CONFIRMED/);
  await assert.rejects(backupNow({confirm: 'true'}, ADMIN, w.ctx), /BACKUP_NOW_NOT_CONFIRMED/);
  await assert.rejects(backupNow({confirm: true}, ADMIN, {...w.ctx, lifecycleRunner: null}), /LIFECYCLE_RUNNER_NOT_CONFIGURED/);
  assert.equal(w.gw.commits.length, before);
  assert.doesNotThrow(() => validateOperationPayload('system.backup.now', {confirm: true}));
  assert.throws(() => validateOperationPayload('system.backup.now', {confirm: true, extra: 1}), /INVALID_REQUEST/);
  assert.throws(() => validateOperationPayload('system.backup.now', {}), /INVALID_REQUEST/);
});

test('BN-03 limits: one run at a time; 10 minutes apart; 6 a day', async () => {
  const w = world();
  const {runId} = await backupNow({confirm: true}, ADMIN, w.ctx);
  w.tick(11 * 60000);
  await assert.rejects(backupNow({confirm: true}, ADMIN, w.ctx), /LIFECYCLE_IN_PROGRESS/);
  await w.job(runId);
  w.tick(-11 * 60000 + 60000);
  await assert.rejects(backupNow({confirm: true}, ADMIN, w.ctx), /LIFECYCLE_RATE_LIMIT/, '1 minute later');
  const day = Date.parse('2026-12-04T05:00:00.000Z');
  const history = Array.from({length: 6}, (_, i) => ({kind: 'BACKUP', result: 'STARTED', at: new Date(day + i * 15 * 60000).toISOString()}));
  assert.equal(pressAllowed({history, kind: 'BACKUP', mode: 'PREPARED', nowMs: day + 6 * 15 * 60000, limits: LIMITS}).allowed, false);
  assert.equal(pressAllowed({history: history.slice(1), kind: 'BACKUP', mode: 'PREPARED', nowMs: day + 6 * 15 * 60000, limits: LIMITS}).allowed, true);
});

test('BN-04 in real use a backup neither waits for nor starts the real-use gap of Init / restore', () => {
  const now = Date.parse('2026-12-04T05:00:00.000Z'), at = ms => new Date(now - ms).toISOString();
  const restored = [{kind: 'RESTORE', result: 'STARTED', at: at(5 * 60000)}];
  assert.equal(pressAllowed({history: restored, kind: 'BACKUP', mode: 'PRODUCTION', nowMs: now, limits: LIMITS}).allowed, true);
  const backedUp = [{kind: 'BACKUP', result: 'STARTED', at: at(15 * 60000)}];
  assert.equal(pressAllowed({history: backedUp, kind: 'RESTORE', mode: 'PRODUCTION', nowMs: now, limits: LIMITS}).allowed, true);
});

test('BN-05 the set fails half way → FAILED at BACKUP, no manifest (incomplete), the mail says nothing changed', async () => {
  const w = world();
  const put = w.media.backupPut;
  w.media.backupPut = async (name, b64) => { if (name.includes('manifest')) throw new Error('DRIVE_DOWN'); return put(name, b64); };
  const {runId} = await backupNow({confirm: true}, ADMIN, w.ctx);
  const r = await w.job(runId);
  assert.deepEqual([r.status, r.phase], ['FAILED', 'BACKUP']);
  assert.equal((await lifecycleStatus({runId}, ADMIN, w.ctx)).error, 'DRIVE_DOWN');
  assert.ok(!summarizeSets([...w.media.files.values()]).some(s => s.complete));
  assert.match(w.mails.at(-1).body, /ไม่ได้เปลี่ยน/);
});

test('BN-06 the new set is a restore source: the restore preview of it shows nothing to change', async () => {
  const w = world();
  const {runId} = await backupNow({confirm: true}, ADMIN, w.ctx);
  const {setId} = await w.job(runId);
  const pv = await lifecyclePreview({kind: 'RESTORE', setId}, ADMIN, w.ctx);
  assert.deepEqual([pv.createTotal, pv.deleteTotal, pv.replaceTotal], [0, 0, 0], JSON.stringify(pv.tables));
});
