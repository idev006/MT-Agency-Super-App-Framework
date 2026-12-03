// VC-ADR-078 PR 4 (owner 2026-12-03 "start pr4"; brief v2 diagram ②): which rows the data owner may put back from a
// nightly backup set. Pure data and functions; the use case is use-cases/backup-restore.mjs.
import {BACKUP_TABLES} from './BackupPolicy.js';

// logs and job records are history: never rewritten from a backup (a restore writes its own audit row instead)
export const RESTORE_NEVER = Object.freeze(['vc_change_audit', 'vc_lookup_audit', 'vc_operation_journal', 'vc_retention_jobs', 'vc_security_events']);
export const RESTORE_TABLES = Object.freeze(BACKUP_TABLES.filter(t => !RESTORE_NEVER.includes(t)));
// a vehicle comes back with the rows that belong to it in the SAME set (matched on vehicle_id)
export const RESTORE_LINKED = Object.freeze({vc_vehicles: Object.freeze(['vc_vehicle_contacts', 'vc_qr_tokens', 'vc_vehicle_photos'])});
// a row may not come back if another row now holds the same natural key (the app would see two). active: the key only
// counts between ACTIVE rows (a vehicle: one ACTIVE vehicle per plate + province, vehicles.lookup DUPLICATE_ACTIVE_VEHICLE)
export const RESTORE_KEYS = Object.freeze({
  vc_vehicles: Object.freeze({fields: Object.freeze(['plate_normalized', 'province_code']), active: true}),
  vc_qr_tokens: Object.freeze({fields: Object.freeze(['token_digest']), active: false}),
  vc_users: Object.freeze({fields: Object.freeze(['username_normalized']), active: false}),
});
export const RESTORE_MAX_IDS = 20;     // ids the owner picks in one request
export const RESTORE_MAX_WRITES = 400; // rows + linked rows + audit rows: one Firestore commit (limit 500)

// what to do with one row: CREATE (gone now), REPLACE (different now), SAME (nothing to do)
export function restoreAction(backupLine, nowLine) {
  if (nowLine === null) return 'CREATE';
  return backupLine === nowLine ? 'SAME' : 'REPLACE';
}
// fields present now but not in the backup are removed, so the row is exactly as it was
export const removedFields = (backupFields, nowFields) => Object.keys(nowFields || {}).filter(k => !(k in backupFields));
// one text the owner confirms; any change to the plan or to a row since the preview gives another digest
export const planText = (date, table, rows) => JSON.stringify([date, table, rows.map(r => [r.table, r.id, r.action, r.version || ''])]);
