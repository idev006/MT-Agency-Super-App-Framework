// VC-ADR-078 PR 4 (UC-ADMIN-09): the data owner puts chosen rows back from a nightly set. The real nightly step writes the
// set, the real store adapter runs on a fake Firestore gateway with the real write rules (create = must not exist, replace =
// only if unchanged since read, one atomic commit).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runNightlyBackup} from '../src/use-cases/nightly-backup.mjs';
import {backupCompare} from '../src/use-cases/backup-review.mjs';
import {backupRestorePreview, backupRestoreRows} from '../src/use-cases/backup-restore.mjs';
import {BACKUP_CODEC} from '../src/facade/jobs.mjs';
import {encodeLine} from '../src/lib/domain/policies/BackupPolicy.js';
import {RESTORE_TABLES} from '../src/lib/domain/policies/BackupRestorePolicy.js';
import {createFirestoreStoreAsync} from '../src/adapters/firestore/store.mjs';
import {USE_CASES} from '../src/facade/operations.mjs';
import {OPERATION_PERMISSIONS, CORE_ONLY_OPERATIONS, AUTH_OPTIONS, publicErrorCode} from '../src/lib/api/controllers/OperationController.js';
import {validateOperationPayload} from '../src/lib/api/dto/OperationPayloadValidator.js';

const NOW = Date.parse('2026-12-03T20:30:00.000Z'), DATE = '20261204';
const sha = t => createHash('sha256').update(String(t), 'utf8').digest('hex');
const OWNER = {userId: 'owner-1', user: {password_hash: 'H'}};

// Firestore in memory: {coll: Map(id → {fields, v})}; commit is all-or-nothing with the SDK's preconditions
function fakeGateway(seed) {
  const db = {}; let v = 0; const commits = [];
  const coll = c => (db[c] ||= new Map());
  for (const [c, docs] of Object.entries(seed)) for (const d of docs) coll(c).set(d.id, {fields: structuredClone(d.fields), v: ++v});
  const err = code => Object.assign(new Error(code), {code});
  const match = (f, where) => where.every(w => f[w.field] === w.value);
  return {db, commits, coll,
    query: async (c, {where = [], limit} = {}) => [...coll(c)].filter(([, d]) => match(d.fields, where)).slice(0, limit ?? Infinity)
      .map(([id, d]) => ({id, fields: structuredClone(d.fields), updateTime: 'v' + d.v})),
    count: async (c, {where = []} = {}) => [...coll(c).values()].filter(d => match(d.fields, where)).length,
    scan: async (c, {after, limit}) => [...coll(c)].sort(([a], [b]) => (a < b ? -1 : 1)).filter(([id]) => after === null || id > after)
      .slice(0, limit).map(([id, d]) => ({id, fields: structuredClone(d.fields)})),
    getRaw: async (c, ids) => ids.map(id => { const d = coll(c).get(id); return {id, fields: d ? structuredClone(d.fields) : null, updateTime: d ? 'v' + d.v : null}; }),
    commit: async writes => {
      for (const w of writes) {
        const d = coll(w.coll).get(w.id);
        if (w.type === 'create' && d) throw err('ALREADY_EXISTS');
        if (w.type === 'replace' && (!d || 'v' + d.v !== w.ifUpdateTime)) throw err(d ? 'FAILED_PRECONDITION' : 'NOT_FOUND');
      }
      for (const w of writes) {
        if (w.type === 'create') coll(w.coll).set(w.id, {fields: structuredClone(w.fields), v: ++v});
        else if (w.type === 'replace') {
          const f = {...coll(w.coll).get(w.id).fields, ...structuredClone(w.fields)};
          for (const k of w.remove) delete f[k];
          coll(w.coll).set(w.id, {fields: f, v: ++v});
        } else throw err('UNEXPECTED_' + w.type);
      }
      commits.push(writes.map(w => w.type + ':' + w.coll));
    }};
}
function fakeDrive() {
  const files = new Map(); let n = 0;
  return {files,
    backupList: async () => ({files: [...files.values()].map(({id, name, size}) => ({id, name, size})), nextPageToken: null}),
    backupPut: async (name, base64) => { const id = 'f' + (++n); files.set(id, {id, name, base64, size: Buffer.from(base64, 'base64').length}); return {id, name, size: files.get(id).size}; },
    backupTrash: async () => ({trashed: true}),
    backupRead: async id => { const f = files.get(id); if (!f) throw new Error('NOT_A_BACKUP_FILE'); return {id, name: f.name, size: f.size, base64: f.base64}; },
    mailOwner: async () => ({sent: true})};
}
const vehicle = (id, plate, extra = {}) => ({id, fields: {vehicle_id: id, plate_normalized: plate, province_code: '10', status: 'ACTIVE', _seq: 1, updated_at: new Date(NOW), ...extra}});
const child = (pk, id, vid) => ({id, fields: {[pk]: id, vehicle_id: vid, status: 'ACTIVE', _seq: 2}});
async function world() {
  const gw = fakeGateway({
    vc_vehicles: [vehicle('v1', 'กข1'), vehicle('v2', 'กข2')],
    vc_vehicle_contacts: [child('contact_id', 'c1', 'v1'), child('contact_id', 'c2', 'v2')],
    vc_qr_tokens: [{id: 'q1', fields: {qr_id: 'q1', vehicle_id: 'v1', token_digest: 'd1', status: 'ACTIVE', _seq: 3}}],
    vc_vehicle_photos: [child('photo_id', 'p1', 'v1'), child('photo_id', 'p2', 'v1')],
    vc_change_audit: [{id: 'a0', fields: {audit_id: 'a0', action: 'X', _seq: 1}}]});
  const store = createFirestoreStoreAsync({gateway: gw}), media = fakeDrive();
  const night = await runNightlyBackup({store, media, apply: true, nowMs: NOW, codec: BACKUP_CODEC});
  assert.equal(night.status, 'PASS');
  let k = 0;
  const ctx = {store, media, sha256: sha, dataOwnerUserId: 'owner-1', now: () => '2026-12-04T05:00:00.000Z', id: () => 'id' + String(++k).padStart(16, '0'),
    passwords: {verify: async (pw, hash) => pw === 'right' && hash === 'H'}};
  return {gw, store, media, ctx};
}
const lineOf = (gw, c, id) => encodeLine({id, fields: gw.coll(c).get(id).fields});
const auditRows = gw => [...gw.coll('vc_change_audit').values()].map(d => d.fields).filter(f => String(f.action).startsWith('BACKUP_RESTORE'));

test('RS-01 preview of a vehicle deleted since the night: it and its contacts / QR / photos come back as CREATE; nothing written', async () => {
  const w = await world();
  const before = {v1: lineOf(w.gw, 'vc_vehicles', 'v1'), p1: lineOf(w.gw, 'vc_vehicle_photos', 'p1')};
  for (const [c, id] of [['vc_vehicles', 'v1'], ['vc_vehicle_contacts', 'c1'], ['vc_qr_tokens', 'q1'], ['vc_vehicle_photos', 'p1']]) w.gw.coll(c).delete(id);
  const p = await backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v1']}, OWNER, w.ctx);
  assert.deepEqual(p.rows.map(r => [r.table, r.id, r.action]).sort(), [['vc_qr_tokens', 'q1', 'CREATE'], ['vc_vehicle_contacts', 'c1', 'CREATE'],
    ['vc_vehicle_photos', 'p1', 'CREATE'], ['vc_vehicle_photos', 'p2', 'SAME'], ['vc_vehicles', 'v1', 'CREATE']]);
  assert.deepEqual([p.writes, p.conflicts, typeof p.planDigest], [4, 0, 'string']);
  assert.ok(!JSON.stringify(p).includes('กข'), 'ids and counts only');
  assert.equal(w.gw.commits.length, 0, 'preview writes nothing');
  const r = await backupRestoreRows({date: DATE, table: 'vc_vehicles', ids: ['v1'], planDigest: p.planDigest, password: 'right'}, OWNER, w.ctx);
  assert.deepEqual([r.restored, r.created, r.replaced], [4, 4, 0]);
  assert.equal(w.gw.commits.length, 1, 'ONE atomic commit');
  assert.deepEqual([lineOf(w.gw, 'vc_vehicles', 'v1'), lineOf(w.gw, 'vc_vehicle_photos', 'p1')], [before.v1, before.p1], 'exactly the backed-up document (_seq kept)');
  assert.deepEqual(auditRows(w.gw).map(a => [a.action, a.entity_type, a.actor_id, a.correlation_id === r.auditId]).sort()[0], ['BACKUP_RESTORE_CREATE', 'vc_qr_tokens', 'owner-1', true]);
  assert.equal(auditRows(w.gw).length, 4);
  assert.equal((await backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx)).missingNow, 0);
});

test('RS-02 a changed row is put back exactly (a field added since is removed); rows added since are never deleted', async () => {
  const w = await world();
  const was = lineOf(w.gw, 'vc_vehicles', 'v2');
  Object.assign(w.gw.coll('vc_vehicles').get('v2').fields, {status: 'INACTIVE', note_added_later: 'x'});
  w.gw.coll('vc_vehicle_contacts').set('c9', {fields: {contact_id: 'c9', vehicle_id: 'v2'}, v: 999});
  const p = await backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v2']}, OWNER, w.ctx);
  assert.deepEqual(p.rows.filter(r => r.action !== 'SAME').map(r => [r.id, r.action]), [['v2', 'REPLACE']]);
  const r = await backupRestoreRows({date: DATE, table: 'vc_vehicles', ids: ['v2'], planDigest: p.planDigest, password: 'right'}, OWNER, w.ctx);
  assert.deepEqual([r.restored, r.replaced], [1, 1]);
  assert.equal(lineOf(w.gw, 'vc_vehicles', 'v2'), was);
  assert.ok(w.gw.coll('vc_vehicle_contacts').has('c9'), 'a restore never deletes');
  assert.equal(auditRows(w.gw)[0].action, 'BACKUP_RESTORE_REPLACE');
});

test('RS-03 the password and the plan are checked on the write: wrong password / changed row → nothing written', async () => {
  const w = await world();
  w.gw.coll('vc_vehicles').get('v2').fields.status = 'INACTIVE';
  const p = await backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v2']}, OWNER, w.ctx);
  const go = extra => backupRestoreRows({date: DATE, table: 'vc_vehicles', ids: ['v2'], planDigest: p.planDigest, password: 'right', ...extra}, OWNER, w.ctx);
  await assert.rejects(go({password: 'wrong'}), /INVALID_CREDENTIALS/);
  await assert.rejects(backupRestoreRows({date: DATE, table: 'vc_vehicles', ids: ['v2'], planDigest: p.planDigest, password: 'right'}, {userId: 'owner-1'}, w.ctx), /INVALID_CREDENTIALS/);
  const d = w.gw.coll('vc_vehicles').get('v2'); d.fields.model = 'changed after the preview'; d.v = 5000;
  await assert.rejects(go(), /RESTORE_PLAN_STALE/);
  assert.equal(w.gw.commits.length, 0);
  // the row changes between the plan and the commit: the precondition refuses the whole commit
  const p2 = await backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v2']}, OWNER, w.ctx);
  const commit = w.gw.commit;
  w.gw.commit = async writes => { w.gw.coll('vc_vehicles').get('v2').v = 7000; return commit(writes); };
  await assert.rejects(go({planDigest: p2.planDigest}), /RESTORE_PLAN_STALE/);
  assert.equal(auditRows(w.gw).length, 0, 'no audit row without the restore');
});

test('RS-04 nothing to do → no write; another ACTIVE vehicle with the same plate now → conflict, refused', async () => {
  const w = await world();
  const same = await backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v2']}, OWNER, w.ctx);
  assert.equal(same.writes, 0);
  const r = await backupRestoreRows({date: DATE, table: 'vc_vehicles', ids: ['v2'], planDigest: same.planDigest, password: 'right'}, OWNER, w.ctx);
  assert.deepEqual([r.restored, w.gw.commits.length], [0, 0]);
  w.gw.coll('vc_vehicles').delete('v1');
  w.gw.coll('vc_vehicles').set('v7', {fields: vehicle('v7', 'กข1').fields, v: 900}); // re-registered under a new id
  const p = await backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v1']}, OWNER, w.ctx);
  assert.deepEqual([p.rows.find(x => x.id === 'v1').conflict, p.conflicts], [true, 1]);
  await assert.rejects(backupRestoreRows({date: DATE, table: 'vc_vehicles', ids: ['v1'], planDigest: p.planDigest, password: 'right'}, OWNER, w.ctx), /RESTORE_CONFLICT/);
  assert.equal(w.gw.commits.length, 0);
});

test('RS-05 refused before any write: not the owner, a history table, bad ids, a row not in the set, a damaged or incomplete set', async () => {
  const w = await world();
  const pv = (p, a = OWNER) => backupRestorePreview({date: DATE, table: 'vc_vehicles', ids: ['v1'], ...p}, a, w.ctx);
  await assert.rejects(pv({}, {userId: 'x'}), /FORBIDDEN/);
  for (const table of ['vc_change_audit', 'vc_operation_journal', 'vc_security_events', 'vc_sessions']) await assert.rejects(pv({table}), /INVALID_REQUEST/);
  for (const ids of [[], ['v1', 'v1'], Array.from({length: 21}, (_, i) => 'v' + i), [5], 'v1']) await assert.rejects(pv({ids}), /INVALID_REQUEST/);
  await assert.rejects(pv({ids: ['nope']}), /ROW_NOT_IN_BACKUP/);
  await assert.rejects(pv({date: '20261101'}), /BACKUP_SET_INCOMPLETE/);
  const part = [...w.media.files.values()].find(f => f.name.includes('vc_vehicle_photos'));
  part.base64 = Buffer.from(Buffer.from(part.base64, 'base64').toString() + '\n').toString('base64');
  await assert.rejects(pv({}), /BACKUP_SET_NOT_VERIFIED/, 'a damaged LINKED table refuses the vehicle too');
  assert.ok(RESTORE_TABLES.includes('vc_vehicles') && !RESTORE_TABLES.includes('vc_change_audit'));
  assert.equal(w.gw.commits.length, 0);
});

test('RS-06 wiring: data-owner, core-only, the write reads the live password hash; every backup / restore code reaches the web app', () => {
  for (const op of ['system.backup.restorePreview', 'system.backup.restoreRows']) {
    assert.equal(typeof USE_CASES[op], 'function'); assert.equal(OPERATION_PERMISSIONS[op], 'system.settings.manage');
    assert.ok(CORE_ONLY_OPERATIONS.includes(op));
  }
  assert.ok(AUTH_OPTIONS.fresh.includes('system.backup.restoreRows'));
  // PR 3 had none of these: the card showed "OPERATION_FAILED" instead of e.g. "not in this set"
  for (const code of ['BACKUP_NOT_CONFIGURED', 'BACKUP_SET_INCOMPLETE', 'BACKUP_MANIFEST_INVALID', 'BACKUP_TABLE_NOT_IN_SET', 'BACKUP_TABLE_TOO_LARGE',
    'BACKUP_SET_NOT_VERIFIED', 'ROW_NOT_IN_BACKUP', 'RESTORE_PLAN_STALE', 'RESTORE_CONFLICT', 'RESTORE_TOO_LARGE'])
    assert.equal(publicErrorCode(new Error(code)), code);
  validateOperationPayload('system.backup.restorePreview', {date: DATE, table: 'vc_vehicles', ids: ['v1']});
  validateOperationPayload('system.backup.restoreRows', {date: DATE, table: 'vc_vehicles', ids: ['v1'], planDigest: 'd', password: 'p'});
  assert.throws(() => validateOperationPayload('system.backup.restoreRows', {date: DATE, table: 'vc_vehicles', ids: ['v1'], planDigest: 'd'}), /INVALID_REQUEST/);
  assert.throws(() => validateOperationPayload('system.backup.restorePreview', {date: DATE, table: 'vc_vehicles', ids: ['v1'], extra: 1}), /INVALID_REQUEST/);
});
