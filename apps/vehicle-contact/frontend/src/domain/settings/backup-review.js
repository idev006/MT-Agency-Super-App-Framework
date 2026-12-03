// VC-ADR-078 PR 3 (UC-ADMIN-08): words for the backup review card. A set is named by its Bangkok date YYYYMMDD.
export function backupDateText(d) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(d))
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : String(d)
}
export const backupSizeText = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB')
export const BACKUP_ERRORS = Object.freeze({
  BACKUP_NOT_CONFIGURED: 'ยังไม่ได้ตั้งโฟลเดอร์สำรองใน Apps Script (VEHICLE_BACKUP_FOLDER_ID)',
  BACKUP_SET_INCOMPLETE: 'ชุดนี้ไม่สมบูรณ์ (ไม่มี manifest) ห้ามใช้กู้',
  BACKUP_MANIFEST_INVALID: 'ไฟล์ manifest ของชุดนี้อ่านไม่ได้',
  BACKUP_TABLE_TOO_LARGE: 'ตารางใหญ่เกิน 20,000 แถว เทียบในครั้งเดียวไม่ได้',
  BACKUP_TABLE_NOT_IN_SET: 'ไม่มีในชุดนี้ (ตารางเพิ่มเข้าระบบหลังคืนนั้น)',
})
export const BACKUP_PROBLEMS = Object.freeze({ FILE_MISSING: 'ไฟล์หาย', FILE_UNREADABLE: 'อ่านไฟล์ไม่ได้', CHECKSUM_MISMATCH: 'ไฟล์ถูกแก้ไข (sha256 ไม่ตรง)',
  ROW_COUNT_MISMATCH: 'จำนวนแถวไม่ตรง manifest', BAD_LINE: 'มีบรรทัดที่อ่านไม่ได้', DUPLICATE_ID: 'มีแถวซ้ำ (id เดียวกัน)' })
export const backupErrorText = (code) => BACKUP_ERRORS[code] || `ทำไม่สำเร็จ (${code || 'UNEXPECTED_ERROR'})`
// one table's failed check: a table the set never had (added later) is skipped, not a failure of the set
export const failedResult = (table, code) => ({ table, verified: false, notInSet: code === 'BACKUP_TABLE_NOT_IN_SET', failed: backupErrorText(code) })
// the drill passes when every table of the set was checked and every file matched its manifest
export function drillSummary(results, tableCount) {
  const complete = results.length === tableCount && tableCount > 0
  return { passed: complete && results.some((r) => r.verified === true) && results.every((r) => r.verified === true || r.notInSet === true),
    differences: results.reduce((n, r) => n + (r.changed || 0) + (r.missingNow || 0), 0) }
}
