// VC-ADR-068 (UC-ADMIN-06 Init for presentation, UC-ADMIN-07 Init for real use): the ONE owner of the lifecycle rules —
// kinds, system modes, the typed phrases, the press limits (a setting the DATA OWNER alone may change, within safe ranges), the
// e-mail code rules and the vc_settings keys the lifecycle uses. Pure: no store, no clock of its own.
import {PHOTO_SLOTS} from './VehicleLifecycle.js';
import {MAINTENANCE_KEY} from './MaintenancePolicy.js';
import {NIGHTLY_RUN_KEY} from './NightlyRunPolicy.js';
// RESTORE (VC-ADR-078 PR 5, UC-ADMIN-10): the whole system back to one backup set — the same 4 confirmations and job
export const KINDS = Object.freeze(['DEMO', 'PRODUCTION', 'RESTORE']);
export const KIND_LABELS = Object.freeze({DEMO: 'Init สำหรับนำเสนอ', PRODUCTION: 'Init สำหรับใช้งานจริง', RESTORE: 'กู้ข้อมูลทั้งระบบจากชุดสำรอง',
  BACKUP: 'สำรองข้อมูลตอนนี้'});
// VC-ADR-082: a run of the same job that only ADDS a backup set (system.backup.now) — not a lifecycle kind (no code, no phrase)
export const BACKUP_KIND = 'BACKUP';
export const MODES = Object.freeze(['PREPARED', 'DEMO', 'PRODUCTION']);

export const KEYS = Object.freeze({
  mode: 'system_mode',                     // {mode, at, runId}
  history: 'system_lifecycle_history',     // [{runId, kind, at, actorId, result}] — kept for good, never deleted by a run
  run: 'system_lifecycle_run',             // the current / last run: {runId, kind, status, phase, counts, backupUri, ...}
  ticket: 'system_lifecycle_ticket',       // the single-use work order the job acts on
  code: 'system_lifecycle_code',           // the pending e-mail code (HMAC only)
  sends: 'system_lifecycle_sends',         // times a code was sent (rate limit)
  ownerEmail: 'data_owner_email',          // the data owner's verified address ('' = the Apps Script owner)
  emailChange: 'data_owner_email_change'   // a pending address change (two codes)
});
// rows that never count in the kept set: they change while a person goes through the dialog, or the runs write them
// + VC-ADR-089: the nightly job's last-run row (the job writes it at night)
// + VC-ADR-083: the maintenance window (an admin may set it while another goes through an Init dialog)
export const TRANSIENT_KEYS = Object.freeze([KEYS.run, KEYS.ticket, KEYS.code, KEYS.sends, KEYS.emailChange, KEYS.mode, KEYS.history, MAINTENANCE_KEY, NIGHTLY_RUN_KEY]);
// rows a run deletes (the job writes run / mode / history itself)
export const RUN_DROPS_KEYS = Object.freeze([KEYS.ticket, KEYS.code, KEYS.emailChange]);

export const CODE_DIGITS = 6, CODE_TTL_MS = 10 * 60000, CODE_TRIES = 5, SENDS_PER_HOUR = 3;
export const TICKET_TTL_MS = 15 * 60000, LOCK_TTL_MS = 60 * 60000;
export const DEMO_PASSWORD_MIN = 12; // = the password rule of the hasher (PasswordHash.js)
export const HISTORY_MAX = 200;

const H = 3600000, DAY = 24 * H, MIN = 60000;
// press limits (owner 2026-11-30 brief v4 §14; real-use gap 24 h → 1 h on 2026-12-01 "ไม่ควรต้องรอนานขนาดนั้น"). Owner
// 2026-12-01 "อะไรที่ system admin ควรตั้งค่าได้ก็ให้เขาเป็นคนทำ": stored in vc_settings lifecycle_limits, changed only by the
// data owner (system.config.update checks it), audited, each value inside a SAFE range — a stolen admin account cannot make
// presses free (real use keeps ≥ 10 minutes between presses; every press still needs the 4 confirmations).
export const LIMITS_KEY = 'lifecycle_limits';
// a whole-system restore: at most 3 a day, 10 minutes apart (fixed; the pre-restore set of each one stays in Drive)
const RESTORE_LIMITS = Object.freeze({perDay: 3, gapMs: 10 * 60000});
// back up now (VC-ADR-082): at most 6 a day, 10 minutes apart (fixed; each set is ~2 MB in the owner's free Drive)
const BACKUP_LIMITS = Object.freeze({perDay: 6, gapMs: 10 * 60000});
export const LIMIT_RANGES = Object.freeze({demoPerDay: [1, 10], demoGapMinutes: [1, 1440], productionPerDay: [1, 3], realUseGapMinutes: [10, 4320]});
export const LIMIT_DEFAULTS = Object.freeze({demoPerDay: 3, demoGapMinutes: 10, productionPerDay: 1, realUseGapMinutes: 60});
// admin input → limits (strict: exactly these keys, whole numbers in range)
export function parseLimits(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_SETTING_VALUE');
  const keys = Object.keys(LIMIT_RANGES);
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(value, k))) throw new Error('INVALID_SETTING_VALUE');
  for (const k of keys) { const n = value[k], [lo, hi] = LIMIT_RANGES[k]; if (!Number.isSafeInteger(n) || n < lo || n > hi) throw new Error('INVALID_SETTING_VALUE'); }
  return Object.freeze(Object.fromEntries(keys.map(k => [k, value[k]])));
}
// stored row → limits; missing or unreadable → the defaults
export function readLimits(row) { try { return parseLimits(JSON.parse(row && row.value || 'null')); } catch { return LIMIT_DEFAULTS; } }
export const limitsFrom = l => Object.freeze({DEMO: {perDay: l.demoPerDay, gapMs: l.demoGapMinutes * MIN},
  PRODUCTION: {perDay: l.productionPerDay, gapMs: 0}, RESTORE: RESTORE_LIMITS, BACKUP: BACKUP_LIMITS, productionModeGapMs: l.realUseGapMinutes * MIN});
export const LIMITS = limitsFrom(LIMIT_DEFAULTS);

// the demo set UC-ADMIN-06 inserts (built in B4; the preview shows these numbers)
export const DEMO_SET = Object.freeze({organizations: 3, accounts: 6, vehicles: 20, pendingRegistrations: 3, changeRequests: 2, campaigns: 1,
  photos: PHOTO_SLOTS.length}); // photos per vehicle: every slot (the demo set uploads all of them)

export function phraseFor(kind, mode) {
  if (kind === 'RESTORE') return 'กู้ข้อมูลทั้งระบบ';
  if (mode === 'PRODUCTION') return 'ลบข้อมูลจริงทั้งหมด';
  return kind === 'DEMO' ? 'เตรียมข้อมูลนำเสนอ' : 'เริ่มใช้งานจริง';
}

// stored mode row → a mode; no row yet = PREPARED (the system was initialized, nothing pressed since)
export function modeOf(row) {
  try { const m = JSON.parse(row && row.value || 'null'); if (m && MODES.includes(m.mode)) return m.mode; } catch { /* default */ }
  return 'PREPARED';
}

export const readJson = (row, fallback) => { try { const v = JSON.parse(row && row.value || 'null'); return v ?? fallback; } catch { return fallback; } };

// history + now → {allowed, nextAllowedAt}; only STARTED runs count
export function pressAllowed({history, kind, mode, nowMs, limits = LIMITS}) {
  const started = (Array.isArray(history) ? history : []).filter(h => h && h.result === 'STARTED' && Number.isFinite(Date.parse(h.at)));
  const at = h => Date.parse(h.at);
  const waits = [];
  const sameKind = started.filter(h => h.kind === kind);
  const lastDay = sameKind.filter(h => nowMs - at(h) < DAY).sort((a, b) => at(a) - at(b));
  if (lastDay.length >= limits[kind].perDay) waits.push(at(lastDay[lastDay.length - limits[kind].perDay]) + DAY);
  const last = sameKind.reduce((m, h) => Math.max(m, at(h)), -Infinity);
  if (limits[kind].gapMs && nowMs - last < limits[kind].gapMs) waits.push(last + limits[kind].gapMs);
  if (mode === 'PRODUCTION' && kind !== BACKUP_KIND) { // a backup changes no data: it neither waits for nor starts the real-use gap
    const any = started.filter(h => h.kind !== BACKUP_KIND).reduce((m, h) => Math.max(m, at(h)), -Infinity);
    if (nowMs - any < limits.productionModeGapMs) waits.push(any + limits.productionModeGapMs);
  }
  return waits.length ? {allowed: false, nextAllowedAt: new Date(Math.max(...waits)).toISOString()} : {allowed: true, nextAllowedAt: ''};
}

// the code-send limit: times in the last hour
export function sendsLeft(sends, nowMs) {
  const recent = (Array.isArray(sends) ? sends : []).filter(t => nowMs - Date.parse(t) < H);
  return {recent, left: Math.max(0, SENDS_PER_HOUR - recent.length)};
}

export const EMAIL = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[a-z]{2,}$/i;
export const normalizeEmail = v => String(v || '').trim().toLowerCase();
export const validEmail = v => { const e = normalizeEmail(v); return e.length <= 254 && EMAIL.test(e); };
