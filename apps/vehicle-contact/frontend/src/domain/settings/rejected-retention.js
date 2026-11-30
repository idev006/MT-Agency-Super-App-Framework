// VC-ADR-065 (owner 2026-11-30 "D1 – ให้ role system_admin เป็นคนกำหนด"): how long a rejected registration / change
// request is kept. The server owns the rule (30–3,650 days, default 90) and deletes the row itself when it expires.
export const REJECTED_DAYS_MIN = 30
export const REJECTED_DAYS_MAX = 3650

// server value → days; anything else (older backend) → null, so the card is hidden
export function toRejectedDays(value) {
  return Number.isSafeInteger(value) && value >= REJECTED_DAYS_MIN && value <= REJECTED_DAYS_MAX ? value : null
}

export const validRejectedDays = (value) => Number.isSafeInteger(value) && value >= REJECTED_DAYS_MIN && value <= REJECTED_DAYS_MAX
