// audit.vehicleAccessReport (UC-ADMIN-13, VC-ADR-090, owner 2026-12-04 "ใครค้นรถคันนี้บ้าง ตามห้วงวันเวลาที่กำหนด"): everyone who
// opened ONE vehicle (plate + province) in a range — plate search hit, QR scan, detail, contact number, photo — with who,
// their unit, when and from which IP, as a signed-off A4 PDF. Every vehicle row ever kept under that plate + province counts
// (a cancelled and re-registered plate too). A partial search shows a list and names no vehicle; it counts once the officer
// opens this vehicle from the list (DETAIL). The SHA-256 is recorded (VEHICLE_ACCESS_REPORTED) like the user report's.
import {lookupRow} from './user-activity.mjs';
import {BATCH, newBudget, newestFirst, rangeOf, readTrail, recordReport, referenceOf, reportIdOf} from './report-reading.mjs';
import {LOG_SETTING_KEY, readLogPolicy} from '../lib/domain/policies/LogPolicy.js';
import {LOOKUP_LABEL, REPORT_TITLE} from '../lib/domain/policies/ActivityLabels.js';
import {vehicleBusinessKey} from '../lib/domain/policies/VehicleLifecycle.js';
import {PROVINCE_LIST} from './vehicle-search.mjs';

const PROVINCES = new Map(PROVINCE_LIST);
const PER_USER_LINES = 30; // the cover lists the people who opened it most; the table has every row

function plateOf(p) {
  if (typeof p.plate !== 'string' || !p.plate.trim() || p.plate.length > 40) throw new Error('INVALID_PLATE');
  try { return vehicleBusinessKey(p.plate, p.province).split('|'); } catch { throw new Error('INVALID_PLATE'); }
}

// actor ids → {username, displayName, org} (parallel rounds of 200)
async function people(store, ids) {
  const users = new Map(), orgIds = new Set();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const got = await store.readMany(chunk.map(user_id => ({kind: 'one', name: 'vc_users', filter: {user_id}})));
    chunk.forEach((u, k) => { users.set(u, got[k] || null); if (got[k] && got[k].org_id) orgIds.add(got[k].org_id); });
  }
  const orgList = [...orgIds], orgs = new Map();
  for (let i = 0; i < orgList.length; i += 200) {
    const chunk = orgList.slice(i, i + 200);
    const got = await store.readMany(chunk.map(organization_id => ({kind: 'one', name: 'vc_organizations', filter: {organization_id}})));
    chunk.forEach((o, k) => orgs.set(o, got[k] ? String(got[k].name || o) : o));
  }
  return id => { const u = users.get(id); return u ? {username: String(u.username_normalized || id), displayName: String(u.display_name || ''),
    org: u.org_id ? orgs.get(u.org_id) || '' : ''} : {username: String(id || ''), displayName: '', org: ''}; };
}

export async function auditVehicleAccessReport(p, actor, {store, id, now, reports}) {
  if (!reports) throw new Error('REPORTS_NOT_CONFIGURED');
  const [plate, province] = plateOf(p), range = rangeOf(p), reference = referenceOf(p.reference);
  const [vehicles, maker, setting] = await store.readMany([{kind: 'list', name: 'vc_vehicles', filter: {plate_normalized: plate, province_code: province}},
    {kind: 'one', name: 'vc_users', filter: {user_id: actor.userId}}, {kind: 'one', name: 'vc_settings', filter: {key: LOG_SETTING_KEY}}]);
  if (!vehicles || !vehicles.length) throw new Error('VEHICLE_NOT_FOUND');
  const budget = newBudget(), rows = [];
  for (const v of vehicles) rows.push(...await readTrail(store, {name: 'vc_lookup_audit', filter: {vehicle_id: v.vehicle_id},
    map: r => ({...lookupRow(r), actorId: String(r.actor_id || '')})}, range, budget));
  rows.sort(newestFirst);
  const who = await people(store, [...new Set(rows.map(r => r.actorId).filter(Boolean))]);
  const byAction = new Map(), byUser = new Map();
  for (const r of rows) {
    Object.assign(r, who(r.actorId));
    byAction.set(r.action, (byAction.get(r.action) || 0) + 1);
    byUser.set(r.actorId, (byUser.get(r.actorId) || 0) + 1);
  }
  const users = [...byUser].sort((a, b) => b[1] - a[1] || String(who(a[0]).username).localeCompare(String(who(b[0]).username)))
    .map(([u, n]) => { const x = who(u); return [`${x.username}${x.displayName ? ` (${x.displayName})` : ''}${x.org ? ` · ${x.org}` : ''}`, n]; });
  const generatedAt = now(), reportId = reportIdOf('VAR', generatedAt, id), provinceName = PROVINCES.get(province) || province;
  const pdf = await reports.vehicleAccessReport({reportId, title: REPORT_TITLE.VEHICLE, generatedAt, range: range.text, reference,
    policy: readLogPolicy(setting && setting.value),
    maker: {username: String(maker && maker.username_normalized || actor.userId), displayName: String(maker && maker.display_name || '')},
    vehicle: {plate, province: provinceName, records: vehicles.map(v => ({status: String(v.status || ''), createdAt: v.created_at || ''}))},
    summary: Object.keys(LOOKUP_LABEL).filter(a => byAction.has(a)).map(a => [LOOKUP_LABEL[a], byAction.get(a)]),
    users: users.slice(0, PER_USER_LINES), moreUsers: Math.max(0, users.length - PER_USER_LINES), userCount: users.length, total: rows.length,
    rows: rows.map(({eventId, at, action, result, ip, username, displayName, org}) => ({eventId, at, action, result, ip, username, displayName, org}))});
  const details = {reportId, title: REPORT_TITLE.VEHICLE, plate, province, provinceName, from: range.text.from, to: range.text.to, reference,
    rows: rows.length, users: users.length, pages: pdf.pages};
  await recordReport(store, {action: 'VEHICLE_ACCESS_REPORTED', entityType: 'access_report', actor, pdf, details, id, at: generatedAt});
  return {...details, sha256: pdf.sha256, size: pdf.size, fileName: `${reportId}.pdf`, contentType: 'application/pdf', pdfBase64: pdf.base64};
}
