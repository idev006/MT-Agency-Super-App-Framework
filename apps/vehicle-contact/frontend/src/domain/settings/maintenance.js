// VC-ADR-083 (UC-ADMIN-12, owner 2026-12-04 "ปิดปรับปรุงระบบ"): the maintenance window on the screens. The server owns the
// rules (MaintenancePolicy.js); these mirror its limits only to explain a refusal before the save. Times on screen are
// Bangkok time (UTC+7, no daylight saving); the server stores ISO UTC.
export const MAINTENANCE_STATES = Object.freeze(['OFF', 'SCHEDULED', 'ACTIVE'])
export const MESSAGE_MAX = 500 // = MaintenancePolicy.js MESSAGE_MAX
export const WINDOW_MAX_DAYS = 14 // = WINDOW_MAX_MS
export const START_AHEAD_MAX_DAYS = 90 // = START_AHEAD_MAX_MS
export const DEFAULT_MESSAGE = 'ระบบปิดปรับปรุงชั่วคราว ขออภัยในความไม่สะดวก'
export const MAINTENANCE_CODE = 'MAINTENANCE_MODE'
const BANGKOK_MS = 7 * 3600000
const DAY_MS = 24 * 3600000

const str = (v) => (typeof v === 'string' ? v : '')
// the answer of system.maintenance.status / set / clear → {state, startsAt, endsAt, message, serverTime}, or null
export function toMaintenance(d) {
  if (!d || !MAINTENANCE_STATES.includes(d.state)) return null
  if (d.state === 'OFF') return Object.freeze({ state: 'OFF', startsAt: '', endsAt: '', message: '', serverTime: str(d.serverTime) })
  if (!Number.isFinite(Date.parse(d.startsAt)) || !Number.isFinite(Date.parse(d.endsAt))) return null
  return Object.freeze({ state: d.state, startsAt: d.startsAt, endsAt: d.endsAt, message: str(d.message) || DEFAULT_MESSAGE, serverTime: str(d.serverTime) })
}

// ISO → the value of an <input type="datetime-local"> in Bangkok time ('2026-12-10T23:00'); '' when unreadable
export function toBangkokInput(iso) {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? new Date(ms + BANGKOK_MS).toISOString().slice(0, 16) : ''
}
// '2026-12-10T23:00' (Bangkok) → ISO UTC; '' when unreadable
export function fromBangkokInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(value || ''))) return ''
  const ms = Date.parse(`${value}:00+07:00`)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}
// ISO → '10 ธ.ค. 2569 23:00 น.' (Bangkok time, Buddhist year)
export function thaiDateTime(iso) {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const f = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  return `${f.format(new Date(ms)).replace(' เวลา', '')} น.`
}
export const windowText = (m) => (m && m.state !== 'OFF' ? `${thaiDateTime(m.startsAt)} – ${thaiDateTime(m.endsAt)}` : '')

// the form (Bangkok inputs + message) → the problems the server would refuse ([] = can save)
export function windowProblems({ start, end, message }, nowMs = Date.now()) {
  const s = Date.parse(fromBangkokInput(start)), e = Date.parse(fromBangkokInput(end)), text = String(message || '').trim()
  const out = []
  if (!Number.isFinite(s)) out.push('start')
  if (!Number.isFinite(e)) out.push('end')
  if (Number.isFinite(s) && Number.isFinite(e)) {
    if (e <= s) out.push('order')
    else if (e - s > WINDOW_MAX_DAYS * DAY_MS) out.push('length')
    if (e <= nowMs) out.push('past')
    if (s - nowMs > START_AHEAD_MAX_DAYS * DAY_MS) out.push('ahead')
  }
  if (!text || text.length > MESSAGE_MAX) out.push('message')
  return out
}
export const PROBLEM_TEXT = Object.freeze({
  start: 'ใส่วันเวลาเริ่มปิด', end: 'ใส่วันเวลาเปิดระบบ', order: 'เวลาเปิดระบบต้องหลังเวลาเริ่มปิด',
  length: `ปิดได้ครั้งละไม่เกิน ${WINDOW_MAX_DAYS} วัน`, past: 'เวลาเปิดระบบผ่านไปแล้ว', ahead: `ตั้งล่วงหน้าได้ไม่เกิน ${START_AHEAD_MAX_DAYS} วัน`,
  message: `ใส่ข้อความ 1–${MESSAGE_MAX} ตัวอักษร`,
})
export const MAINTENANCE_ERRORS = Object.freeze({
  MAINTENANCE_WINDOW_INVALID: 'ช่วงเวลาไม่ถูกต้อง (เวลาเปิดต้องหลังเวลาปิดและยังไม่ผ่านไป ปิดได้ไม่เกิน 14 วัน)',
  MAINTENANCE_MESSAGE_INVALID: `ข้อความต้องมี 1–${MESSAGE_MAX} ตัวอักษร`,
  FORBIDDEN: 'เฉพาะผู้ดูแลระบบ (SYSTEM_ADMIN) เท่านั้น',
})
export const maintenanceError = (code) => MAINTENANCE_ERRORS[code] || (code ? `ไม่สำเร็จ (${code})` : '')
