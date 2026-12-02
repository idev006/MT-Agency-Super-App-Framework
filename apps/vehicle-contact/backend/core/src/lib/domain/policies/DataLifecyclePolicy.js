// VC-ADR-073 (owner 2026-12-02 "รับทั้งหมด", LIFECYCLE_DESIGN_BRIEF_20261202 PR 1): a registration request nobody reviewed does
// not stay forever. Setting 'data_lifecycle' (system admin, audited): pendingExpireEnabled (default OFF) and pendingExpireDays
// (default 30, 7–365). When ON, the nightly housekeeping marks a PENDING_APPROVAL request whose campaign closed more than the
// days ago as EXPIRED and gives it expire_at = now + rejected_request_days, so Firestore TTL deletes it like a rejected one
// (VC-ADR-065) and the photo housekeeping (rule 1b) trashes its uploads afterwards. When OFF the job only COUNTS what it would
// expire (the dry run the owner sees before turning it on). The ONE owner of the key, the ranges and the rule. Pure.
export const DATA_LIFECYCLE_KEY = 'data_lifecycle';
// PR 2 (same approval): an APPROVED request keeps the applicant's full form (names, phone, plate…) that the vehicle already
// holds; after approvedTrimDays (default 30, 7–365; default OFF) the nightly job replaces it by a summary without personal
// data (TRIM_KEEP: photo list, sticker category, the last 4 phone digits for the status lookup).
// PR 3 (same approval, 'ลบรถต้องมีผู้อนุมัติ'): cancelledDeleteEnabled (default OFF) lets the NIGHTLY JOB carry out the vehicle
// deletions a person approved (retention.approve), when due (retention_days after the cancel) and not on legal hold — the
// rules of retention.execute, which stays OFF on the service. While OFF the job only counts.
export const LIFECYCLE_DEFAULTS = Object.freeze({pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30,
  cancelledDeleteEnabled: false});
export const DELETE_PER_RUN = 20; // each deletion = Drive trash per photo + several rows
export const RETENTION_ACTOR = Object.freeze({userId: 'SYSTEM_RETENTION'});
export const PENDING_DAYS_RANGE = Object.freeze([7, 365]);
export const TRIM_DAYS_RANGE = Object.freeze([7, 365]);
export const TRIM_ACTOR = 'SYSTEM_TRIM';
export const TRIM_PER_RUN = 150;
export const EXPIRED_STATUS = 'EXPIRED';
export const EXPIRY_ACTOR = 'SYSTEM_EXPIRY';
export const EXPIRY_PER_RUN = 150; // each expiry = the request update + its audit row; 300 writes stay inside one run's budget

const bad = () => { throw new Error('INVALID_SETTING_VALUE'); };
export function parseDataLifecycle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad();
  // PR 1 / PR 2 values (2 or 4 keys) are still accepted — an older web app sends them; the newer keys keep their defaults
  const keys = Object.keys(LIFECYCLE_DEFAULTS), required = ['pendingExpireEnabled', 'pendingExpireDays'];
  if (Object.keys(value).some(k => !keys.includes(k)) || required.some(k => !Object.prototype.hasOwnProperty.call(value, k))) bad();
  const v = {...LIFECYCLE_DEFAULTS, ...value};
  if (typeof v.pendingExpireEnabled !== 'boolean' || typeof v.approvedTrimEnabled !== 'boolean' || typeof v.cancelledDeleteEnabled !== 'boolean') bad();
  for (const [k, [lo, hi]] of [['pendingExpireDays', PENDING_DAYS_RANGE], ['approvedTrimDays', TRIM_DAYS_RANGE]])
    if (!Number.isSafeInteger(v[k]) || v[k] < lo || v[k] > hi) bad();
  return Object.freeze({pendingExpireEnabled: v.pendingExpireEnabled, pendingExpireDays: v.pendingExpireDays,
    approvedTrimEnabled: v.approvedTrimEnabled, approvedTrimDays: v.approvedTrimDays, cancelledDeleteEnabled: v.cancelledDeleteEnabled});
}
// stored row → setting; missing or unreadable → the defaults (OFF: nothing expires by accident)
export function readDataLifecycle(row) {
  try { return row && row.value ? parseDataLifecycle(JSON.parse(row.value)) : LIFECYCLE_DEFAULTS; } catch { return LIFECYCLE_DEFAULTS; }
}
export const dataLifecycleRead = {kind: 'one', name: 'vc_settings', filter: {key: DATA_LIFECYCLE_KEY}};
export const dataLifecycleSummary = s => `pendingExpire=${s.pendingExpireEnabled ? 'on' : 'off'},days=${s.pendingExpireDays},approvedTrim=${s.approvedTrimEnabled ? 'on' : 'off'},trimDays=${s.approvedTrimDays},cancelledDelete=${s.cancelledDeleteEnabled ? 'on' : 'off'}`;

// PR 2: the summary an approved request keeps after the trim — no name, phone, plate, organization or vehicle details
export function trimmedApplication(app, atIso) {
  const phone = String(app && app.contactPhone || '').replace(/\D/g, '');
  return {trimmed: true, trimmedAt: atIso, sticker_category: String(app && app.sticker_category || ''),
    contactPhoneLast4: phone.slice(-4), photos: Array.isArray(app && app.photos) ? app.photos : []};
}
// approved rows → those due for the trim (reviewed more than N days ago, not trimmed yet; unreadable JSON is left alone)
export function dueApprovedRequests(requests, nowMs, days) {
  const cutoff = nowMs - days * 86400000;
  return (requests || []).filter(r => {
    if (r.status !== 'APPROVED') return false;
    const t = Date.parse(r.reviewed_at); if (!Number.isFinite(t) || t >= cutoff) return false;
    try { return JSON.parse(r.application_json).trimmed !== true; } catch { return false; }
  }).sort((a, b) => Date.parse(a.reviewed_at) - Date.parse(b.reviewed_at));
}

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
