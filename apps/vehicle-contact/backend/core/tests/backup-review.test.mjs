// VC-ADR-078 PR 3 (UC-ADMIN-08): the data owner reviews the nightly backup sets — read only. A set written by the real
// nightly step is listed, checked file by file against its manifest and compared row by row with the table now.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runNightlyBackup} from '../src/use-cases/nightly-backup.mjs';
import {backupList, backupCompare} from '../src/use-cases/backup-review.mjs';
import {BACKUP_CODEC} from '../src/facade/jobs.mjs';
import {summarizeSets, textFromBase64, manifestName} from '../src/lib/domain/policies/BackupPolicy.js';
import {USE_CASES} from '../src/facade/operations.mjs';
import {OPERATION_PERMISSIONS, CORE_ONLY_OPERATIONS} from '../src/lib/api/controllers/OperationController.js';

const NOW = Date.parse('2026-12-03T20:30:00.000Z'), DATE = '20261204';
const OWNER = {userId: 'owner-1', roles: ['SYSTEM_ADMIN']}, ctxBase = {dataOwnerUserId: 'owner-1', sha256: t => createHash('sha256').update(String(t), 'utf8').digest('hex')};

function world(tables) {
  const db = structuredClone(tables), drive = new Map(), writes = [];
  let n = 0;
  const docs = t => [...(db[t] || [])].sort((a, b) => (a.id < b.id ? -1 : 1));
  const store = {count: async t => docs(t).length,
    scanRaw: async (t, {after, limit}) => structuredClone(docs(t).filter(d => after === null || d.id > after).slice(0, limit)),
    insert: async () => { writes.push('insert'); }, update: async () => { writes.push('update'); }, remove: async () => { writes.push('remove'); }};
  const media = {
    backupList: async () => ({files: [...drive.values()].map(({id, name, size}) => ({id, name, size})), nextPageToken: null}),
    backupPut: async (name, base64) => { const id = 'f' + (++n); drive.set(id, {id, name, base64, size: Buffer.from(base64, 'base64').length}); return {id, name, size: drive.get(id).size}; },
    backupTrash: async id => { drive.delete(id); return {trashed: true}; },
    backupRead: async id => { const f = drive.get(id); if (!f) throw new Error('NOT_A_BACKUP_FILE'); return {id, name: f.name, size: f.size, base64: f.base64}; },
    mailOwner: async () => ({sent: true})};
  return {db, drive, store, media, writes, ctx: {...ctxBase, store, media}};
}
const vehicles = () => Array.from({length: 600}, (_, i) => ({id: 'v' + String(i).padStart(4, '0'), fields: {plate: 'กข ' + i, at: new Date(NOW), _seq: i}}));
async function nightly(w) {
  const r = await runNightlyBackup({store: w.store, media: w.media, apply: true, nowMs: NOW, codec: BACKUP_CODEC});
  assert.equal(r.status, 'PASS');
}

test('BR-01 list: one row per night, newest first, complete only with a manifest; data owner only', async () => {
  const w = world({vc_vehicles: vehicles(), vc_users: [{id: 'u1', fields: {username: 'a'}}]});
  await nightly(w);
  w.drive.set('half', {id: 'half', name: 'p6vc-20261205-vc_users-01.jsonl', base64: 'eA==', size: 1});
  const r = await backupList({}, OWNER, w.ctx);
  assert.deepEqual(r.sets.map(s => [s.date, s.complete, s.files]), [['20261205', false, 1], [DATE, true, 3]]);
  assert.ok(r.sets[1].bytes > 0); assert.equal(r.keep, 14); assert.ok(r.tables.includes('vc_vehicles') && !r.tables.includes('vc_sessions'));
  await assert.rejects(backupList({}, {userId: 'someone-else'}, w.ctx), /FORBIDDEN/);
  // VC-ADR-079: the SYSTEM_ADMIN role, not the data owner setting: another admin passes, the data owner without the role does not
  assert.equal((await backupList({}, {userId: 'admin-2', roles: ['SYSTEM_ADMIN']}, {...w.ctx, dataOwnerUserId: ''})).sets.length, 2);
  await assert.rejects(backupList({}, {userId: 'owner-1', roles: ['REGISTRATION_ADMIN', 'STAFF']}, w.ctx), /FORBIDDEN/);
  await assert.rejects(backupList({}, OWNER, {...w.ctx, media: null}), /BACKUP_NOT_CONFIGURED/);
});

test('BR-02 summarizeSets ignores foreign files; textFromBase64 keeps Thai text', () => {
  assert.deepEqual(summarizeSets([{name: 'notes.txt', size: 3}, {name: manifestName('20261201'), size: 2}]), [{date: '20261201', pre: false, complete: true, files: 1, bytes: 2}]);
  assert.equal(textFromBase64(Buffer.from('กข 1234\n', 'utf8').toString('base64')), 'กข 1234\n');
});

test('BR-03 compare right after the backup: verified, every row the same, nothing written', async () => {
  const w = world({vc_vehicles: vehicles()});
  await nightly(w);
  const r = await backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx);
  assert.deepEqual([r.verified, r.problems, r.backupRows, r.manifestRows, r.currentRows, r.same, r.changed, r.missingNow, r.newSince],
    [true, [], 600, 600, 600, 600, 0, 0, 0]);
  assert.deepEqual(w.writes, [], 'read only');
  const empty = await backupCompare({date: DATE, table: 'vc_campaigns'}, OWNER, w.ctx);
  assert.deepEqual([empty.verified, empty.backupRows, empty.currentRows], [true, 0, 0]);
});

test('BR-04 compare after changes: changed / missing now / new since with ids only (no row content)', async () => {
  const w = world({vc_vehicles: vehicles()});
  await nightly(w);
  w.db.vc_vehicles = w.db.vc_vehicles.filter(d => d.id !== 'v0003');
  w.db.vc_vehicles.find(d => d.id === 'v0007').fields.plate = 'ขค 9';
  w.db.vc_vehicles.push({id: 'v9999', fields: {plate: 'new'}});
  const r = await backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx);
  assert.deepEqual([r.verified, r.same, r.changed, r.missingNow, r.newSince, r.currentRows], [true, 598, 1, 1, 1, 600]);
  assert.deepEqual(r.samples, {changed: ['v0007'], missingNow: ['v0003'], newSince: ['v9999']});
  assert.ok(!JSON.stringify(r).includes('กข'), 'no row content in the answer');
});

test('BR-05 a damaged file is reported, never accepted: checksum, missing part; an incomplete set is refused', async () => {
  const w = world({vc_vehicles: vehicles(), vc_users: [{id: 'u1', fields: {}}]});
  await nightly(w);
  const part = [...w.drive.values()].find(f => f.name.includes('vc_vehicles-01'));
  part.base64 = Buffer.from(Buffer.from(part.base64, 'base64').toString('utf8').replace('กข 5', 'กข X')).toString('base64');
  const bad = await backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx);
  assert.deepEqual([bad.verified, bad.problems], [false, [{file: part.name, code: 'CHECKSUM_MISMATCH'}]]);
  w.drive.delete([...w.drive.values()].find(f => f.name.includes('vc_users-01')).id);
  const gone = await backupCompare({date: DATE, table: 'vc_users'}, OWNER, w.ctx);
  assert.deepEqual([gone.verified, gone.problems[0].code, gone.missingNow], [false, 'FILE_MISSING', 0]);
  w.drive.delete([...w.drive.values()].find(f => f.name === manifestName(DATE)).id);
  await assert.rejects(backupCompare({date: DATE, table: 'vc_users'}, OWNER, w.ctx), /BACKUP_SET_INCOMPLETE/);
});

test('BR-06 bad input refused before any read; the ops are wired as data-owner, core-only, bridge operations', async () => {
  const w = world({});
  for (const p of [{date: '2026-12-04', table: 'vc_users'}, {date: DATE, table: 'vc_sessions'}, {date: DATE, table: 'vc_nope'}])
    await assert.rejects(backupCompare(p, OWNER, w.ctx), /INVALID_REQUEST/);
  await assert.rejects(backupCompare({date: DATE, table: 'vc_users'}, {userId: 'x'}, w.ctx), /FORBIDDEN/);
  for (const op of ['system.backup.list', 'system.backup.compare']) {
    assert.equal(typeof USE_CASES[op], 'function'); assert.equal(OPERATION_PERMISSIONS[op], 'system.settings.manage');
    assert.ok(CORE_ONLY_OPERATIONS.includes(op));
  }
});
