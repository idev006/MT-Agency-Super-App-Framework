// VC-ADR-089 M2 (owner 2026-12-04 "ระบบควร maintenance less เพราะระบบราชการมักไม่มีคนที่เชี่ยวชาญด้านระบบ"): when the
// nightly job (backup + cleanups) last ran. The server decides "late" (its clock, its rule); the screen only words it.
const STATUSES = new Set(['NEVER', 'PASS', 'PARTIAL'])

// server value → view; anything else (older backend) → null, so nothing is shown
export function toNightlyRun(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !STATUSES.has(value.status)) return null
  return Object.freeze({
    lastAt: typeof value.lastAt === 'string' ? value.lastAt : '',
    status: value.status,
    backupComplete: value.backupComplete === true,
    backupCode: typeof value.backupCode === 'string' ? value.backupCode.slice(0, 60) : '',
    late: value.late === true,
  })
}

// view → {level, title, detail}: 'error' = the job stopped, 'warning' = it ran but something failed, 'ok'
export function nightlyRunNotice(run) {
  if (!run) return null
  const when = run.lastAt ? new Date(run.lastAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : ''
  if (run.late) {
    return {
      level: 'error',
      title: run.lastAt ? 'งานสำรองข้อมูลกลางคืนหยุดทำงาน' : 'ยังไม่พบการทำงานของงานสำรองข้อมูลกลางคืน',
      detail: (run.lastAt ? `ทำงานครั้งล่าสุดเมื่อ ${when} (เกิน 2 วัน)` : 'ระบบยังไม่เคยบันทึกการทำงานกลางคืน')
        + ' — แจ้งผู้ดูแลเทคนิคตามคู่มือ "เมื่องานกลางคืนหยุด"',
    }
  }
  if (run.status !== 'PASS' || !run.backupComplete) {
    return {
      level: 'warning',
      title: 'งานกลางคืนครั้งล่าสุดทำไม่ครบ',
      detail: `ทำงานเมื่อ ${when}${run.backupComplete ? '' : ' — สำรองข้อมูลไม่สมบูรณ์'}${run.backupCode ? ` (รหัส ${run.backupCode})` : ''}; ระบบจะลองใหม่คืนนี้`,
    }
  }
  return { level: 'ok', title: 'งานกลางคืนทำงานปกติ', detail: `สำรองข้อมูลและล้างข้อมูลครั้งล่าสุดเมื่อ ${when}` }
}
