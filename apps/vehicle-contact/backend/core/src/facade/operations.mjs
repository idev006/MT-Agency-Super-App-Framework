// The core's operation facade (VC-ADR-046 phase 2b): answers the operations that have been ported — the SAME steps as the
// legacy router + controller, taken from the legacy code itself (no copy): router checks (routeFailure), DTO payload check,
// session check (sessionAuthorizeFlow), the operation's flow, and the error → public code mapping (publicErrorCode).
// To port an operation: add its flow to FLOWS, or (VC-ADR-051, from N1a) its native async use case to USE_CASES. To roll it
// back: remove it (the legacy engine answers again).
import {createHash, randomBytes} from 'node:crypto';
import {routeFailure, requestIdOf} from '../lib/api/routes/Router.js';
import {registrationsStatus} from '../use-cases/registration-status.mjs';
import {ownersActivate} from '../use-cases/owner-activate.mjs';
// public ops limited per client IP (as a digest): the status lookup (UC-REG-04) and owner activation (UC-OWNER-02)
const IP_LIMITED_OPS = new Set(['registrations.status', 'owners.activate']);
// VC-ADR-071: the registration-intake operations take an optional session; the public path is limited per client IP, kept only
// as an HMAC digest with the auth pepper (never the address itself; no pepper in a test = SHA-256)
export const OPTIONAL_SESSION_OPS = new Set(['campaigns.validate', 'photos.upload', 'registrations.submit']);
const ipDigestOf = (ip, deriveSecret, sha256) => { const key = 'ratelimit:' + (ip || 'unknown'); return (deriveSecret ? deriveSecret(key) : sha256(key)).slice(0, 32); };
import {validateOperationPayload} from '../lib/api/dto/OperationPayloadValidator.js';
import {OPERATION_PERMISSIONS, PUBLIC_OPERATIONS, authOptionsFor, publicErrorCode} from '../lib/api/controllers/OperationController.js';
import {apiSuccess, apiFailure} from '../lib/api/responses/ResponseFactory.js';
import {systemHealth} from '../lib/api/groups/system/SystemGroup.js';
import {runFlowAsync} from '../lib/application/flows/FlowRunner.js';
import {sessionAuthorizeFlow} from '../lib/application/flows/SessionAuthorizeFlow.js';
import {vehicleHistoryFlow, vehicleDetailFlow, contactReadFlow, qrResolveFlow, vehiclePhotoFlow}
  from '../lib/application/flows/VehicleReadFlows.js';
import {loginFlow, googleLoginFlow, changePasswordFlow, logoutFlow, sessionInfoFlow, linkGoogleFlow}
  from '../lib/application/flows/AuthFlows.js';
import {campaignValidateFlow, referencesRegistrationFlow, photoUploadFlow} from '../lib/application/flows/RegistrationFlows.js';
import {registrationSubmitFlow} from '../lib/application/flows/RegistrationSubmitFlow.js';
import {REFERENCE_CACHE_MS} from '../../../cloudrun/runtime.mjs';
import {createLogManager} from '../lib/application/logging/LogManager.js';
import {LOG_SETTING_KEY, defaultLogPolicy, readLogPolicy} from '../lib/domain/policies/LogPolicy.js';
import {withPrintState} from '../use-cases/print-state.mjs';
import {withPlateParts} from '../use-cases/plate-parts.mjs';
import {withPhoneNumbers} from '../use-cases/phone-number.mjs';
import {needsBotCheck, botCheckGate} from '../use-cases/bot-check.mjs';
import {vehiclesLookup} from '../use-cases/vehicle-search.mjs';
import {vehiclesList, qrMarkPrinted} from '../use-cases/vehicle-list.mjs';
import {configGet, configUpdate} from '../use-cases/settings.mjs';
import {resetPreview, resetExecute} from '../use-cases/system-reset.mjs';
import {qrHistory} from '../use-cases/qr-history.mjs';
import {vehiclesListMine} from '../use-cases/vehicle-own-list.mjs';
import {registrationsListPending, registrationsDetail, registrationsReview, registrationsPhoto}
  from '../use-cases/registration-review.mjs';
import {vehiclesUpdate, vehiclesCancel, contactsUpdate, changesSubmit, changesListPending, changesReview, changesListMine}
  from '../use-cases/vehicle-admin.mjs';
import {qrIssue, qrRevoke, qrReplace, qrExport} from '../use-cases/qr-manage.mjs';
import {backupList, backupCompare} from '../use-cases/backup-review.mjs';
import {backupRestorePreview, backupRestoreRows} from '../use-cases/backup-restore.mjs';
import {backupNow} from '../use-cases/backup-now.mjs';
import {maintenanceStatus, maintenanceSet, maintenanceClear, readWindow} from '../use-cases/maintenance.mjs';
import {MAINTENANCE_OPEN_OPS, exempt, maintenanceState} from '../lib/domain/policies/MaintenancePolicy.js';
import {systemMode, lifecyclePreview, lifecycleRequestCode, lifecycleStart, lifecycleStatus, ownerEmailGet, ownerEmailRequestChange,
  ownerEmailConfirmChange} from '../use-cases/system-lifecycle.mjs';
import {photosList, photosReplace, retentionListDue, retentionListExecutable, retentionApprove, retentionJobStatus, retentionExecute,
  auditQuery, auditExport} from '../use-cases/photos-retention-audit.mjs';
import {auditUserActivity} from '../use-cases/user-activity.mjs';
import {auditUserActivityReport, auditVerifyActivityReport} from '../use-cases/user-activity-report.mjs';
import {auditVehicleAccessReport} from '../use-cases/vehicle-access-report.mjs';
import {DISK_STAGE} from './backup-stage-disk.mjs'; // VC-ADR-081: a backup set is staged on disk before the pipeline
import {usersCreate, usersList, usersUpdate, usersSuspend, usersReactivate, usersResetPassword, usersAssignRoles,
  organizationsList, organizationsCreate, organizationsUpdate, organizationsDisable, organizationsEnable,
  campaignsCreate, campaignsList, campaignsRevoke} from '../use-cases/identity-admin.mjs';

// operation → (payload, principal) => flow
// operation → (payload, principal, deps) => flow   — phase 2b: the officer path
export const FLOWS = Object.freeze({
  'qr.resolve': (p, a, d) => qrResolveFlow(p, a, d),
  'vehicles.detail': (p, a, d) => vehicleDetailFlow(p, a, d),
  'vehicles.history': p => vehicleHistoryFlow(p),
  'contacts.read': (p, a, d) => contactReadFlow(p, a, d),
  'vehicles.photo': (p, a, d) => vehiclePhotoFlow(p, a, d),
  // phase 3 wave 1: auth (node:crypto PBKDF2 through the passwords port; Google OIDC port not configured = as the legacy)
  'auth.login': (p, a, d) => loginFlow(p, d),
  'auth.googleLogin': (p, a, d) => googleLoginFlow(p, d),
  'auth.changePassword': (p, a, d) => changePasswordFlow(p, a, d),
  'auth.logout': (p, a, d) => logoutFlow(p, a, d),
  'auth.session': (p, a) => sessionInfoFlow(p, a),
  'auth.linkGoogle': (p, a, d) => linkGoogleFlow(p, a, d),
  // phase 3 wave 2a: the public registration path (photos through the bridge; reference rows in a process memo)
  'campaigns.validate': (p, a, d) => campaignValidateFlow(p, a, d),
  'references.registration': (p, a, d) => referencesRegistrationFlow(p, d),
  'photos.upload': (p, a, d) => photoUploadFlow(p, a, d),
  // wave 2b: the submit (idempotent, quota with optimistic concurrency, one atomic commit)
  'registrations.submit': (p, a, d) => registrationSubmitFlow(p, a, d)
});
// operation → async (payload, principal, {store, now, id, sha256, media}) => result   — VC-ADR-051: native async use cases
export const USE_CASES = Object.freeze({
  // N1a: the admin vehicle list + QR print state (VC-ADR-042)
  'vehicles.list': vehiclesList,
  'qr.markPrinted': qrMarkPrinted,
  // N1a PR 2: the settings registry (numeric settings, person types, log policy, photo policy)
  'system.config.get': configGet,
  'system.config.update': configUpdate,
  // N1a PR 3: disabled by default; execute re-checks the admin password and the current plan
  'system.reset.preview': resetPreview,
  'system.reset.execute': resetExecute,
  // VC-ADR-068 B3: UC-ADMIN-06 / UC-ADMIN-07 (data owner only; the job is B4) + the public system mode
  'system.mode': systemMode,
  'system.lifecycle.preview': lifecyclePreview,
  'system.lifecycle.requestCode': lifecycleRequestCode,
  'system.lifecycle.start': lifecycleStart,
  'system.lifecycle.status': lifecycleStatus,
  'system.ownerEmail.get': ownerEmailGet,
  'system.ownerEmail.requestChange': ownerEmailRequestChange,
  'system.ownerEmail.confirmChange': ownerEmailConfirmChange,
  // VC-ADR-078 PR 3: the nightly backup sets, read only (data owner)
  'system.backup.list': backupList,
  'system.backup.compare': backupCompare,
  // VC-ADR-078 PR 4: put chosen rows back from a set (UC-ADMIN-09)
  'system.backup.restorePreview': backupRestorePreview,
  'system.backup.restoreRows': backupRestoreRows,
  // VC-ADR-082: back up now — a work order for the system-lifecycle job (UC-ADMIN-11)
  'system.backup.now': backupNow,
  // VC-ADR-083: ปิดปรับปรุงระบบ (UC-ADMIN-12) — the window; the gate is in dispatch below
  'system.maintenance.status': maintenanceStatus,
  'system.maintenance.set': maintenanceSet,
  'system.maintenance.clear': maintenanceClear,
  // N1b PR 1: QR history uses the core's async Firestore store.
  'qr.history': qrHistory,
  // N1b PR 2: owner-scoped vehicle list, page/count/sticker setting in one read round.
  'vehicles.listMine': vehiclesListMine,
  // N1b PR 3: registration review (bounded pending page; approval duplicate check by plate + province)
  'registrations.listPending': registrationsListPending,
  // VC-ADR-071 PR 3 (UC-REG-04): the submitter checks his request (public, per-IP limited, status only)
  'registrations.status': registrationsStatus,
  // VC-ADR-086 (UC-OWNER-02): the owner opens his own account / sets a new password (public, receipt + phone, per-IP limited)
  'owners.activate': ownersActivate,
  'vehicles.lookup': vehiclesLookup, // BRIEF_SMART_VEHICLE_SEARCH_20261204: the plate lookup + the partial search
  'registrations.detail': registrationsDetail,
  'registrations.review': registrationsReview,
  'registrations.photo': registrationsPhoto,
  // N1b PR 4: vehicle administration + owner change requests (one commit per write path; change lists = window + COUNT)
  'vehicles.update': vehiclesUpdate,
  'vehicles.cancel': vehiclesCancel,
  'contacts.update': contactsUpdate,
  'changes.submit': changesSubmit,
  'changes.listPending': changesListPending,
  'changes.review': changesReview,
  'changes.listMine': changesListMine,
  // N1b PR 5: QR administration (one read round + one commit; export = one round + one audit batch)
  'qr.issue': qrIssue,
  'qr.revoke': qrRevoke,
  'qr.replace': qrReplace,
  'qr.export': qrExport,
  // N2: photos, retention (execute OFF unless enabled, as the legacy engine), audit
  'photos.list': photosList,
  'photos.replace': photosReplace,
  'retention.listDue': retentionListDue,
  'retention.listExecutable': retentionListExecutable,
  'retention.approve': retentionApprove,
  'retention.jobStatus': retentionJobStatus,
  'retention.execute': retentionExecute,
  'audit.query': auditQuery,
  'audit.export': auditExport,
  'audit.userActivity': auditUserActivity, // UC-ADMIN-13 (VC-ADR-090): one user's activity
  'audit.userActivityReport': auditUserActivityReport, // UC-ADMIN-13 PR 2: the complete report as a PDF, its SHA-256 recorded
  'audit.verifyActivityReport': auditVerifyActivityReport, // UC-ADMIN-13 PR 2: is this file one the system issued?
  'audit.vehicleAccessReport': auditVehicleAccessReport, // UC-ADMIN-13: who opened this vehicle in a range, as a PDF
  // N3: users (core password port, shared session revoke), organizations, campaigns
  'users.create': usersCreate,
  'users.list': usersList,
  'users.update': usersUpdate,
  'users.suspend': usersSuspend,
  'users.reactivate': usersReactivate,
  'users.resetPassword': usersResetPassword,
  'users.assignRoles': usersAssignRoles,
  'organizations.list': organizationsList,
  'organizations.create': organizationsCreate,
  'organizations.update': organizationsUpdate,
  'organizations.disable': organizationsDisable,
  'organizations.enable': organizationsEnable,
  'campaigns.create': campaignsCreate,
  'campaigns.list': campaignsList,
  'campaigns.revoke': campaignsRevoke
});
const HEALTH_OP = 'system.health';
const MEDIA_OPERATIONS = new Set(['vehicles.photo', 'photos.upload', 'system.reset.execute', 'registrations.review', 'registrations.photo',
  'photos.replace', 'retention.execute',
  // VC-ADR-068 B3: the e-mail code goes through the bridge (mailOwner)
  'system.lifecycle.requestCode', 'system.lifecycle.start', 'system.ownerEmail.requestChange', 'system.ownerEmail.confirmChange',
  // VC-ADR-078 PR 3: the backup files are read through the bridge
  'system.backup.list', 'system.backup.compare', 'system.backup.restorePreview', 'system.backup.restoreRows',
  // VC-ADR-079: the whole-system restore plan (preview kind RESTORE) reads every file of the set — found by LC-14
  'system.lifecycle.preview']);
// a process memo (key → value, expires): the 645 reference rows change only through the seed installer (as the legacy, 5 min)
export function createMemo(ttlMs = REFERENCE_CACHE_MS, nowMs = () => Date.now()) {
  const m = new Map();
  return Object.freeze({get: k => { const e = m.get(k); return e && nowMs() < e.exp ? e.value : undefined; }, put: (k, value) => { m.set(k, {value, exp: nowMs() + ttlMs}); }});
}
const POLICY_MEMO_MS = 60000; // the log policy is re-read at most once a minute per instance (as the legacy engine)
// VC-ADR-083: the maintenance window is re-read at most every 10 s per instance (set / clear refresh their own instance at once)
export const MAINTENANCE_MEMO_MS = 10000;

const sha256Hex = text => createHash('sha256').update(String(text), 'utf8').digest('hex'); // = legacy security.sha256 (UTF-8, hex)
const randomId = () => randomBytes(32).toString('hex'); // 64 hex, the format of the legacy secretToken ids

// store: the async Store port (or a function returning it, built on first use); cache: none — the legacy engine revokes
// sessions, so the core must read them live (a cached session could outlive a revocation)
// media: the MediaStore port (photo bridge) or a function returning it — built on the first photo request
// passwords: the PasswordHasher port (server.mjs injects node:crypto PBKDF2); google: the Google OIDC port (none yet)
// deriveSecret: purpose => hex HMAC-SHA256 with the auth pepper (= legacy security.deriveSecret) — registration QR tokens
// dataOwnerUserId (P6VC_DATA_OWNER_USER_ID) + lifecycleRunner: VC-ADR-068 — the one person who may run UC-ADMIN-06/07, and the job starter
// reports: the ReportRenderer port (VC-ADR-090 PR 2: the activity report PDF; server.mjs passes the pdfkit adapter)
// the cause logged behind OPERATION_FAILED: an UPPER_CASE code as thrown by our modules, else only the error class
export const causeOf = e => {
  const m = String(e && e.message || '');
  return /^[A-Z][A-Z0-9_]{2,63}(:[A-Za-z0-9_.-]{1,64})?$/.test(m) ? m : 'UNCODED:' + String(e && e.name || 'Error').replace(/[^A-Za-z]/g, '').slice(0, 40);
};
export function createCoreFacade({store, media = null, passwords = null, google = null, resetEnabled = false, deriveSecret = null, retentionExecuteEnabled = false, health = true,
  dataOwnerUserId = '', lifecycleRunner = null, reports = null, clientIp = () => '', // VC-ADR-071: the HTTP entry passes the request's client IP
  memo = createMemo(), now = () => new Date().toISOString(), sha256 = sha256Hex, id = randomId, flows = FLOWS, useCases = USE_CASES,
  errorLog = entry => console.log(JSON.stringify(entry))}) {
  const overlap = Object.keys(useCases).filter(op => Object.prototype.hasOwnProperty.call(flows, op));
  if (overlap.length) throw new Error('OPERATION_IN_FLOWS_AND_USE_CASES:' + overlap.join(','));
  let raw = null, logged = null, logs = null, mediaPort = null;
  // the log policy (VC-ADR-040) for the core's store: loaded asynchronously, memoised, defaults when unreadable
  const policy = {value: defaultLogPolicy(), at: -Infinity};
  async function refreshPolicy(s) {
    if (Date.now() - policy.at < POLICY_MEMO_MS) return;
    try { const row = await s.one('vc_settings', {key: LOG_SETTING_KEY}); policy.value = readLogPolicy(row && row.value); }
    catch { policy.value = defaultLogPolicy(); }
    policy.at = Date.now();
  }
  // the same Log Manager as the legacy engine decides every log row the core writes (switched off → not written; kept → expire_at);
  // and the QR print-state rule (VC-ADR-042) on every write path — the legacy controller's order (print state outside the logs)
  const storeOf = () => {
    if (!logged) { raw = typeof store === 'function' ? store() : store; logs = createLogManager({policy: () => policy.value, now}); logged = withPhoneNumbers(withPlateParts(withPrintState(logs.wrapStore(raw)))); }
    return logged;
  };
  const mediaOf = () => (mediaPort ||= typeof media === 'function' ? media() : media);
  // VC-ADR-083: the maintenance window (null = none); an unreadable row keeps the last one read (never locks people out by error)
  const maint = {value: null, at: -Infinity};
  async function refreshMaintenance(s) {
    if (Date.now() - maint.at < MAINTENANCE_MEMO_MS) return;
    try { maint.value = await readWindow(s); } catch { /* keep the last window */ }
    maint.at = Date.now();
  }
  const maintenanceActive = () => maintenanceState(maint.value, Date.parse(now())).state === 'ACTIVE';
  return Object.freeze({
    operations: Object.freeze([...Object.keys(flows), ...Object.keys(useCases), ...(health ? [HEALTH_OP] : [])]),
    async dispatch(request, method = 'POST') {
      const requestId = requestIdOf(request);
      const failure = routeFailure(request, method);
      if (failure) return failure;
      try {
        const op = request.group + '.' + request.action;
        // N4: health on the core (GET / and POST system.health) — the same systemHealth() as the legacy engine, no store read
        if (health && op === HEALTH_OP) return apiSuccess(systemHealth({persistence: {engine: 'firestore', dualWrite: false}}), requestId);
        const own = k => Object.prototype.hasOwnProperty.call(k, op);
        if (!own(flows) && !own(useCases)) return apiFailure('NOT_FOUND', 'Unavailable operation', requestId);
        const payload = request.payload || {};
        validateOperationPayload(op, payload);
        const s = storeOf();
        await refreshPolicy(raw);
        // VC-ADR-071: a registration-intake op with a session = staff intake (vehicle.registration.approve); without = the public path
        const staffIntake = OPTIONAL_SESSION_OPS.has(op) && typeof request.sessionToken === 'string' && request.sessionToken !== '';
        // VC-ADR-088: a public request carries a one-time proof of work (bot-check.mjs); only staff intake skips it — its session IS checked
        if (needsBotCheck(op, staffIntake)) await botCheckGate({store: s, op, proof: request.botProof, now, sha256});
        const principal = PUBLIC_OPERATIONS.includes(op) && !staffIntake ? null
          : staffIntake ? await runFlowAsync(sessionAuthorizeFlow({token: request.sessionToken, permission: 'vehicle.registration.approve', ...authOptionsFor(op)}, {sha256, now}), {store: s})
          : await runFlowAsync(sessionAuthorizeFlow({token: request.sessionToken, permission: OPERATION_PERMISSIONS[op], ...authOptionsFor(op)}, {sha256, now}), {store: s});
        // VC-ADR-083: inside the maintenance window only a SYSTEM_ADMIN goes on (login checks the role before a session is issued)
        await refreshMaintenance(raw);
        if (!MAINTENANCE_OPEN_OPS.includes(op) && maintenanceActive() && !exempt(principal && principal.roles)) throw new Error('MAINTENANCE_MODE');
        const media = MEDIA_OPERATIONS.has(op) && (op !== 'system.reset.execute' || resetEnabled) ? mediaOf() : null;
        const result = own(useCases) ? await useCases[op](payload, principal, {store: s, now, id, sha256, media, logs, backupStage: DISK_STAGE,
            passwords, resetEnabled, deriveSecret, retentionExecuteEnabled, dataOwnerUserId, lifecycleRunner, reports, refreshLogPolicy: () => { policy.at = -Infinity; },
            refreshMaintenance: () => { maint.at = -Infinity; },
            ipDigest: IP_LIMITED_OPS.has(op) ? ipDigestOf(clientIp(), deriveSecret, sha256) : ''})
          : await runFlowAsync(flows[op](payload, principal, {now, id, sha256, ipDigest: OPTIONAL_SESSION_OPS.has(op) ? ipDigestOf(clientIp(), deriveSecret, sha256) : '',
            loginAllowed: roles => !maintenanceActive() || exempt(roles)}), {store: s, passwords, google, memo, media});
        return apiSuccess(result, requestId);
      } catch (e) {
        const code = publicErrorCode(e);
        // load test 2026-12-02: the cause behind a generic OPERATION_FAILED (e.g. BRIDGE_DRIVE_FAILED) was not logged anywhere.
        // Only a code-shaped message is logged (never free text, which could carry data); anything else as its error class.
        if (code === 'OPERATION_FAILED') errorLog({event: 'operation-failed', op: request.group + '.' + request.action, requestId, cause: causeOf(e)});
        return apiFailure(code, 'Request could not be completed', requestId);
      }
    }
  });
}
