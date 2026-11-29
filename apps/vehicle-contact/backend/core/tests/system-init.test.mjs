// UC-ADMIN-05 system init + the UC-ADMIN-04 reset guard (VC-ADR-062 PR 2) on an in-memory async store.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runSystemInit, INIT_MARKER_KEY, INIT_LOCK_KEY} from '../src/use-cases/system-init.mjs';
import {resetPreview, resetExecute} from '../src/use-cases/system-reset.mjs';
import {DATABASE_SCHEMA} from '../src/lib/domain/ports/SchemaRepository.js';

const pk = t => DATABASE_SCHEMA.tables[t].columns.find(c => c.key === 'primary').name;
const match = (row, f = {}) => Object.entries(f).every(([k, v]) => row[k] === v);
function memoryStore(seed) {
  const T = Object.fromEntries(Object.keys(DATABASE_SCHEMA.tables).map(t => [t, (seed[t] || []).map(r => ({...r}))]));
  const writes = {n: 0};
  const store = {
    readMany: async reqs => reqs.map(r => r.kind === 'one' ? T[r.name].find(x => match(x, r.filter)) || null
      : r.kind === 'count' ? T[r.name].filter(x => match(x, r.filter)).length : T[r.name].filter(x => match(x, r.filter)).slice(0, r.limit || 5000)),
    one: async (t, f) => T[t].find(x => match(x, f)) || null,
    list: async (t, f, limit = 5000) => T[t].filter(x => match(x, f)).slice(0, limit),
    count: async (t, f) => T[t].filter(x => match(x, f)).length,
    insert: async (t, row) => { writes.n++; T[t].push({...row}); },
    update: async (t, f, fields) => { writes.n++; Object.assign(T[t].find(x => match(x, f)), fields); },
    remove: async (t, f) => { writes.n++; T[t] = T[t].filter(x => !match(x, f)); },
    writeMany: async ops => { writes.n++; for (const o of ops) T[o.table] = T[o.table].filter(x => x[pk(o.table)] !== o.key[pk(o.table)]); }
  };
  return {store, T, writes};
}
const seed = () => ({
  vc_users: [{user_id: 'admin', status: 'ACTIVE', org_id: 'o-unit'}, {user_id: 'test1', status: 'ACTIVE', org_id: 'o-p6vc'}, {user_id: 'test2', status: 'SUSPENDED', org_id: 'o-unit'}],
  vc_user_roles: [{assignment_id: 'r1', user_id: 'admin', role_id: 'SYSTEM_ADMIN', status: 'ACTIVE'}, {assignment_id: 'r2', user_id: 'test1', role_id: 'STAFF', status: 'ACTIVE'}],
  vc_organizations: [{organization_id: 'o-region', name: 'ตำรวจภูธรภาค 6', parent_id: ''}, {organization_id: 'o-unit', name: 'P6VC demo unit', parent_id: 'o-region'},
    {organization_id: 'o-p6vc', name: 'P6VC synthetic org', parent_id: ''}, {organization_id: 'o-real', name: 'สภ.เมือง', parent_id: 'o-region'}],
  vc_settings: [{key: 'retention_days', value: '90'}, {key: 'system_reset_progress', value: '{}'}],
  vc_reference_values: [{reference_id: 'ref1'}, {reference_id: 'ref2'}],
  vc_sessions: [{session_id: 's-admin', user_id: 'admin', status: 'ACTIVE'}, {session_id: 's-old', user_id: 'admin', status: 'REVOKED', revoked_at: 'x'}, {session_id: 's-t1', user_id: 'test1', status: 'ACTIVE'}],
  vc_vehicles: Array.from({length: 900}, (_, i) => ({vehicle_id: 'v' + i})),
  vc_lookup_audit: Array.from({length: 450}, (_, i) => ({audit_id: 'l' + i})),
  vc_change_audit: [{audit_id: 'c1'}]
});
const sha256 = s => createHash('sha256').update(s).digest('hex');
const deps = extra => ({sha256, now: () => '2026-11-29T00:00:00.000Z', id: () => 'id' + Math.random().toString(16).slice(2), ...extra});
const APPLY = {approval: 'INIT_P6VC_ONCE', adminUserId: 'admin', runLabel: 'init-20261201', backupUri: 'gs://p6vc-init-backup/2026-12-01'};

test('INIT-01 PREVIEW writes nothing and shows counts, organizations kept / deleted and the keep-set digest', async () => {
  const {store, writes} = memoryStore(seed());
  const r = await runSystemInit({store, ...deps(), init: {adminUserId: 'admin'}});
  assert.equal(writes.n, 0);
  assert.equal(r.mode, 'PREVIEW'); assert.match(r.keepSetDigest, /^[a-f0-9]{64}$/);
  assert.equal(r.toDelete.vc_vehicles, 900); assert.equal(r.toDelete.vc_users, 2); assert.equal(r.toDelete.vc_sessions, 2);
  assert.deepEqual(r.deletedOrganizations, ['P6VC synthetic org']);
  assert.deepEqual(r.keptOrganizations, ['P6VC demo unit', 'ตำรวจภูธรภาค 6', 'สภ.เมือง'].sort(), "the admin's own unit is kept even with a test-like name");
  assert.deepEqual(r.droppedSettingKeys, ['system_reset_progress']);
});

test('INIT-02 APPLY refuses without the approval or a backup URI — before any write', async () => {
  const {store, writes} = memoryStore(seed());
  const {keepSetDigest} = await runSystemInit({store, ...deps(), init: {adminUserId: 'admin'}});
  await assert.rejects(runSystemInit({store, ...deps(), apply: true, init: {...APPLY, keepDigest: keepSetDigest, approval: 'yes'}}), /INIT_APPROVAL_INVALID/);
  await assert.rejects(runSystemInit({store, ...deps(), apply: true, init: {...APPLY, keepDigest: keepSetDigest, backupUri: ''}}), /INIT_BACKUP_REQUIRED/);
  await assert.rejects(runSystemInit({store, ...deps(), apply: true, init: {...APPLY, keepDigest: keepSetDigest, backupUri: 'https://x'}}), /INIT_BACKUP_REQUIRED/);
  await assert.rejects(runSystemInit({store, ...deps(), apply: true, init: {...APPLY, keepDigest: keepSetDigest, runLabel: 'A B'}}), /INIT_LABEL_INVALID/);
  assert.equal(writes.n, 0);
});

test('INIT-03 the keep set must equal the PREVIEW (logs written in between do not matter, a changed keep set does)', async () => {
  const {store, T} = memoryStore(seed());
  const {keepSetDigest} = await runSystemInit({store, ...deps(), init: {adminUserId: 'admin'}});
  T.vc_lookup_audit.push({audit_id: 'new-log'}); // ordinary traffic after the preview: still the same plan
  T.vc_organizations.push({organization_id: 'o-new', name: 'สภ.ใหม่', parent_id: ''}); // a new kept organization: a different plan
  await assert.rejects(runSystemInit({store, ...deps(), apply: true, init: {...APPLY, keepDigest: keepSetDigest}}), /INIT_PLAN_STALE/);
});

test('INIT-04 APPLY keeps master + the admin (roles, live session) + its organization chain + real organizations; marker, audit, lock released', async () => {
  const {store, T} = memoryStore(seed());
  let trashCalls = 0;
  const media = {trashAll: async () => { trashCalls++; return trashCalls < 3 ? {trashed: 10, more: true} : {trashed: 4, more: false}; }};
  const {keepSetDigest} = await runSystemInit({store, ...deps(), init: {adminUserId: 'admin'}});
  T.vc_lookup_audit.push({audit_id: 'after-preview'});
  const r = await runSystemInit({store, media, ...deps(), apply: true, init: {...APPLY, keepDigest: keepSetDigest}});
  assert.equal(r.result, 'INITIALIZED'); assert.equal(r.status, 'PASS');
  assert.deepEqual(T.vc_users.map(u => u.user_id), ['admin']);
  assert.deepEqual(T.vc_user_roles.map(x => x.assignment_id), ['r1']);
  assert.deepEqual(T.vc_sessions.map(s => s.session_id), ['s-admin']);
  assert.deepEqual(T.vc_organizations.map(o => o.organization_id).sort(), ['o-real', 'o-region', 'o-unit']);
  assert.equal(T.vc_vehicles.length, 0); assert.equal(T.vc_lookup_audit.length, 0, 'logs written after the preview go too');
  assert.equal(T.vc_reference_values.length, 2, 'master kept');
  assert.deepEqual(T.vc_settings.map(s => s.key).sort(), ['retention_days', INIT_MARKER_KEY].sort(), 'stale reset progress dropped, lock released');
  const marker = JSON.parse(T.vc_settings.find(s => s.key === INIT_MARKER_KEY).value);
  assert.equal(marker.backupUri, APPLY.backupUri); assert.equal(marker.label, APPLY.runLabel);
  assert.deepEqual(T.vc_change_audit.map(a => a.action), ['SYSTEM_INIT']);
  assert.equal(r.drive.trashed, 24); assert.equal(trashCalls, 3, 'INIT-06 Drive is looped until more:false');
});

test('INIT-05 a second run answers SYSTEM_ALREADY_INITIALIZED and writes nothing', async () => {
  const {store, writes} = memoryStore({...seed(), vc_settings: [{key: INIT_MARKER_KEY, value: JSON.stringify({at: '2026-12-01'})}]});
  const r = await runSystemInit({store, ...deps(), apply: true, init: APPLY});
  assert.equal(r.result, 'SYSTEM_ALREADY_INITIALIZED'); assert.equal(writes.n, 0);
});

test('INIT-07 a lock of another run refuses; the same label resumes; a non-admin id is refused', async () => {
  const lock = l => ({key: INIT_LOCK_KEY, value: JSON.stringify({label: l})});
  const a = memoryStore({...seed(), vc_settings: [{key: 'retention_days', value: '90'}, lock('init-other')]});
  const p = await runSystemInit({store: a.store, ...deps(), init: {adminUserId: 'admin'}});
  assert.equal(p.lockHeld, true);
  await assert.rejects(runSystemInit({store: a.store, ...deps(), apply: true, init: {...APPLY, keepDigest: p.keepSetDigest}}), /INIT_IN_PROGRESS/);
  const b = memoryStore({...seed(), vc_settings: [{key: 'retention_days', value: '90'}, lock(APPLY.runLabel)]});
  const p2 = await runSystemInit({store: b.store, ...deps(), init: {adminUserId: 'admin'}});
  assert.equal((await runSystemInit({store: b.store, ...deps(), apply: true, init: {...APPLY, keepDigest: p2.keepSetDigest}})).result, 'INITIALIZED');
  await assert.rejects(runSystemInit({store: memoryStore(seed()).store, ...deps(), init: {adminUserId: 'test1'}}), /INIT_ADMIN_INVALID/);
});

test('RESET-G1/G2 the test-data reset refuses for good after the init marker, and while an init runs (also a resumed execute)', async () => {
  const actor = {userId: 'admin', user: {password_hash: 'x'}, sessionId: 's-admin'};
  const ctxOf = store => ({store, resetEnabled: true, sha256, passwords: {verify: async () => true}, now: () => '2026-11-29T00:00:00.000Z', id: () => 'id'});
  for (const key of [INIT_MARKER_KEY, INIT_LOCK_KEY]) {
    const {store, writes} = memoryStore({...seed(), vc_settings: [{key, value: '{}'},
      {key: 'system_reset_progress', value: JSON.stringify({actorId: 'admin', planDigest: 'd', keepUsers: true, keepCampaigns: false, startedAt: '2026-11-29T00:00:00.000Z', deleted: 1, deleteByTable: {vc_vehicles: 900}})}]});
    await assert.rejects(resetPreview({}, actor, ctxOf(store)), /OPERATION_DISABLED/, key + ': preview');
    await assert.rejects(resetExecute({confirmation: 'RESET P6VC', password: 'x', planDigest: 'd'}, actor, ctxOf(store)), /OPERATION_DISABLED/, key + ': resumed execute');
    assert.equal(writes.n, 0);
  }
});

// VC-ADR-063: the settings screen shows the two use cases from the rows system.config.get already reads
test('INIT-08 system.config.get carries the lifecycle view: init status (no ids of people) and whether the test-data reset is available', async () => {
  const {systemLifecycleView} = await import('../src/use-cases/system-init.mjs');
  const marker = {key: INIT_MARKER_KEY, value: JSON.stringify({at: '2026-11-29T13:14:20.085Z', label: 'init-20261129', adminUserId: 'admin', backupUri: 'gs://b/init-20261129'})};
  const done = systemLifecycleView([marker], true);
  assert.deepEqual(done, {init: {status: 'INITIALIZED', at: '2026-11-29T13:14:20.085Z', runLabel: 'init-20261129', backupUri: 'gs://b/init-20261129'},
    testDataReset: {available: false, reason: 'SYSTEM_INITIALIZED'}});
  assert.ok(!JSON.stringify(done).includes('admin'), 'no user id in the view');
  assert.deepEqual(systemLifecycleView([{key: INIT_LOCK_KEY, value: '{}'}], true).testDataReset, {available: false, reason: 'INIT_IN_PROGRESS'});
  assert.equal(systemLifecycleView([{key: INIT_LOCK_KEY, value: '{}'}], true).init.status, 'IN_PROGRESS');
  assert.deepEqual(systemLifecycleView([], true), {init: {status: 'NOT_INITIALIZED', at: '', runLabel: '', backupUri: ''}, testDataReset: {available: true, reason: ''}});
  assert.deepEqual(systemLifecycleView([], false).testDataReset, {available: false, reason: 'SERVER_SWITCH_OFF'});

  const {configGet} = await import('../src/use-cases/settings.mjs');
  const {createLogManager} = await import('../src/lib/application/logging/LogManager.js');
  const {defaultLogPolicy} = await import('../src/lib/domain/policies/LogPolicy.js');
  const store = {readMany: async () => { throw new Error('COUNT_UNSUPPORTED'); }, list: async () => [{key: 'retention_days', value: '90'}, marker]};
  const got = await configGet({}, null, {store, logs: createLogManager({policy: () => defaultLogPolicy(), now: () => ''}), now: () => '', id: () => 'x', resetEnabled: true});
  assert.equal(got.retention_days, '90', 'the settings view is unchanged');
  assert.deepEqual(got.systemLifecycle, done);
});
