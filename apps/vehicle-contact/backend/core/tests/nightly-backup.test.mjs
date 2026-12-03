// VC-ADR-078 PR 2 (brief v2: docs/briefs/BRIEF_FREE_BACKUP_20261203.md): the nightly backup step — plain-text .jsonl parts in
// the owner's private Drive folder, the manifest last, 14 complete sets kept, a read cap, and no permanent vehicle delete on
// a night whose backup failed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DATABASE_SCHEMA} from '../src/lib/domain/ports/SchemaRepository.js';
import {BACKUP_TABLES, BACKUP_EXCLUDED, BACKUP_FORMAT, encodeLine, decodeLine, filesToTrash, backupDate, manifestName}
  from '../src/lib/domain/policies/BackupPolicy.js';
import {runNightlyBackup} from '../src/use-cases/nightly-backup.mjs';
import {BACKUP_CODEC, runApprovedVehicleDeletes} from '../src/facade/jobs.mjs';
import {createFirestoreStoreAsync} from '../src/adapters/firestore/store.mjs';

const NOW = Date.parse('2026-12-03T20:30:00.000Z'); // 03:30 on 4 Dec in Bangkok
const DATE = '20261204';
const sha = t => createHash('sha256').update(t, 'utf8').digest('hex');

// tables: {name: [{id, fields}]}; the store counts and scans them in id order
function fakeStore(tables = {}) {
  const reads = {count: 0, scanned: 0};
  const docs = n => [...(tables[n] || [])].sort((a, b) => (a.id < b.id ? -1 : 1));
  return {reads, count: async n => { reads.count++; return docs(n).length; },
    scanRaw: async (n, {after, limit}) => { const page = docs(n).filter(d => after === null || d.id > after).slice(0, limit); reads.scanned += page.length; return structuredClone(page); }};
}
function fakeMedia({files = [], failPutAt = Infinity, listFails = null} = {}) {
  const drive = new Map(files.map(f => [f.id, {...f}])), calls = [], mails = [];
  let n = 0;
  return {drive, calls, mails,
    backupList: async () => { calls.push('backupList'); if (listFails) throw new Error(listFails);
      return {files: [...drive.values()].filter(f => !f.trashed).map(({id, name}) => ({id, name})), nextPageToken: null}; },
    backupPut: async (name, base64) => {
      calls.push('backupPut'); if (++n >= failPutAt) throw new Error('BRIDGE_DRIVE_FAILED');
      const text = Buffer.from(base64, 'base64').toString('utf8'), id = 'n' + n;
      drive.set(id, {id, name, text}); return {id, name, size: Buffer.byteLength(text), replaced: 0};
    },
    backupTrash: async id => { calls.push('backupTrash'); drive.get(id).trashed = true; return {trashed: true}; },
    mailOwner: async (subject, body) => { calls.push('mailOwner'); mails.push({subject, body}); return {sent: true}; }};
}
const run = (store, media, extra = {}) => runNightlyBackup({store, media, apply: true, nowMs: NOW, codec: BACKUP_CODEC, backendVersion: '0.9.111', ...extra});
const written = media => [...media.drive.values()].filter(f => f.text !== undefined && !f.trashed);

test('BK-03 the backed-up tables = every schema table minus the 4 transient ones; the date is the Bangkok date', () => {
  assert.deepEqual([...BACKUP_EXCLUDED], ['vc_idempotency', 'vc_photo_staging', 'vc_rate_limits', 'vc_sessions']);
  assert.deepEqual([...BACKUP_TABLES], Object.keys(DATABASE_SCHEMA.tables).filter(t => !BACKUP_EXCLUDED.includes(t)).sort());
  assert.equal(BACKUP_TABLES.length, Object.keys(DATABASE_SCHEMA.tables).length - 4);
  assert.ok(BACKUP_TABLES.includes('vc_vehicles') && BACKUP_TABLES.includes('vc_users') && !BACKUP_TABLES.includes('vc_sessions'));
  assert.equal(backupDate(NOW), DATE);
  assert.equal(backupDate(Date.parse('2026-12-03T16:59:59Z')), '20261203');
});

test('BK-04 a JSONL line keeps every value: Thai text, nested maps/arrays, timestamps, numbers, null', () => {
  const fields = {plate: 'กข 1234', phone: '0812345678', n: 3, f: 1.5, ok: true, none: null, _seq: 1764800000000123,
    at: new Date('2026-12-03T01:02:03.456Z'), photos: [{slot: 'front', meta: {w: 800}}], note: 'บรรทัด 1\nมี | และ "quote"'};
  const line = encodeLine({id: 'v1', fields});
  assert.ok(!line.includes('\n'), 'one row = one line');
  assert.ok(line.includes('กข 1234'), 'Thai text stays readable');
  assert.deepEqual(decodeLine(line), {id: 'v1', fields});
  assert.ok(decodeLine(line).fields.at instanceof Date);
});

test('BK-09 a value JSON cannot hold refuses the set (BACKUP_UNENCODABLE); a bad line is refused when read back', () => {
  for (const bad of [{x: Buffer.from('a')}, {x: NaN}, {x: undefined}, {x: {$date: 'looks like a date'}}, {x: new Date('nope')}])
    assert.throws(() => encodeLine({id: 'a', fields: bad}), /BACKUP_UNENCODABLE/);
  for (const bad of ['{', '[]', '{"id":"","data":{}}', '{"id":"a"}', '{"id":"a","data":{"t":{"$date":"x"}}}'])
    assert.throws(() => decodeLine(bad), /BACKUP_BAD_LINE/);
});

test('BK-04b a night: one .jsonl per table part, the manifest last with rows + sha256 of each file; read back = the rows', async () => {
  const vehicles = Array.from({length: 1203}, (_, i) => ({id: 'v' + String(i).padStart(5, '0'), fields: {plate: 'กข ' + i, at: new Date(NOW)}}));
  const store = fakeStore({vc_vehicles: vehicles, vc_users: [{id: 'u1', fields: {username: 'a', password_hash: 'h'}}], vc_sessions: [{id: 's', fields: {}}]});
  const media = fakeMedia();
  const r = await run(store, media);
  assert.equal(r.status, 'PASS'); assert.equal(r.complete, true); assert.equal(r.rows, 1204); assert.equal(r.files, 3);
  const files = written(media);
  assert.deepEqual(files.map(f => f.name), [`p6vc-${DATE}-vc_users-01.jsonl`, `p6vc-${DATE}-vc_vehicles-01.jsonl`, manifestName(DATE)]);
  const manifest = JSON.parse(files.at(-1).text);
  assert.equal(manifest.format, BACKUP_FORMAT); assert.equal(manifest.backendVersion, '0.9.111'); assert.ok(manifest.finishedAt);
  assert.deepEqual(manifest.excluded, [...BACKUP_EXCLUDED]);
  assert.deepEqual(Object.keys(manifest.tables), [...BACKUP_TABLES], 'every table listed, empty ones with 0 rows and no file');
  assert.deepEqual(manifest.tables.vc_bogus, undefined);
  assert.deepEqual(manifest.tables.vc_campaigns, {rows: 0, files: []});
  const part = files[1], entry = manifest.tables.vc_vehicles;
  assert.deepEqual(entry.files, [{name: part.name, bytes: Buffer.byteLength(part.text), sha256: sha(part.text), rows: 1203}]);
  const back = part.text.trimEnd().split('\n').map(decodeLine);
  assert.deepEqual(back, vehicles, 'every row back, in id order (3 pages of 500)');
  assert.ok(!files.some(f => f.name.includes('vc_sessions')), 'sessions never backed up');
});

test('BK-04c a table larger than a part is split into -01, -02 … each under the size limit', async () => {
  const rows = Array.from({length: 40}, (_, i) => ({id: 'c' + String(i).padStart(3, '0'), fields: {note: 'x'.repeat(100)}}));
  const media = fakeMedia();
  const r = await run(fakeStore({vc_campaigns: rows}), media, {partBytes: 1000});
  assert.equal(r.status, 'PASS');
  const manifest = JSON.parse(written(media).at(-1).text), parts = manifest.tables.vc_campaigns.files;
  assert.ok(parts.length >= 5); assert.ok(parts.every(p => p.bytes <= 1000));
  assert.equal(parts.reduce((s, p) => s + p.rows, 0), 40);
  assert.deepEqual(parts.map(p => p.name.slice(-9)), parts.map((_, i) => '-' + String(i + 1).padStart(2, '0') + '.jsonl'));
});

test('BK-05 keep the 14 newest COMPLETE sets; an incomplete set does not count; fewer than 14 → nothing goes', () => {
  const set = (d, complete = true) => [{id: d + 'a', name: `p6vc-${d}-vc_users-01.jsonl`}, ...(complete ? [{id: d + 'm', name: manifestName(d)}] : [])];
  const days = Array.from({length: 16}, (_, i) => String(20261101 + i));
  const files = [...days.flatMap(d => set(d)), ...set('20261031', false), {id: 'own', name: 'notes.txt'}];
  assert.deepEqual(filesToTrash(files).map(f => f.id).sort(), ['20261031a', '20261101a', '20261101m', '20261102a', '20261102m']);
  assert.deepEqual(filesToTrash(files.filter(f => f.id < '20261114')), [], '13 complete sets: keep all');
  const withHole = [...days.slice(0, 15).flatMap(d => set(d)), ...set('20261116', false)];
  assert.deepEqual(filesToTrash(withHole).map(f => f.id).sort(), ['20261101a', '20261101m'], 'the incomplete newest set is kept and not counted');
});

test('BK-05b after tonight\'s set the oldest complete set goes to the Drive trash (not a permanent delete)', async () => {
  const old = Array.from({length: 14}, (_, i) => String(20261120 + i)).flatMap(d => [{id: d + 'a', name: `p6vc-${d}-vc_users-01.jsonl`}, {id: d + 'm', name: manifestName(d)}]);
  const media = fakeMedia({files: old});
  const r = await run(fakeStore({vc_users: [{id: 'u', fields: {}}]}), media);
  assert.equal(r.status, 'PASS'); assert.equal(r.trashed, 2);
  assert.deepEqual([...media.drive.values()].filter(f => f.trashed).map(f => f.id).sort(), ['20261120a', '20261120m']);
});

test('BK-06 over the read cap: nothing read, nothing written, the owner is mailed, PARTIAL', async () => {
  const store = fakeStore({vc_users: [{id: 'a', fields: {}}, {id: 'b', fields: {}}, {id: 'c', fields: {}}]});
  const media = fakeMedia();
  const r = await run(store, media, {readCap: 2});
  assert.deepEqual([r.status, r.code, r.complete, r.mailed], ['PARTIAL', 'BACKUP_READ_CAP', false, true]);
  assert.equal(store.reads.scanned, 0); assert.deepEqual(media.calls, ['mailOwner']);
  assert.ok(!/"a"|password/.test(media.mails[0].body), 'the mail carries counts and a code only');
});

test('BK-07 a put fails half way: no manifest, PARTIAL + mail; folder missing fails before any row is read', async () => {
  const media = fakeMedia({failPutAt: 2});
  const r = await run(fakeStore({vc_users: [{id: 'u', fields: {}}], vc_vehicles: [{id: 'v', fields: {}}]}), media);
  assert.deepEqual([r.status, r.code, r.complete, r.mailed], ['PARTIAL', 'BRIDGE_DRIVE_FAILED', false, true]);
  assert.ok(!written(media).some(f => f.name === manifestName(DATE)));
  const store = fakeStore({vc_users: [{id: 'u', fields: {}}]}), noFolder = fakeMedia({listFails: 'BACKUP_NOT_CONFIGURED'});
  const r2 = await run(store, noFolder);
  assert.deepEqual([r2.code, r2.complete], ['BACKUP_NOT_CONFIGURED', false]); assert.equal(store.reads.scanned, 0);
});

test('BK-07b no permanent vehicle delete on a night whose backup failed (counted only)', async () => {
  const at = '2026-12-01T00:00:00.000Z';
  const store = {readMany: async () => [{key: 'data_lifecycle', value: JSON.stringify({pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: true})},
    [{job_id: 'j1', status: 'DELETION_APPROVED', approved_by: 'u', due_at: at}]]};
  const r = await runApprovedVehicleDeletes({store, media: {}, apply: true, nowMs: NOW, id: () => 'x', backupOk: false});
  assert.deepEqual([r.status, r.enabled, r.mode, r.deleted, r.executable], ['PASS', true, 'SKIPPED_NO_BACKUP', 0, 1]);
});

test('BK-08 dry run: counts only — no document read, nothing written, no mail', async () => {
  const store = fakeStore({vc_users: [{id: 'u', fields: {}}]}), media = fakeMedia();
  const r = await runNightlyBackup({store, media, apply: false, nowMs: NOW, codec: BACKUP_CODEC});
  assert.deepEqual([r.status, r.mode, r.rows, r.files], ['PASS', 'COUNT_ONLY', 1, 0]);
  assert.equal(store.reads.scanned, 0); assert.deepEqual(media.calls, []);
});

test('BK-10 store.scanRaw: raw pages in id order through the gateway; refused for an unknown table, bad limit or cursor', async () => {
  const seen = [];
  const gateway = {scan: async (coll, opts) => { seen.push([coll, opts]); return [{id: 'a', fields: {_seq: 1, expire_at: new Date(NOW)}}]; }};
  const store = createFirestoreStoreAsync({gateway});
  assert.deepEqual(await store.scanRaw('vc_users', {after: null, limit: 500}), [{id: 'a', fields: {_seq: 1, expire_at: new Date(NOW)}}], 'internal fields kept');
  assert.deepEqual(seen, [['vc_users', {after: null, limit: 500}]]);
  await assert.rejects(store.scanRaw('vc_nope'), /UNKNOWN_TABLE/);
  await assert.rejects(store.scanRaw('vc_users', {limit: 5000}), /INVALID_LIMIT/);
  await assert.rejects(store.scanRaw('vc_users', {after: ''}), /INVALID_CURSOR/);
  await assert.rejects(createFirestoreStoreAsync({gateway: {}}).scanRaw('vc_users'), /SCAN_NOT_SUPPORTED/);
});
