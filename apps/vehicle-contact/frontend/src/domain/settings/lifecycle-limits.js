// VC-ADR-068 (owner 2026-12-01 "อะไรที่ system admin ควรตั้งค่าได้ก็ให้เขาเป็นคนทำ"): the Init press limits. The server owns
// the rule (LifecyclePolicy.js LIMIT_RANGES / LIMIT_DEFAULTS) and lets only the data owner change them; this mirrors the
// ranges for the form (tests/lifecycle-limits.test.js fails on drift).
export const LIFECYCLE_LIMITS_KEY = 'lifecycle_limits'
export const LIMIT_RANGES = Object.freeze({ demoPerDay: [1, 10], demoGapMinutes: [1, 1440], productionPerDay: [1, 3], realUseGapMinutes: [10, 4320] })
export const LIMIT_FIELDS = Object.freeze([
  Object.freeze({ key: 'demoPerDay', label: 'Init สำหรับนำเสนอ: กดได้ต่อวัน', unit: 'ครั้ง' }),
  Object.freeze({ key: 'demoGapMinutes', label: 'Init สำหรับนำเสนอ: เว้นระหว่างครั้ง', unit: 'นาที' }),
  Object.freeze({ key: 'productionPerDay', label: 'Init สำหรับใช้งานจริง: กดได้ต่อวัน', unit: 'ครั้ง' }),
  Object.freeze({ key: 'realUseGapMinutes', label: 'เมื่อระบบใช้งานจริงอยู่: เว้นระหว่างการกดทุกแบบ', unit: 'นาที' }),
])

const inRange = (key, n) => Number.isSafeInteger(n) && n >= LIMIT_RANGES[key][0] && n <= LIMIT_RANGES[key][1]
export const validLimitField = (key, value) => inRange(key, value)
export const validLifecycleLimits = (limits) => !!limits && Object.keys(LIMIT_RANGES).every((k) => inRange(k, limits[k]))

// server value → limits; anything else (older backend) → null, so the card is hidden
export function toLifecycleLimits(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !validLifecycleLimits(value)) return null
  return Object.freeze(Object.fromEntries(Object.keys(LIMIT_RANGES).map((k) => [k, value[k]])))
}
