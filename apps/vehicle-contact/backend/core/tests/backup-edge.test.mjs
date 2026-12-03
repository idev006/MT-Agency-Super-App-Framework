// Backup test report 2026-12-03 (docs/BACKUP_B2_DRILL_TEST_REPORT_20261203.md): the gaps the QA review found — G1 a table
// the set never had, G2 a same-day re-run must keep the good set, G4 the untested branches of the nightly step and review.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runNightlyBackup} from '../src/use-cases/nightly-backup.mjs';
import {backupCompare} from '../src/use-cases/backup-review.mjs';
import {BACKUP_CODEC} from '../src/facade/jobs.mjs';
import {manifestName, partName, encodeLine} from '../src/lib/domain/policies/BackupPolicy.js';

const NOW = Date.parse('2026-12-03T20:30:00.000Z'), DATE = '20261204';
const OWNER = {userId: 'owner-1', roles: ['SYSTEM_ADMIN']};
const sha = t => createHash('sha256').update(String(t), 'utf8').digest('hex');

// a small world: Firestore tables {name: [{id, fields}]} + a Drive folder; options inject failures and paging
function world(tables, {failPut = null, trashFails = false, mailFails = false, pageSize = Infinity, scanExtra = 0} = {}) {
  const db = structuredClone(tables), drive = new Map(), calls = [], mails = [];
  let n = 0;
  const docs = t => [...(db[t] || [])].sort((a, b) => (a.id < b.id ? -1 : 1));
  const store = {count: async t => docs(t).length,
    scanRaw: async (t, {after, limit}) => {
      const all = docs(t);
      if (scanExtra && t === 'vc_vehicles') for (let i = 0; i < scanExtra; i++) all.push({id: 'zz' + i, fields: {}}); // rows added since the count
      return structuredClone(all.filter(d => after === null || d.id > after).slice(0, limit));
    }};
  const live = () => [...drive.values()].filter(f => !f.trashed);
  const media = {drive, calls, mails,
    backupList: async (token) => {
      calls.push('backupList');
      const all = live().map(({id, name, size}) => ({id, name, size})), from = token ? Number(token) : 0;
      const next = from + pageSize < all.length ? String(from + pageSize) : null;
      return {files: all.slice(from, from + pageSize), nextPageToken: next};
    },
    backupPut: async (name, base64) => {
      calls.push('backupPut');
      if (failPut && failPut(name)) throw new Error('BRIDGE_DRIVE_FAILED');
      for (const f of live()) if (f.name === name) f.trashed = true; // the bridge replaces a same-name file
      const id = 'f' + (++n), size = Buffer.from(base64, 'base64').length;
      drive.set(id, {id, name, base64, size}); return {id, name, size};
    },
    backupTrash: async id => { calls.push('backupTrash'); if (trashFails) throw new Error('BRIDGE_DRIVE_FAILED'); drive.get(id).trashed = true; return {trashed: true}; },
    backupRead: async id => { const f = drive.get(id); if (!f || f.trashed) throw new Error('NOT_A_BACKUP_FILE'); return {id, name: f.name, size: f.size, base64: f.base64}; },
    mailOwner: async (subject, body) => { calls.push('mailOwner'); if (mailFails) throw new Error('MAIL_FAILED'); mails.push({subject, body}); return {sent: true}; }};
  return {db, drive, media, store, calls, mails, live, ctx: {dataOwnerUserId: 'owner-1', sha256: sha, store, media}};
}
const rows = (k, prefix = 'v') => Array.from({length: k}, (_, i) => ({id: prefix + String(i).padStart(4, '0'), fields: {plate: 'กข ' + i, at: new Date(NOW)}}));
const nightly = (w, extra = {}) => runNightlyBackup({store: w.store, media: w.media, apply: true, nowMs: NOW, codec: BACKUP_CODEC, ...extra});
const fileOf = (w, name) => w.live().find(f => f.name === name);
const setText = (w, name, text) => { const f = fileOf(w, name); f.base64 = Buffer.from(text, 'utf8').toString('base64'); f.size = Buffer.byteLength(text); };
const textOf = (w, name) => Buffer.from(fileOf(w, name).base64, 'base64').toString('utf8');
const editManifest = (w, edit) => { const m = JSON.parse(textOf(w, manifestName(DATE))); edit(m); setText(w, manifestName(DATE), JSON.stringify(m)); };

test('BK-12 G2: a re-run on a night whose set is complete keeps that set as it is — nothing written or trashed', async () => {
  const w = world({vc_vehicles: rows(5)});
  assert.equal((await nightly(w)).status, 'PASS');
  const before = w.live().map(f => f.id).sort();
  w.calls.length = 0;
  w.db.vc_vehicles.push({id: 'v9999', fields: {}});
  const again = await nightly(w);
  assert.deepEqual([again.status, again.complete, again.existing, again.files], ['PASS', true, true, 0]);
  assert.deepEqual(w.calls, ['backupList'], 'only the folder is listed');
  assert.deepEqual(w.live().map(f => f.id).sort(), before);
  assert.equal((await backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx)).verified, true, 'the set still checks out');
});

test('BK-12b a re-run after a night that did NOT finish writes the set again (no manifest = not kept)', async () => {
  let failing = true;
  const w = world({vc_vehicles: rows(5)}, {failPut: name => failing && name === manifestName(DATE)});
  const first = await nightly(w);
  assert.deepEqual([first.status, first.complete, first.code], ['PARTIAL', false, 'BRIDGE_DRIVE_FAILED']);
  failing = false;
  const again = await nightly(w);
  assert.deepEqual([again.status, again.complete, again.existing], ['PASS', true, false]);
  assert.equal(w.live().filter(f => f.name === partName(DATE, 'vc_vehicles', 1)).length, 1, 'one copy of each part');
});

test('BK-07c the manifest put fails: the set stays incomplete, nothing old is trashed, the owner is mailed', async () => {
  const w = world({vc_vehicles: rows(3)}, {failPut: name => name === manifestName(DATE)});
  w.drive.set('old', {id: 'old', name: manifestName('20261101'), base64: 'e30=', size: 2});
  const r = await nightly(w, {keep: 0});
  assert.deepEqual([r.status, r.complete, r.code, r.mailed], ['PARTIAL', false, 'BRIDGE_DRIVE_FAILED', true]);
  assert.ok(!w.calls.includes('backupTrash'));
  assert.ok(!fileOf(w, manifestName(DATE)));
});

test('BK-05c the folder list is read page by page: an old set on page 2 is still trashed, no endless loop', async () => {
  const w = world({vc_users: rows(1, 'u')}, {pageSize: 2});
  for (const d of ['20261101', '20261102', '20261103'])
    for (const s of ['-vc_users-01.jsonl', '-manifest.json']) { const name = 'p6vc-' + d + s; w.drive.set(name, {id: name, name, base64: 'e30=', size: 2}); }
  const r = await nightly(w, {keep: 2});
  assert.deepEqual([r.status, r.trashed], ['PASS', 4], 'the two oldest sets (2 files each) go');
  assert.deepEqual(w.live().map(f => f.name).filter(x => x.endsWith('manifest.json')).sort(), [manifestName('20261103'), manifestName(DATE)]);
});

test('BK-05d a trash that fails: the set is still complete (deletes may run), the report says PARTIAL', async () => {
  const w = world({vc_users: rows(1, 'u')}, {trashFails: true});
  w.drive.set('old', {id: 'old', name: manifestName('20261101'), base64: 'e30=', size: 2});
  const r = await nightly(w, {keep: 1});
  assert.deepEqual([r.status, r.complete, r.trashFailed, r.trashed], ['PARTIAL', true, 1, 0]);
});

test('BK-04e a part is split at its byte size exactly (Thai text counts 3 bytes per letter)', async () => {
  const doc = {id: 'a', fields: {t: 'ก'.repeat(10)}}, n = Buffer.byteLength(encodeLine(doc)) + 1;
  const docs = ['a', 'b', 'c'].map(id => ({id, fields: doc.fields}));
  for (const [partBytes, parts] of [[3 * n, 1], [3 * n - 1, 2], [n, 3]]) {
    const w = world({vc_users: docs});
    const r = await nightly(w, {partBytes});
    assert.equal(r.status, 'PASS');
    const m = JSON.parse(textOf(w, manifestName(DATE)));
    assert.equal(m.tables.vc_users.files.length, parts, 'partBytes ' + partBytes);
    assert.ok(m.tables.vc_users.files.every(p => p.bytes <= partBytes));
  }
});

test('BK-06b rows added between the count and the read: over the cap → PARTIAL, no manifest', async () => {
  const w = world({vc_vehicles: rows(5)}, {scanExtra: 3});
  const r = await nightly(w, {readCap: 6});
  assert.deepEqual([r.status, r.code, r.complete], ['PARTIAL', 'BACKUP_READ_CAP', false]);
  assert.ok(!fileOf(w, manifestName(DATE)));
});

test('BK-13 the mail fails: still PARTIAL, no throw; an internal message never reaches the report or the mail', async () => {
  const quiet = world({vc_users: rows(1, 'u')}, {mailFails: true});
  quiet.store.count = async () => { throw new Error('MAIL_TEST_CODE'); };
  const r = await nightly(quiet);
  assert.deepEqual([r.status, r.mailed, r.code], ['PARTIAL', false, 'MAIL_TEST_CODE']);
  const w = world({vc_users: rows(1, 'u')});
  w.store.count = async () => { throw new Error('boom at vc_users/secret-id-123'); };
  const r2 = await nightly(w);
  assert.equal(r2.code, 'BACKUP_FAILED');
  assert.ok(!JSON.stringify(r2).includes('secret-id') && !JSON.stringify(w.mails).includes('secret-id'));
});

test('BR-07 every damaged-file branch gives its own code; a part not named in the manifest is ignored', async () => {
  const part = partName(DATE, 'vc_vehicles', 1);
  const fresh = async () => { const w = world({vc_vehicles: rows(4)}); await nightly(w); return w; };
  const check = async w => { const r = await backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx); return [r.verified, r.problems.map(p => p.code)]; };
  let w = await fresh();
  editManifest(w, m => { m.tables.vc_vehicles.files[0].rows += 1; });
  assert.deepEqual(await check(w), [false, ['ROW_COUNT_MISMATCH']]);
  w = await fresh();
  const broken = textOf(w, part).replace(/\n$/, '') + '\n{bad\n';
  setText(w, part, broken);
  editManifest(w, m => { Object.assign(m.tables.vc_vehicles.files[0], {sha256: sha(broken), rows: 5}); m.tables.vc_vehicles.rows = 5; });
  assert.deepEqual(await check(w), [false, ['BAD_LINE']]);
  w = await fresh();
  const dup = textOf(w, part) + textOf(w, part).split('\n')[0] + '\n';
  setText(w, part, dup);
  editManifest(w, m => { Object.assign(m.tables.vc_vehicles.files[0], {sha256: sha(dup), rows: 5}); m.tables.vc_vehicles.rows = 5; });
  assert.deepEqual(await check(w), [false, ['DUPLICATE_ID']], 'never a bare "not verified"');
  w = await fresh();
  w.media.backupRead = async () => { throw new Error('BRIDGE_DRIVE_FAILED'); };
  await assert.rejects(backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx), /BACKUP_MANIFEST_INVALID/, 'the manifest itself unreadable');
  w = await fresh();
  const stray = partName(DATE, 'vc_vehicles', 2);
  w.drive.set('stray', {id: 'stray', name: stray, base64: Buffer.from('{bad\n').toString('base64'), size: 5});
  assert.deepEqual(await check(w), [true, []], 'the manifest decides which files belong to the set');
});

test('BR-08 G1: a table the set never had → BACKUP_TABLE_NOT_IN_SET; a broken manifest or a too-large table is refused', async () => {
  const w = world({vc_vehicles: rows(2)});
  await nightly(w);
  editManifest(w, m => { delete m.tables.vc_users; });
  await assert.rejects(backupCompare({date: DATE, table: 'vc_users'}, OWNER, w.ctx), /BACKUP_TABLE_NOT_IN_SET/);
  editManifest(w, m => { m.tables.vc_vehicles.rows = 20001; });
  await assert.rejects(backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx), /BACKUP_TABLE_TOO_LARGE/);
  editManifest(w, m => { m.tables.vc_vehicles = {rows: 2}; });
  await assert.rejects(backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx), /BACKUP_MANIFEST_INVALID/);
  editManifest(w, m => { m.format = 'other'; });
  await assert.rejects(backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx), /BACKUP_MANIFEST_INVALID/);
  setText(w, manifestName(DATE), 'not json');
  await assert.rejects(backupCompare({date: DATE, table: 'vc_vehicles'}, OWNER, w.ctx), /BACKUP_MANIFEST_INVALID/);
  // VC-ADR-079: no data owner setting needed; the data owner without the SYSTEM_ADMIN role is refused
  await assert.rejects(backupCompare({date: DATE, table: 'vc_vehicles'}, {userId: 'x', roles: ['SYSTEM_ADMIN']}, {...w.ctx, dataOwnerUserId: ''}), /BACKUP_MANIFEST_INVALID/);
  await assert.rejects(backupCompare({date: DATE, table: 'vc_users'}, {userId: 'owner-1', roles: ['REGISTRATION_ADMIN']}, w.ctx), /FORBIDDEN/);
});
