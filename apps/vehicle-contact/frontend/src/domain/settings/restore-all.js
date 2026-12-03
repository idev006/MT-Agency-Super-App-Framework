// VC-ADR-078 PR 5 (UC-ADMIN-10): the whole-system restore on the screen — the plan the server answers for
// system.lifecycle.preview {kind: 'RESTORE', setId} (counts per table only, never a row) and the words for it.
const str = (v) => (typeof v === 'string' ? v : '')
const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0)
const strings = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : [])

export function toRestorePreview(d) {
  if (!d || d.kind !== 'RESTORE' || typeof d.planDigest !== 'string' || typeof d.phrase !== 'string' || typeof d.setId !== 'string' || !Array.isArray(d.tables)) return null
  return Object.freeze({
    kind: 'RESTORE', mode: str(d.mode), phrase: d.phrase, planDigest: d.planDigest, setId: d.setId,
    writes: int(d.writes), createTotal: int(d.createTotal), replaceTotal: int(d.replaceTotal), deleteTotal: int(d.deleteTotal), notInSet: strings(d.notInSet),
    tables: d.tables.filter((t) => t && typeof t.table === 'string').map((t) => Object.freeze({ table: t.table, backupRows: int(t.backupRows),
      create: int(t.create), replace: int(t.replace), delete: int(t.delete), same: int(t.same), kept: int(t.kept), expected: int(t.expected) })),
    usersOnline: int(d.usersOnline), allowed: d.allowed !== false, nextAllowedAt: str(d.nextAllowedAt), maskedEmail: str(d.maskedEmail), running: d.running === true,
  })
}

// the plan table: only tables where something happens, plus how many rows each ends with
export const RESTORE_COLUMNS = Object.freeze([
  { key: 'table', label: 'ตาราง', kind: 'text' }, { key: 'create', label: 'กลับมา', kind: 'number' }, { key: 'replace', label: 'เขียนทับ', kind: 'number' },
  { key: 'delete', label: 'ลบ', kind: 'number' }, { key: 'kept', label: 'คงไว้ตามตอนนี้', kind: 'number' }, { key: 'expected', label: 'หลังกู้', kind: 'number' },
])
export const restoreRows = (plan) => (plan ? plan.tables.filter((t) => t.create || t.replace || t.delete || t.kept).map((t) => ({ id: t.table, ...t })) : [])
