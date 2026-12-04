// VC-ADR-083 (UC-ADMIN-12, owner 2026-12-04 "ปิดปรับปรุงระบบ"): the ONE owner of the maintenance rules. A SYSTEM_ADMIN sets a
// window (start – end, any time ahead) and a message; inside the window every request of anyone who is NOT a SYSTEM_ADMIN is
// refused with MAINTENANCE_MODE and the web app shows the message. The window opens and closes by itself (the check compares
// the clock with the stored window on each request — no job, no scheduler). Pure: no store, no clock of its own.
export const MAINTENANCE_KEY = 'system_maintenance'; // vc_settings row: {startsAt, endsAt, message} (ISO UTC)
export const MAINTENANCE_ROLE = 'SYSTEM_ADMIN';      // the role that still works inside the window
export const MESSAGE_MAX = 500;
export const WINDOW_MAX_MS = 14 * 24 * 3600000;      // one window at most 14 days
export const START_AHEAD_MAX_MS = 90 * 24 * 3600000; // a window starts at most 90 days ahead
export const DEFAULT_MESSAGE = 'ระบบปิดปรับปรุงชั่วคราว ขออภัยในความไม่สะดวก';
// operations that answer inside the window for everyone: the maintenance screen, health, the mode banner, sign-out.
// auth.login / auth.googleLogin also pass here — they refuse a non-admin themselves (no session is issued, see AuthFlows).
export const MAINTENANCE_OPEN_OPS = Object.freeze(['system.health', 'system.maintenance.status', 'system.mode', 'auth.logout',
  'auth.login', 'auth.googleLogin']);

const iso = v => { const ms = typeof v === 'string' && v.length <= 40 ? Date.parse(v) : NaN; return Number.isFinite(ms) ? ms : NaN; };

// the stored row → the window, or null (no row / unreadable = no maintenance: a broken row must never lock people out)
export function readMaintenance(row) {
  if (!row || typeof row.value !== 'string' || !row.value) return null;
  let v; try { v = JSON.parse(row.value); } catch { return null; }
  if (!v || !Number.isFinite(iso(v.startsAt)) || !Number.isFinite(iso(v.endsAt)) || iso(v.endsAt) <= iso(v.startsAt)) return null;
  return {startsAt: new Date(iso(v.startsAt)).toISOString(), endsAt: new Date(iso(v.endsAt)).toISOString(),
    message: typeof v.message === 'string' && v.message.trim() ? v.message.trim().slice(0, MESSAGE_MAX) : DEFAULT_MESSAGE};
}

// OFF (no window, or it has ended) | SCHEDULED (starts later) | ACTIVE (now inside [startsAt, endsAt))
export function maintenanceState(window, nowMs) {
  if (!window) return {state: 'OFF'};
  const start = Date.parse(window.startsAt), end = Date.parse(window.endsAt);
  if (nowMs >= end) return {state: 'OFF'};
  return {state: nowMs >= start ? 'ACTIVE' : 'SCHEDULED', ...window};
}

export const exempt = roles => Array.isArray(roles) && roles.includes(MAINTENANCE_ROLE);

// the admin's input → the row value, or throw. A start in the past means "from now"; the end must be ahead.
export function validateWindow(p, nowMs) {
  const start = iso(p.startsAt), end = iso(p.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('MAINTENANCE_WINDOW_INVALID');
  if (end <= start || end <= nowMs || end - start > WINDOW_MAX_MS || start - nowMs > START_AHEAD_MAX_MS) throw new Error('MAINTENANCE_WINDOW_INVALID');
  const message = typeof p.message === 'string' ? p.message.trim() : '';
  if (!message || message.length > MESSAGE_MAX) throw new Error('MAINTENANCE_MESSAGE_INVALID');
  return {startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), message};
}
