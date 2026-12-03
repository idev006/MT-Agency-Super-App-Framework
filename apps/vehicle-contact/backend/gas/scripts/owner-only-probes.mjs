// The data-owner operations (VC-ADR-068 lifecycle + owner e-mail, VC-ADR-078 backup review / restore) that the live
// regression calls with the suite admin, who is NOT the data owner: each must be refused (FORBIDDEN / LIFECYCLE_NOT_CONFIGURED)
// before anything is read or written. Used by run-live-owner-dev-regression.mjs.
const NO_DIGEST = '0'.repeat(64);
export const OWNER_ONLY_PROBES = Object.freeze([
  ['SYSTEM.LIFECYCLE.PREVIEW', 'system.lifecycle.preview', {kind: 'DEMO'}],
  ['SYSTEM.LIFECYCLE.REQUEST_CODE', 'system.lifecycle.requestCode', {kind: 'DEMO', planDigest: NO_DIGEST, password: 'not-the-password'}],
  ['SYSTEM.LIFECYCLE.START', 'system.lifecycle.start', {kind: 'DEMO', planDigest: NO_DIGEST, confirmation: 'x', code: '000000'}],
  ['SYSTEM.LIFECYCLE.STATUS', 'system.lifecycle.status', {runId: 'no-such-run'}],
  ['SYSTEM.OWNER_EMAIL.GET', 'system.ownerEmail.get', {}],
  ['SYSTEM.OWNER_EMAIL.REQUEST_CHANGE', 'system.ownerEmail.requestChange', {password: 'not-the-password', newEmail: 'nobody@example.org'}],
  ['SYSTEM.OWNER_EMAIL.CONFIRM_CHANGE', 'system.ownerEmail.confirmChange', {oldCode: '0', newCode: '0'}],
  // VC-ADR-078 PR 5: the whole-system restore rides on the lifecycle operations (kind RESTORE + setId)
  ['SYSTEM.LIFECYCLE.PREVIEW_RESTORE', 'system.lifecycle.preview', {kind: 'RESTORE', setId: '20261203'}],
  ['SYSTEM.LIFECYCLE.REQUEST_CODE_RESTORE', 'system.lifecycle.requestCode', {kind: 'RESTORE', setId: '20261203', planDigest: NO_DIGEST, password: 'not-the-password'}],
  ['SYSTEM.LIFECYCLE.START_RESTORE', 'system.lifecycle.start', {kind: 'RESTORE', setId: '20261203', planDigest: NO_DIGEST, confirmation: 'x', code: '000000'}],
  ['SYSTEM.BACKUP.LIST', 'system.backup.list', {}],
  ['SYSTEM.BACKUP.COMPARE', 'system.backup.compare', {date: '20261203', table: 'vc_users'}],
  ['SYSTEM.BACKUP.RESTORE_PREVIEW', 'system.backup.restorePreview', {date: '20261203', table: 'vc_vehicles', ids: ['no-such-vehicle']}],
  ['SYSTEM.BACKUP.RESTORE_ROWS', 'system.backup.restoreRows', {date: '20261203', table: 'vc_vehicles', ids: ['no-such-vehicle'], planDigest: NO_DIGEST, password: 'not-the-password'}],
]);
