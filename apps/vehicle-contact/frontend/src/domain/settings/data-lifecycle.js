// VC-ADR-073 PR 1 (owner 2026-12-02 "รับทั้งหมด"): pending registration requests of a long-closed campaign expire. The server
// owns the rule (setting data_lifecycle: OFF by default, 7–365 days, default 30) and runs it in the nightly job.
export const DATA_LIFECYCLE_KEY = 'data_lifecycle'
export const PENDING_DAYS_MIN = 7
export const PENDING_DAYS_MAX = 365

export const validPendingDays = (value) => Number.isSafeInteger(value) && value >= PENDING_DAYS_MIN && value <= PENDING_DAYS_MAX

// server value → setting; anything else (older backend) → null, so the card is hidden
export function toDataLifecycle(value) {
  if (!value || typeof value !== 'object' || typeof value.pendingExpireEnabled !== 'boolean' || !validPendingDays(value.pendingExpireDays)) return null
  return Object.freeze({ pendingExpireEnabled: value.pendingExpireEnabled, pendingExpireDays: value.pendingExpireDays })
}
