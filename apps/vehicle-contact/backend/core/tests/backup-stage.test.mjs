// VC-ADR-081 PR 2: the files of a backup set are downloaded to the core first (one list + backupReadMany), the pipeline
// reads them from the stage, and the stage is always deleted afterwards.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readdir, rm, utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {withStagedSet, STAGE_MAX_BYTES} from '../src/use-cases/backup-stage.mjs';
import {createDiskStage, STAGE_PREFIX, STAGE_STALE_MS} from '../src/facade/backup-stage-disk.mjs';
import {backupCompare} from '../src/use-cases/backup-review.mjs';
import {runNightlyBackup} from '../src/use-cases/nightly-backup.mjs';
import {BACKUP_CODEC} from '../src/facade/jobs.mjs';
import {createFirestoreStoreAsync} from '../src/adapters/firestore/store.mjs';
import {createHash} from 'node:crypto';
import {fakeGateway, fakeDrive} from './support/backup-fakes.mjs';

const NIGHT = Date.parse('2026-12-03T20:30:00.000Z'), SET = '20261204';
const ADMIN = {userId: 'a1', roles: ['SYSTEM_ADMIN']};
const sha = t => createHash('sha256').update(String(t), 'utf8').digest('hex');
const b64 = s => Buffer.from(s).toString('base64');

// a bridge that counts its calls; readMany: optional (an older bridge has none → BRIDGE_BAD_REQUEST)
function countingDrive({readMany = true} = {}) {
  const media = fakeDrive(), calls = [];
  const read = media.backupRead, list = media.backupList;
  media.backupList = async t => { calls.push('list'); return list(t); };
  media.backupRead = async id => { calls.push('read'); return read(id); };
  media.backupReadMany = async ids => {
    calls.push('readMany');
    if (!readMany) throw new Error('BRIDGE_BAD_REQUEST');
    return {files: await Promise.all(ids.map(id => read(id))), left: []};
  };
  return {media, calls};
}
async function nightWorld(opts) {
  const gw = fakeGateway({vc_vehicles: [{id: 'v1', fields: {vehicle_id: 'v1', _seq: 1}}, {id: 'v2', fields: {vehicle_id: 'v2', _seq: 1}}],
    vc_users: [{id: 'u1', fields: {user_id: 'u1', _seq: 1}}]});
  const store = createFirestoreStoreAsync({gateway: gw}), {media, calls} = countingDrive(opts);
  assert.equal((await runNightlyBackup({store, media, apply: true, nowMs: NIGHT, codec: BACKUP_CODEC})).status, 'PASS');
  calls.length = 0;
  return {store, media, calls, ctx: {store, media, sha256: sha}};
}
const tempDir = () => mkdtemp(path.join(tmpdir(), 'p6vc-stage-test-'));

test('ST-01 the set is downloaded first (one list + readMany, parallel puts never collide), read from the stage, and the stage deleted — also on error', async () => {
  const w = await nightWorld(), dir = await tempDir(), stage = createDiskStage({dir});
  let seen = null;
  const got = await withStagedSet({...w.ctx, backupStage: stage}, SET, async c => {
    seen = (await readdir(dir)).filter(n => n.startsWith(STAGE_PREFIX)).length; // the folder exists while the pipeline runs
    const {files} = await c.media.backupList(null);
    const manifest = files.find(f => f.name === `p6vc-${SET}-manifest.json`);
    return JSON.parse(Buffer.from((await c.media.backupRead(manifest.id)).base64, 'base64').toString()).date;
  });
  assert.equal(got, SET);
  assert.equal(seen, 1);
  assert.deepEqual([w.calls[0], w.calls.includes('read')], ['list', false]); // readMany only, no per-file bridge read
  assert.deepEqual(await readdir(dir), []);          // deleted afterwards
  await assert.rejects(withStagedSet({...w.ctx, backupStage: stage}, SET, async () => { throw new Error('BOOM'); }), /BOOM/);
  assert.deepEqual(await readdir(dir), []);          // deleted on error too
  await rm(dir, {recursive: true, force: true});
});

test('ST-02 a folder left by a stopped instance is swept after 15 min; a young one and other folders are kept', async () => {
  const dir = await tempDir(), now = Date.now();
  for (const n of [STAGE_PREFIX + 'old', STAGE_PREFIX + 'young', 'other-old']) await mkdir(path.join(dir, n));
  const old = new Date(now - STAGE_STALE_MS - 60000);
  await utimes(path.join(dir, STAGE_PREFIX + 'old'), old, old);
  await utimes(path.join(dir, 'other-old'), old, old);
  assert.equal(await createDiskStage({dir, nowMs: () => now}).sweep(), 1);
  assert.deepEqual((await readdir(dir)).sort(), ['other-old', STAGE_PREFIX + 'young']);
  await rm(dir, {recursive: true, force: true});
});

test('ST-03 a set over 64 MB or a set not in the folder is not staged: the pipeline reads through the bridge as before', async () => {
  const w = await nightWorld();
  const {files} = await w.media.backupList(null);
  const big = files.map(f => ({...f, size: f.name.includes(SET) ? STAGE_MAX_BYTES : f.size}));
  w.media.backupList = async () => { w.calls.push('list'); return {files: big, nextPageToken: null}; };
  w.calls.length = 0;
  await withStagedSet(w.ctx, SET, async c => { await c.media.backupRead(files[0].id); });
  assert.deepEqual(w.calls, ['list', 'read']);
  w.calls.length = 0;
  await withStagedSet(w.ctx, '20990101', async () => {});
  assert.deepEqual(w.calls, ['list']);
});

test('ST-04 an older bridge (no backupReadMany) → the files are read one by one, and the result is the same', async () => {
  const w = await nightWorld({readMany: false});
  const r = await backupCompare({date: SET, table: 'vc_vehicles'}, ADMIN, w.ctx);
  assert.ok(w.calls.filter(c => c === 'readMany').length >= 1); // each group finds the older bridge
  assert.ok(w.calls.filter(c => c === 'read').length >= 2); // manifest + part
  assert.deepEqual([r.verified, r.backupRows, r.same, r.changed], [true, 2, 2, 0]);
});

test('ST-05 compare stages only the manifest + that table (readMany only) and answers as before; a bad file still says why', async () => {
  const w = await nightWorld();
  const r = await backupCompare({date: SET, table: 'vc_vehicles'}, ADMIN, w.ctx);
  assert.deepEqual([w.calls[0], w.calls.includes('read'), w.calls.filter(c => c === 'readMany').length], ['list', false, 2]); // manifest + 1 part, 2 groups
  assert.deepEqual([r.verified, r.backupRows, r.currentRows, r.same, r.problems.length], [true, 2, 2, 2, 0]);
  // a part changed in Drive: the check against the manifest still catches it from the stage
  const part = [...w.media.files.values()].find(f => f.name === `p6vc-${SET}-vc_vehicles-01.jsonl`);
  part.base64 = b64('{"id":"v1","data":{}}\n{"id":"v2","data":{}}\n');
  const bad = await backupCompare({date: SET, table: 'vc_vehicles'}, ADMIN, w.ctx);
  assert.deepEqual([bad.verified, bad.problems[0].code], [false, 'CHECKSUM_MISMATCH']);
});

test('ST-06 the files are dealt into up to 4 groups of about the same size (read at the same time)', async () => {
  const {dealGroups} = await import('../src/use-cases/backup-stage.mjs');
  const files = [9, 1, 1, 1, 5, 4, 3, 2].map((size, i) => ({id: 'f' + i, size}));
  const groups = dealGroups(files);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.flat().sort(), files.map(f => f.id).sort());
  const bytes = groups.map(g => g.reduce((n, id) => n + files.find(f => f.id === id).size, 0));
  assert.ok(Math.max(...bytes) - Math.min(...bytes) <= 4, String(bytes));
  assert.equal(dealGroups(files.slice(0, 2)).length, 2);
});

test('ST-07 the restore plan stages only the manifest + the restorable tables (never the history tables), in parallel calls', async () => {
  const {restoreAllPlan} = await import('../src/use-cases/restore-all.mjs');
  const w = await nightWorld();
  const names = new Map([...w.media.files.values()].map(f => [f.id, f.name])), asked = [];
  let inFlight = 0, most = 0;
  const many = w.media.backupReadMany;
  w.media.backupReadMany = async ids => {
    asked.push(...ids.map(id => names.get(id))); inFlight++; most = Math.max(most, inFlight);
    await new Promise(r => setTimeout(r, 5));
    try { return await many(ids); } finally { inFlight--; }
  };
  const plan = await restoreAllPlan(w.ctx, SET, 'a1');
  assert.ok(plan.tables.some(t => t.table === 'vc_vehicles'));
  assert.ok(asked.includes(`p6vc-${SET}-manifest.json`));
  assert.ok(!asked.some(n => /vc_(change_audit|lookup_audit|operation_journal|security_events|retention_jobs)-/.test(n)), asked.join());
  assert.ok(most > 1, 'more than one readMany at a time');
  assert.equal(w.calls.filter(c => c === 'read').length, 0);
});
