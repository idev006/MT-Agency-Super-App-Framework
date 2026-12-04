// T2 (owner 2026-11-25 "Start T2"): Firestore efficiency, phase 2. Real REST gateway + store over the
// contract-enforcing fake server (bills like Firestore).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createFirestoreStore, TTL_RULES, TTL_FIELD} from '../../core/src/lib/infrastructure/persistence/firestore/FirestoreStore.js';
import {createFirestoreRestGateway} from '../../core/src/lib/infrastructure/persistence/firestore/FirestoreRestGateway.js';
import {createSessionService} from '../../core/src/lib/application/security/SessionService.js';
import {createFakeFirestoreRest, makeFakeUtilities, fakeServiceAccountKey, PROJECT, DATABASE} from './fake-firestore-rest-server.mjs';

const NOW = '2026-11-25T10:00:00.000Z';
const sha256 = v => createHash('sha256').update(String(v), 'utf8').digest('hex');
let n = 0;
const security = {now: () => NOW, sha256, secretToken: () => (++n).toString(16).padStart(64, 'a')};

function setup() {
  const fake = createFakeFirestoreRest();
  const key = fakeServiceAccountKey();
  const gw = createFirestoreRestGateway({utilities: makeFakeUtilities(), urlFetchApp: fake, clientEmail: key.client_email,
    privateKey: key.private_key, projectId: PROJECT, databaseId: DATABASE, clock: () => NOW});
  const store = createFirestoreStore({firestore: gw});
  fake.state.seed('vc_users', 'u1', {user_id: 'u1', status: 'ACTIVE', password_change_required: false, _seq: 1});
  fake.state.seed('vc_user_roles', 'r1', {assignment_id: 'r1', user_id: 'u1', role_id: 'STAFF', status: 'ACTIVE', _seq: 1});
  fake.state.seed('vc_settings', 'idle', {key: 'idle_timeout_minutes', value: '30', _seq: 1});
  store.one('vc_settings', {key: 'warm'}); // prime the OAuth token
  return {fake, store, sessions: createSessionService({store, security})};
}

test('T2-01 login writes the access snapshot; the session check is then session + user = 2 reads (was 4)', () => {
  const {fake, sessions} = setup();
  const {sessionToken} = sessions.issue({user_id: 'u1', password_change_required: false});
  const b = fake.state.billedReads;
  const out = sessions.authorize(sessionToken, 'vehicle.lookup');
  assert.equal(fake.state.billedReads - b, 2, 'session + user only');
  assert.deepEqual(out.roles, ['STAFF']); assert.ok(out.permissions.includes('vehicle.lookup'));
  assert.throws(() => sessions.authorize(sessionToken, 'users.manage'), /FORBIDDEN/, 'the snapshot still enforces permissions');
});

test('T2-02 a session issued before T2 (no snapshot) still works through the live role read', () => {
  const {fake, sessions} = setup();
  const token = 'c'.repeat(64);
  fake.state.seed('vc_sessions', 's-old', {session_id: 's-old', user_id: 'u1', token_digest: sha256(token), status: 'ACTIVE',
    issued_at: '2026-11-25T09:00:00.000Z', expires_at: '2026-11-25T17:00:00.000Z', last_seen_at: '2026-11-25T09:59:30.000Z', idle_timeout_minutes: 30, revoked_at: '', _seq: 2});
  const b = fake.state.billedReads;
  assert.deepEqual(sessions.authorize(token, 'vehicle.lookup').roles, ['STAFF']);
  assert.ok(fake.state.billedReads - b >= 3, 'legacy path reads roles + overrides');
});

test('T2-03 a role change revokes the session, so a stale snapshot can never be used', () => {
  const {sessions} = setup();
  const {sessionToken} = sessions.issue({user_id: 'u1', password_change_required: false});
  sessions.revokeUser('u1'); // what users.assignRoles / suspend / resetPassword / changePassword do
  assert.throws(() => sessions.authorize(sessionToken, 'vehicle.lookup'), /UNAUTHENTICATED/);
});

test('T2-04 TTL: housekeeping rows get a real timestamp expire_at; it survives a transactional update; reads never show it', () => {
  const {fake, store} = setup();
  store.insert('vc_security_events', {event_id: 'e1', username_digest: 'd', status: 'FAILED', created_at: NOW});
  const ev = fake.state.rawFields('vc_security_events', 'e1');
  assert.deepEqual(ev[TTL_FIELD], {timestampValue: new Date(Date.parse(NOW) + TTL_RULES.vc_security_events.days * 86400000).toISOString()});
  assert.equal(TTL_FIELD in store.one('vc_security_events', {event_id: 'e1'}), false, 'stripped like _seq');
  store.sequence(tx => tx.update('vc_security_events', {event_id: 'e1'}, {status: 'CLEARED'}));
  assert.ok('timestampValue' in fake.state.rawFields('vc_security_events', 'e1')[TTL_FIELD], 'still a timestamp after a full-document transactional write');
  store.insert('vc_vehicles', {vehicle_id: 'v1', plate_normalized: 'X', province_code: '10', status: 'ACTIVE', version: 1, created_at: NOW, updated_at: NOW,
    vehicle_type: 'RY01', make: 'M', model: 'X', color: 'WHITE', plate_type: 'STANDARD', created_by: 'u1', updated_by: 'u1'});
  assert.equal(TTL_FIELD in fake.state.rawFields('vc_vehicles', 'v1'), false, 'business tables never expire');
  assert.deepEqual(Object.keys(TTL_RULES).sort(), ['vc_idempotency', 'vc_operation_journal', 'vc_rate_limits', 'vc_security_events', 'vc_sessions'], 'audit trails are not TTL-deleted (vc_rate_limits: VC-ADR-071 per-IP counters)');
});

import {ensureFieldConfig, FIELD_SSOT} from '../scripts/ensure-firestore-field-config.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
test('T2-05 field config as code: gated, dry run lists, apply PATCHes only what is missing and waits', async () => {
  assert.equal((await ensureFieldConfig({env: {}})).status, 'BLOCKED');
  const fields = new Map(); const calls = [];
  const client = {request: async ({url, method, data}) => {
    const k = url.split('/collectionGroups/')[1].split('?')[0];
    calls.push(method || 'GET');
    if (method === 'PATCH') { fields.set(k, {...(fields.get(k) || {}), ...(data.ttlConfig ? {ttlConfig: {state: 'ACTIVE'}} : {indexConfig: {indexes: [], usesAncestorConfig: false}})}); return {data: {}}; }
    if (!fields.has(k)) { const e = new Error('nf'); e.response = {status: 404}; throw e; }
    return {data: fields.get(k)};
  }};
  const keyFile = path.join(os.tmpdir(), 'p6vc-t2-fake-sa-' + process.pid + '.json');
  fs.writeFileSync(keyFile, JSON.stringify(fakeServiceAccountKey()));
  const env = {P6VC_ALLOW_INDEX_ADMIN: 'ENSURE_FIRESTORE_INDEXES', GOOGLE_APPLICATION_CREDENTIALS: keyFile};
  const total = FIELD_SSOT.ttl.length + FIELD_SSOT.indexExemptions.length;
  const dry = await ensureFieldConfig({env, client});
  assert.equal(dry.status, 'MISSING'); assert.equal(dry.missing.length, total); assert.ok(!calls.includes('PATCH'));
  const run = await ensureFieldConfig({env, client, apply: true, sleep: async () => {}});
  assert.equal(run.status, 'PASS'); assert.equal(run.applied.length, total);
  assert.equal((await ensureFieldConfig({env, client})).status, 'PASS', 'idempotent');
  const queried = ['vehicle_id', 'user_id', 'status', 'token_digest', 'key', 'operation', 'entity_id', 'idempotency_key', 'plate_normalized', 'province_code', 'owner_user_id', 'submitted_by', 'username_digest'];
  assert.ok(FIELD_SSOT.indexExemptions.every(x => !queried.includes(x.field)), 'a queried field is never exempted');
  fs.rmSync(keyFile, {force: true});
});

import {createRuntimeStore, FREE_TIER_DATABASE} from '../../core/src/lib/composition/StoreSelector.js';
import {inspectScriptProperties} from '../../core/src/lib/composition/RuntimeConfig.js';
test('T2-06 the runtime always uses the (default) database (free tier); a stale named-database property is ignored and flagged', () => {
  assert.equal(FREE_TIER_DATABASE, '(default)');
  const seen = [];
  const key = fakeServiceAccountKey();
  const props = {getProperty: k => ({VEHICLE_FIRESTORE_SA_KEY: JSON.stringify(key), VEHICLE_FIRESTORE_DATABASE_ID: 'p6vc-us'})[k] || null};
  const urlFetchApp = {fetch: url => { seen.push(String(url));
    return String(url).includes('oauth2') ? {getResponseCode: () => 200, getContentText: () => JSON.stringify({access_token: 't', expires_in: 3600})}
      : {getResponseCode: () => 200, getContentText: () => '[]'}; }};
  const store = createRuntimeStore({props, services: {utilities: makeFakeUtilities(), urlFetchApp}, clock: () => NOW});
  store.one('vc_settings', {key: 'k'});
  const fsCalls = seen.filter(u => u.includes('firestore.googleapis.com'));
  assert.ok(fsCalls.length && fsCalls.every(u => u.includes('/databases/(default)/')), 'never the named database');
  assert.ok(inspectScriptProperties({VEHICLE_FIRESTORE_DATABASE_ID: 'p6vc-us'}).retiredPresent.includes('VEHICLE_FIRESTORE_DATABASE_ID'));
});

// VC-ADR-064: an index exemption must never hit a field the code filters on IN THAT COLLECTION. The queried fields are read
// from the code itself (every {name: 'vc_x', ... filter: {...}} request and every store.list/one/count/newest('vc_x', {...}))
// plus every composite-index field, so a new query on an exempted field fails here, not in production.
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, dirname, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
test('T2-07 index exemptions never cover a field the code filters on in that collection (read from the code)', () => {
  const here = dirname(fileURLToPath(import.meta.url)), src = join(here, '../../core/src');
  const files = []; const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js)$/.test(n)) files.push(p); } };
  walk(src);
  const queried = new Map(), add = (coll, body) => { const keys = [...body.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map(m => m[1]);
    if (!queried.has(coll)) queried.set(coll, new Set()); for (const k of keys) queried.get(coll).add(k); };
  for (const f of files) {
    const code = readFileSync(f, 'utf8');
    for (const m of code.matchAll(/name\s*:\s*'(vc_[a-z_]+)'[^{}]*?filter\s*:\s*\{([^{}]*)\}/g)) add(m[1], m[2]);
    for (const m of code.matchAll(/\.(?:list|one|count|newest)\(\s*'(vc_[a-z_]+)'\s*,\s*\{([^{}]*)\}/g)) add(m[1], m[2]);
  }
  const indexes = JSON.parse(readFileSync(join(here, '../../../contracts/firestore-indexes.v1.json'), 'utf8'));
  for (const ix of indexes.indexes || indexes) add(ix.collection || ix.collectionGroup, (ix.fields || []).map(x => x.fieldPath + ':').join(' '));
  assert.ok(queried.get('vc_lookup_audit')?.has('vehicle_id'), 'the scan finds real queries');
  const hits = FIELD_SSOT.indexExemptions.filter(x => queried.get(x.collection)?.has(x.field)).map(x => x.collection + '.' + x.field);
  assert.deepEqual(hits, [], 'exempted but queried');
  for (const t of ['vc_security_events', 'vc_lookup_audit', 'vc_change_audit'])
    assert.ok(FIELD_SSOT.indexExemptions.some(x => x.collection === t && x.field === 'client_ip'), t + '.client_ip is not indexed');
});

// VC-ADR-066 (database review D3): an ordered query with an equality filter needs a composite index (filter fields + _seq).
// Every such query is read from the code — {kind: 'list'|'newest', name, filter: {...}} requests and store.list('vc_x',
// {...}) calls (list = _seq ascending, newest = descending) — and must be declared in the index contract, so removing an
// index nothing uses can never remove one a query needs. Requests whose filter is a variable are listed by hand.
test('T2-08 every filtered ordered query in the code has its composite index in the contract (read from the code)', () => {
  const here = dirname(fileURLToPath(import.meta.url)), src = join(here, '../../core/src');
  const files = []; const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js)$/.test(n)) files.push(p); } };
  walk(src);
  const keysOf = body => [...body.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map(m => m[1]).sort();
  const queries = [
    {coll: 'vc_lookup_audit', keys: ['vehicle_id'], dir: 'DESCENDING', where: 'audit.query (filter lf)'},
    {coll: 'vc_change_audit', keys: ['entity_id'], dir: 'DESCENDING', where: 'audit.query (filter cf)'}];
  for (const f of files) {
    const code = readFileSync(f, 'utf8');
    for (const m of code.matchAll(/kind\s*:\s*'(list|newest)'\s*,\s*name\s*:\s*'(vc_[a-z_]+)'\s*,\s*filter\s*:\s*\{([^{}]*)\}/g))
      queries.push({coll: m[2], keys: keysOf(m[3]), dir: m[1] === 'newest' ? 'DESCENDING' : 'ASCENDING', where: relative(src, f)});
    for (const m of code.matchAll(/\.list\(\s*'(vc_[a-z_]+)'\s*,\s*\{([^{}]*)\}/g))
      queries.push({coll: m[1], keys: keysOf(m[2]), dir: 'ASCENDING', where: relative(src, f)});
  }
  const indexes = JSON.parse(readFileSync(join(here, '../../../contracts/firestore-indexes.v1.json'), 'utf8'));
  const declared = new Set((indexes.indexes || indexes).map(ix => ix.collection + '|' + ix.fields.slice(0, -1).map(x => x.fieldPath).sort().join(',')
    + '|' + ix.fields.at(-1).fieldPath + ':' + ix.fields.at(-1).order));
  const needed = queries.filter(q => q.keys.length), missing = needed.filter(q => !declared.has(q.coll + '|' + q.keys.join(',') + '|_seq:' + q.dir));
  assert.ok(needed.length > 20, 'the scan finds the real queries');
  assert.deepEqual(missing.map(q => q.coll + '(' + q.keys + ' ' + q.dir + ') ' + q.where), [], 'ordered query without its index');
});

import {removeExtraIndexes} from '../scripts/remove-firestore-indexes.mjs';
test('T2-09 index removal: gated; dry run lists only undeclared indexes; apply needs the exact list; deletes and re-checks', async () => {
  const declared = INDEX_SSOT_FOR_TEST();
  let live = [...declared.map((ix, n) => ({name: `p/x/collectionGroups/${ix.collection}/indexes/d${n}`, queryScope: 'COLLECTION', state: 'READY', fields: ix.fields})),
    {name: 'p/x/collectionGroups/vc_users/indexes/extra1', queryScope: 'COLLECTION', state: 'READY', fields: [{fieldPath: 'status', order: 'ASCENDING'}, {fieldPath: '_seq', order: 'DESCENDING'}]}];
  const deleted = [];
  const client = {request: async ({url, method}) => {
    if (method === 'DELETE') { deleted.push(url); live = live.filter(i => !url.endsWith(i.name)); return {data: {}}; }
    return {data: {indexes: live}};
  }};
  const env = {P6VC_ALLOW_INDEX_ADMIN: 'ENSURE_FIRESTORE_INDEXES'};
  assert.equal((await removeExtraIndexes({env: {}, client})).status, 'BLOCKED');
  const dry = await removeExtraIndexes({env, client});
  assert.equal(dry.status, 'EXTRA'); assert.deepEqual(dry.extras, ['vc_users(status:ASCENDING,_seq:DESCENDING)']); assert.equal(deleted.length, 0);
  assert.equal((await removeExtraIndexes({env, client, apply: true})).status, 'REFUSED', 'no list named');
  assert.equal((await removeExtraIndexes({env: {...env, P6VC_REMOVE_INDEXES: 'vc_users(other)'}, client, apply: true})).status, 'REFUSED');
  assert.equal(deleted.length, 0, 'nothing deleted on a refusal');
  const done = await removeExtraIndexes({env: {...env, P6VC_REMOVE_INDEXES: dry.extras.join(',')}, client, apply: true});
  assert.equal(done.status, 'PASS'); assert.equal(deleted.length, 1); assert.ok(deleted[0].endsWith('/extra1'));
});
const INDEX_SSOT_FOR_TEST = () => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../contracts/firestore-indexes.v1.json'), 'utf8')).indexes;

test('T2-10 an index restore (VC-ADR-090): a declared exemption that is queried now is removed once, then nothing to do', async () => {
  assert.ok(FIELD_SSOT.indexRestores.some(x => x.collection === 'vc_lookup_audit' && x.field === 'actor_id'));
  assert.ok(!FIELD_SSOT.indexExemptions.some(x => x.collection === 'vc_lookup_audit' && x.field === 'actor_id'), 'not exempt any more');
  const fields = new Map([['vc_lookup_audit/fields/actor_id', {indexConfig: {indexes: [], usesAncestorConfig: false}}]]); const patches = [];
  const client = {request: async ({url, method, data}) => {
    const k = url.split('/collectionGroups/')[1].split('?')[0];
    if (method === 'PATCH') {
      patches.push([k, url.split('updateMask=')[1], JSON.stringify(data)]);
      fields.set(k, data.ttlConfig ? {ttlConfig: {state: 'ACTIVE'}} : data.indexConfig ? {indexConfig: {indexes: [], usesAncestorConfig: false}} : {indexConfig: {indexes: [{}], usesAncestorConfig: true}});
      return {data: {}};
    }
    if (!fields.has(k)) { const e = new Error('nf'); e.response = {status: 404}; throw e; }
    return {data: fields.get(k)};
  }};
  const keyFile = path.join(os.tmpdir(), 'p6vc-t2-restore-sa-' + process.pid + '.json');
  fs.writeFileSync(keyFile, JSON.stringify(fakeServiceAccountKey()));
  const env = {P6VC_ALLOW_INDEX_ADMIN: 'ENSURE_FIRESTORE_INDEXES', GOOGLE_APPLICATION_CREDENTIALS: keyFile};
  assert.ok((await ensureFieldConfig({env, client})).missing.includes('restore:vc_lookup_audit.actor_id'));
  assert.equal((await ensureFieldConfig({env, client, apply: true, sleep: async () => {}})).status, 'PASS');
  assert.deepEqual(patches.find(p => p[0] === 'vc_lookup_audit/fields/actor_id'), ['vc_lookup_audit/fields/actor_id', 'indexConfig', '{}']);
  assert.ok(!(await ensureFieldConfig({env, client})).missing.includes('restore:vc_lookup_audit.actor_id'), 'done once');
  fs.rmSync(keyFile, {force: true});
});
