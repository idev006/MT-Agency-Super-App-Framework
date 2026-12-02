// Scheduled jobs of the Node core (VC-ADR-046 phase 2c): each job is a shared flow run on the core's store and ports, so
// GAS keeps only the photo bridge. A job never prints data — its report is counters and short id prefixes.
import {runFlowAsync} from '../lib/application/flows/FlowRunner.js';
import {drivePhotoHousekeepingFlow} from '../lib/application/flows/DrivePhotoHousekeepingFlow.js';
import {drivePhotoAuditFlow} from '../lib/application/flows/DrivePhotoAuditFlow.js';
import {pendingExpiryFlow, approvedTrimFlow} from '../lib/application/flows/RequestLifecycleFlow.js';
import {randomBytes} from 'node:crypto';
import {runReferenceSeedJob} from './reference-seed.mjs';
import {runAdminTool} from './admin-tools.mjs';
import {runSystemInit} from '../use-cases/system-init.mjs';
import {runLifecycleJob} from '../use-cases/system-lifecycle-job.mjs';
import {issueSessionFlow} from '../lib/application/flows/AuthFlows.js';
import {createCoreFacade} from './operations.mjs';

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
  try { return await runLifecycleJob({store, media, exporter, runId, now, id, sha256, passwords, deriveSecret, photos, call, issueToken}); }
  finally {
    for (const digest of issued) {
      const s = await store.one('vc_sessions', {token_digest: digest}).catch(() => null);
      if (s && s.status === 'ACTIVE') await store.update('vc_sessions', {session_id: s.session_id}, {status: 'REVOKED', revoked_at: now()});
    }
  }
}

// name -> ({store, media, apply, nowMs}) -> report
export const JOBS = Object.freeze({
  // daily: (VC-ADR-073) pending requests of long-closed campaigns expire — counted only while the setting is off — then
  // abandoned uploads + unreferenced files of the photo folder to the Drive trash (30-day undo)
  'drive-photo-housekeeping': async ({store, media, apply = false, nowMs = Date.now(), id = () => randomBytes(32).toString('hex')}) => {
    const requestExpiry = await runFlowAsync(pendingExpiryFlow({apply, nowMs, id}), {store});
    const requestTrim = await runFlowAsync(approvedTrimFlow({apply, nowMs, id}), {store}); // VC-ADR-073 PR 2
    const photos = await runFlowAsync(drivePhotoHousekeepingFlow({apply, nowMs}), {store, media});
    return {...photos, requestExpiry, requestTrim,
      status: [photos, requestExpiry, requestTrim].every(r => r.status === 'PASS') ? 'PASS' : 'PARTIAL'};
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
