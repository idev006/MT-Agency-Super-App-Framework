// VC-ADR-071 PR 3 (UC-REG-04): registrations.status — the submitter (no account) checks his request with the receipt and the
// last 4 digits of the primary contact phone he gave (finding 5). Public, per-IP limited (finding 4: a receipt cannot be
// guessed and tried in bulk), and it answers the STATUS only: no name, phone, plate or photo ever leaves.
//   one read round: the request(s) with this receipt + the setting + the per-IP lookup counters
//   a wrong receipt and a wrong phone give the SAME answer (RECEIPT_NOT_FOUND) — no oracle for either
//   a rejected request is deleted after the days the admin set (VC-ADR-065): then RECEIPT_NOT_FOUND too
import {RECEIPT, publicRegistrationRead, readPublicRegistration, rateBuckets, rateReads, rateCheck, isRateRace, RATE_RETRY_ATTEMPTS} from '../lib/domain/policies/PublicRegistrationPolicy.js';

const STATUS_OF = Object.freeze({PENDING_APPROVAL: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED', EXPIRED: 'EXPIRED'}); // EXPIRED: VC-ADR-073
export const STATUS_LOOKUPS_PER_SUBMIT = 5; // a submitter may look a few times per allowed submit

export async function registrationsStatus(p, _principal, {store, now, ipDigest}) {
  const receipt = typeof p.receiptCode === 'string' ? p.receiptCode.trim().toUpperCase() : '';
  const last4 = typeof p.phoneLast4 === 'string' ? p.phoneLast4.trim() : '';
  if (!RECEIPT.test(receipt) || !/^\d{4}$/.test(last4)) throw new Error('INVALID_REQUEST');
  const at = now();
  let rows;
  for (let attempt = 1; ; attempt++) { // two lookups at once from one IP: the counter write is version-guarded → re-read, add again
    const [settingRow, found, ...counters] = await store.readMany([publicRegistrationRead,
      {kind: 'list', name: 'vc_registration_requests', filter: {receipt_code: receipt}, limit: 2},
      ...rateReads(lookupBuckets(ipDigest, at, null))]);
    const setting = readPublicRegistration(settingRow);
    const writes = rateCheck(lookupBuckets(ipDigest, at, setting), counters, at); // over the limit → RATE_LIMITED, nothing counted
    try { await store.writeMany(writes); rows = found; break; }
    catch (e) { if (!isRateRace(e) || attempt >= RATE_RETRY_ATTEMPTS) throw e; }
  }
  // VC-ADR-073 PR 2: a trimmed approved request keeps only the last 4 digits (contactPhoneLast4)
  const phoneOf = r => { try { const a = JSON.parse(r.application_json); return String(a.contactPhone || a.contactPhoneLast4 || ''); } catch { return ''; } };
  const row = (rows || []).find(r => phoneOf(r).endsWith(last4));
  if (!row || !STATUS_OF[row.status]) throw new Error('RECEIPT_NOT_FOUND');
  return {receiptCode: receipt, status: STATUS_OF[row.status], submittedAt: thaiDay(row.submitted_at),
    reviewedAt: thaiDay(row.reviewed_at), ...(row.status === 'REJECTED' && row.review_reason ? {reason: row.review_reason} : {})};
}
// the day only (no time leaves), as the submitter counts it: Thailand is UTC+7 all year (live proof 2026-12-02: a request at
// 05:41 Bangkok showed the previous day when the UTC day was sent)
const THAI_OFFSET_MS = 7 * 3600 * 1000;
export function thaiDay(iso) {
  const t = Date.parse(String(iso || ''));
  return Number.isFinite(t) ? new Date(t + THAI_OFFSET_MS).toISOString().slice(0, 10) : '';
}
// kind 'q' (status lookups): the submit limits × STATUS_LOOKUPS_PER_SUBMIT (the setting may be read later in the same round)
function lookupBuckets(ipDigest, at, setting) {
  const s = setting || {perIpPerHour: 1, perIpPerDay: 1};
  return rateBuckets('q', ipDigest, at, {perIpPerHour: s.perIpPerHour * STATUS_LOOKUPS_PER_SUBMIT, perIpPerDay: s.perIpPerDay * STATUS_LOOKUPS_PER_SUBMIT});
}
