// VC-ADR-068 (UC-ADMIN-06 Init for presentation, UC-ADMIN-07 Init for real use): the ONE owner of the lifecycle rules —
// kinds, system modes, the typed phrases, the press limits (in code on purpose: a stolen account cannot raise them), the
// e-mail code rules and the vc_settings keys the lifecycle uses. Pure: no store, no clock of its own.
import {PHOTO_SLOTS} from './VehicleLifecycle.js';
export const KINDS = Object.freeze(['DEMO', 'PRODUCTION']);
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
export const TRANSIENT_KEYS = Object.freeze([KEYS.run, KEYS.ticket, KEYS.code, KEYS.sends, KEYS.emailChange, KEYS.mode, KEYS.history]);
// rows a run deletes (the job writes run / mode / history itself)
export const RUN_DROPS_KEYS = Object.freeze([KEYS.ticket, KEYS.code, KEYS.emailChange]);

export const CODE_DIGITS = 6, CODE_TTL_MS = 10 * 60000, CODE_TRIES = 5, SENDS_PER_HOUR = 3;
export const TICKET_TTL_MS = 15 * 60000, LOCK_TTL_MS = 60 * 60000;
export const DEMO_PASSWORD_MIN = 12; // = the password rule of the hasher (PasswordHash.js)
export const HISTORY_MAX = 200;

const H = 3600000, DAY = 24 * H;
// press limits (owner 2026-11-30 brief v4 §14): DEMO 3 a day 10 minutes apart; PRODUCTION 1 a day; 1 h apart in real use (owner 2026-12-01: "ไม่ควรต้องรอนานขนาดนั้น", was 24 h)
export const LIMITS = Object.freeze({DEMO: {perDay: 3, gapMs: 10 * 60000}, PRODUCTION: {perDay: 1, gapMs: 0}, productionModeGapMs: H});

// the demo set UC-ADMIN-06 inserts (built in B4; the preview shows these numbers)
export const DEMO_SET = Object.freeze({organizations: 3, accounts: 6, vehicles: 20, pendingRegistrations: 3, changeRequests: 2, campaigns: 1,
  photos: PHOTO_SLOTS.length}); // photos per vehicle: every slot (the demo set uploads all of them)

export function phraseFor(kind, mode) {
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
export function pressAllowed({history, kind, mode, nowMs}) {
  const started = (Array.isArray(history) ? history : []).filter(h => h && h.result === 'STARTED' && Number.isFinite(Date.parse(h.at)));
  const at = h => Date.parse(h.at);
  const waits = [];
  const sameKind = started.filter(h => h.kind === kind);
  const lastDay = sameKind.filter(h => nowMs - at(h) < DAY).sort((a, b) => at(a) - at(b));
  if (lastDay.length >= LIMITS[kind].perDay) waits.push(at(lastDay[lastDay.length - LIMITS[kind].perDay]) + DAY);
  const last = sameKind.reduce((m, h) => Math.max(m, at(h)), -Infinity);
  if (LIMITS[kind].gapMs && nowMs - last < LIMITS[kind].gapMs) waits.push(last + LIMITS[kind].gapMs);
  if (mode === 'PRODUCTION') {
    const any = started.reduce((m, h) => Math.max(m, at(h)), -Infinity);
    if (nowMs - any < LIMITS.productionModeGapMs) waits.push(any + LIMITS.productionModeGapMs);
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
