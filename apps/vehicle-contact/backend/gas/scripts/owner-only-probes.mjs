// The data-owner operations (VC-ADR-068 Init + owner e-mail) that the live regression calls with the suite admin, who is a
// SYSTEM_ADMIN but NOT the data owner: each must be refused (FORBIDDEN / LIFECYCLE_NOT_CONFIGURED) before anything is read
// or written. Used by run-live-owner-dev-regression.mjs.
const NO_DIGEST = '0'.repeat(64);
const REFUSED = ['FORBIDDEN', 'LIFECYCLE_NOT_CONFIGURED'];
export const OWNER_ONLY_PROBES = Object.freeze([
  ['SYSTEM.LIFECYCLE.PREVIEW', 'system.lifecycle.preview', {kind: 'DEMO'}, REFUSED],
  ['SYSTEM.LIFECYCLE.REQUEST_CODE', 'system.lifecycle.requestCode', {kind: 'DEMO', planDigest: NO_DIGEST, password: 'not-the-password'}, REFUSED],
  ['SYSTEM.LIFECYCLE.START', 'system.lifecycle.start', {kind: 'DEMO', planDigest: NO_DIGEST, confirmation: 'x', code: '000000'}, REFUSED],
  ['SYSTEM.LIFECYCLE.STATUS', 'system.lifecycle.status', {runId: 'no-such-run'}, REFUSED],
  ['SYSTEM.OWNER_EMAIL.GET', 'system.ownerEmail.get', {}, REFUSED],
  ['SYSTEM.OWNER_EMAIL.REQUEST_CHANGE', 'system.ownerEmail.requestChange', {password: 'not-the-password', newEmail: 'nobody@example.org'}, REFUSED],
  ['SYSTEM.OWNER_EMAIL.CONFIRM_CHANGE', 'system.ownerEmail.confirmChange', {oldCode: '0', newCode: '0'}, REFUSED],
]);

// VC-ADR-079 (owner 2026-12-03 "ให้คนที่ backup and restore เป็นระดับ system admin เท่านั้น"): backup + restore are any
// SYSTEM_ADMIN, so the suite admin gets PAST the gate — each probe expects the named answer, which reads only and writes
// nothing (a set that does not exist, a wrong password). [name, operation, payload, accepted error codes | 'OK']
const NO_SET = '20990101';
export const SYSTEM_ADMIN_BACKUP_PROBES = Object.freeze([
  ['SYSTEM.BACKUP.LIST', 'system.backup.list', {}, 'OK'],
  ['SYSTEM.BACKUP.COMPARE', 'system.backup.compare', {date: NO_SET, table: 'vc_users'}, ['BACKUP_SET_INCOMPLETE']],
  ['SYSTEM.BACKUP.RESTORE_PREVIEW', 'system.backup.restorePreview', {date: NO_SET, table: 'vc_vehicles', ids: ['no-such-vehicle']}, ['BACKUP_SET_INCOMPLETE']],
  ['SYSTEM.BACKUP.RESTORE_ROWS', 'system.backup.restoreRows', {date: NO_SET, table: 'vc_vehicles', ids: ['no-such-vehicle'], planDigest: NO_DIGEST, password: 'not-the-password'}, ['INVALID_CREDENTIALS']],
  ['SYSTEM.LIFECYCLE.PREVIEW_RESTORE', 'system.lifecycle.preview', {kind: 'RESTORE', setId: NO_SET}, ['BACKUP_SET_INCOMPLETE']],
  ['SYSTEM.LIFECYCLE.REQUEST_CODE_RESTORE', 'system.lifecycle.requestCode', {kind: 'RESTORE', setId: NO_SET, planDigest: NO_DIGEST, password: 'not-the-password'}, ['INVALID_CREDENTIALS']],
  ['SYSTEM.LIFECYCLE.START_RESTORE', 'system.lifecycle.start', {kind: 'RESTORE', setId: NO_SET, planDigest: NO_DIGEST, confirmation: 'x', code: '000000'}, ['BACKUP_SET_INCOMPLETE', 'LIFECYCLE_CONFIRMATION_INVALID']],
  // VC-ADR-082: without confirm:true nothing starts
  ['SYSTEM.BACKUP.NOW', 'system.backup.now', {confirm: false}, ['BACKUP_NOW_NOT_CONFIRMED']],
  // VC-ADR-083: a window that has already ended is refused (nothing written)
  ['SYSTEM.MAINTENANCE.SET', 'system.maintenance.set', {startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-01-01T01:00:00.000Z', message: 'probe'}, ['MAINTENANCE_WINDOW_INVALID']],
]);

export const GATE_PROBES = Object.freeze([...OWNER_ONLY_PROBES, ...SYSTEM_ADMIN_BACKUP_PROBES]);
export const gateAnswerOk = (r, accept) => (accept === 'OK' ? r.ok === true : r.ok === false && accept.includes(r.error && r.error.code));
