// audit.userActivity (UC-ADMIN-13 PR 1, VC-ADR-090, BRIEF_USER_ACTIVITY_HISTORY_20261204): what ONE user did — plate / QR /
// detail / contact / photo lookups (vc_lookup_audit), changes and approvals (vc_change_audit), sign-ins (vc_security_events,
// matched by the username digest the login writes) — newest first, one page, with the total. Each lookup row carries the
// plate + province of its vehicle (one read round) or, for a partial search (VC-ADR-087), what was searched. No phone,
// password or token is in any row. Every view leaves USER_ACTIVITY_VIEWED (who looked at whom) in vc_change_audit.
import {pageWindow, pageOf} from '../lib/application/pagination/Pagination.js';

export const ACTIVITY_KINDS = Object.freeze(['LOOKUP', 'CHANGE', 'LOGIN']);
const PAGE_OPTIONS = {defaultLimit: 50, maxLegacyLimit: 100};
const VEHICLE_ENTITY = 'vehicle';

const need = v => { if (typeof v !== 'string' || !v.trim() || v.length > 256) throw new Error('INVALID_USER_ID'); return v.trim(); };
export function kindsOf(value) {
  if (value === undefined) return ACTIVITY_KINDS;
  if (!Array.isArray(value) || !value.length || value.some(k => !ACTIVITY_KINDS.includes(k))) throw new Error('INVALID_KINDS');
  return ACTIVITY_KINDS.filter(k => value.includes(k));
}
// the same digest the login writes (AuthFlows.loginFlow): username normalized NFKC + lower case
export const loginDigestOf = (user, sha256) => sha256('username:' + String(user.username_normalized || '').normalize('NFKC').toLowerCase());

export const lookupRow = x => ({kind: 'LOOKUP', eventId: x.audit_id, at: x.created_at, action: x.lookup_source || '', result: x.result || '',
  vehicleId: x.vehicle_id === 'SEARCH' ? '' : String(x.vehicle_id || ''), query: x.lookup_source === 'SEARCH' ? String(x.query_text || '') : '',
  ip: x.client_ip || ''});
export const changeRow = x => ({kind: 'CHANGE', eventId: x.audit_id, at: x.created_at, action: x.action || '', result: '',
  entityType: x.entity_type || '', entityId: String(x.entity_id || ''), vehicleId: x.entity_type === VEHICLE_ENTITY ? String(x.entity_id || '') : '',
  ip: x.client_ip || ''});
export const loginRow = x => ({kind: 'LOGIN', eventId: x.event_id, at: x.created_at, action: 'LOGIN', result: x.status || '', vehicleId: '', ip: x.client_ip || ''});

export async function auditUserActivity(p, actor, {store, sha256, id, now}) {
  const userId = need(p.userId), kinds = kindsOf(p.kinds), w = pageWindow(p, PAGE_OPTIONS);
  const [user] = await store.readMany([{kind: 'one', name: 'vc_users', filter: {user_id: userId}}]);
  if (!user) throw new Error('USER_NOT_FOUND');
  const sources = [
    {kind: 'LOOKUP', name: 'vc_lookup_audit', filter: {actor_id: userId}, map: lookupRow},
    {kind: 'CHANGE', name: 'vc_change_audit', filter: {actor_id: userId}, map: changeRow},
    {kind: 'LOGIN', name: 'vc_security_events', filter: {username_digest: loginDigestOf(user, sha256)}, map: loginRow},
  ].filter(s => kinds.includes(s.kind));
  const read = await store.readMany(sources.flatMap(s => [{kind: 'newest', name: s.name, filter: s.filter, limit: w.n},
    {kind: 'count', name: s.name, filter: s.filter}]));
  const rows = sources.flatMap((s, i) => (read[2 * i] || []).map(s.map));
  const total = sources.reduce((sum, _s, i) => sum + Number(read[2 * i + 1] || 0), 0);
  rows.sort((a, b) => String(b.at).localeCompare(String(a.at)) || String(b.eventId).localeCompare(String(a.eventId)));
  const page = pageOf(rows.slice(0, w.n), total, w);
  const items = Array.isArray(page) ? page : page.items;
  await withPlates(store, items);
  const at = now();
  await store.writeMany([{op: 'insert', table: 'vc_change_audit', data: {audit_id: id(), actor_id: actor.userId, entity_type: 'account',
    entity_id: userId, action: 'USER_ACTIVITY_VIEWED', redacted_summary: 'USER_ACTIVITY_VIEWED', correlation_id: id().slice(0, 16), created_at: at}}]);
  const who = {userId, username: String(user.username_normalized || ''), displayName: String(user.display_name || ''), status: String(user.status || '')};
  return Array.isArray(page) ? {user: who, items, kinds} : {user: who, kinds, ...page, items};
}

// plate + province of the vehicles on this page (one parallel read round; '' when the vehicle is gone)
export async function withPlates(store, items) {
  const ids = [...new Set(items.map(x => x.vehicleId).filter(Boolean))];
  const vehicles = ids.length ? await store.readMany(ids.map(vehicle_id => ({kind: 'one', name: 'vc_vehicles', filter: {vehicle_id}}))) : [];
  const byId = new Map((vehicles || []).filter(Boolean).map(v => [String(v.vehicle_id), v]));
  for (const x of items) {
    const v = byId.get(x.vehicleId);
    x.plate = v ? String(v.plate_normalized || '') : '';
    x.province = v ? String(v.province_code || '') : '';
  }
}
