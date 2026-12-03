// the system.backup.* answers of the e2e mock API (UC-ADMIN-08 / 09 / 11), split out of mock-api.js (file size, VC-ADR-077).
// life: the mock's shared lifecycle state; admin: wraps a handler so only a SYSTEM_ADMIN gets an answer.
export function backupHandlers({ life, admin }) {
  return {
    // VC-ADR-082: back up now (confirm:true) → a BACKUP run; when it is done the list has the new T set
    'system.backup.now': admin((p) => { if (p.confirm !== true) return { error: 'BACKUP_NOW_NOT_CONFIRMED' }
      life.run = { runId: 'run-e2e-backup', kind: 'BACKUP' }; life.statusCalls = 0; return { runId: life.run.runId } }),
    'system.backup.list': admin(() => ({ sets: [...(life.backedUp ? [{ date: '20261204T1530', pre: true, complete: true, files: 20, bytes: 2300000 }] : []),
      { date: '20261204', complete: false, files: 3, bytes: 4096 }, { date: '20261203', complete: true, files: 17, bytes: 2255650 }],
      tables: ['vc_users', 'vc_vehicles'], keep: 14, restorable: ['vc_users', 'vc_vehicles'] })),
    'system.backup.compare': admin((p) => { const gone = p.table === 'vc_vehicles' && !life.restored; return p.date !== '20261203' ? { error: 'BACKUP_SET_INCOMPLETE' }
      : { date: p.date, table: p.table, verified: true, problems: [], backupRows: p.table === 'vc_vehicles' ? 121 : 9, manifestRows: p.table === 'vc_vehicles' ? 121 : 9,
        currentRows: gone ? 120 : p.table === 'vc_vehicles' ? 121 : 9, same: gone ? 120 : p.table === 'vc_vehicles' ? 121 : 9, changed: 0, missingNow: gone ? 1 : 0, newSince: 0,
        samples: { changed: [], missingNow: gone ? ['v0003'] : [], newSince: [] }, backupStartedAt: '2026-12-03T05:08:24.373Z', backendVersion: '0.9.112' } }),
    // VC-ADR-078 PR 4: v0003 comes back with its contact, QR and photo rows; the password is "owner-pass"
    'system.backup.restorePreview': admin((p) => ({ planDigest: 'p'.repeat(64), writes: life.restored ? 0 : 4, conflicts: 0,
      rows: [['vc_vehicles', p.ids[0]], ['vc_vehicle_contacts', 'c0003'], ['vc_qr_tokens', 'q0003'], ['vc_vehicle_photos', 'p0003']]
        .map(([table, id]) => ({ table, id, action: life.restored ? 'SAME' : 'CREATE', conflict: false })) })),
    'system.backup.restoreRows': admin((p) => { if (p.password !== 'owner-pass') return { error: 'INVALID_CREDENTIALS' }
      life.restored = true; return { date: p.date, table: p.table, restored: 4, created: 4, replaced: 0, auditId: 'a1b2c3d4e5f60718' } })
  }
}
