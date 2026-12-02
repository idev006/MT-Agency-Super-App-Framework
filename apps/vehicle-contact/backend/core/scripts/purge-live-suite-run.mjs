// Purge ONE live-suite run (owner 2026-12-02, option (ข) "บัญชีทดสอบเฉพาะ" + standing approval to delete what the suite created).
// Deletes exactly the rows a run created — found from the ids its own report recorded (report.created), never by name — and
// their child rows; the Drive files of those rows get a FILE_CLEANUP_REQUIRED request in the operation journal, which the
// nightly housekeeping turns into "move to the Drive trash" (30-day undo). Audit / log tables are KEPT (evidence; they expire
// by the log policy). Guarded: every root row must carry the suite's synthetic signature, or NOTHING is deleted.
// Dry run by default; --apply writes ONE all-or-nothing commit, then re-plans to prove nothing is left.
// Usage (repo root): node apps/vehicle-contact/backend/core/scripts/purge-live-suite-run.mjs [--report <path>] [--apply]
// Gate for --apply: P6VC_ALLOW_SUITE_PURGE=PURGE_SUITE_RUN_ROWS. Prints counts and 8-char id prefixes only.
const MAX_OPS = 450; // one Firestore commit (limit 500)
const CAP = Object.freeze({vc_photo_staging: 20, vc_registration_requests: 3, vc_vehicle_contacts: 5, vc_qr_tokens: 10, vc_vehicle_photos: 10,
  vc_change_requests: 5, vc_retention_jobs: 3, vc_sessions: 40, vc_user_roles: 10, vc_user_identities: 5, vc_user_permissions: 10});
const USER_CHILDREN = ['vc_user_identities', 'vc_user_roles', 'vc_user_permissions', 'vc_sessions'];
const VEHICLE_CHILDREN = ['vc_vehicle_contacts', 'vc_qr_tokens', 'vc_vehicle_photos', 'vc_change_requests', 'vc_retention_jobs'];
const PK = Object.freeze({vc_users: 'user_id', vc_user_identities: 'identity_id', vc_user_roles: 'assignment_id', vc_user_permissions: 'assignment_id',
  vc_sessions: 'session_id', vc_organizations: 'organization_id', vc_campaigns: 'campaign_id', vc_photo_staging: 'photo_id',
  vc_registration_requests: 'request_id', vc_vehicles: 'vehicle_id', vc_vehicle_contacts: 'contact_id', vc_qr_tokens: 'qr_id',
  vc_vehicle_photos: 'photo_id', vc_change_requests: 'change_id', vc_retention_jobs: 'job_id'});
export const KEPT_TABLES = Object.freeze(['vc_change_audit', 'vc_lookup_audit', 'vc_security_events', 'vc_operation_journal', 'vc_idempotency', 'vc_rate_limits']);

// created = report.created; list(table, filter) → rows. → {deletes:[{table,id}], files:[ref], refused:null|reason}
export async function planPurge(created, list) {
  const out = {deletes: [], files: [], refused: null};
  const refuse = r => { out.refused = r; out.deletes = []; out.files = []; return out; };
  if (!created || !/^[a-z0-9]{6,12}$/.test(String(created.tag || ''))) return refuse('NO_RUN_TAG');
  const add = (table, rows) => { if (CAP[table] && rows.length > CAP[table]) throw new Error('TOO_MANY:' + table);
    for (const r of rows) out.deletes.push({table, id: String(r[PK[table]])}); };
  try {
    for (const userId of created.userIds || []) {
      const [u] = await list('vc_users', {user_id: userId});
      if (!u) continue; // already purged
      // the stored column is username_normalized (vc_users has no `username`)
      const name = String(u.username_normalized || '');
      if (!name.startsWith('p6vc_') || !name.endsWith('_' + created.tag)) return refuse('USER_NOT_SUITE:' + String(userId).slice(0, 8));
      for (const t of USER_CHILDREN) add(t, await list(t, {user_id: userId}));
      add('vc_users', [u]);
    }
    if (created.organizationId) {
      const [o] = await list('vc_organizations', {organization_id: created.organizationId});
      if (o) { if (!String(o.name || '').startsWith('P6VC Automated ')) return refuse('ORGANIZATION_NOT_SUITE'); add('vc_organizations', [o]); }
    }
    let vehicle = null;
    if (created.vehicleId) {
      [vehicle] = await list('vc_vehicles', {vehicle_id: created.vehicleId});
      if (vehicle && (vehicle.model !== 'AUTOMATED' || !String(vehicle.plate_normalized || '').startsWith('TST'))) return refuse('VEHICLE_NOT_SUITE');
    }
    if (created.campaignId) {
      const [c] = await list('vc_campaigns', {campaign_id: created.campaignId});
      const requests = await list('vc_registration_requests', {campaign_id: created.campaignId});
      // every request of the campaign must be the suite's own synthetic one (plate TST…, model AUTOMATED)
      for (const r of requests) if (!/"plate[^"]*":"TST\d+"/.test(String(r.application_json || '')) || !/AUTOMATED/.test(String(r.application_json || ''))) return refuse('REQUEST_NOT_SUITE');
      const staging = await list('vc_photo_staging', {campaign_id: created.campaignId});
      add('vc_registration_requests', requests); add('vc_photo_staging', staging);
      for (const s of staging) if (s.storage_ref) out.files.push(String(s.storage_ref));
      if (c) add('vc_campaigns', [c]);
    }
    if (vehicle) {
      for (const t of VEHICLE_CHILDREN) {
        const rows = await list(t, {vehicle_id: vehicle.vehicle_id});
        add(t, rows);
        if (t === 'vc_vehicle_photos') for (const p of rows) if (p.storage_ref) out.files.push(String(p.storage_ref));
      }
      add('vc_vehicles', [vehicle]);
    }
  } catch (e) { return refuse(String(e.message || e)); }
  out.files = [...new Set(out.files)];
  if (out.deletes.length + out.files.length > MAX_OPS) return refuse('TOO_MANY_OPS');
  return out;
}

export function purgeOps(plan, {now, id, tag}) {
  return [...plan.deletes.map(d => ({op: 'remove', table: d.table, key: {[PK[d.table]]: d.id}})),
    ...plan.files.map(ref => ({op: 'insert', table: 'vc_operation_journal', data: {event_id: id(), operation: 'live-suite.purge', entity_id: tag,
      actor_id: 'live-suite-purge', status: 'FILE_CLEANUP_REQUIRED', detail_json: JSON.stringify({storageRef: ref}), created_at: now()}}))];
}

const summary = plan => { const by = {}; for (const d of plan.deletes) by[d.table] = (by[d.table] || 0) + 1; return by; };

// ---- CLI ----
import path from 'node:path';
import {fileURLToPath} from 'node:url';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await import('../../gas/scripts/load-env.mjs');
  const fs = await import('node:fs');
  const crypto = await import('node:crypto');
  const apply = process.argv.includes('--apply');
  const at = process.argv.indexOf('--report');
  const reportPath = at > 0 ? process.argv[at + 1] : path.join(process.cwd(), 'test-results', 'p6vc-live-owner-dev-regression.json');
  const outPath = path.join(process.cwd(), 'test-results', 'p6vc-live-suite-purge.json');
  const result = {status: 'RUNNING', mode: apply ? 'APPLY' : 'DRY_RUN', startedAt: new Date().toISOString(), keptTables: KEPT_TABLES, secretsExposed: false};
  const save = () => { fs.mkdirSync(path.dirname(outPath), {recursive: true}); fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n'); };
  const finish = (status, extra = {}) => { Object.assign(result, {status, finishedAt: new Date().toISOString()}, extra); save();
    console.log('PURGE ' + JSON.stringify({status, mode: result.mode, deleted: result.deleted, files: result.files, refused: result.refused, left: result.left}));
    if (!['PASS', 'NOTHING_TO_PURGE', 'DRY_RUN'].includes(status)) process.exitCode = 1; };
  let created = null;
  try { created = JSON.parse(fs.readFileSync(reportPath, 'utf8')).created || null; } catch { /* below */ }
  if (!created) finish('REFUSED', {refused: 'NO_REPORT_CREATED_IDS'});
  else if (apply && process.env.P6VC_ALLOW_SUITE_PURGE !== 'PURGE_SUITE_RUN_ROWS') finish('REFUSED', {refused: 'MISSING_PURGE_GATE'});
  else {
    const {Firestore} = await import('@google-cloud/firestore');
    const {createSdkGateway} = await import('../src/adapters/firestore/sdk-gateway.mjs');
    const {createFirestoreStoreAsync} = await import('../src/adapters/firestore/store.mjs');
    const db = new Firestore({projectId: process.env.FIRESTORE_PROJECT_ID, databaseId: process.env.FIRESTORE_DATABASE_ID || '(default)'});
    const store = createFirestoreStoreAsync({gateway: createSdkGateway({db})});
    // reads: plain equality queries (no ordering → no composite index); writes: the core store (same rules: _seq, TTL)
    const list = async (t, f) => { const [[k, v]] = Object.entries(f);
      return (await db.collection(t).where(k, '==', v).limit(100).get()).docs.map(d => d.data()); };
    const plan = await planPurge(created, list);
    result.tag = created.tag; result.plan = summary(plan); result.files = plan.files.length;
    result.sample = plan.deletes.slice(0, 12).map(d => d.table + '/' + d.id.slice(0, 8));
    if (plan.refused) finish('REFUSED', {refused: plan.refused});
    // nothing left (an early-failed run created nothing, or this run was purged already): in APPLY that is a pass
    else if (!plan.deletes.length && !plan.files.length) finish(apply ? 'PASS' : 'NOTHING_TO_PURGE', {deleted: 0, left: 0});
    else if (!apply) finish('DRY_RUN');
    else {
      await store.writeMany(purgeOps(plan, {now: () => new Date().toISOString(), id: () => crypto.randomUUID(), tag: created.tag}));
      const after = await planPurge(created, list);
      result.deleted = plan.deletes.length;
      result.left = after.deletes.length;
      finish(after.refused || after.deletes.length ? 'FAIL' : 'PASS');
    }
  }
}
