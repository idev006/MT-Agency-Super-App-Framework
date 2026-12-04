// VC-ADR-083 (UC-ADMIN-12): ปิดปรับปรุงระบบ — the three operations. The gate itself (who is refused inside the window) is in
// the facade (one interception point for every operation); the rules are MaintenancePolicy.js.
//   system.maintenance.status   public: the window + message the screens show (OFF / SCHEDULED / ACTIVE) and the server clock
//   system.maintenance.set      any SYSTEM_ADMIN: one window {startsAt, endsAt, message} (replaces the one there was)
//   system.maintenance.clear    any SYSTEM_ADMIN: no window (the system opens now)
// Audit rows hold the window times only (never the message text, which an admin types freely).
import {MAINTENANCE_KEY, maintenanceState, readMaintenance, validateWindow} from '../lib/domain/policies/MaintenancePolicy.js';
import {dropSetting, putSetting, systemAdmin} from './system-lifecycle.mjs';

const audit = (ctx, actor, action, summary, at) => ctx.store.insert('vc_change_audit', {audit_id: ctx.id(), actor_id: actor,
  entity_type: 'administration', entity_id: 'GLOBAL', action, redacted_summary: summary, correlation_id: ctx.id().slice(0, 16), created_at: at});

export async function readWindow(store) { return readMaintenance(await store.one('vc_settings', {key: MAINTENANCE_KEY})); }

function view(window, at) {
  const s = maintenanceState(window, Date.parse(at));
  return s.state === 'OFF' ? {state: 'OFF', serverTime: at} : {...s, serverTime: at};
}

export async function maintenanceStatus(_p, _actor, ctx) { return view(await readWindow(ctx.store), ctx.now()); }

export async function maintenanceSet(p, actor, ctx) {
  const me = systemAdmin(actor), at = ctx.now();
  const window = validateWindow(p, Date.parse(at));
  await putSetting(ctx.store, MAINTENANCE_KEY, window, at, me);
  await audit(ctx, me, 'MAINTENANCE_SCHEDULED', `MAINTENANCE_SCHEDULED ${window.startsAt} - ${window.endsAt}`, at);
  if (ctx.refreshMaintenance) ctx.refreshMaintenance();
  return view(window, at);
}

export async function maintenanceClear(_p, actor, ctx) {
  const me = systemAdmin(actor), at = ctx.now();
  const before = await readWindow(ctx.store);
  await dropSetting(ctx.store, MAINTENANCE_KEY);
  if (before) await audit(ctx, me, 'MAINTENANCE_CLEARED', `MAINTENANCE_CLEARED was ${before.startsAt} - ${before.endsAt}`, at);
  if (ctx.refreshMaintenance) ctx.refreshMaintenance();
  return view(null, at);
}
