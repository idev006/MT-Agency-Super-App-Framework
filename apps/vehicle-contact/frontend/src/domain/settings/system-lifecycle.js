// VC-ADR-063: the settings screen shows the two data use cases apart —
//   UC-ADMIN-05 "ตั้งต้นระบบก่อนใช้งานจริง" (a one-time job run from GitHub Actions; the screen only shows its state)
//   UC-ADMIN-04 "ล้างข้อมูลทดสอบ" (the button; off for good once the system is initialized)
// The server sends systemLifecycle with system.config.get (backend ≥0.9.78); null before that → the old reset panel only.
const INIT = Object.freeze(['INITIALIZED', 'IN_PROGRESS', 'NOT_INITIALIZED'])
const REASONS = Object.freeze(['', 'SYSTEM_INITIALIZED', 'INIT_IN_PROGRESS', 'SERVER_SWITCH_OFF'])
const str = (v) => (typeof v === 'string' ? v : '')

// Firestore table → the words on the screens that count data before deleting it (UC-ADMIN-04 / 06 / 07)
export const TABLE_LABELS = Object.freeze({
  vc_vehicles: 'รถ', vc_vehicle_contacts: 'ผู้ประสานงาน', vc_vehicle_photos: 'รายการภาพรถ', vc_qr_tokens: 'QR', vc_lookup_audit: 'บันทึกการเข้าดู',
  vc_change_audit: 'ประวัติการเปลี่ยนแปลง (audit)', vc_users: 'บัญชีผู้ใช้', vc_user_identities: 'การเชื่อมบัญชี Google', vc_user_roles: 'บทบาทของผู้ใช้',
  vc_user_permissions: 'สิทธิ์เพิ่มของผู้ใช้', vc_sessions: 'การเข้าสู่ระบบ (session) ของผู้อื่น', vc_organizations: 'หน่วยงาน', vc_campaigns: 'แคมเปญลงทะเบียน',
  vc_registration_requests: 'คำขอลงทะเบียน', vc_change_requests: 'คำขอเปลี่ยนแปลง', vc_retention_jobs: 'งานลบข้อมูลตามระยะเวลา', vc_photo_staging: 'ภาพที่อัปโหลดรอส่ง',
  vc_idempotency: 'บันทึกกันส่งซ้ำ', vc_operation_journal: 'journal การทำงาน', vc_security_events: 'เหตุการณ์ความปลอดภัย',
  vc_reference_values: 'ข้อมูลอ้างอิง (จังหวัด ยี่ห้อ สี …)', vc_settings: 'การตั้งค่า (รวมประเภทบุคคล/สีสติกเกอร์)',
})

export const RESET_OFF_REASONS = Object.freeze({
  SYSTEM_INITIALIZED: 'ปิดถาวร เพราะระบบตั้งต้นแล้ว (ข้อมูลจริงจะไม่ถูกล้างจากหน้านี้อีก)',
  INIT_IN_PROGRESS: 'ปิดชั่วคราว ระหว่างการตั้งต้นระบบกำลังทำงาน',
  SERVER_SWITCH_OFF: 'ปิดอยู่ที่เซิร์ฟเวอร์ (เปิดได้เฉพาะระบบทดสอบ)',
})

export function toSystemLifecycle(value) {
  if (!value || typeof value !== 'object') return null
  const init = value.init, reset = value.testDataReset
  if (!init || !INIT.includes(init.status) || !reset || typeof reset.available !== 'boolean' || !REASONS.includes(str(reset.reason))) return null
  return Object.freeze({
    init: Object.freeze({ status: init.status, at: str(init.at), runLabel: str(init.runLabel), backupUri: str(init.backupUri) }),
    testDataReset: Object.freeze({ available: reset.available, reason: str(reset.reason) }),
  })
}

// '2026-11-29T13:14:20.085Z' → '29 พ.ย. 2569 20:14 น.' (Thai time); '' when absent or not a date
export function formatThaiDateTime(iso) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  const date = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' }).format(d)
  const time = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return `${date} ${time} น.`
}
