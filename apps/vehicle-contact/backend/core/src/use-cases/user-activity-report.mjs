// audit.userActivityReport + audit.verifyActivityReport (UC-ADMIN-13 PR 2, VC-ADR-090): the complete activity of ONE user
// in a date range (Bangkok days) as a signed-off A4 PDF for a legal request — every row the system still keeps, read in
// cursor batches (store.pageNewest, _seq desc), never a sample. The SHA-256 of the file is recorded in vc_change_audit
// (USER_ACTIVITY_REPORTED, entity_id = the hash), so anyone holding a copy can later ask the system whether it is unchanged.
import {loginDigestOf, lookupRow, changeRow, loginRow, withPlates} from './user-activity.mjs';
import {LOG_SETTING_KEY, readLogPolicy} from '../lib/domain/policies/LogPolicy.js';
import {SUMMARY_LINES, summaryKeyOf} from '../lib/domain/policies/ActivityLabels.js';
import {PROVINCE_LIST} from './vehicle-search.mjs';

export const REPORT_MAX_ROWS = 20000; // one PDF (≈ 360 pages, 1.7 MB, ~8 s); more → ask for a shorter range
export const REPORT_MAX_SCAN = 100000; // rows newer than "to" are read and skipped; past this the range is too far back
const BATCH = 500, REPORTED = 'USER_ACTIVITY_REPORTED', ENTITY = 'activity_report';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PROVINCES = new Map(PROVINCE_LIST);

const need = v => { if (typeof v !== 'string' || !v.trim() || v.length > 256) throw new Error('INVALID_USER_ID'); return v.trim(); };
function dayOf(v, end) { // 'YYYY-MM-DD' (a Bangkok day) → its first / last millisecond, or null when not given
  if (v === undefined || v === '') return null;
  const ms = typeof v === 'string' && DAY.test(v) ? Date.parse(`${v}T${end ? '23:59:59.999' : '00:00:00.000'}+07:00`) : NaN;
  if (!Number.isFinite(ms)) throw new Error('INVALID_DATE_RANGE');
  return ms;
}
function referenceOf(v) {
  if (v === undefined) return '';
  if (typeof v !== 'string' || v.length > 200) throw new Error('INVALID_REFERENCE');
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
}

// every row of one trail inside [from, to], newest first
async function readTrail(store, source, from, to, budget) {
  const out = [];
  let after = null;
  for (;;) {
    const {rows, next} = await store.pageNewest(source.name, source.filter, {limit: BATCH, after});
    for (const r of rows) {
      if ((budget.scanned += 1) > REPORT_MAX_SCAN) throw new Error('REPORT_TOO_LARGE');
      const at = Date.parse(r.created_at);
      if (to !== null && at > to) continue;
      if (from !== null && at < from) return out;
      out.push(source.map(r));
      if ((budget.rows += 1) > REPORT_MAX_ROWS) throw new Error('REPORT_TOO_LARGE');
    }
    if (!next) return out;
    after = next;
  }
}

export async function auditUserActivityReport(p, actor, {store, sha256, id, now, reports}) {
  if (!reports) throw new Error('REPORTS_NOT_CONFIGURED');
  const userId = need(p.userId), from = dayOf(p.from, false), to = dayOf(p.to, true), reference = referenceOf(p.reference);
  if (from !== null && to !== null && from > to) throw new Error('INVALID_DATE_RANGE');
  const [user, roles, maker, setting] = await store.readMany([{kind: 'one', name: 'vc_users', filter: {user_id: userId}},
    {kind: 'list', name: 'vc_user_roles', filter: {user_id: userId}}, {kind: 'one', name: 'vc_users', filter: {user_id: actor.userId}},
    {kind: 'one', name: 'vc_settings', filter: {key: LOG_SETTING_KEY}}]);
  if (!user) throw new Error('USER_NOT_FOUND');
  const [org] = user.org_id ? await store.readMany([{kind: 'one', name: 'vc_organizations', filter: {organization_id: user.org_id}}]) : [null];
  const budget = {rows: 0, scanned: 0};
  const trails = [{name: 'vc_lookup_audit', filter: {actor_id: userId}, map: lookupRow},
    {name: 'vc_change_audit', filter: {actor_id: userId}, map: changeRow},
    {name: 'vc_security_events', filter: {username_digest: loginDigestOf(user, sha256)}, map: loginRow}];
  const rows = [];
  for (const t of trails) rows.push(...await readTrail(store, t, from, to, budget));
  rows.sort((a, b) => String(b.at).localeCompare(String(a.at)) || String(b.eventId).localeCompare(String(a.eventId)));
  for (let i = 0; i < rows.length; i += BATCH) await withPlates(store, rows.slice(i, i + BATCH));
  for (const r of rows) r.province = PROVINCES.get(r.province) || r.province;
  const counts = new Map();
  for (const r of rows) counts.set(summaryKeyOf(r), (counts.get(summaryKeyOf(r)) || 0) + 1);
  const generatedAt = now(), reportId = `UAR-${generatedAt.slice(0, 10).replace(/-/g, '')}-${id().slice(0, 8)}`;
  const range = {from: p.from || '', to: p.to || ''};
  const pdf = await reports.activityReport({reportId, generatedAt, range, reference, policy: readLogPolicy(setting && setting.value),
    maker: {username: String(maker && maker.username_normalized || actor.userId), displayName: String(maker && maker.display_name || '')},
    subject: {username: String(user.username_normalized || ''), displayName: String(user.display_name || ''), status: String(user.status || ''),
      org: String(org && org.name || user.org_id || ''), createdAt: user.created_at || '',
      roles: (roles || []).filter(r => !r.status || r.status === 'ACTIVE').map(r => String(r.role_id)).sort()},
    summary: SUMMARY_LINES.filter(([k]) => counts.has(k)).map(([k, label]) => [label, counts.get(k)]), total: rows.length,
    rows: rows.map(({kind, eventId, at, action, result, plate, province, query, ip}) => ({kind, eventId, at, action, result, plate, province, query, ip}))});
  const details = {reportId, userId, username: String(user.username_normalized || ''), from: range.from, to: range.to, reference, rows: rows.length, pages: pdf.pages};
  await store.writeMany([{op: 'insert', table: 'vc_change_audit', data: {audit_id: id(), actor_id: actor.userId, entity_type: ENTITY,
    entity_id: pdf.sha256, action: REPORTED, redacted_summary: JSON.stringify(details), correlation_id: id().slice(0, 16), created_at: generatedAt}}]);
  return {...details, sha256: pdf.sha256, size: pdf.size, fileName: `${reportId}.pdf`, contentType: 'application/pdf', pdfBase64: pdf.base64};
}

// is this file one the system issued? — the SHA-256 the reader computed of their copy → what was recorded when it was made
export async function auditVerifyActivityReport(p, _actor, {store}) {
  const hash = String(p.sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('INVALID_SHA256');
  return {sha256: hash, match: false, ...await recorded(store, hash)};
}
async function recorded(store, hash) {
  const [row] = await store.readMany([{kind: 'one', name: 'vc_change_audit', filter: {entity_id: hash}}]);
  if (!row || row.action !== REPORTED) return {};
  let d = {};
  try { d = JSON.parse(row.redacted_summary || '{}'); } catch { d = {}; }
  return {match: true, reportId: d.reportId || '', userId: d.userId || '', username: d.username || '', from: d.from || '', to: d.to || '',
    reference: d.reference || '', rows: Number(d.rows) || 0, pages: Number(d.pages) || 0, issuedAt: row.created_at || '', issuedBy: row.actor_id || ''};
}
