// VC-ADR-073 (owner 2026-12-02 "รับทั้งหมด"): the server owns the rules (setting data_lifecycle, run by the nightly job):
//   PR 1 pending requests of a long-closed campaign expire (OFF by default, 7–365 days, default 30)
//   PR 2 approved requests drop the applicant's personal data after N days (OFF by default, 7–365, default 30)
export const DATA_LIFECYCLE_KEY = 'data_lifecycle'
export const PENDING_DAYS_MIN = 7
export const PENDING_DAYS_MAX = 365
export const TRIM_DAYS_MIN = 7
export const TRIM_DAYS_MAX = 365

export const validPendingDays = (value) => Number.isSafeInteger(value) && value >= PENDING_DAYS_MIN && value <= PENDING_DAYS_MAX
export const validTrimDays = (value) => Number.isSafeInteger(value) && value >= TRIM_DAYS_MIN && value <= TRIM_DAYS_MAX

// server value → setting; anything else (older backend) → null, so the card is hidden. A backend with PR 1 only (no trim
// fields) reads as trim OFF / 30 days.
export function toDataLifecycle(value) {
  if (!value || typeof value !== 'object' || typeof value.pendingExpireEnabled !== 'boolean' || !validPendingDays(value.pendingExpireDays)) return null
  const trimEnabled = typeof value.approvedTrimEnabled === 'boolean' ? value.approvedTrimEnabled : false
  const trimDays = validTrimDays(value.approvedTrimDays) ? value.approvedTrimDays : 30
  // PR 3: carry out approved deletions of cancelled vehicles (a backend before 0.9.106 has no such field → OFF)
  const cancelledDeleteEnabled = typeof value.cancelledDeleteEnabled === 'boolean' ? value.cancelledDeleteEnabled : false
  return Object.freeze({ pendingExpireEnabled: value.pendingExpireEnabled, pendingExpireDays: value.pendingExpireDays, approvedTrimEnabled: trimEnabled, approvedTrimDays: trimDays, cancelledDeleteEnabled })
}
