// VC-ADR-073 (owner 2026-12-02 "รับทั้งหมด", LIFECYCLE_DESIGN_BRIEF_20261202 PR 1): a registration request nobody reviewed does
// not stay forever. Setting 'data_lifecycle' (system admin, audited): pendingExpireEnabled (default OFF) and pendingExpireDays
// (default 30, 7–365). When ON, the nightly housekeeping marks a PENDING_APPROVAL request whose campaign closed more than the
// days ago as EXPIRED and gives it expire_at = now + rejected_request_days, so Firestore TTL deletes it like a rejected one
// (VC-ADR-065) and the photo housekeeping (rule 1b) trashes its uploads afterwards. When OFF the job only COUNTS what it would
// expire (the dry run the owner sees before turning it on). The ONE owner of the key, the ranges and the rule. Pure.
export const DATA_LIFECYCLE_KEY = 'data_lifecycle';
export const LIFECYCLE_DEFAULTS = Object.freeze({pendingExpireEnabled: false, pendingExpireDays: 30});
export const PENDING_DAYS_RANGE = Object.freeze([7, 365]);
export const EXPIRED_STATUS = 'EXPIRED';
export const EXPIRY_ACTOR = 'SYSTEM_EXPIRY';
export const EXPIRY_PER_RUN = 150; // each expiry = the request update + its audit row; 300 writes stay inside one run's budget

const bad = () => { throw new Error('INVALID_SETTING_VALUE'); };
export function parseDataLifecycle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad();
  const keys = Object.keys(LIFECYCLE_DEFAULTS);
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(value, k))) bad();
  if (typeof value.pendingExpireEnabled !== 'boolean') bad();
  const [lo, hi] = PENDING_DAYS_RANGE;
  if (!Number.isSafeInteger(value.pendingExpireDays) || value.pendingExpireDays < lo || value.pendingExpireDays > hi) bad();
  return Object.freeze({pendingExpireEnabled: value.pendingExpireEnabled, pendingExpireDays: value.pendingExpireDays});
}
// stored row → setting; missing or unreadable → the defaults (OFF: nothing expires by accident)
export function readDataLifecycle(row) {
  try { return row && row.value ? parseDataLifecycle(JSON.parse(row.value)) : LIFECYCLE_DEFAULTS; } catch { return LIFECYCLE_DEFAULTS; }
}
export const dataLifecycleRead = {kind: 'one', name: 'vc_settings', filter: {key: DATA_LIFECYCLE_KEY}};
export const dataLifecycleSummary = s => `pendingExpire=${s.pendingExpireEnabled ? 'on' : 'off'},days=${s.pendingExpireDays}`;

// when a campaign stopped taking requests: the earlier of its end and its revocation; unknown → null (never expire on a guess)
export function campaignClosedMs(campaign) {
  if (!campaign) return null;
  const times = [Date.parse(campaign.ends_at), Date.parse(campaign.revoked_at || '')].filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

// pending requests + campaigns by id → the requests due to expire now (oldest close first)
export function duePendingRequests(requests, campaignsById, nowMs, days) {
  const cutoff = nowMs - days * 86400000;
  return (requests || [])
    .filter(r => r.status === 'PENDING_APPROVAL')
    .map(r => ({r, closed: campaignClosedMs(campaignsById.get(r.campaign_id))}))
    .filter(x => x.closed !== null && x.closed < cutoff)
    .sort((a, b) => a.closed - b.closed)
    .map(x => x.r);
}
