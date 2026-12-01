// VC-ADR-071: the public registration path (a vehicle owner submits himself through a campaign link). The server owns the
// rule (backend PublicRegistrationPolicy.js) and checks every save; this mirrors its ranges and defaults for the settings
// card (tests/public-registration.test.js fails on drift).
export const PUBLIC_REGISTRATION_KEY = 'public_registration'
export const PUBLIC_RANGES = Object.freeze({ perIpPerHour: [1, 100], perIpPerDay: [1, 1000] })
export const NOTICE_MAX = 1000
export const PUBLIC_DEFAULTS = Object.freeze({ enabled: false, perIpPerHour: 3, perIpPerDay: 10,
  noticeText: 'ข้อมูลที่ท่านกรอกใช้เพื่อการลงทะเบียนและติดต่อเกี่ยวกับยานพาหนะเท่านั้น เจ้าหน้าที่จะตรวจสอบก่อนอนุมัติ และอาจโทรติดต่อเพื่อยืนยัน' })

export function publicProblems(v) {
  const bad = []
  if (!v || typeof v !== 'object') return ['value']
  if (typeof v.enabled !== 'boolean') bad.push('enabled')
  for (const [k, [lo, hi]] of Object.entries(PUBLIC_RANGES)) if (!Number.isSafeInteger(v[k]) || v[k] < lo || v[k] > hi) bad.push(k)
  if (!bad.includes('perIpPerDay') && !bad.includes('perIpPerHour') && v.perIpPerDay < v.perIpPerHour) bad.push('perIpPerDay')
  const n = typeof v.noticeText === 'string' ? v.noticeText.trim() : ''
  if (!n || n.length > NOTICE_MAX || /^[=+@-]/.test(n)) bad.push('noticeText')
  return bad
}
// server value → the setting; anything else (older backend) → null, so the card is hidden
export const toPublicRegistration = (v) => (v && typeof v === 'object' && !publicProblems(v).length
  ? Object.freeze({ enabled: v.enabled, perIpPerHour: v.perIpPerHour, perIpPerDay: v.perIpPerDay, noticeText: v.noticeText.trim() }) : null)
