// VC-ADR-068 B5: the system mode (system.mode, public) and the two init use cases on the screen —
//   UC-ADMIN-06 "Init สำหรับนำเสนอ" (DEMO: usage data out, the demo set in; repeatable)
//   UC-ADMIN-07 "Init สำหรับใช้งานจริง" (PRODUCTION: usage, demo and test data out; backup first once in real use)
// Only the data owner (P6VC_DATA_OWNER_USER_ID) gets an answer from the lifecycle operations; the rest see nothing.
export const SYSTEM_MODES = Object.freeze(['DEVELOPMENT', 'PREPARED', 'DEMO', 'PRODUCTION'])
export const LIFECYCLE_KINDS = Object.freeze(['DEMO', 'PRODUCTION'])
// a run the panel follows may also be a whole-system restore (VC-ADR-078 PR 5, UC-ADMIN-10), started from the backup card
// VC-ADR-082: or a "back up now" run (UC-ADMIN-11), started from the backup card too
export const RUN_KINDS = Object.freeze([...LIFECYCLE_KINDS, 'RESTORE', 'BACKUP'])
export const DEMO_PASSWORD_MIN = 12 // = LifecyclePolicy.js DEMO_PASSWORD_MIN (the server checks it)
export const CODE_LENGTH = 6

// the words the screens use for each mode (badge: sidebar / sign-in; footer; about page)
export const MODE_LABELS = Object.freeze({
  DEVELOPMENT: Object.freeze({ badge: 'ระบบทดสอบ', badgeClass: 'badge-warning', footer: 'ระบบทดสอบ (ข้อมูลสมมติเท่านั้น)', about: 'ระบบทดสอบ · ใช้ข้อมูลสมมติเท่านั้น ห้ามใช้ข้อมูลบุคคลจริง' }),
  PREPARED: Object.freeze({ badge: 'เตรียมใช้งาน', badgeClass: 'badge-info', footer: 'ระบบเตรียมใช้งาน (ยังไม่เปิดใช้งานจริง)', about: 'ตั้งต้นระบบแล้ว รอเลือก Init สำหรับนำเสนอ หรือ Init สำหรับใช้งานจริง' }),
  DEMO: Object.freeze({ badge: 'โหมดนำเสนอ', badgeClass: 'badge-warning', footer: 'โหมดนำเสนอ (ข้อมูลสาธิต ไม่ใช่ข้อมูลจริง)', about: 'โหมดนำเสนอ · ข้อมูลทั้งหมดเป็นข้อมูลสาธิต ไม่ใช่ข้อมูลจริง' }),
  PRODUCTION: Object.freeze({ badge: 'ใช้งานจริง', badgeClass: 'badge-success', footer: 'ระบบใช้งานจริง', about: 'ระบบใช้งานจริง · ทุกการเข้าถึงข้อมูลถูกบันทึกตาม พ.ร.บ.คอมพิวเตอร์ฯ' }),
})
// before the answer arrives (or from an older backend) the screens keep the old "test system" words
export const modeLabels = (mode) => MODE_LABELS[mode] || MODE_LABELS.DEVELOPMENT
export const toSystemMode = (data) => (data && SYSTEM_MODES.includes(data.mode) ? data.mode : '')

export const KIND_TEXT = Object.freeze({
  DEMO: Object.freeze({ title: 'Init สำหรับนำเสนอ', uc: 'UC-ADMIN-06', start: 'เริ่มเตรียมข้อมูลนำเสนอ',
    about: 'ลบข้อมูลการใช้งานทั้งหมด แล้วใส่ข้อมูลสาธิตชุดเดิมทุกครั้ง (หน่วยงาน บัญชีตัวอย่าง รถ คำขอรออนุมัติ) เพื่อนำเสนอผู้บริหาร ทำซ้ำได้' }),
  PRODUCTION: Object.freeze({ title: 'Init สำหรับใช้งานจริง', uc: 'UC-ADMIN-07', start: 'เริ่มดำเนินการ',
    about: 'ลบข้อมูลการใช้งาน ข้อมูลสาธิต และข้อมูลทดสอบทั้งหมด เก็บข้อมูลหลัก บัญชีของคุณ และหน่วยงานจริง แล้วเปิดใช้งานจริง' }),
  RESTORE: Object.freeze({ title: 'กู้ข้อมูลทั้งระบบ', uc: 'UC-ADMIN-10', start: 'เริ่มกู้ข้อมูลทั้งระบบ',
    about: 'ทุกตารางกลับเป็นตามชุดสำรอง: แถวที่หายกลับมา แถวที่เปลี่ยนถูกเขียนทับ แถวที่สร้างหลังชุดนั้นถูกลบ' }),
  BACKUP: Object.freeze({ title: 'สำรองข้อมูลตอนนี้', uc: 'UC-ADMIN-11', start: 'สำรองข้อมูลตอนนี้',
    about: 'เขียนข้อมูลทุกตารางตอนนี้เป็นชุดสำรองใหม่ใน Google Drive ไม่แก้ข้อมูลในระบบ ใช้ชุดนี้กู้ข้อมูลได้ภายหลัง' }),
})

// the 4 steps of the dialog (U4); back is allowed before step 4
export const STEPS = Object.freeze(['ตรวจสอบ', 'ยืนยัน + รหัสผ่าน', 'รหัสจากอีเมล', 'ดำเนินการ'])

// the job's phases (the run row) → the progress bar (U8)
export const PHASES = Object.freeze({
  QUEUED: 'รอเริ่มงาน', CHECK: 'ตรวจสอบแผน', BACKUP: 'สำรองข้อมูล', DELETE: 'ลบข้อมูล', SEED: 'ใส่ข้อมูลสาธิต', DONE: 'เสร็จ', NOT_STARTED: 'เริ่มงานไม่ได้',
  SIGNOUT: 'ให้ทุกคนออกจากระบบ', WRITE: 'เขียนข้อมูลจากชุดสำรอง',
})
// the phases of a whole-system restore before which no table has been written
export const RESTORE_UNTOUCHED = Object.freeze(['QUEUED', 'NOT_STARTED', 'CHECK', 'SIGNOUT', 'BACKUP'])
export function progressSteps(kind, withBackup) {
  if (kind === 'RESTORE') return ['QUEUED', 'CHECK', 'SIGNOUT', 'BACKUP', 'WRITE', 'DONE']
  if (kind === 'BACKUP') return ['QUEUED', 'BACKUP', 'DONE']
  return ['QUEUED', 'CHECK', ...(withBackup ? ['BACKUP'] : []), 'DELETE', ...(kind === 'DEMO' ? ['SEED'] : []), 'DONE']
}

// error code → a sentence (U7: never the raw code for the rate limit)
export const LIFECYCLE_ERRORS = Object.freeze({
  FORBIDDEN: 'บัญชีนี้ไม่ใช่ผู้มีสิทธิ์ลบข้อมูลของระบบ',
  LIFECYCLE_NOT_CONFIGURED: 'ยังไม่ได้ตั้งผู้มีสิทธิ์ลบข้อมูลที่เซิร์ฟเวอร์',
  LIFECYCLE_RUNNER_NOT_CONFIGURED: 'ยังไม่ได้ตั้งงานเบื้องหลังที่เซิร์ฟเวอร์',
  LIFECYCLE_RUNNER_FAILED: 'เริ่มงานเบื้องหลังไม่ได้ ยังไม่มีการลบข้อมูล ลองใหม่ภายหลัง',
  INVALID_CREDENTIALS: 'รหัสผ่านไม่ถูกต้อง',
  LIFECYCLE_PLAN_STALE: 'ข้อมูลเปลี่ยนไปหลังการตรวจสอบ กรุณาตรวจสอบใหม่',
  LIFECYCLE_CONFIRMATION_INVALID: 'ประโยคยืนยันไม่ถูกต้อง',
  LIFECYCLE_CODE_INVALID: 'รหัสจากอีเมลไม่ถูกต้อง',
  LIFECYCLE_CODE_EXPIRED: 'รหัสหมดอายุหรือใส่ผิดหลายครั้ง กรุณาขอรหัสใหม่',
  LIFECYCLE_RATE_LIMIT: 'กดได้ไม่เกินจำนวนที่กำหนด กรุณารอสักครู่แล้วลองใหม่',
  LIFECYCLE_IN_PROGRESS: 'มีงานกำลังทำอยู่ รอให้เสร็จก่อน',
  DEMO_PASSWORD_INVALID: `รหัสผ่านบัญชีตัวอย่างต้องยาวอย่างน้อย ${DEMO_PASSWORD_MIN} ตัวอักษร`,
  MAIL_UNAVAILABLE: 'ส่งอีเมลไม่ได้ในตอนนี้ ลองใหม่ภายหลัง',
  INVALID_EMAIL: 'รูปแบบอีเมลไม่ถูกต้อง',
  NO_CHANGES: 'เป็นอีเมลเดิมอยู่แล้ว',
  INIT_PLAN_TOO_LARGE: 'ข้อมูลที่ต้องเก็บมีมากเกินกว่าที่งานนี้รองรับ',
  BACKUP_NOW_NOT_CONFIRMED: 'ยังไม่ได้ยืนยันการสำรองข้อมูล',
})
export const lifecycleError = (code) => LIFECYCLE_ERRORS[code] || (code ? `ไม่สำเร็จ (${code})` : '')

const str = (v) => (typeof v === 'string' ? v : '')
const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0)
const counts = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([, n]) => Number.isSafeInteger(n)))
const names = (list) => (Array.isArray(list) ? list.map((o) => (typeof o === 'string' ? o : str(o?.name))).filter(Boolean) : [])

export function toLifecyclePreview(d) {
  if (!d || !LIFECYCLE_KINDS.includes(d.kind) || typeof d.planDigest !== 'string' || typeof d.phrase !== 'string') return null
  return Object.freeze({
    kind: d.kind, mode: SYSTEM_MODES.includes(d.mode) ? d.mode : '', phrase: d.phrase, planDigest: d.planDigest,
    toDelete: counts(d.toDelete), deleteTotal: int(d.deleteTotal),
    keptOrganizations: names(d.keptOrganizations), deletedOrganizations: names(d.deletedOrganizations), warnings: Array.isArray(d.warnings) ? d.warnings.map(str).filter(Boolean) : [],
    demoSet: d.demoSet && typeof d.demoSet === 'object' ? counts(d.demoSet) : null, backup: d.backup === true, keepAudit: d.keepAudit === true,
    usersOnline: int(d.usersOnline), allowed: d.allowed !== false, nextAllowedAt: str(d.nextAllowedAt), maskedEmail: str(d.maskedEmail), running: d.running === true,
  })
}
export function toLifecycleRun(d) {
  if (!d || typeof d.runId !== 'string' || !d.runId) return null
  return Object.freeze({
    runId: d.runId, kind: RUN_KINDS.includes(d.kind) ? d.kind : '', status: str(d.status), phase: str(d.phase), backupUri: str(d.backupUri),
    startedAt: str(d.startedAt), finishedAt: str(d.finishedAt), error: str(d.error),
    deleted: int(d.counts?.deleted), seeded: counts(d.counts?.seeded), setId: str(d.setId), put: int(d.counts?.put), rows: int(d.counts?.rows),
    demoAccounts: Array.isArray(d.demoAccounts) ? d.demoAccounts.filter((a) => a && typeof a.username === 'string').map((a) => Object.freeze({ username: a.username, role: str(a.role) })) : [],
  })
}
export const runFinished = (run) => Boolean(run && ['DONE', 'FAILED'].includes(run.status))

// a pasted / typed code → digits only, at most 6
export const onlyDigits = (text) => String(text || '').replace(/\D/g, '').slice(0, CODE_LENGTH)

// '2026-11-30T07:30:00.000Z' → '14:30 น.' (+ the date when it is not today in Bangkok) — U7
export function formatAllowedAt(iso, nowMs = Date.now()) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  const day = (t) => new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' }).format(t)
  const time = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return day(d) === day(new Date(nowMs)) ? `${time} น.` : `${day(d)} ${time} น.`
}
// seconds left until iso → 'm:ss' ('' when passed)
export function countdown(iso, nowMs = Date.now()) {
  const left = Math.floor((Date.parse(iso) - nowMs) / 1000)
  if (!Number.isFinite(left) || left <= 0) return ''
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}
