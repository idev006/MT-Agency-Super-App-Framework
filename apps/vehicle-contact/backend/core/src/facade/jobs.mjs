// Scheduled jobs of the Node core (VC-ADR-046 phase 2c): each job is a shared flow run on the core's store and ports, so
// GAS keeps only the photo bridge. A job never prints data — its report is counters and short id prefixes.
import {runFlowAsync} from '../lib/application/flows/FlowRunner.js';
import {drivePhotoHousekeepingFlow} from '../lib/application/flows/DrivePhotoHousekeepingFlow.js';
import {drivePhotoAuditFlow} from '../lib/application/flows/DrivePhotoAuditFlow.js';
import {pendingExpiryFlow, approvedTrimFlow} from '../lib/application/flows/RequestLifecycleFlow.js';
import {randomBytes, createHash} from 'node:crypto';
import {runNightlyBackup} from '../use-cases/nightly-backup.mjs';
import {backfillPlateParts} from '../use-cases/plate-parts.mjs';
import {backfillPhoneNumbers} from '../use-cases/phone-number.mjs';
import {systemHealth} from '../lib/api/groups/system/SystemGroup.js';
import {retentionExecute} from '../use-cases/photos-retention-audit.mjs';
import {DATA_LIFECYCLE_KEY, readDataLifecycle, DELETE_PER_RUN, RETENTION_ACTOR} from '../lib/domain/policies/DataLifecyclePolicy.js';
import {runReferenceSeedJob} from './reference-seed.mjs';
import {runAdminTool} from './admin-tools.mjs';
import {runSystemInit} from '../use-cases/system-init.mjs';
import {runLifecycleJob} from '../use-cases/system-lifecycle-job.mjs';
import {DISK_STAGE} from './backup-stage-disk.mjs'; // VC-ADR-081
import {issueSessionFlow} from '../lib/application/flows/AuthFlows.js';
import {createCoreFacade} from './operations.mjs';
import {putSetting} from '../use-cases/system-lifecycle.mjs';
import {NIGHTLY_RUN_KEY, nightlyRunValue} from '../lib/domain/policies/NightlyRunPolicy.js';

// VC-ADR-068 B4: the lifecycle job calls the REAL operations (the core facade) with sessions it issues for the data owner /
// the demo owners, and revokes exactly those sessions when it ends (success or not).
export async function runLifecycleWithFacade({store, media, lifecycle}) {
  const {runId, exporter, passwords, deriveSecret, photos, now, id, sha256} = lifecycle;
  const facade = createCoreFacade({store, media, passwords, deriveSecret, now, id, sha256});
  const issued = [];
  const call = (op, payload, token) => { const [group, ...rest] = op.split('.');
    return facade.dispatch({apiVersion: 'v1', group, action: rest.join('.'), payload, ...(token ? {sessionToken: token} : {}), requestId: 'lifecycle' + String(runId).slice(0, 12)}); };
  const issueToken = async userId => {
    const user = await store.one('vc_users', {user_id: userId});
    if (!user) throw new Error('DEMO_USER_NOT_FOUND');
    const {sessionToken} = await runFlowAsync(issueSessionFlow(user, {now, id, sha256}), {store});
    issued.push(sha256(sessionToken));
    return sessionToken;
  };
  try { return await runLifecycleJob({store, media, exporter, runId, now, id, sha256, passwords, deriveSecret, photos, call, issueToken,
    codec: BACKUP_CODEC, backupStage: DISK_STAGE, backendVersion: systemHealth().backendVersion}); } // VC-ADR-081 stage; codec + version: the RESTORE run's pre-restore set
  finally {
    for (const digest of issued) {
      const s = await store.one('vc_sessions', {token_digest: digest}).catch(() => null);
      if (s && s.status === 'ACTIVE') await store.update('vc_sessions', {session_id: s.session_id}, {status: 'REVOKED', revoked_at: now()});
    }
  }
}

// VC-ADR-073 PR 3 (owner "ลบรถต้องมีผู้อนุมัติ"): the nightly job carries out the deletions of cancelled vehicles that a person
// APPROVED (retention.approve), that are due and not on legal hold — through retention.execute itself, so every rule of it
// holds. retention.execute stays OFF on the service; only this job, with the setting ON, may run it. OFF / dry run = counts.
// backupOk (VC-ADR-078 R3): the nightly job deletes permanently only on a night whose backup is complete.
export async function runApprovedVehicleDeletes({store, media, apply, nowMs, id, backupOk = true}) {
  const [settingRow, listed] = await store.readMany([{kind: 'one', name: 'vc_settings', filter: {key: DATA_LIFECYCLE_KEY}},
    {kind: 'list', name: 'vc_retention_jobs', limit: 5000}]);
  const setting = readDataLifecycle(settingRow);
  const at = new Date(nowMs).toISOString();
  const jobs = listed || [];
  const held = j => j.legal_hold === true || String(j.legal_hold) === 'true';
  const due = j => Date.parse(j.due_at) <= nowMs && !held(j);
  const executable = jobs.filter(j => ['DELETION_APPROVED', 'DELETION_FAILED'].includes(j.status) && j.approved_by && due(j));
  const out = {rule: 'cancelled-vehicle-delete', enabled: setting.cancelledDeleteEnabled, mode: apply && setting.cancelledDeleteEnabled ? 'APPLY' : 'COUNT_ONLY',
    waitingApproval: jobs.filter(j => j.status === 'WAITING_RETENTION' && due(j)).length, onHold: jobs.filter(held).length,
    executable: executable.length, deleted: 0, failed: 0, truncated: executable.length > DELETE_PER_RUN, sample: executable.slice(0, 10).map(j => String(j.job_id).slice(0, 8))};
  if (out.mode === 'APPLY' && !backupOk) return Object.freeze({...out, mode: 'SKIPPED_NO_BACKUP', status: 'PASS'});
  if (out.mode !== 'APPLY') return Object.freeze({...out, status: 'PASS'});
  for (const j of executable.slice(0, DELETE_PER_RUN)) {
    try { await retentionExecute({jobId: j.job_id}, RETENTION_ACTOR, {store, now: () => at, id, media, retentionExecuteEnabled: true}); out.deleted++; }
    catch { out.failed++; } // the job row says DELETION_FAILED + last_error; the next night retries it
  }
  return Object.freeze({...out, status: out.failed ? 'PARTIAL' : 'PASS'});
}

// VC-ADR-078: text → Drive file parts (Buffer / node:crypto stay out of the use case)
export const BACKUP_CODEC = Object.freeze({bytes: t => Buffer.byteLength(t, 'utf8'), base64: t => Buffer.from(t, 'utf8').toString('base64'),
  sha256: t => createHash('sha256').update(t, 'utf8').digest('hex')});

// name -> ({store, media, apply, nowMs}) -> report
export const JOBS = Object.freeze({
  // daily: (VC-ADR-073) pending requests of long-closed campaigns expire — counted only while the setting is off — then
  // abandoned uploads + unreferenced files of the photo folder to the Drive trash (30-day undo)
  // VC-ADR-078: the backup runs FIRST (the night's data before any cleanup); a failed backup does not stop the cleanups
  'drive-photo-housekeeping': async ({store, media, apply = false, nowMs = Date.now(), id = () => randomBytes(32).toString('hex')}) => {
    const backup = await runNightlyBackup({store, media, apply, nowMs, codec: BACKUP_CODEC, backendVersion: systemHealth().backendVersion});
    const requestExpiry = await runFlowAsync(pendingExpiryFlow({apply, nowMs, id}), {store});
    const requestTrim = await runFlowAsync(approvedTrimFlow({apply, nowMs, id}), {store}); // VC-ADR-073 PR 2
    const vehicleDelete = await runApprovedVehicleDeletes({store, media, apply, nowMs, id, backupOk: backup.complete}); // VC-ADR-073 PR 3
    const photos = await runFlowAsync(drivePhotoHousekeepingFlow({apply, nowMs}), {store, media});
    // BRIEF_SMART_VEHICLE_SEARCH_20261204: once, vehicles written before the plate-parts rule get their parts (then a marker skips it)
    const plateParts = await backfillPlateParts({store, apply, nowIso: new Date(nowMs).toISOString()});
    // owner 2026-12-04: once, contacts / requests written before the phone rule get `phone` / `contact_phone` (0991546895)
    const phones = await backfillPhoneNumbers({store, apply, nowIso: new Date(nowMs).toISOString()});
    const report = {...photos, requestExpiry, requestTrim, vehicleDelete, backup, plateParts, phones,
      status: [photos, requestExpiry, requestTrim, vehicleDelete, backup, plateParts, phones].every(r => r.status === 'PASS') ? 'PASS' : 'PARTIAL'};
    // VC-ADR-089 M2: "the nightly job ran" for the screens (a dry run writes nothing); a failed write does not fail the night
    if (apply) {
      const at = new Date(nowMs).toISOString();
      report.nightlyRecorded = await putSetting(store, NIGHTLY_RUN_KEY, nightlyRunValue(report, at), at, 'nightly-job').then(() => true, () => false);
    }
    return report;
  },
  // on demand, read-only: Firestore photo rows <-> files in the Drive photo folder (L4 SSOT file proof)
  'drive-photo-audit': ({store, media}) => runFlowAsync(drivePhotoAuditFlow(), {store, media}),
  // Manual only. The checksum approval is never printed by the job runner.
  'reference-seed': async ({store, mode = 'DRY_RUN', approval = ''}) => {
    const result = await runReferenceSeedJob({store, mode, approval});
    return {...result, seedStatus: result.status, status: result.status === 'BLOCKED' ? 'PARTIAL' : 'PASS'};
  },
  // Manual only (R11, VC-ADR-057): first admin / admin password reset. The temporary password and the pepper arrive as
  // mounted secrets; the report never carries them, a hash or a user id.
  'admin-tools': ({store, adminTool}) => runAdminTool({store, ...adminTool}),
  // Manual only (UC-ADMIN-05, VC-ADR-062): the one-time go-live init. PREVIEW reads only; APPLY needs the typed approval, the
  // PREVIEW's keep-set digest, a run label and the URI of a SUCCESSFUL Firestore export. The report holds counts and names of
  // organizations only.
  'system-init': ({store, media, apply = false, systemInit = {}}) => runSystemInit({store, media, apply, ...systemInit}),
  // On demand only (UC-ADMIN-06 / UC-ADMIN-07, VC-ADR-068): started by system.lifecycle.start with ONE run id; acts only on
  // the single-use work order of that id. Report: counts and phases only.
  'system-lifecycle': ({store, media, lifecycle}) => runLifecycleWithFacade({store, media, lifecycle})
});
