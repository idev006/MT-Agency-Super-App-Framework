// UC-ADMIN-05 (VC-ADR-062): initialize the system before go-live — a one-time Cloud Run Job `system-init`, run only from the
// manual workflow (no web button, no API operation). The ONE owner of the init state:
//   marker  vc_settings key system_initialized    — written once at the end; from then on the test-data reset
//                                                   (UC-ADMIN-04, system.reset.*) answers OPERATION_DISABLED for good
//   lock    vc_settings key system_init_in_progress — held while an APPLY runs; the reset refuses while it exists
// Keep rule (the owner's "init database คงไว้แต่ ตารางที่เป็น master", 2026-11-25, + the review of 2026-11-29): master tables,
// ONE named admin (an ACTIVE SYSTEM_ADMIN) with its roles / permissions / identities / live sessions, the admin's organization
// and its parent chain, every organization that is not a test one (P6VC*, CR probe*). Everything else goes; stale settings
// rows of the test era too. PREVIEW never writes. APPLY needs: the typed approval, the keep-set digest of the PREVIEW, a run
// label, and the URI of a SUCCESSFUL Firestore export (the backup is the record of what was deleted).
import {RESET_MASTER_TABLES, RESET_TABLES} from '../lib/application/use-cases/SystemResetOperations.js';
import {DATABASE_SCHEMA} from '../lib/domain/ports/SchemaRepository.js';

export const INIT_MARKER_KEY = 'system_initialized';
export const INIT_LOCK_KEY = 'system_init_in_progress';
export const INIT_APPROVAL = 'INIT_P6VC_ONCE';
export const DROP_SETTINGS = Object.freeze(['system_reset_progress']); // test-era rows that must not survive the init
export const USER_TABLES = Object.freeze(['vc_user_roles', 'vc_user_permissions', 'vc_user_identities']);
// VC-ADR-068: history the law asks for — never deleted while the system is in real use (UC-ADMIN-06/07)
export const AUDIT_TABLES = Object.freeze(['vc_change_audit', 'vc_lookup_audit', 'vc_security_events']);
export const CHUNK = 400;
export const SMALL_LIMIT = 4000; // users / organizations / settings are read row by row
// test organizations: P6VC* / CR probe* (automation) and "… (สาธิต)" (the demo set, VC-ADR-068)
const DEMO_SUFFIX = /\(สาธิต\)\s*$/;
export const isTestOrganization = o => /^(P6VC|CR probe)/.test(String(o.name || '')) || DEMO_SUFFIX.test(String(o.name || ''));
export const pk = t => DATABASE_SCHEMA.tables[t].columns.find(c => c.key === 'primary').name;
export const read = row => { try { return row ? JSON.parse(row.value) : null; } catch { return {}; } };

// the settings screen's view of UC-ADMIN-04 / UC-ADMIN-05 (VC-ADR-063), from the vc_settings rows system.config.get already
// reads: no extra read, no ids of people. resetEnabled = the server switch P6VC_SYSTEM_RESET; the marker / lock turn it off too.
export function systemLifecycleView(rows, resetEnabled) {
  const row = key => (rows || []).find(r => r && r.key === key) || null;
  const markerRow = row(INIT_MARKER_KEY), m = read(markerRow) || {};
  const inProgress = Boolean(row(INIT_LOCK_KEY));
  return {
    init: markerRow ? {status: 'INITIALIZED', at: String(m.at || ''), runLabel: String(m.label || ''), backupUri: String(m.backupUri || '')}
      : {status: inProgress ? 'IN_PROGRESS' : 'NOT_INITIALIZED', at: '', runLabel: '', backupUri: ''},
    testDataReset: {available: Boolean(resetEnabled) && !markerRow && !inProgress,
      reason: markerRow ? 'SYSTEM_INITIALIZED' : inProgress ? 'INIT_IN_PROGRESS' : resetEnabled ? '' : 'SERVER_SWITCH_OFF'}
  };
}

// the guard of UC-ADMIN-04: called at the very top of system.reset.preview / execute (also when an execute resumes)
export async function assertNotInitialized(store) {
  const [marker, lock] = await store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: INIT_MARKER_KEY}},
    {kind: 'one', name: 'vc_settings', filter: {key: INIT_LOCK_KEY}}]);
  if (marker || lock) throw new Error('OPERATION_DISABLED');
}

// PREVIEW plan: small tables row by row, big ones by COUNT; the digest binds WHAT IS KEPT (not counts, which logs change)
async function planInit({store, sha256, adminUserId}) {
  const [users, roles, orgs, settings, marker, lock] = await store.readMany([
    {kind: 'list', name: 'vc_users', limit: SMALL_LIMIT}, {kind: 'list', name: 'vc_user_roles', limit: SMALL_LIMIT},
    {kind: 'list', name: 'vc_organizations', limit: SMALL_LIMIT}, {kind: 'list', name: 'vc_settings', limit: SMALL_LIMIT},
    {kind: 'one', name: 'vc_settings', filter: {key: INIT_MARKER_KEY}}, {kind: 'one', name: 'vc_settings', filter: {key: INIT_LOCK_KEY}}]);
  if ([users, roles, orgs, settings].some(rows => rows.length >= SMALL_LIMIT)) throw new Error('INIT_PLAN_TOO_LARGE');
  if (marker) return {initialized: true, marker: read(marker)};
  return {initialized: false, lock: read(lock), ...keepPlanFrom({users, roles, orgs, settings, adminUserId, sha256, transientSettings: [INIT_LOCK_KEY]})};
}

// the ONE keep rule (UC-ADMIN-05 init, UC-ADMIN-06/07 lifecycle): master tables, the named admin (an ACTIVE SYSTEM_ADMIN)
// with its organization + parent chain, and every organization that is not a test one; isDemoOrg adds organizations to
// delete (UC-ADMIN-07: made after the latest demo run). transientSettings: keys that never count in the kept set.
export function keepPlanFrom({users, roles, orgs, settings, adminUserId, sha256, isDemoOrg = () => false, transientSettings = []}) {
  const admin = users.find(u => String(u.user_id) === String(adminUserId));
  const isSysAdmin = admin && admin.status === 'ACTIVE'
    && roles.some(r => String(r.user_id) === String(admin.user_id) && r.role_id === 'SYSTEM_ADMIN' && r.status === 'ACTIVE');
  if (!isSysAdmin) throw new Error('INIT_ADMIN_INVALID');
  // the admin's organization + its parent chain are always kept (a real unit's parent must not vanish)
  const byId = new Map(orgs.map(o => [String(o.organization_id), o]));
  const chain = new Set();
  for (let id = String(admin.org_id || ''), hops = 0; id && byId.has(id) && !chain.has(id) && hops < 50; hops++) { chain.add(id); id = String(byId.get(id).parent_id || ''); }
  const keepOrg = o => chain.has(String(o.organization_id)) || (!isTestOrganization(o) && !isDemoOrg(o));
  const keptOrgs = orgs.filter(keepOrg), deletedOrgs = orgs.filter(o => !keepOrg(o));
  const keptOrgIds = new Set(keptOrgs.map(o => String(o.organization_id)));
  const warnings = keptOrgs.filter(o => o.parent_id && !keptOrgIds.has(String(o.parent_id))).map(o => 'KEPT_ORG_PARENT_DELETED:' + o.name);
  const keptSettings = settings.map(s => s.key).filter(k => !DROP_SETTINGS.includes(k) && !transientSettings.includes(k)).sort();
  const keepSet = {adminUserId: String(admin.user_id), organizations: [...keptOrgIds].sort(), settings: keptSettings};
  return {admin, keepOrg, keepSet, digest: sha256(JSON.stringify(keepSet)),
    report: {keptOrganizations: keptOrgs.map(o => o.name).sort(), deletedOrganizations: deletedOrgs.map(o => o.name).sort(), warnings,
      keptSettingKeys: keptSettings, droppedSettingKeys: settings.map(s => s.key).filter(k => DROP_SETTINGS.includes(k)).sort()}};
}

// which rows of a table go (null = the whole table is kept). plan.keepAudit (real use): the history tables stay;
// plan.dropSettings: more vc_settings keys that go (lifecycle work rows)
export function goes(t, plan) {
  const me = plan.keepSet.adminUserId;
  if (plan.keepAudit && AUDIT_TABLES.includes(t)) return null;
  if (t === 'vc_settings') return r => DROP_SETTINGS.includes(r.key) || (plan.dropSettings || []).includes(r.key);
  if (RESET_MASTER_TABLES.includes(t)) return null;
  if (t === 'vc_users' || USER_TABLES.includes(t)) return r => String(r.user_id) !== me;
  if (t === 'vc_sessions') return r => String(r.user_id) !== me || r.status !== 'ACTIVE' || Boolean(r.revoked_at);
  if (t === 'vc_organizations') return r => !plan.keepOrg(r);
  return () => true;
}

export async function countToDelete(store, plan) {
  const counts = {};
  for (const t of RESET_TABLES) {
    const rule = goes(t, plan);
    if (!rule) continue;
    const n = ['vc_users', 'vc_organizations', 'vc_settings', ...USER_TABLES].includes(t)
      ? (await store.list(t, {}, SMALL_LIMIT)).filter(rule).length
      : t === 'vc_sessions' ? Math.max(0, (await store.count(t)) - (await store.list(t, {user_id: plan.keepSet.adminUserId}, SMALL_LIMIT)).filter(r => !rule(r)).length)
        : await store.count(t);
    if (n) counts[t] = n;
  }
  return counts;
}

// delete every row the plan says goes, table by table in chunks of CHUNK (the init and the lifecycle job share it)
export async function deleteByPlan(store, plan, toDelete) {
  let deleted = 0;
  const byTable = {};
  for (const t of RESET_TABLES) {
    const rule = goes(t, plan);
    if (!rule || !toDelete[t]) continue;
    for (;;) {
      const rows = await store.list(t, {}, CHUNK);
      const gone = rows.filter(rule);
      if (gone.length) {
        await store.writeMany(gone.map(r => ({op: 'remove', table: t, key: {[pk(t)]: r[pk(t)]}})));
        deleted += gone.length; byTable[t] = (byTable[t] || 0) + gone.length;
      }
      if (rows.length < CHUNK || !gone.length) break;
    }
  }
  return {deleted, byTable};
}

export async function trashAllPhotos(media) {
  if (!media || typeof media.trashAll !== 'function') return {status: 'NOT_AVAILABLE', trashed: 0, calls: 0};
  let trashed = 0, calls = 0;
  for (; calls < 200; calls++) { // the bridge stops after ~25 s and answers more:true (DrivePhotos.js) — loop until done
    const r = await media.trashAll();
    trashed += Number(r?.trashed) || 0;
    if (r?.more !== true) return {status: 'DONE', trashed, calls: calls + 1};
  }
  return {status: 'PARTIAL', trashed, calls};
}

// the job: ({store, media, apply, init: {approval, adminUserId, keepDigest, runLabel, backupUri}, sha256, now, id}) → report (counts only)
export async function runSystemInit({store, media, apply = false, init = {}, sha256, now, id}) {
  const plan = await planInit({store, sha256, adminUserId: init.adminUserId});
  if (plan.initialized) return {status: 'PASS', mode: apply ? 'APPLY' : 'PREVIEW', result: 'SYSTEM_ALREADY_INITIALIZED', initializedAt: plan.marker?.at || ''};
  const toDelete = await countToDelete(store, plan);
  const preview = {mode: 'PREVIEW', keepSetDigest: plan.digest, toDelete, deleteTotal: Object.values(toDelete).reduce((s, n) => s + n, 0),
    lockHeld: Boolean(plan.lock), ...plan.report};
  if (!apply) return {status: 'PASS', ...preview};
  // APPLY guards — nothing is written before every one of them passes
  if (init.approval !== INIT_APPROVAL) throw new Error('INIT_APPROVAL_INVALID');
  if (!/^gs:\/\/[a-z0-9][a-z0-9._-]{1,220}\/\S+$/.test(String(init.backupUri || ''))) throw new Error('INIT_BACKUP_REQUIRED');
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(String(init.runLabel || ''))) throw new Error('INIT_LABEL_INVALID');
  if (init.keepDigest !== plan.digest) throw new Error('INIT_PLAN_STALE');
  if (plan.lock && plan.lock.label !== init.runLabel) throw new Error('INIT_IN_PROGRESS'); // the same label resumes a broken run
  const lockRow = {value: JSON.stringify({label: init.runLabel, adminUserId: plan.keepSet.adminUserId, backupUri: init.backupUri, startedAt: now()}),
    updated_by: 'system-init', updated_at: now()};
  if (plan.lock) await store.update('vc_settings', {key: INIT_LOCK_KEY}, lockRow);
  else await store.insert('vc_settings', {key: INIT_LOCK_KEY, ...lockRow});
  const {deleted, byTable} = await deleteByPlan(store, plan, toDelete);
  const drive = await trashAllPhotos(media);
  const marker = {at: now(), label: init.runLabel, adminUserId: plan.keepSet.adminUserId, backupUri: init.backupUri, deleted, drive: drive.status};
  await store.insert('vc_settings', {key: INIT_MARKER_KEY, value: JSON.stringify(marker), updated_by: 'system-init', updated_at: now()});
  await store.insert('vc_change_audit', {audit_id: id(), actor_id: plan.keepSet.adminUserId, entity_type: 'administration', entity_id: 'GLOBAL',
    action: 'SYSTEM_INIT', redacted_summary: `SYSTEM_INIT deleted=${deleted} drive=${drive.status} trashed=${drive.trashed} label=${init.runLabel}`,
    correlation_id: id().slice(0, 16), created_at: now()});
  await store.remove('vc_settings', {key: INIT_LOCK_KEY});
  return {status: drive.status === 'PARTIAL' ? 'PARTIAL' : 'PASS', mode: 'APPLY', result: 'INITIALIZED', deleted, deletedByTable: byTable,
    drive, keptOrganizations: plan.report.keptOrganizations.length, warnings: plan.report.warnings};
}
