// Scheduled jobs of the Node core (VC-ADR-046 phase 2c): each job is a shared flow run on the core's store and ports, so
// GAS keeps only the photo bridge. A job never prints data — its report is counters and short id prefixes.
import {runFlowAsync} from '../lib/application/flows/FlowRunner.js';
import {drivePhotoHousekeepingFlow} from '../lib/application/flows/DrivePhotoHousekeepingFlow.js';
import {drivePhotoAuditFlow} from '../lib/application/flows/DrivePhotoAuditFlow.js';
import {runReferenceSeedJob} from './reference-seed.mjs';
import {runAdminTool} from './admin-tools.mjs';
import {runSystemInit} from '../use-cases/system-init.mjs';

// name -> ({store, media, apply, nowMs}) -> report
export const JOBS = Object.freeze({
  // daily: abandoned uploads + unreferenced files of the photo folder to the Drive trash (30-day undo)
  'drive-photo-housekeeping': ({store, media, apply = false, nowMs = Date.now()}) =>
    runFlowAsync(drivePhotoHousekeepingFlow({apply, nowMs}), {store, media}),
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
  'system-init': ({store, media, apply = false, systemInit = {}}) => runSystemInit({store, media, apply, ...systemInit})
});
