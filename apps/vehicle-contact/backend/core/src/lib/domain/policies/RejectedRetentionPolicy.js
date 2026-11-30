// VC-ADR-065 (owner 2026-11-30: "D1 – ให้ role system_admin เป็นคนกำหนด"): how long a REJECTED registration request or
// change request (names, phone numbers, the proposed data) is kept. The system admin sets the days in the settings screen;
// on rejection the row gets expire_at = reviewed_at + days and Firestore TTL deletes it (no job, no read). Changing the
// days recomputes expire_at of the rows already rejected. The ONE owner of the key, the range and the default.
export const REJECTED_DAYS_KEY = 'rejected_request_days';
export const REJECTED_DAYS_MIN = 30;
export const REJECTED_DAYS_MAX = 3650;
export const REJECTED_DAYS_DEFAULT = 90;
export const REJECTED_STATUS = 'REJECTED';
// table → its primary key and review-time field
export const REJECTED_TTL_TABLES = Object.freeze({
  vc_registration_requests: Object.freeze({key: 'request_id', at: 'reviewed_at'}),
  vc_change_requests: Object.freeze({key: 'change_id', at: 'reviewed_at'})});

const valid = n => Number.isSafeInteger(n) && n >= REJECTED_DAYS_MIN && n <= REJECTED_DAYS_MAX;

// stored row (vc_settings) → days; missing or unreadable → the default (never "keep forever" by accident)
export function readRejectedDays(row) {
  const n = Number(row && row.value);
  return valid(n) ? n : REJECTED_DAYS_DEFAULT;
}

// admin input → days (strict)
export function parseRejectedDays(value) {
  if (!valid(value)) throw new Error('INVALID_SETTING_VALUE');
  return value;
}

// ISO expiry for a row rejected at reviewedAt; '' when the time is unreadable (the row is then kept, never lost early)
export function rejectedExpireAt(reviewedAt, days) {
  const t = Date.parse(reviewedAt);
  return Number.isFinite(t) ? new Date(t + days * 86400000).toISOString() : '';
}
