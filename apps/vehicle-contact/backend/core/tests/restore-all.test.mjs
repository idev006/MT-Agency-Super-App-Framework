// VC-ADR-078 PR 5 (UC-ADMIN-10): the whole system back to one backup set — preview → password → e-mail code → phrase →
// single-use work order → the lifecycle job (CHECK → SIGNOUT → BACKUP of now → WRITE table by table → counted). The real
// nightly step writes the set; the real store adapter runs on the in-memory Firestore of tests/support/backup-fakes.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runNightlyBackup} from '../src/use-cases/nightly-backup.mjs';
import {lifecyclePreview, lifecycleRequestCode, lifecycleStart, lifecycleStatus} from '../src/use-cases/system-lifecycle.mjs';
import {runLifecycleJob} from '../src/use-cases/system-lifecycle-job.mjs';
import {keptRow} from '../src/use-cases/restore-all.mjs';
import {BACKUP_CODEC} from '../src/facade/jobs.mjs';
import {encodeLine, preSetId, setOf, dateOf, summarizeSets, preFilesToTrash, filesToTrash, isSetId} from '../src/lib/domain/policies/BackupPolicy.js';
import {KEYS, phraseFor} from '../src/lib/domain/policies/LifecyclePolicy.js';
import {RESTORE_NEVER} from '../src/lib/domain/policies/BackupRestorePolicy.js';
import {createFirestoreStoreAsync} from '../src/adapters/firestore/store.mjs';
import {validateOperationPayload} from '../src/lib/api/dto/OperationPayloadValidator.js';
import {fakeGateway, fakeDrive} from './support/backup-fakes.mjs';

const NIGHT = Date.parse('2026-12-03T20:30:00.000Z'), SET = '20261204';
const sha = t => createHash('sha256').update(String(t), 'utf8').digest('hex');
const OWNER = {userId: 'owner-1', roles: ['SYSTEM_ADMIN'], user: {password_hash: 'H'}};
const row = (pk, id, extra = {}) => ({id, fields: {[pk]: id, _seq: 1, ...extra}});
const setting = (key, value) => row('key', key, {value: JSON.stringify(value), updated_by: 't', updated_at: 't'});

async function world() {
  const gw = fakeGateway({
    vc_users: [row('user_id', 'owner-1', {user_id: 'owner-1', password_hash: 'H-old'}), row('user_id', 'u2', {username_normalized: 'u2'})],
    vc_user_roles: [row('assignment_id', 'r1', {user_id: 'owner-1', role_id: 'SYSTEM_ADMIN'}), row('assignment_id', 'r2', {user_id: 'u2', role_id: 'REGISTRAR'})],
    vc_vehicles: [row('vehicle_id', 'v1', {plate_normalized: 'กข1', status: 'ACTIVE'}), row('vehicle_id', 'v2', {plate_normalized: 'กข2', status: 'ACTIVE', updated_at: new Date(NIGHT)})],
    vc_settings: [setting('photo_policy', {maxKb: 500})],
    vc_change_audit: [row('audit_id', 'a0', {action: 'X'})],
    vc_sessions: [row('session_id', 's-own', {user_id: 'owner-1', status: 'ACTIVE'}), row('session_id', 's-2', {user_id: 'u2', status: 'ACTIVE'})]});
  const store = createFirestoreStoreAsync({gateway: gw}), media = fakeDrive(), mails = [], runs = [];
  media.mailOwner = async (subject, body) => { mails.push({subject, body}); return {sent: true}; };
  assert.equal((await runNightlyBackup({store, media, apply: true, nowMs: NIGHT, codec: BACKUP_CODEC})).status, 'PASS');
  // the day after the night: one vehicle gone, one changed, one new; a new user; the owner signed in and changed things
  gw.coll('vc_vehicles').delete('v1');
  gw.coll('vc_vehicles').get('v2').fields.plate_normalized = 'กข9';
  gw.coll('vc_vehicles').set('v3', {fields: {vehicle_id: 'v3', plate_normalized: 'กข3', _seq: 5}, v: 900});
  gw.coll('vc_users').set('u3', {fields: {user_id: 'u3', username_normalized: 'u3', _seq: 5}, v: 901});
  gw.coll('vc_users').get('owner-1').fields.password_hash = 'H';                     // the owner's own row: kept as now
  gw.coll('vc_user_roles').set('r3', {fields: {assignment_id: 'r3', user_id: 'owner-1', role_id: 'X', _seq: 5}, v: 902});
  gw.coll('vc_settings').get('photo_policy').fields.value = JSON.stringify({maxKb: 900});
  gw.coll('vc_settings').set(KEYS.ownerEmail, {fields: setting(KEYS.ownerEmail, 'o@x.th').fields, v: 903}); // kept
  gw.coll('vc_change_audit').set('a1', {fields: {audit_id: 'a1', action: 'Y', _seq: 5}, v: 904}); // history: never touched
  let clock = Date.parse('2026-12-04T05:00:00.000Z'), k = 0;
  const ctx = {store, media, sha256: sha, dataOwnerUserId: 'owner-1', now: () => new Date(clock).toISOString(),
    id: () => sha('id' + (++k)), deriveSecret: s => sha('pepper|' + s), passwords: {verify: async (pw, hash) => pw === 'right' && hash === 'H'},
    lifecycleRunner: {run: async id => { runs.push(id); return true; }}};
  const job = runId => runLifecycleJob({store, media, exporter: null, runId, now: ctx.now, id: ctx.id, sha256: sha, codec: BACKUP_CODEC, backendVersion: 't'});
  const tick = ms => { clock += ms; };
  return {gw, store, media, mails, runs, ctx, job, tick};
}
const ids = (gw, c) => [...gw.coll(c).keys()].sort();
const dataIds = (gw, c) => ids(gw, c).filter(id => !Object.values(KEYS).includes(id)); // the lifecycle's own rows aside
const lastCode = mails => (mails.at(-1).body.match(/(\d{6})/) || [])[1];
async function confirmAll(w, setId = SET) {
  const pv = await lifecyclePreview({kind: 'RESTORE', setId}, OWNER, w.ctx);
  await lifecycleRequestCode({kind: 'RESTORE', setId, planDigest: pv.planDigest, password: 'right'}, OWNER, w.ctx);
  const {runId} = await lifecycleStart({kind: 'RESTORE', setId, planDigest: pv.planDigest, confirmation: pv.phrase, code: lastCode(w.mails)}, OWNER, w.ctx);
  return {pv, runId};
}

test('RA-01 preview: counts per table, the phrase, no write; the owner\'s rows and the lifecycle settings are kept', async () => {
  const w = await world();
  const before = w.gw.commits.length;
  const pv = await lifecyclePreview({kind: 'RESTORE', setId: SET}, OWNER, w.ctx);
  assert.equal(w.gw.commits.length, before, 'read only');
  assert.equal(pv.phrase, 'กู้ข้อมูลทั้งระบบ'); assert.equal(pv.kind, 'RESTORE'); assert.equal(pv.setId, SET); assert.equal(pv.backup, true);
  assert.match(pv.planDigest, /^[0-9a-f]{64}$/); assert.equal(pv.allowed, true); assert.equal(pv.usersOnline, 1);
  const t = name => pv.tables.find(x => x.table === name);
  assert.deepEqual([t('vc_vehicles').create, t('vc_vehicles').replace, t('vc_vehicles').delete, t('vc_vehicles').expected], [1, 1, 1, 2]);
  assert.deepEqual([t('vc_users').delete, t('vc_users').kept, t('vc_users').expected], [1, 1, 2], 'u3 goes, the owner stays as now');
  assert.deepEqual([t('vc_user_roles').kept, t('vc_user_roles').expected], [2, 3], 'the owner\'s roles as now (r1, r3) + r2');
  assert.deepEqual([t('vc_settings').replace, t('vc_settings').kept], [1, 1], 'photo_policy back; data_owner_email kept');
  assert.equal(pv.tables.some(x => RESTORE_NEVER.includes(x.table)), false, 'history tables are not in the plan');
  assert.equal(pv.deleteTotal, 2); assert.equal(JSON.stringify(pv).includes('กข'), false, 'no row content in the answer');
});

test('RA-02 the whole flow: 4 confirmations → job → the set exactly, kept rows as now, history untouched, a pre-restore set, others signed out', async () => {
  const w = await world();
  const ownerNow = encodeLine({id: 'owner-1', fields: w.gw.coll('vc_users').get('owner-1').fields});
  const {runId} = await confirmAll(w);
  assert.deepEqual(w.runs, [runId]);
  const r = await w.job(runId);
  assert.equal(r.status, 'PASS', JSON.stringify(r));
  assert.deepEqual(ids(w.gw, 'vc_vehicles'), ['v1', 'v2']);
  assert.equal(w.gw.coll('vc_vehicles').get('v2').fields.plate_normalized, 'กข2');
  assert.deepEqual(ids(w.gw, 'vc_users'), ['owner-1', 'u2']);
  assert.equal(encodeLine({id: 'owner-1', fields: w.gw.coll('vc_users').get('owner-1').fields}), ownerNow, 'the owner\'s row as it was before the restore');
  assert.deepEqual(ids(w.gw, 'vc_user_roles'), ['r1', 'r2', 'r3']);
  assert.equal(JSON.parse(w.gw.coll('vc_settings').get('photo_policy').fields.value).maxKb, 500);
  assert.ok(w.gw.coll('vc_settings').get(KEYS.ownerEmail), 'owner e-mail kept');
  assert.ok(w.gw.coll('vc_change_audit').get('a1'), 'audit rows are never deleted');
  assert.equal(w.gw.coll('vc_sessions').get('s-2').fields.status, 'REVOKED');
  assert.equal(w.gw.coll('vc_sessions').get('s-own').fields.status, 'ACTIVE');
  const pre = preSetId(Date.parse(w.ctx.now()));
  assert.equal(r.preSet, pre);
  assert.ok([...w.media.files.values()].some(f => f.name === `p6vc-${pre}-manifest.json`), 'the pre-restore set is complete');
  const audit = [...w.gw.coll('vc_change_audit').values()].map(d => d.fields).find(f => f.action === 'BACKUP_RESTORE_ALL');
  assert.match(audit.redacted_summary, new RegExp(`set=${SET} .*pre=${pre}`));
  const st = await lifecycleStatus({runId}, OWNER, w.ctx);
  assert.deepEqual([st.status, st.phase, st.setId, st.backupUri], ['DONE', 'DONE', SET, 'drive:' + pre]);
  assert.equal(st.counts.deleted, 2);
  assert.equal(w.gw.coll('vc_settings').get(KEYS.ticket), undefined, 'the work order is gone');
  assert.match(w.mails.at(-1).body, new RegExp(`ชุด ${pre}`));
  assert.equal((await w.job(runId)).code, 'NO_WORK_ORDER', 'a second start of the job does nothing');
});

test('RA-03 a file of the set changed → preview refuses; a job on it stops at CHECK and writes nothing', async () => {
  const w = await world();
  const {runId} = await confirmAll(w);
  const part = [...w.media.files.values()].find(f => f.name.includes('-vc_vehicles-'));
  part.base64 = Buffer.from(Buffer.from(part.base64, 'base64').toString('utf8').replace('กข1', 'กข7'), 'utf8').toString('base64');
  await assert.rejects(lifecyclePreview({kind: 'RESTORE', setId: SET}, OWNER, w.ctx), /BACKUP_SET_NOT_VERIFIED/);
  const r = await w.job(runId);
  assert.deepEqual([r.status, r.phase, r.code], ['FAILED', 'CHECK', 'BACKUP_SET_NOT_VERIFIED']);
  assert.deepEqual(ids(w.gw, 'vc_vehicles'), ['v2', 'v3'], 'nothing written');
  assert.equal(w.gw.coll('vc_sessions').get('s-2').fields.status, 'ACTIVE', 'no one signed out');
  assert.match(w.mails.at(-1).body, /ยังไม่มีการเขียนข้อมูล/);
});

test('RA-04 a row created after the preview → PLAN_STALE at CHECK, nothing written; a row only changed since does not make it stale', async () => {
  const w = await world();
  const {runId} = await confirmAll(w);
  w.gw.coll('vc_vehicles').set('v4', {fields: {vehicle_id: 'v4', _seq: 9}, v: 999});
  const r = await w.job(runId);
  assert.deepEqual([r.status, r.phase, r.code], ['FAILED', 'CHECK', 'PLAN_STALE']);
  assert.deepEqual(ids(w.gw, 'vc_vehicles'), ['v2', 'v3', 'v4']);
  const w2 = await world();
  const b = await confirmAll(w2);
  w2.gw.coll('vc_vehicles').get('v2').fields.plate_normalized = 'กข8';
  assert.equal((await w2.job(b.runId)).status, 'PASS');
  assert.equal(w2.gw.coll('vc_vehicles').get('v2').fields.plate_normalized, 'กข2');
});

test('RA-05 the backup of now fails → FAILED at BACKUP, no table written', async () => {
  const w = await world();
  const {runId} = await confirmAll(w);
  const put = w.media.backupPut;
  w.media.backupPut = async (name, b64) => { if (name.includes('-vc_users-')) throw new Error('BRIDGE_DOWN'); return put(name, b64); };
  const r = await w.job(runId);
  assert.deepEqual([r.status, r.phase], ['FAILED', 'BACKUP']);
  assert.deepEqual(ids(w.gw, 'vc_vehicles'), ['v2', 'v3']); assert.deepEqual(ids(w.gw, 'vc_users'), ['owner-1', 'u2', 'u3']);
  assert.match(w.mails.at(-1).body, /ยังไม่มีการเขียนข้อมูล/);
});

test('RA-06 the confirmations: phrase, a code bound to the set, password, a bad set id, the validator', async () => {
  const w = await world();
  await assert.rejects(lifecyclePreview({kind: 'RESTORE', setId: '2026-12-04'}, OWNER, w.ctx), /INVALID_REQUEST/);
  await assert.rejects(lifecyclePreview({kind: 'RESTORE', setId: '20990101'}, OWNER, w.ctx), /BACKUP_SET_INCOMPLETE/);
  await assert.rejects(lifecyclePreview({kind: 'RESTORE', setId: SET}, {userId: 'u2', user: {}}, w.ctx), /FORBIDDEN/);
  const pv = await lifecyclePreview({kind: 'RESTORE', setId: SET}, OWNER, w.ctx);
  await assert.rejects(lifecycleRequestCode({kind: 'RESTORE', setId: SET, planDigest: pv.planDigest, password: 'wrong'}, OWNER, w.ctx), /INVALID_CREDENTIALS/);
  await assert.rejects(lifecycleRequestCode({kind: 'RESTORE', setId: SET, planDigest: 'zz', password: 'right'}, OWNER, w.ctx), /LIFECYCLE_PLAN_STALE/);
  await lifecycleRequestCode({kind: 'RESTORE', setId: SET, planDigest: pv.planDigest, password: 'right'}, OWNER, w.ctx);
  const code = lastCode(w.mails);
  assert.match(w.mails.at(-1).body, new RegExp(`กู้ข้อมูลทั้งระบบจากชุดสำรอง ชุด ${SET}`));
  const start = extra => lifecycleStart({kind: 'RESTORE', setId: SET, planDigest: pv.planDigest, confirmation: pv.phrase, code, ...extra}, OWNER, w.ctx);
  await assert.rejects(start({confirmation: phraseFor('PRODUCTION', 'PRODUCTION')}), /LIFECYCLE_CONFIRMATION_INVALID/);
  await assert.rejects(start({setId: '20261203'}), /LIFECYCLE_CODE_INVALID/, 'the code was sent for another set');
  const {runId} = await start({});
  assert.ok(runId);
  await assert.rejects(start({}), /LIFECYCLE_RATE_LIMIT/, 'one restore per 10 minutes');
  const v = (op, p) => validateOperationPayload(op, p);
  assert.doesNotThrow(() => v('system.lifecycle.preview', {kind: 'RESTORE', setId: SET}));
  assert.doesNotThrow(() => v('system.lifecycle.start', {kind: 'RESTORE', setId: SET, planDigest: 'd', confirmation: 'c', code: '1'}));
  assert.throws(() => v('system.lifecycle.preview', {kind: 'RESTORE', setId: 5}));
});

test('RA-07 undo: restoring the pre-restore set brings back the data as it was before the restore', async () => {
  const w = await world();
  const before = ['vc_vehicles', 'vc_users', 'vc_settings'].map(c => dataIds(w.gw, c));
  assert.equal((await w.job((await confirmAll(w)).runId)).status, 'PASS');
  const pre = preSetId(Date.parse(w.ctx.now()));
  w.tick(11 * 60000);
  const sets = summarizeSets([...w.media.files.values()]);
  assert.deepEqual(sets.map(s => [s.date, s.pre, s.complete]), [[pre, true, true], [SET, false, true]]);
  assert.equal((await w.job((await confirmAll(w, pre)).runId)).status, 'PASS');
  assert.deepEqual(['vc_vehicles', 'vc_users', 'vc_settings'].map(c => dataIds(w.gw, c)), before);
  assert.equal(w.gw.coll('vc_vehicles').get('v2').fields.plate_normalized, 'กข9');
});

test('RA-08 set names: a pre-restore set never counts as a night; the newest 5 pre-restore sets are kept', () => {
  assert.equal(preSetId(Date.parse('2026-12-04T05:07:00Z')), '20261204T1207');
  assert.ok(isSetId('20261204') && isSetId('20261204T1207') && !isSetId('20261204T12') && !isSetId('x'));
  assert.equal(setOf('p6vc-20261204T1207-vc_users-01.jsonl'), '20261204T1207');
  assert.equal(dateOf('p6vc-20261204T1207-vc_users-01.jsonl'), null, 'nightly retention ignores it');
  const f = (set, i) => [{id: set + 'a' + i, name: `p6vc-${set}-vc_users-01.jsonl`}, {id: set + 'm' + i, name: `p6vc-${set}-manifest.json`}];
  const pres = ['20261201T0100', '20261202T0100', '20261203T0100', '20261204T0100', '20261205T0100', '20261206T0100', '20261207T0100'].flatMap(f);
  const nights = Array.from({length: 3}, (_, i) => f('2026120' + (i + 1), i)).flat();
  assert.deepEqual(preFilesToTrash([...pres, ...nights]).map(x => x.name.slice(5, 18)).sort(), ['20261201T0100', '20261201T0100', '20261202T0100', '20261202T0100']);
  assert.deepEqual(filesToTrash([...pres, ...nights], 2).map(x => x.name.slice(5, 13)), ['20261201', '20261201'], 'nights only');
  assert.equal(keptRow('vc_settings', {key: KEYS.run}, 'o'), true); assert.equal(keptRow('vc_settings', {key: 'photo_policy'}, 'o'), false);
  assert.equal(keptRow('vc_user_roles', {user_id: 'o'}, 'o'), true); assert.equal(keptRow('vc_vehicles', {user_id: 'o'}, 'o'), false);
});

test('RA-09 the plan reads the tables in parallel (live: one after another went past the 60 s request), the manifest once, the order kept', async () => {
  const w = await world();
  const read = w.media.backupRead, names = new Map([...w.media.files.values()].map(f => [f.id, f.name]));
  let inFlight = 0, most = 0, manifestReads = 0;
  w.media.backupRead = async id => {
    if (/manifest/.test(names.get(id) || '')) manifestReads++;
    inFlight++; most = Math.max(most, inFlight);
    await new Promise(r => setTimeout(r, 5));
    try { return await read(id); } finally { inFlight--; }
  };
  const pv = await lifecyclePreview({kind: 'RESTORE', setId: SET}, OWNER, w.ctx);
  assert.equal(manifestReads, 1);
  assert.ok(most > 1, 'more than one table read at a time');
  const {RESTORE_TABLES} = await import('../src/lib/domain/policies/BackupRestorePolicy.js');
  const order = pv.tables.map(t => t.table);
  assert.deepEqual(order, RESTORE_TABLES.filter(t => order.includes(t)));
});
