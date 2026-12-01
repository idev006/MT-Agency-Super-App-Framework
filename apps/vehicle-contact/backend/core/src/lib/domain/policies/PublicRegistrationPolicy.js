// VC-ADR-071 (owner 2026-12-01: a vehicle owner who is not staff submits the registration request himself through the
// campaign link; brief approved "อนุมัติ" with the review findings): the rules of the PUBLIC path — one owner module.
//   setting 'public_registration' (system admin, audited): enabled (default OFF), perIpPerHour / perIpPerDay (submits),
//                     noticeText (shown on the form; placeholder until legal review)
//   campaign          public_intake = true: the campaign accepts requests from people without a session
//   rate limit        per client IP, counted in vc_rate_limits buckets (IP as an HMAC digest, never the address; TTL 2 days);
//                     photo uploads get PHOTOS_PER_SUBMIT × the submit limits
//   receipt           a random, unguessable code given to the submitter (status lookup in UC-REG-04)
//   no disclosure     the public path never answers "this plate is already registered" (finding 1): the request is accepted
//                     with possible_duplicate = true for the reviewer
// Pure: no store, no clock of its own.
export const PUBLIC_REGISTRATION_KEY = 'public_registration';
export const PUBLIC_RANGES = Object.freeze({perIpPerHour: [1, 100], perIpPerDay: [1, 1000]});
export const NOTICE_MAX = 1000;
export const PUBLIC_DEFAULTS = Object.freeze({enabled: false, perIpPerHour: 3, perIpPerDay: 10,
  noticeText: 'ข้อมูลที่ท่านกรอกใช้เพื่อการลงทะเบียนและติดต่อเกี่ยวกับยานพาหนะเท่านั้น เจ้าหน้าที่จะตรวจสอบก่อนอนุมัติ และอาจโทรติดต่อเพื่อยืนยัน'});
export const PHOTOS_PER_SUBMIT = 6; // five slots + one retry
export const SOURCES = Object.freeze({STAFF: 'STAFF', PUBLIC: 'PUBLIC'});
// the legacy engine (kept as the specification, retired in production since 0.9.73) runs the flows with the rules as they were
export const LEGACY_ENGINE = Object.freeze({legacyEngine: true});

const bad = () => { throw new Error('INVALID_SETTING_VALUE'); };
export function parsePublicRegistration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad();
  const keys = Object.keys(PUBLIC_DEFAULTS);
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(value, k))) bad();
  if (typeof value.enabled !== 'boolean') bad();
  for (const [k, [lo, hi]] of Object.entries(PUBLIC_RANGES)) if (!Number.isSafeInteger(value[k]) || value[k] < lo || value[k] > hi) bad();
  if (value.perIpPerDay < value.perIpPerHour) bad();
  const notice = typeof value.noticeText === 'string' ? value.noticeText.trim() : '';
  if (!notice || notice.length > NOTICE_MAX || /^[=+@-]/.test(notice)) bad();
  return Object.freeze({enabled: value.enabled, perIpPerHour: value.perIpPerHour, perIpPerDay: value.perIpPerDay, noticeText: notice});
}
export function readPublicRegistration(row) { try { return row && row.value ? parsePublicRegistration(JSON.parse(row.value)) : PUBLIC_DEFAULTS; } catch { return PUBLIC_DEFAULTS; } }
export const publicRegistrationRead = {kind: 'one', name: 'vc_settings', filter: {key: PUBLIC_REGISTRATION_KEY}};
export const publicRegistrationSummary = s => `enabled=${s.enabled},perIpPerHour=${s.perIpPerHour},perIpPerDay=${s.perIpPerDay},notice=${s.noticeText.length}ch`;

// the public path is open for this campaign: the system switch AND the campaign flag
export function assertPublicOpen(setting, campaign) {
  if (!setting.enabled || !(campaign && (campaign.public_intake === true || campaign.public_intake === 'true'))) throw new Error('CAMPAIGN_INVALID');
}

// rate-limit buckets: kind 's' (submits) / 'u' (photo uploads); hour + day windows (UTC)
export const RATE_TABLE = 'vc_rate_limits';
export function rateBuckets(kind, ipDigest, nowIso, setting) {
  const h = nowIso.slice(0, 13).replace(/[-T:]/g, ''), d = nowIso.slice(0, 10).replace(/-/g, '');
  const f = kind === 'u' ? PHOTOS_PER_SUBMIT : 1;
  return [{key: `${kind}:h:${h}:${ipDigest}`, limit: setting.perIpPerHour * f}, {key: `${kind}:d:${d}:${ipDigest}`, limit: setting.perIpPerDay * f}];
}
// versioned reads: the counter is written read + 1 ONLY if nobody changed it meanwhile (load test 2026-12-02: 50 uploads of
// 5 parallel photos counted 14 — plain read + 1 lost the increments of the parallel uploads). A changed row → WRITE_CONFLICT,
// a row created meanwhile → DUPLICATE_KEY; the caller re-reads and adds one again (RATE_RETRY_ATTEMPTS).
export const rateReads = buckets => buckets.map(b => ({kind: 'versioned', name: RATE_TABLE, filter: {key: b.key}}));
export const RATE_RETRY_ATTEMPTS = 8; // 5 parallel uploads: each round at least one wins
export const isRateRace = e => !!e && (e.message === 'WRITE_CONFLICT' || e.message === 'DUPLICATE_KEY');
// rows read for the buckets ({row, version} from a versioned read, or a plain row) → refuse when any is full; else the
// writes that add one (guarded by the version read)
export function rateCheck(buckets, rows, nowIso) {
  const read = buckets.map((_, i) => (rows[i] && typeof rows[i] === 'object' && 'row' in rows[i] ? rows[i] : {row: rows[i] || null, version: null}));
  if (buckets.some((b, i) => Number(read[i].row?.count || 0) >= b.limit)) throw new Error('RATE_LIMITED');
  return buckets.map((b, i) => (read[i].row
    ? {op: 'update', table: RATE_TABLE, key: {key: b.key}, fields: {count: Number(read[i].row.count || 0) + 1, updated_at: nowIso},
      ...(read[i].version ? {ifVersion: read[i].version} : {})}
    : {op: 'insert', table: RATE_TABLE, data: {key: b.key, count: 1, created_at: nowIso, updated_at: nowIso}}));
}

// a receipt the submitter keeps: P6-XXXX-XX from a random id (31 letters/digits without look-alikes: no 0 O 1 I L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function receiptCode(randomHex) {
  let n = BigInt('0x' + String(randomHex).slice(0, 16)), out = '';
  for (let i = 0; i < 6; i++) { out += ALPHABET[Number(n % 31n)]; n /= 31n; }
  return `P6-${out.slice(0, 4)}-${out.slice(4)}`;
}
export const RECEIPT = /^P6-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/;
