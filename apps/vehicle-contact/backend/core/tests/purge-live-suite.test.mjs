// 2026-12-02 owner (ข): the live suite purges exactly what its run created (ids from its report), guarded by the synthetic
// signature of every root row; audit/log tables are kept; Drive files go through a journal request to the nightly housekeeping.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planPurge, purgeOps, KEPT_TABLES} from '../scripts/purge-live-suite-run.mjs';

const TAG = 'mabc123';
function world(over = {}) {
  const t = {
    vc_users: [{user_id: 'u1', username_normalized: 'p6vc_reg_' + TAG}, {user_id: 'u2', username_normalized: 'p6vc_staff_' + TAG}, {user_id: 'admin', username_normalized: 'p6vc-live-suite'}],
    vc_user_roles: [{assignment_id: 'a1', user_id: 'u1'}, {assignment_id: 'a-admin', user_id: 'admin'}],
    vc_sessions: [{session_id: 's1', user_id: 'u1'}, {session_id: 's-admin', user_id: 'admin'}],
    vc_user_identities: [], vc_user_permissions: [],
    vc_organizations: [{organization_id: 'o1', name: 'P6VC Automated Updated ' + TAG}, {organization_id: 'o-real', name: 'สภ.จริง'}],
    vc_campaigns: [{campaign_id: 'c1'}, {campaign_id: 'c-real'}],
    vc_registration_requests: [{request_id: 'r1', campaign_id: 'c1', application_json: JSON.stringify({plate_normalized: 'TST12345678', model: 'AUTOMATED'})},
      {request_id: 'r-real', campaign_id: 'c-real', application_json: JSON.stringify({plate_normalized: 'กข1234', model: 'X'})}],
    vc_photo_staging: [{photo_id: 'st1', campaign_id: 'c1', storage_ref: 'f-st1'}, {photo_id: 'st-real', campaign_id: 'c-real', storage_ref: 'f-real'}],
    vc_vehicles: [{vehicle_id: 'v1', model: 'AUTOMATED', plate_normalized: 'TST12345678'}, {vehicle_id: 'v-real', model: 'X', plate_normalized: 'กข1234'}],
    vc_vehicle_contacts: [{contact_id: 'ct1', vehicle_id: 'v1'}], vc_qr_tokens: [{qr_id: 'q1', vehicle_id: 'v1'}, {qr_id: 'q2', vehicle_id: 'v1'}],
    vc_vehicle_photos: [{photo_id: 'vp1', vehicle_id: 'v1', storage_ref: 'f-st1'}, {photo_id: 'vp2', vehicle_id: 'v1', storage_ref: 'f-new'}],
    vc_change_requests: [{change_id: 'ch1', vehicle_id: 'v1'}], vc_retention_jobs: [{job_id: 'j1', vehicle_id: 'v1'}],
    ...over
  };
  const list = async (table, filter) => (t[table] || []).filter(r => Object.entries(filter).every(([k, v]) => r[k] === v));
  return {t, list};
}
const created = {tag: TAG, userIds: ['u1', 'u2'], organizationId: 'o1', campaignId: 'c1', vehicleId: 'v1', requestId: 'r1', changeId: 'ch1'};
const ids = plan => plan.deletes.map(d => d.table + '/' + d.id).sort();

test('PURGE-01 deletes exactly the run\'s rows and their children; never the admin, real rows or audit tables', async () => {
  const plan = await planPurge(created, world().list);
  assert.equal(plan.refused, null);
  assert.deepEqual(ids(plan), ['vc_campaigns/c1', 'vc_change_requests/ch1', 'vc_organizations/o1', 'vc_photo_staging/st1', 'vc_qr_tokens/q1', 'vc_qr_tokens/q2',
    'vc_registration_requests/r1', 'vc_retention_jobs/j1', 'vc_sessions/s1', 'vc_user_roles/a1', 'vc_users/u1', 'vc_users/u2',
    'vc_vehicle_contacts/ct1', 'vc_vehicle_photos/vp1', 'vc_vehicle_photos/vp2', 'vc_vehicles/v1']);
  assert.deepEqual(plan.files.sort(), ['f-new', 'f-st1'], 'each file once');
  assert.ok(!plan.deletes.some(d => KEPT_TABLES.includes(d.table)));
});

test('PURGE-02 a root row without the synthetic signature refuses the WHOLE purge', async () => {
  const notSuiteUser = world({vc_users: [{user_id: 'u1', username_normalized: 'somchai'}]});
  assert.match((await planPurge(created, notSuiteUser.list)).refused, /^USER_NOT_SUITE/);
  const realOrg = world({vc_organizations: [{organization_id: 'o1', name: 'สภ.จริง'}]});
  assert.equal((await planPurge(created, realOrg.list)).refused, 'ORGANIZATION_NOT_SUITE');
  const realVehicle = world({vc_vehicles: [{vehicle_id: 'v1', model: 'CAMRY', plate_normalized: 'กข1234'}]});
  assert.equal((await planPurge(created, realVehicle.list)).refused, 'VEHICLE_NOT_SUITE');
  const realRequest = world({vc_registration_requests: [{request_id: 'r9', campaign_id: 'c1', application_json: JSON.stringify({plate_normalized: 'กข1', model: 'X'})}]});
  const p = await planPurge(created, realRequest.list);
  assert.equal(p.refused, 'REQUEST_NOT_SUITE'); assert.deepEqual([p.deletes, p.files], [[], []], 'nothing at all');
  assert.equal((await planPurge({...created, tag: ''}, world().list)).refused, 'NO_RUN_TAG');
  assert.equal((await planPurge(null, world().list)).refused, 'NO_RUN_TAG');
});

test('PURGE-03 more rows than one run can make → refused; an already purged run plans nothing (re-run safe)', async () => {
  const many = world({vc_qr_tokens: Array.from({length: 11}, (_, i) => ({qr_id: 'q' + i, vehicle_id: 'v1'}))});
  assert.equal((await planPurge(created, many.list)).refused, 'TOO_MANY:vc_qr_tokens');
  const empty = Object.fromEntries(Object.keys(world().t).map(k => [k, []]));
  const plan = await planPurge(created, world(empty).list);
  assert.deepEqual([plan.refused, plan.deletes, plan.files], [null, [], []]);
});

test('PURGE-04 ops: removes by primary key + one FILE_CLEANUP_REQUIRED journal request per file (for the nightly housekeeping)', async () => {
  const plan = await planPurge(created, world().list);
  let n = 0;
  const ops = purgeOps(plan, {now: () => 'T', id: () => 'e' + (++n), tag: TAG});
  assert.deepEqual(ops.find(o => o.table === 'vc_users'), {op: 'remove', table: 'vc_users', key: {user_id: 'u1'}});
  const journal = ops.filter(o => o.op === 'insert');
  assert.equal(journal.length, 2);
  assert.deepEqual(journal.map(o => [o.table, o.data.status, JSON.parse(o.data.detail_json).storageRef]).sort(),
    [['vc_operation_journal', 'FILE_CLEANUP_REQUIRED', 'f-new'], ['vc_operation_journal', 'FILE_CLEANUP_REQUIRED', 'f-st1']]);
});
