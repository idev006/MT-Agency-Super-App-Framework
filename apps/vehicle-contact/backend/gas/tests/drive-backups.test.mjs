// VC-ADR-078 PR 1: the nightly backup files in the owner's Drive through the signed bridge — their own private folder,
// never the photo folder; a backup op cannot read, list or trash a photo. Brief docs/briefs/BRIEF_FREE_BACKUP_20261203.md
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMediaBridgeServer} from '../../core/src/lib/infrastructure/media/MediaBridgeServer.js';
import {mediaBridgeSignature} from '../../core/src/lib/infrastructure/media/MediaBridgeSignature.js';
import {BACKUP_MAX_BASE64} from '../../core/src/lib/infrastructure/media/DriveBackups.js';
import {createMediaBridgeGateway} from '../../core/src/adapters/outbound/gateways/media-bridge.mjs';
import {nodeUtilities} from '../../cloudrun/runtime.mjs';

const SECRET = 's'.repeat(40), utilities = nodeUtilities();
const iter = (list) => { let i = 0; return {hasNext: () => i < list.length, next: () => list[i++], getContinuationToken: () => 'tok-' + i}; };

// a small Drive: root ▸ photos ▸ (inside), root ▸ backups; files know their parent and sharing
function fakeDrive() {
  const folders = new Map(), files = new Map(); let n = 0;
  const folder = (id, parent) => { const f = {id, parent, getId: () => id, getParents: () => iter(parent ? [folders.get(parent)] : []),
    getFiles: () => iter([...files.values()].filter((x) => x.parent === id)),
    getFilesByName: (name) => iter([...files.values()].filter((x) => x.parent === id && x.name === name && !x.trashed)),
    createFile: (blob) => addFile(id, blob.getName(), blob.getBytes().length, blob.getContentType())}; folders.set(id, f); return f; };
  const addFile = (parent, name, size, mime = 'image/jpeg') => {
    const id = 'f' + (++n), f = {id, parent, name, size, mime, trashed: false, sharing: 'LINK', getId: () => id, getName: () => f.name, getSize: () => f.size,
      getDateCreated: () => new Date(Date.UTC(2026, 11, 3, 0, 0, n)), isTrashed: () => f.trashed, setTrashed: (v) => { f.trashed = v; },
      getParents: () => iter([folders.get(f.parent)]), setSharing: (a) => { f.sharing = a; }};
    files.set(id, f); return f;
  };
  folder('root', null); folder('photos', 'root'); folder('inside', 'photos'); folder('backups', 'root');
  const getFolderById = (id) => { if (!folders.has(id)) throw new Error('internal: no folder ' + id); return folders.get(id); };
  const getFileById = (id) => { if (!files.has(id)) throw new Error('internal: no file ' + id); return files.get(id); };
  return {files, addFile, getFolderById, getFileById, continueFileIterator: () => iter([]), Access: {PRIVATE: 'PRIVATE'}, Permission: {NONE: 'NONE'}};
}
function setup(backupFolder = 'backups') {
  const drive = fakeDrive(), props = {VEHICLE_MEDIA_BRIDGE_SECRET: SECRET, VEHICLE_PHOTOS_FOLDER_ID: 'photos', VEHICLE_BACKUP_FOLDER_ID: backupFolder};
  const server = createMediaBridgeServer({propertiesService: {getScriptProperties: () => ({getProperty: (k) => props[k] ?? null})}, utilities, driveApp: drive});
  const ops = [];
  const http = {request: async (req) => { const r = JSON.parse(req.body); ops.push(r.op); return {json: server.handle(r)}; }};
  return {drive, ops, server, gateway: createMediaBridgeGateway({http, secret: SECRET})};
}
const b64 = (s) => Buffer.from(s).toString('base64');

test('BK-01 the three backup ops are signed bridge ops; a wrong signature or an unknown op is refused before Drive', () => {
  const {server, drive} = setup(), ts = new Date().toISOString(), args = {name: 'p6vc-20261203-vc_users.json.gz', base64: b64('x')};
  const sig = mediaBridgeSignature({utilities, secret: 'x'.repeat(40), op: 'backupPut', ts, args});
  assert.equal(server.handle({bridge: 'media', op: 'backupPut', ts, args, sig}).error.code, 'BRIDGE_UNAUTHORIZED');
  const good = mediaBridgeSignature({utilities, secret: SECRET, op: 'backupGet', ts, args});
  assert.equal(server.handle({bridge: 'media', op: 'backupGet', ts, args, sig: good}).error.code, 'BRIDGE_BAD_REQUEST');
  assert.equal(drive.files.size, 0);
});

test('BK-02 put → list → trash: private files in the backup folder only; a retried put leaves one copy', async () => {
  const {gateway, drive, ops} = setup();
  const a = await gateway.backupPut('p6vc-20261203-vc_users.json.gz', b64('{"rows":[]}'));
  assert.equal(a.name, 'p6vc-20261203-vc_users.json.gz'); assert.equal(a.replaced, 0);
  const f = drive.files.get(a.id);
  assert.deepEqual([f.parent, f.sharing, f.mime], ['backups', 'PRIVATE', 'application/gzip']);
  const again = await gateway.backupPut('p6vc-20261203-vc_users.json.gz', b64('{"rows":[1]}'));
  assert.equal(again.replaced, 1); assert.equal(drive.files.get(a.id).trashed, true, 'the older copy goes to the Drive trash');
  await gateway.backupPut('p6vc-20261203-manifest.json', b64('{}'));
  drive.addFile('backups', 'notes.txt', 3); // the owner's own file: not listed, not trashable
  const list = await gateway.backupList();
  assert.deepEqual(list.files.map((x) => x.name).sort(), ['p6vc-20261203-manifest.json', 'p6vc-20261203-vc_users.json.gz']);
  assert.ok(list.files.every((x) => x.size > 0 && x.createdMs > 0 && !('content' in x)));
  assert.equal(list.nextPageToken, null);
  assert.deepEqual(await gateway.backupTrash(again.id), {trashed: true});
  assert.equal(drive.files.get(again.id).trashed, true);
  assert.deepEqual(ops, ['backupPut', 'backupPut', 'backupPut', 'backupList', 'backupTrash']);
});

test('BK-02b a backup op never touches a photo: trash refuses files outside the folder or not named as a backup', async () => {
  const {gateway, drive} = setup();
  const photo = drive.addFile('photos', 'p6vc-20261203-vc_users.json.gz', 10); // even named like a backup
  await assert.rejects(gateway.backupTrash(photo.id), /NOT_A_BACKUP_FILE/);
  const own = drive.addFile('backups', 'notes.txt', 3);
  await assert.rejects(gateway.backupTrash(own.id), /NOT_A_BACKUP_FILE/);
  assert.equal(photo.trashed || own.trashed, false);
  await assert.rejects(gateway.backupTrash('missing'), /BRIDGE_DRIVE_FAILED/, 'internal Drive errors never leak');
});

test('BK-02d brief v2: a plain-text .jsonl part is accepted as newline-delimited JSON (readable in Drive / Notepad)', async () => {
  const {gateway, drive} = setup();
  const r = await gateway.backupPut('p6vc-20261203-vc_vehicles-01.jsonl', b64('{"id":"v1","data":{"plate":"กข 1234"}}\n'));
  assert.equal(drive.files.get(r.id).mime, 'application/x-ndjson');
  assert.deepEqual((await gateway.backupList()).files.map((x) => x.name), ['p6vc-20261203-vc_vehicles-01.jsonl']);
});

test('BK-11 PR 3 backupRead: the content of a backup file only — never a photo, the owner\'s own file or a trashed file', async () => {
  const {gateway, drive} = setup();
  const r = await gateway.backupPut('p6vc-20261203-vc_users-01.jsonl', b64('{"id":"u1","data":{}}\n'));
  const f = drive.files.get(r.id); f.getBlob = () => ({getBytes: () => [...Buffer.from('{"id":"u1","data":{}}\n')]});
  const got = await gateway.backupRead(r.id);
  assert.deepEqual([got.name, Buffer.from(got.base64, 'base64').toString()], ['p6vc-20261203-vc_users-01.jsonl', '{"id":"u1","data":{}}\n']);
  const photo = drive.addFile('photos', 'p6vc-20261203-vc_users-01.jsonl', 10), own = drive.addFile('backups', 'notes.txt', 3);
  for (const x of [photo, own]) await assert.rejects(gateway.backupRead(x.id), /NOT_A_BACKUP_FILE/);
  f.trashed = true; await assert.rejects(gateway.backupRead(r.id), /NOT_A_BACKUP_FILE/);
});

test('BK-02c bad names and data are refused; the folder must be set and must not sit in the photo folder', async () => {
  const {gateway, drive} = setup();
  for (const name of ['vc_users.json', 'p6vc-2026120-x.json', 'p6vc-20261203-../x.json', 'p6vc-20261203-X.json', 'p6vc-20261203-x.txt', 'p6vc-20261203-x.jpg'])
    await assert.rejects(gateway.backupPut(name, b64('x')), /INVALID_BACKUP_NAME/, name);
  for (const data of ['', 'not base64!', 'A'.repeat(BACKUP_MAX_BASE64 + 4)])
    await assert.rejects(gateway.backupPut('p6vc-20261203-x.json', data), /INVALID_BACKUP_DATA/);
  for (const name of ['p6vc-20261203T221-x.json', 'p6vc-20261203t2215-x.json', 'p6vc-20261203T2215x.json'])
    await assert.rejects(gateway.backupPut(name, b64('x')), /INVALID_BACKUP_NAME/, name);
  assert.equal(drive.files.size, 0);
  // a pre-restore set (YYYYMMDDTHHMM) is written, listed and read like a night (live 2026-12-03 fix)
  const pre = await gateway.backupPut('p6vc-20261203T2215-vc_users-01.jsonl', b64('x'));
  assert.equal(pre.name, 'p6vc-20261203T2215-vc_users-01.jsonl');
  drive.files.clear();
  await assert.rejects(setup(null).gateway.backupList(), /BACKUP_NOT_CONFIGURED/);
  for (const inside of ['photos', 'inside']) await assert.rejects(setup(inside).gateway.backupPut('p6vc-20261203-x.json', b64('x')), /BACKUP_FOLDER_INSIDE_PHOTOS/);
});

test('BK-12 VC-ADR-081 backupReadMany: many files in one call, each refused like backupRead, split before the size cap', async () => {
  const {gateway, drive, ops} = setup();
  const withBytes = (f, buf) => { f.getBlob = () => ({getBytes: () => buf}); return f; };
  const small = [1, 2, 3].map(n => withBytes(drive.addFile('backups', `p6vc-20261203-vc_users-0${n}.jsonl`, 3), Buffer.from(`l${n}\n`)));
  const got = await gateway.backupReadMany(small.map(f => f.id));
  assert.deepEqual(got.files.map(f => Buffer.from(f.base64, 'base64').toString()), ['l1\n', 'l2\n', 'l3\n']);
  assert.deepEqual(got.left, []);
  assert.deepEqual(ops, ['backupReadMany']); // one bridge call
  // two 3 MB files: the second would pass the cap → it comes back in `left`
  const big = Buffer.alloc(3000000, 97);
  const b1 = withBytes(drive.addFile('backups', 'p6vc-20261203T2122-vc_vehicles-01.jsonl', big.length), big);
  const b2 = withBytes(drive.addFile('backups', 'p6vc-20261203T2122-vc_vehicles-02.jsonl', big.length), big);
  const part = await gateway.backupReadMany([b1.id, b2.id]);
  assert.deepEqual([part.files.map(f => f.id), part.left], [[b1.id], [b2.id]]);
  assert.ok(part.files[0].base64.length <= BACKUP_MAX_BASE64);
  // a photo or a file outside the folder refuses the whole call; bad id lists are refused
  const photo = drive.addFile('photos', 'p6vc-20261203-vc_users-09.jsonl', 3);
  await assert.rejects(gateway.backupReadMany([small[0].id, photo.id]), /NOT_A_BACKUP_FILE/);
  for (const ids of [[], 'f1', [''], Array.from({length: 51}, (_, i) => 'f' + i)])
    await assert.rejects(gateway.backupReadMany(ids), /INVALID_STORAGE_REF/);
});
